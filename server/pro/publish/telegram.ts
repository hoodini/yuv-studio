// PRO: the studio's own Telegram bot. Send it a video (or a link to one); it makes clips ready to post, sends each
// one back with Approve / Fix / Drop; "Fix" takes words or a voice note and the AI agent edits the clip; "Approve"
// publishes by the saved rules, or asks where and when when there are none.
//
// - Long polling (getUpdates): no public address needed, so it works behind the studio's login.
// - Private: only chats paired with a one-time code from the studio are served.
// - Bot API limits (cloud): a bot downloads files up to 20 MB and uploads up to 50 MB. Set TELEGRAM_API_BASE to a
//   local Bot API server (telegram-bot-api --local) to take files up to 2 GB, with no code change.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { addMediaClip, newProject } from '../../../shared/ops';
import type { Asset } from '../../../shared/types';
import { projectDuration, uid } from '../../../shared/types';
import { chat, issueRunToken } from '../../agent';
import { downloadMedia } from '../../fetchUrl';
import { assetCache, FFMPEG, importAsset, run } from '../../media';
import { DIRS, listProjects, loadProject, mutate, saveProject } from '../../store';
import { transcribe } from '../../transcribe';
import { applyLook, conceptPrompt, listConcepts } from '../concepts';
import { cleanShortsOptions, lastRun, makeReadyClips, restyleClip } from '../shorts';
import { approve, nextSlot, publishEvents, rendered } from './engine';
import { cancelPost, getAccount, getRules, kvGet, kvSecretGet, kvSecretSet, kvSet, latestPostForProject, listAccounts, postById, updatePost, upsertPost } from './store';

const OWNER = 'local';
const API = () => (process.env.TELEGRAM_API_BASE || 'https://api.telegram.org').replace(/\/$/, '');
const LOCAL_API = () => !!process.env.TELEGRAM_API_BASE;
const MAX_DOWN = () => (LOCAL_API() ? 2000 : 20) * 1024 * 1024;
const MAX_UP = () => (LOCAL_API() ? 2000 : 50) * 1024 * 1024;

export interface BotDefaults {
  count: number;
  maxSec: number;
  aspect: '9:16' | '16:9' | '1:1';
  style: 'auto' | 'respectful' | 'energetic';
}
const DEFAULTS: BotDefaults = { count: 3, maxSec: 60, aspect: '9:16', style: 'auto' };
export const botDefaults = (): BotDefaults => ({ ...DEFAULTS, ...(kvGet<BotDefaults>('tg:defaults') || {}) });
export const setBotDefaults = (d: BotDefaults) => kvSet('tg:defaults', d);

export const botToken = () => process.env.TELEGRAM_BOT_TOKEN || kvSecretGet<string>('app:telegram') || '';
export const setBotToken = (t: string) => kvSecretSet('app:telegram', t);
/** Ask Telegram who this token belongs to, before keeping it. */
export async function checkToken(t: string): Promise<string> {
  const res = await fetch(`${API()}/bot${t}/getMe`, { signal: AbortSignal.timeout(15_000) }).catch((e) => {
    throw new Error(`Could not reach Telegram: ${e?.message || e}`);
  });
  const j: any = await res.json().catch(() => ({}));
  if (!j.ok) throw new Error(`Telegram refused the token: ${j.description || res.status}`);
  return String(j.result?.username || '');
}
interface Chat {
  chatId: number;
  name: string;
  at: string;
}
export const pairedChats = () => kvGet<Chat[]>('tg:chats') || [];
const isPaired = (id: number) => pairedChats().some((c) => c.chatId === id);

// ---------- the Bot API ----------

async function tg(method: string, body: Record<string, any> | FormData, timeoutMs = 60_000): Promise<any> {
  const token = botToken();
  if (!token) throw new Error('No bot token');
  const form = body instanceof FormData;
  const res = await fetch(`${API()}/bot${token}/${method}`, { method: 'POST', headers: form ? {} : { 'content-type': 'application/json' }, body: form ? body : JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
  const j: any = await res.json().catch(() => ({}));
  if (!j.ok) throw Object.assign(new Error(`Telegram ${method}: ${j.description || res.status}`), { code: j.error_code, retryAfter: j.parameters?.retry_after });
  return j.result;
}
type Button = { text: string; data?: string; url?: string };
const keyboard = (buttons: Button[][]) => ({ inline_keyboard: buttons.map((r) => r.map((b) => (b.url ? { text: b.text, url: b.url } : { text: b.text, callback_data: b.data! }))) });
const say = (chatId: number, text: string, buttons?: Button[][]) => tg('sendMessage', { chat_id: chatId, text: text.slice(0, 4000), ...(buttons ? { reply_markup: keyboard(buttons) } : {}) });
/** The clip in the studio: on the studio's public address when it has one (STUDIO_ALLOWED_HOSTS), else this computer. */
function studioLink(projectId: string) {
  const host = (process.env.STUDIO_ALLOWED_HOSTS || '').split(',').map((h) => h.trim()).filter(Boolean)[0];
  return `${host ? `https://${host}` : serverBase || 'http://127.0.0.1:5177'}/?project=${encodeURIComponent(projectId)}`;
}
let serverBase = '';
/** The studio's own token, for the agent runs the bot starts (fix, templates). */
let agentToken = '';
const edit = (chatId: number, messageId: number, text: string) => tg('editMessageText', { chat_id: chatId, message_id: messageId, text: text.slice(0, 4000) }).catch(() => {});

/** A file the user sent, saved to the media folder. The local Bot API server answers with a path on this disk. */
async function download(fileId: string, name: string): Promise<string> {
  const f = await tg('getFile', { file_id: fileId });
  const out = path.join(DIRS.media, `${uid('tg_')}${path.extname(name || f.file_path || '') || '.mp4'}`);
  if (LOCAL_API() && f.file_path && path.isAbsolute(f.file_path) && fs.existsSync(f.file_path)) {
    fs.copyFileSync(f.file_path, out);
    return out;
  }
  const res = await fetch(`${API()}/file/bot${botToken()}/${f.file_path}`);
  if (!res.ok) throw new Error(`Telegram file: ${res.status}`);
  fs.writeFileSync(out, Buffer.from(await res.arrayBuffer()));
  return out;
}

// ---------- the work: one at a time per chat ----------

const queues = new Map<number, Promise<unknown>>();
function enqueue(chatId: number, fn: () => Promise<void>) {
  const next = (queues.get(chatId) || Promise.resolve()).then(fn).catch(async (e) => {
    console.error('[telegram]', e);
    await say(chatId, `⚠️ ${String(e?.message || e).slice(0, 500)}`).catch(() => {});
  });
  queues.set(chatId, next);
}

/** A video in: a new project, the clips, and each clip sent back for approval. */
async function makeClips(chatId: number, file: string, name: string, base: string) {
  const d = botDefaults();
  const status = await say(chatId, '⏳ קיבלתי. מכין את הקליפים…');
  let last = 0;
  const progress = (f: number, m?: string) => {
    if (Date.now() - last < 6000) return;
    last = Date.now();
    void edit(chatId, status.message_id, `⏳ ${m || 'עובד'} · ${Math.round(f * 100)}%`);
  };
  const p = newProject(name.replace(/\.[^.]+$/, '').slice(0, 80) || 'Telegram', 1920, 1080, 30);
  saveProject(p);
  let a: Asset;
  try {
    a = await importAsset(p.id, file, name, 'telegram');
  } catch (e) {
    fs.rmSync(file, { force: true });
    throw e;
  }
  mutate(p.id, (x) => void addMediaClip(x, a.id));
  const o = cleanShortsOptions({ count: d.count, maxSec: d.maxSec, aspect: d.aspect, style: d.style, ui: 'he' });
  const run = await makeReadyClips(p.id, o, base, progress);
  await edit(chatId, status.message_id, `✅ ${run.clips.length === 1 ? 'נמצא קליף אחד' : `נמצאו ${run.clips.length} קליפים`}.${run.topic ? `\nהנושא: ${run.topic}` : ''}${run.notes.length ? `\n\n${run.notes.join('\n')}` : ''}\n\n📦 מכין את ${run.clips.length === 1 ? 'הסרטון הסופי' : 'הסרטונים הסופיים'} ושולח לך (כדקה לכל קליף)…`);
  await sendRun(chatId, p.id);
  return p.id;
}

/** Send the clips of a run (again): each not yet published comes with its buttons; a published one with its links. */
async function sendRun(chatId: number, sourceId: string) {
  const run = lastRun(sourceId);
  if (!run?.clips.length) return void say(chatId, 'לא מצאתי את הקליפים של הסרטון הזה (אולי נמחקו בסטודיו).');
  for (const [i, c] of run.clips.entries()) {
    const label = `${i + 1}/${run.clips.length}`;
    const prev = latestPostForProject(OWNER, c.projectId);
    const done = prev?.deliveries.filter((d) => d.status === 'done' || d.status === 'scheduled') || [];
    if (prev && done.length && (prev.status === 'done' || prev.status === 'partly')) {
      await say(chatId, `${label} · ${c.title}\n✅ כבר פורסם:\n${done.map((d) => `${getAccount(OWNER, d.accountId)?.label || d.network}${d.url ? `: ${d.url}` : ''}`).join('\n')}`);
      continue;
    }
    const post = prev && (prev.status === 'awaiting-approval' || prev.status === 'needs-targets' || prev.status === 'approved') ? prev : upsertPost(OWNER, { projectId: c.projectId, sourceId, title: c.title, caption: c.post, hashtags: c.hashtags, cover: c.cover });
    await sendClip(chatId, post.id, label);
  }
}

/**
 * A copy small enough for Telegram to show (bots send up to 50 MB): 720 px wide, the bitrate fitted to the length.
 * The full-quality render stays for publishing.
 */
async function preview(file: string, seconds: number): Promise<string> {
  const out = file.replace(/\.mp4$/i, '') + '.tg.mp4';
  if (fs.existsSync(out) && fs.statSync(out).mtimeMs >= fs.statSync(file).mtimeMs) return out;
  const budgetKbit = ((MAX_UP() * 0.85) / 1024) * 8;
  const v = Math.max(600, Math.min(4500, Math.floor(budgetKbit / Math.max(5, seconds)) - 128));
  await run(FFMPEG, ['-y', '-v', 'error', '-i', file, '-vf', "scale='if(gt(iw,ih),1280,720)':-2", '-r', '30', '-c:v', 'libx264', '-preset', 'veryfast', '-b:v', `${v}k`, '-maxrate', `${v}k`, '-bufsize', `${v * 2}k`, '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', out]);
  return out;
}

/** Render a post's clip and send it with its text and the decision buttons. */
async function sendClip(chatId: number, postId: string, label = '') {
  const post = postById(postId)!;
  const full = await rendered(postId);
  const file = fs.statSync(full).size > MAX_UP() * 0.95 ? await preview(full, projectDuration(loadProject(post.projectId))) : full;
  const caption = [`${label ? `${label} · ` : ''}${post.title}`, post.caption, post.hashtags.join(' ')].filter(Boolean).join('\n\n').slice(0, 1000);
  const buttons = keyboard([
    [{ text: '✅ לאשר ולפרסם', data: `ap:${postId}` }],
    [
      { text: '✏️ לתקן במילים', data: `fx:${postId}` },
      { text: '🎨 סגנון או תבנית', data: `tp:${postId}` },
    ],
    [
      { text: '🎬 לפתוח בסטודיו', url: studioLink(post.projectId) },
      { text: '🗑 לוותר', data: `rm:${postId}` },
    ],
  ]);
  if (fs.statSync(file).size > MAX_UP()) {
    await tg('sendMessage', { chat_id: chatId, text: `${caption}\n\n(הקובץ גדול מדי לשליחה בטלגרם. אפשר לראות ולהוריד אותו בסטודיו.)`.slice(0, 4000), reply_markup: buttons });
    return;
  }
  const form = new FormData();
  form.append('chat_id', String(chatId));
  form.append('caption', caption);
  form.append('supports_streaming', 'true');
  form.append('reply_markup', JSON.stringify(buttons));
  form.append('video', new Blob([fs.readFileSync(file)], { type: 'video/mp4' }), `${postId}.mp4`);
  const sent = await tg('sendVideo', form, 300_000);
  // Replying to this message edits this clip; and it is the chat's current clip until another one is chosen.
  if (sent?.message_id) rememberMessage(chatId, sent.message_id, post.projectId);
  setCurrent(chatId, post.projectId);
}

/** Approve from the chat: the rules decide; without them, ask where (then when). */
async function onApprove(chatId: number, postId: string, choice: { accounts?: string[]; at?: string } = {}) {
  const r = approve(OWNER, postId, choice);
  if (r.ok) {
    const when = Date.parse(r.publishAt) - Date.now() < 120_000 ? 'עכשיו' : new Date(r.publishAt).toLocaleString('he-IL', { timeZone: getRules(OWNER).tz, weekday: 'long', hour: '2-digit', minute: '2-digit' });
    await say(chatId, `👍 אושר. יפורסם ${when} ב: ${r.accounts.map((a) => a.label).join(', ')}${r.by === 'rules' ? ' (לפי ברירת המחדל שלך)' : ''}.`);
    return;
  }
  const accounts = listAccounts(OWNER).filter((a) => !a.broken);
  if (!accounts.length) return void say(chatId, 'עוד לא חיברת אף רשת. מחברים בסטודיו, ב"מרכז הפרסום", ואז מאשרים שוב.');
  if (r.needs === 'accounts') {
    const rows = accounts.map((a) => [{ text: a.label, data: `pa:${postId}:${a.id}` }]);
    if (accounts.length > 1) rows.push([{ text: 'לכולם', data: `pa:${postId}:all` }]);
    return void say(chatId, 'איפה לפרסם?', rows);
  }
  const chosen = kvGet<string[]>(`tg:acc:${postId}`) || [];
  const slot = nextSlot(getRules(OWNER), chosen.map((id) => getAccount(OWNER, id)!).filter(Boolean));
  await say(chatId, 'מתי?', [[{ text: 'עכשיו', data: `pt:${postId}:now` }], ...(slot ? [[{ text: `בחלון הבא (${slot.toLocaleString('he-IL', { timeZone: getRules(OWNER).tz, weekday: 'long', hour: '2-digit', minute: '2-digit' })})`, data: `pt:${postId}:slot` }]] : [])]);
}

// ---------- talking to the agent ----------

/** The project a chat is working on: the clip a message answers, else the last one chosen or sent. */
const setCurrent = (chatId: number, projectId: string) => kvSet(`tg:ctx:${chatId}`, projectId);
const current = (chatId: number) => kvGet<string>(`tg:ctx:${chatId}`);
const rememberMessage = (chatId: number, messageId: number, projectId: string) => kvSet(`tg:msg:${chatId}:${messageId}`, projectId);

const TOOL_WORDS: Record<string, string> = {
  get_project: 'קורא את הפרויקט',
  get_captions: 'קורא את הכתוביות',
  get_transcript: 'קורא את התמלול',
  propose_plan: 'מכין תוכנית',
  add_text: 'מוסיף טקסט',
  update_clip: 'משנה קליפ',
  set_keyframes: 'מוסיף תנועה',
  split_clip: 'חותך',
  delete_clips: 'מוחק קטעים',
  add_captions: 'מוסיף כתוביות',
  remember_rule: 'מנסח כלל',
};

/**
 * One turn with the studio's AI agent on a project, from the chat: the same agent and the same tools as in the
 * studio. The status message shows what it is doing; its answer replaces it; a plan comes with Approve / Cancel
 * (big edits wait for approval, as in the studio); when the project changed, the new version is sent.
 */
async function talk(chatId: number, projectId: string, text: string, o: { approve?: boolean } = {}) {
  const p0 = loadProject(projectId);
  const status = await say(chatId, `🤖 עובד על "${p0.name}"…`);
  let reply = '';
  let plan: { summary: string; steps: string[] } | null = null;
  let rule = '';
  let last = 0;
  const show = (s: string) => {
    if (Date.now() - last < 2500) return;
    last = Date.now();
    void edit(chatId, status.message_id, s);
  };
  const declined = !!kvGet<boolean>(`tg:declined:${projectId}`);
  if (declined) kvSet(`tg:declined:${projectId}`, null);
  await chat(
    projectId,
    text,
    { approve: !!o.approve, declined },
    (e: any) => {
      if (e?.type === 'delta') reply += String(e.text);
      else if (e?.type === 'text') reply += `${reply ? '\n' : ''}${e.text}`;
      else if (e?.type === 'tool') show(`🤖 ${TOOL_WORDS[e.name] || e.name}…`);
      else if (e?.type === 'status' && e.state === 'thinking') show('🤖 חושב…');
      else if (e?.type === 'plan') plan = { summary: String(e.summary || ''), steps: (e.steps || []).map(String) };
      else if (e?.type === 'rule') rule = String(e.rule || '');
      else if (e?.type === 'error') reply += `\n⚠️ ${e.error}`;
    },
    new AbortController().signal,
    serverBase,
    agentToken,
  );
  await edit(chatId, status.message_id, `🤖 ${reply.trim().slice(0, 3800) || 'בוצע.'}`);
  if (rule) await say(chatId, `📌 הסוכן מציע לשמור כלל קבוע: "${rule}". כללים נשמרים בסטודיו, בלשונית סוכן ה-AI.`);
  if (plan) {
    const pl = plan as { summary: string; steps: string[] };
    return void say(chatId, `📋 תוכנית לאישור:\n${pl.summary}\n\n${pl.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`, [[{ text: '✅ לאשר ולבצע', data: `pl:${projectId}:y` }], [{ text: '✖️ ביטול', data: `pl:${projectId}:n` }]]);
  }
  if (loadProject(projectId).rev !== p0.rev) await sendVersion(chatId, projectId);
}

/** The project's new version: as the clip's post (a published clip gets a new post), rendered and sent. */
async function sendVersion(chatId: number, projectId: string) {
  const prev = latestPostForProject(OWNER, projectId);
  const open = prev && (prev.status === 'awaiting-approval' || prev.status === 'needs-targets');
  const post = open ? prev : upsertPost(OWNER, { projectId, sourceId: prev?.sourceId, title: prev?.title || loadProject(projectId).name, caption: prev?.caption || '', hashtags: prev?.hashtags || [], cover: prev?.cover });
  updatePost(post.id, { file: undefined });
  await sendClip(chatId, post.id, 'גרסה חדשה');
}

const HELP = [
  'מה אפשר לעשות כאן:',
  '• לשלוח סרטון (עד 20MB) או קישור לקובץ: מקבלים קליפים מוכנים לפרסום.',
  '• לכתוב או להקליט מה לשנות, וסוכן ה-AI עורך, בדיוק כמו בסטודיו: "תוסיף זום בשנייה 10", "תחליף את הכותרת ל...", "תוריד את המשפט האחרון", "תעשה כתוביות גדולות יותר".',
  '• כדי לערוך קליף מסוים: עונים (Reply) על ההודעה שלו. אחרת העריכה הולכת לקליף האחרון.',
  '• /projects: לבחור פרויקט מהסטודיו ולעבוד עליו מכאן.',
  '• עריכה גדולה מגיעה קודם כתוכנית לאישור.',
].join('\n');

async function voiceText(fileId: string): Promise<string> {
  const file = await download(fileId, 'voice.ogg');
  const id = uid('vn_');
  try {
    const t = await transcribe({ id, name: 'Voice note', kind: 'audio', path: file, duration: 0, hasAudio: true, thumbs: 0, size: fs.statSync(file).size } as Asset, 'auto' as any, () => {});
    return t.words.map((w) => w.text.trim()).join(' ').replace(/\s+([,.?!:;])/g, '$1').trim();
  } finally {
    fs.rmSync(file, { force: true });
    fs.rmSync(assetCache(id), { recursive: true, force: true });
  }
}

// ---------- updates ----------

async function onMessage(m: any, base: string, token: string) {
  const chatId = m.chat?.id;
  if (!chatId || m.chat?.type !== 'private') return;
  const text: string = String(m.text || m.caption || '').trim();
  // Pairing: /start CODE with the code the studio shows (it arrives through the t.me link). The code is 128 random
  // bits, compared in constant time, and burned after a few wrong tries from anyone, so it cannot be guessed.
  if (!isPaired(chatId)) {
    const pair = kvGet<{ code: string; until: number }>('tg:pair');
    const tried = /^\/start\s+([A-Za-z0-9_-]{1,64})$/.exec(text)?.[1];
    const blocked = (badTries.get(chatId)?.until || 0) > Date.now();
    let good = false;
    if (tried && pair && !blocked && Date.now() < pair.until) {
      // Bytes, not characters: equal lengths are required by timingSafeEqual.
      const a = Buffer.from(tried);
      const b = Buffer.from(pair.code);
      good = a.length === b.length && crypto.timingSafeEqual(a, b);
    }
    if (tried && !good) {
      // Wrong tries are counted per chat, so a stranger can't burn the owner's code: a chat that keeps guessing is
      // ignored for an hour (with 128 random bits, guessing is hopeless anyway).
      const t = badTries.get(chatId) || { n: 0, until: 0 };
      t.n++;
      if (t.n >= PAIR_TRIES) (t.until = Date.now() + 3_600_000), (t.n = 0);
      badTries.set(chatId, t);
    }
    if (good) {
      kvSet('tg:pair', null);
      kvSet('tg:chats', [...pairedChats(), { chatId, name: [m.from?.first_name, m.from?.last_name].filter(Boolean).join(' ') || String(m.from?.username || chatId), at: new Date().toISOString() }]);
      return void say(chatId, 'מחובר ✅ עכשיו אפשר לשלוח לי סרטון (או קישור לקובץ), ואחזיר קליפים מוכנים לפרסום.');
    }
    return void say(chatId, 'זה בוט פרטי של YUV.AI Studio. כדי לחבר: בסטודיו, "מרכז הפרסום" ← טלגרם ← "קוד חיבור", ושולחים לי /start והקוד.');
  }
  const media = m.video || (m.document && /^video\//.test(m.document.mime_type || '') ? m.document : null);
  if (media) {
    if ((media.file_size || 0) > MAX_DOWN()) return void say(chatId, `הקובץ גדול מ-${Math.round(MAX_DOWN() / 1024 / 1024)}MB, ובוט טלגרם רגיל לא יכול להוריד אותו. אפשר לשלוח קישור ישיר לקובץ, או להעלות בסטודיו.`);
    // The same file again (Telegram gives every file a stable id, also when it is forwarded): offer what was made.
    const key = `f_${String(media.file_unique_id || media.file_id).slice(0, 40)}`;
    if (await offerSeen(chatId, key)) return;
    return enqueue(chatId, async () => {
      const file = await download(media.file_id, media.file_name || 'video.mp4');
      const pid = await makeClips(chatId, file, media.file_name || 'Telegram video', base);
      remember(key, { projectId: pid, fileId: media.file_id, name: media.file_name || 'Telegram video' });
    });
  }
  if (/^\/(help|start)\b/.test(text)) return void say(chatId, HELP);
  if (/^\/projects\b/.test(text)) {
    const list = listProjects()
      .filter((p: any) => p.clips > 0)
      .slice(0, 10);
    if (!list.length) return void say(chatId, 'אין עדיין פרויקטים עם סרטון.');
    return void say(chatId, 'על איזה פרויקט לעבוד?', list.map((p: any) => [{ text: String(p.name).slice(0, 60), data: `op:${p.id}` }]));
  }
  // Which project these words are about: the clip the message answers, else the current one of this chat.
  const replied = m.reply_to_message?.message_id ? kvGet<string>(`tg:msg:${chatId}:${m.reply_to_message.message_id}`) : null;
  const target = replied || current(chatId);
  const known = (id: string | null) => {
    if (!id) return false;
    try {
      loadProject(id);
      return true;
    } catch {
      return false;
    }
  };
  if (m.voice) {
    if (!known(target)) return void say(chatId, 'שלחו לי קודם סרטון, או בחרו פרויקט ב-/projects, ואז אפשר לבקש שינויים בהודעה קולית.');
    return enqueue(chatId, async () => {
      const said = await voiceText(m.voice.file_id);
      if (!said) return void say(chatId, 'לא שמעתי דיבור בהקלטה.');
      await say(chatId, `🎙 "${said.slice(0, 300)}"`);
      await talk(chatId, target!, said);
    });
  }
  const link = /(https?:\/\/\S+)/.exec(text)?.[1];
  if (link) {
    const key = `u_${crypto.createHash('sha256').update(link).digest('base64url').slice(0, 32)}`;
    if (await offerSeen(chatId, key)) return;
    return enqueue(chatId, async () => {
      const { file, name } = await downloadMedia(link);
      const pid = await makeClips(chatId, file, name, base);
      remember(key, { projectId: pid, url: link, name });
    });
  }
  if (text && !text.startsWith('/') && known(target)) return enqueue(chatId, () => talk(chatId, target!, text));
  await say(chatId, HELP);
}

// ---------- the same video twice ----------

interface Seen {
  projectId: string;
  fileId?: string;
  url?: string;
  name: string;
  at: string;
}
const remember = (key: string, s: Omit<Seen, 'at'>) => kvSet(`tg:src:${key}`, { ...s, at: new Date().toISOString() });
/** A video this bot already turned into clips (and the project still exists): say so, and offer both ways. */
async function offerSeen(chatId: number, key: string): Promise<boolean> {
  const s = kvGet<Seen>(`tg:src:${key}`);
  if (!s) return false;
  try {
    loadProject(s.projectId);
  } catch {
    return false;
  }
  const when = new Date(s.at).toLocaleString('he-IL', { timeZone: getRules(OWNER).tz, day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
  await say(chatId, `את הסרטון הזה כבר עיבדתי (${when}). לא אעבד אותו שוב בלי שתבקש.`, [[{ text: '📤 לשלוח שוב את הקליפים', data: `sh:${key}` }], [{ text: '🔄 לעבד מחדש בכל זאת', data: `re:${key}` }]]);
  return true;
}

async function onCallback(q: any, base: string) {
  const chatId = q.message?.chat?.id;
  await tg('answerCallbackQuery', { callback_query_id: q.id }).catch(() => {});
  if (!chatId || !isPaired(chatId)) return;
  const [kind, postId, arg] = String(q.data || '').split(':');
  // Choose the project to work on (/projects).
  if (kind === 'op') {
    try {
      const p = loadProject(postId);
      setCurrent(chatId, p.id);
      return void say(chatId, `עובדים על "${p.name}". מה לעשות? אפשר לכתוב או להקליט.`, [[{ text: '🎬 לפתוח בסטודיו', url: studioLink(p.id) }]]);
    } catch {
      return void say(chatId, 'הפרויקט הזה כבר לא קיים.');
    }
  }
  // A plan the agent proposed: approve (it carries it out now) or cancel (it hears so next time).
  if (kind === 'pl') {
    if (arg === 'y') return enqueue(chatId, () => talk(chatId, postId, 'מאושר, קדימה.', { approve: true }));
    kvSet(`tg:declined:${postId}`, true);
    return void say(chatId, 'בוטל. אפשר לכתוב מה לשנות בתוכנית.');
  }
  if (kind === 'sh' || kind === 're') {
    const s = kvGet<Seen>(`tg:src:${postId}`);
    if (!s) return void say(chatId, 'הסרטון הזה כבר לא שמור אצלי. אפשר לשלוח אותו שוב.');
    if (kind === 'sh') return enqueue(chatId, () => sendRun(chatId, s.projectId));
    return enqueue(chatId, async () => {
      const got = s.fileId ? { file: await download(s.fileId, s.name), name: s.name } : await downloadMedia(s.url!);
      const pid = await makeClips(chatId, got.file, got.name, base);
      remember(postId, { ...s, projectId: pid });
    });
  }
  const post = postId ? postById(postId) : null;
  if (!post || post.owner !== OWNER) return void say(chatId, 'הקליף הזה כבר לא קיים.');
  if (kind === 'ap') return enqueue(chatId, () => onApprove(chatId, postId));
  // Style or template: the other zoom/caption style of this clip, or one of the user's saved concepts.
  if (kind === 'tp') {
    const concepts = listConcepts().slice(0, 8);
    return void say(
      chatId,
      `איך לשנות את "${post.title}"?${concepts.length ? '' : '\n\nאין עדיין תבניות שמורות. שומרים תבנית מעריכה שאהבת בסטודיו, בלשונית סוכן ה-AI ("קונספטים").'}`,
      [[{ text: '⚡ אנרגטי: זומים חזקים ומהירים', data: `ts:${postId}:e` }], [{ text: '🕊 מכובד: זומים עדינים', data: `ts:${postId}:r` }], ...concepts.map((c) => [{ text: `🎨 ${c.name}`.slice(0, 60), data: `tc:${postId}:${c.id}` }])],
    );
  }
  if (kind === 'ts')
    return enqueue(chatId, async () => {
      const style = arg === 'e' ? 'energetic' : 'respectful';
      const status = await say(chatId, `🎨 מחליף לסגנון ${style === 'energetic' ? 'אנרגטי' : 'מכובד'}…`);
      await restyleClip(post.projectId, style);
      updatePost(postId, { file: undefined });
      await edit(chatId, status.message_id, '🎨 מוכן.');
      await sendClip(chatId, postId, style === 'energetic' ? 'בסגנון אנרגטי' : 'בסגנון מכובד');
    });
  if (kind === 'tc')
    return enqueue(chatId, async () => {
      const c = listConcepts().find((x) => x.id === arg);
      if (!c) return void say(chatId, 'התבנית הזו כבר לא קיימת.');
      const status = await say(chatId, `🎨 מחיל את "${c.name}"…`);
      await applyLook(post.projectId, c, 'before', 'telegram');
      const prompt = conceptPrompt(c, true);
      const said: string[] = [];
      await chat(post.projectId, prompt, { runToken: issueRunToken(post.projectId, prompt) }, (e: any) => e?.type === 'text' && said.push(String(e.text)), new AbortController().signal, serverBase, agentToken);
      await applyLook(post.projectId, c, 'after', 'telegram');
      updatePost(postId, { file: undefined });
      await edit(chatId, status.message_id, `🎨 ${said.join(' ').slice(0, 800) || 'מוכן.'}`);
      await sendClip(chatId, postId, c.name);
    });
  if (kind === 'rm') return enqueue(chatId, async () => (cancelPost(OWNER, postId), void (await say(chatId, `🗑 ויתרתי על "${post.title}".`))));
  if (kind === 'fx') {
    setCurrent(chatId, post.projectId);
    return void say(chatId, `עובדים על "${post.title}". מה לשנות? כותבים או שולחים הודעה קולית, למשל: "תקצר את ההתחלה", "תחליף את הכותרת ל...", "תוסיף זום על המשפט האחרון".`);
  }
  if (kind === 'pa') {
    const ids = arg === 'all' ? listAccounts(OWNER).filter((a) => !a.broken).map((a) => a.id) : [arg];
    kvSet(`tg:acc:${postId}`, ids);
    return enqueue(chatId, () => onApprove(chatId, postId, { accounts: ids, at: getRules(OWNER).timing === 'asap' ? 'now' : undefined }));
  }
  if (kind === 'pt') {
    const ids = kvGet<string[]>(`tg:acc:${postId}`) || [];
    const slot = arg === 'slot' ? nextSlot(getRules(OWNER), ids.map((id) => getAccount(OWNER, id)!).filter(Boolean)) : null;
    return enqueue(chatId, () => onApprove(chatId, postId, { accounts: ids, at: slot ? slot.toISOString() : 'now' }));
  }
}

// ---------- the loop ----------

let running = false;
let stopFlag = false;
let lastError = '';
let me: { username?: string } = {};
export const botState = () => ({ configured: !!botToken(), running, username: me.username || '', error: lastError, local: LOCAL_API(), chats: pairedChats(), defaults: botDefaults() });

export async function startBot(base: string, token: string) {
  serverBase = base;
  agentToken = token;
  if (running || !botToken()) return;
  running = true;
  stopFlag = false;
  try {
    me = await tg('getMe', {});
    lastError = '';
  } catch (e: any) {
    running = false;
    lastError = String(e.message || e);
    return;
  }
  void (async () => {
    let offset = kvGet<number>('tg:offset') || 0;
    while (!stopFlag) {
      try {
        const updates: any[] = await tg('getUpdates', { offset, timeout: 30, allowed_updates: ['message', 'callback_query'] }, 40_000);
        for (const u of updates) {
          offset = u.update_id + 1;
          kvSet('tg:offset', offset);
          if (u.message) await onMessage(u.message, base, token).catch((e) => console.error('[telegram]', e));
          if (u.callback_query) await onCallback(u.callback_query, base).catch((e) => console.error('[telegram]', e));
        }
        lastError = '';
      } catch (e: any) {
        lastError = String(e.message || e);
        // A bad token stops the bot; anything else waits a little and tries again.
        if (e.code === 401 || e.code === 404) break;
        await new Promise((r) => setTimeout(r, Math.max(3, Number(e.retryAfter) || 5) * 1000));
      }
    }
    running = false;
  })();
}
export function stopBot() {
  stopFlag = true;
}
/** A one-time code (10 minutes) to pair a Telegram chat with this studio. */
/** Wrong pairing tries from one chat before that chat is ignored for an hour. */
const PAIR_TRIES = 5;
const badTries = new Map<number, { n: number; until: number }>();
/**
 * A one-time pairing code (10 minutes): 128 random bits in base64url, which fits Telegram's start parameter
 * ([A-Za-z0-9_-], up to 64), so the user just opens the t.me link the studio shows.
 */
export function pairCode() {
  const code = crypto.randomBytes(16).toString('base64url');
  kvSet('tg:pair', { code, until: Date.now() + 600_000 });
  return { code, username: me.username || '', link: me.username ? `https://t.me/${me.username}?start=${code}` : '' };
}
export function unpair(chatId: number) {
  kvSet(
    'tg:chats',
    pairedChats().filter((c) => c.chatId !== chatId),
  );
}

// Tell the paired chats how each publish went.
publishEvents.on('delivered', (e: any) => {
  if (!botToken()) return;
  for (const c of pairedChats()) void say(c.chatId, e.ok ? `✅ "${e.post.title}" פורסם ב-${e.account.label}${e.url ? `\n${e.url}` : ''}${e.note && !e.url ? `\n${e.note}` : ''}` : `⚠️ "${e.post.title}" לא פורסם ב-${e.account?.label || ''}: ${e.error}`).catch(() => {});
});
