// PRO: saved editing concepts. "Edit my Torah talks like this one": the studio learns a concept from a finished
// edit (what the user told the agent, what the agent did, and how the project looks) and repeats it on a new video.
//
// A concept has two parts:
//   - steps and rules in plain words, which the AI agent carries out on the new video (one approved run), and
//   - a look applied directly, without the model: the frame (and fit with a blurred background or fill), the
//     caption style and position, the brand kit and the watermark image.
// Corrections after a run can be folded back in ("learn"), so a concept gets better with every video.
//
// Stored in data/pro-concepts/concepts.json; a concept's watermark image is copied into data/pro-concepts/<id>/.
import fs from 'node:fs';
import path from 'node:path';
import type express from 'express';
import { reshapeProject, setWatermark, summarize } from '../../shared/ops';
import type { Project, TextStyle, Transform } from '../../shared/types';
import { uid } from '../../shared/types';
import { completeText, issueRunToken, readAgentLog, textModel } from '../agent';
import { applyBrand } from '../brands';
import { mcpExtensions } from '../mcp';
import { importAsset, mediaExt } from '../media';
import { DATA, DIRS, loadProject, mutate } from '../store';
import { withUsage } from './usage';

const DIR = path.join(DATA, 'pro-concepts');
const FILE = path.join(DIR, 'concepts.json');

export interface Look {
  frame?: { width: number; height: number; mode: 'fit' | 'fill' };
  captions?: { preset?: string; style?: TextStyle; transform?: Transform; maxWords?: number };
  translation?: { lang: string };
  watermark?: { file?: string; source?: string; corner: 'tl' | 'tr' | 'bl' | 'br'; size: number; opacity: number; margin: number };
  brandId?: string;
}
export interface Concept {
  id: string;
  name: string;
  description: string;
  /** What to do, in order, in plain words (the agent carries them out). */
  steps: string[];
  /** Standing preferences of this concept ("never the same sound effect twice"). */
  rules: string[];
  look: Look;
  createdAt: string;
  updatedAt: string;
  /** The project it was learned from. */
  source?: string;
  uses: number;
}

const err = (message: string, status = 400) => Object.assign(new Error(message), { status });
const read = (): Concept[] => {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {
    return [];
  }
};
const write = (list: Concept[]) => {
  fs.mkdirSync(DIR, { recursive: true });
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2));
  fs.renameSync(tmp, FILE);
};
export const listConcepts = () => read();
const need = (id: string) => read().find((c) => c.id === id) || (() => { throw err('No such concept', 404); })();
const findByName = (name: string) => {
  const q = name.trim().toLowerCase();
  const all = read();
  return all.find((c) => c.id === name || c.name.toLowerCase() === q) || all.find((c) => c.name.toLowerCase().includes(q));
};

const lines = (v: unknown, max = 40) =>
  (Array.isArray(v) ? v : [])
    .map((x) => String(x ?? '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, max)
    .map((x) => x.slice(0, 400));

/** The model's JSON, from a reply that may wrap it in prose or a code fence. */
function parseJson(text: string): any {
  const s = text.indexOf('{');
  const e = text.lastIndexOf('}');
  if (s < 0 || e <= s) throw err('The model did not answer with a concept. Try again.', 502);
  return JSON.parse(text.slice(s, e + 1));
}

/** How the project looks, read straight from it: frame, captions, translation, watermark, brand. */
export function readLook(p: Project): Look {
  const look: Look = {};
  const visual = p.tracks.filter((t) => t.kind === 'video').flatMap((t) => t.clips);
  if (visual.length) look.frame = { width: p.width, height: p.height, mode: visual.some((c) => c.backdrop === 'blur') ? 'fit' : 'fill' };
  const caps = p.tracks.filter((t) => t.kind === 'caption' && !t.hidden && t.clips.length);
  const main = caps.find((t) => !t.lang) || caps[0];
  if (main) {
    const words = main.clips.map((c) => (c.text || '').split(/\s+/).filter(Boolean).length);
    look.captions = { preset: main.captionPreset, style: main.style, transform: main.transform, maxWords: words.length ? Math.max(...words) : undefined };
  }
  const second = caps.find((t) => t !== main && t.lang);
  if (second?.lang) look.translation = { lang: second.lang };
  const wm = p.watermark;
  const wmAsset = wm && p.assets.find((a) => a.id === wm.assetId);
  // No file path in the draft: the server reads the image from the source project itself when the concept is saved.
  if (wm && wmAsset) look.watermark = { corner: wm.corner, size: wm.size, opacity: wm.opacity, margin: wm.margin };
  if (p.brand?.id) look.brandId = p.brand.id;
  return look;
}

/** The look in words, for the model (English) and for the person reading the concept (their language). */
function lookWords(l: Look, he = false) {
  const out: string[] = [];
  const corner = (c: string) => (he ? ({ tl: 'העליונה השמאלית', tr: 'העליונה הימנית', bl: 'התחתונה השמאלית', br: 'התחתונה הימנית' } as any)[c] : c);
  if (l.frame) out.push(he ? `מסגרת ${l.frame.width}×${l.frame.height}${l.frame.mode === 'fit' ? ', תמונה בצורה אחרת נכנסת כולה עם רקע מטושטש' : ', התמונה ממלאת את המסגרת'}` : `frame ${l.frame.width}x${l.frame.height}${l.frame.mode === 'fit' ? ', a picture of another shape is fitted over a blurred copy of itself' : ', pictures fill the frame'}`);
  if (l.captions) {
    const y = Math.round((l.captions.transform?.y ?? 0.8) * 100);
    out.push(he ? `סגנון הכתוביות "${l.captions.preset || 'מותאם'}"${l.captions.maxWords ? `, עד ${l.captions.maxWords} מילים` : ''}, בגובה ${y}% מהמסך` : `captions in the "${l.captions.preset || 'custom'}" style${l.captions.maxWords ? `, up to ${l.captions.maxWords} words each` : ''}, at ${y}% of the height`);
  }
  if (l.translation) out.push(he ? `תרגום ל-${l.translation.lang} מתחת לכתוביות` : `a translation into ${l.translation.lang} under the captions`);
  if (l.watermark) out.push(he ? `אותה חותמת מים בפינה ${corner(l.watermark.corner)}` : `the same watermark image in the ${l.watermark.corner} corner`);
  if (l.brandId) out.push(he ? 'ערכת המותג' : 'the brand kit');
  return out;
}

const SYSTEM = [
  'You turn one finished video-editing session into a reusable editing concept, so the next video of the same kind is edited the same way automatically.',
  'You get: what the user asked the AI editor (in order), the edits that were made (tool names and inputs), a summary of the finished project, and its look.',
  'Write the concept as JSON: {"name": short name (2-4 words), "description": one sentence on what kind of video it is for, "steps": [...], "rules": [...]}.',
  'steps: what to do to a NEW raw video of this kind, in order, each one concrete and doable with the editor (remove silences, remove filler words, generate captions with N words, translate them, zoom in at emphasised moments, add a title, add music at a volume, export preset...). Include numbers that were chosen (thresholds, sizes, volumes, counts) when the log shows them.',
  'Generalise: never copy times, clip ids or text that only belong to this video. A title made from this video\'s content becomes "a title made from the video\'s main point".',
  'rules: standing preferences the user expressed ("never the same sound effect twice", "keep his pauses for emphasis"). Leave out anything the look already covers (frame, caption style and position, watermark, brand: they are applied automatically).',
  'Write the name, description, steps and rules in the language the user wrote to the editor in. Only the JSON, nothing else.',
].join('\n');

/** A concept learned from a project: its agent log, its edits and its look. Not saved until the user saves it. */
export async function draftConcept(projectId: string) {
  const ready = textModel();
  if (!ready.ok) throw err(ready.error);
  const p = loadProject(projectId);
  const log = readAgentLog(projectId, 300).filter((e) => !(e.role === 'user' && /^\[(קונספט|Concept)/.test(e.text || '')));
  const asked = log.filter((e) => e.role === 'user').map((e) => `- ${e.text}`);
  const done = log.filter((e) => e.role === 'tool').map((e) => `- ${e.name} ${JSON.stringify(e.input).slice(0, 300)}${e.ok === false ? ' (failed)' : ''}`);
  const look = readLook(p);
  const summary = JSON.stringify(summarize(p)).slice(0, 9000);
  const user = [
    `What the user asked (${asked.length}):`,
    asked.join('\n') || '(nothing: the agent log is empty, so learn from the finished project alone)',
    `\nEdits made by the AI editor (${done.length}):`,
    done.slice(-160).join('\n') || '(none recorded)',
    `\nThe look (applied automatically): ${lookWords(look).join('; ') || 'nothing special'}`,
    `\nThe finished project (summary): ${summary}`,
  ].join('\n');
  const j = parseJson(await completeText(SYSTEM, user, undefined, { effort: 'medium' }));
  const he = /[֐-׿]/.test(`${j.name} ${(j.steps || []).join(' ')}`);
  return {
    name: String(j.name || p.name || 'Concept').slice(0, 60),
    description: String(j.description || '').slice(0, 300),
    steps: lines(j.steps),
    rules: lines(j.rules, 20),
    look,
    lookWords: lookWords(look, he),
    source: p.id,
    learnedFrom: { asked: asked.length, edits: done.length },
  };
}

const IMAGE = /\.(png|jpe?g|webp)$/i;
/** A project's watermark image file, checked: a real file (links resolved) inside the media folder, an image. */
function projectWatermark(projectId: string) {
  try {
    const p = loadProject(projectId);
    const wm = p.watermark;
    const a = wm && p.assets.find((x) => x.id === wm.assetId && x.kind === 'image');
    if (!wm || !a) return null;
    const base = fs.realpathSync(DIRS.media);
    const real = fs.realpathSync(a.path);
    if (!real.startsWith(base + path.sep) || !IMAGE.test(real) || !fs.statSync(real).isFile()) return null;
    return { path: real, wm };
  } catch {
    return null;
  }
}

/** Save a concept (new or changed). Its watermark image is copied in, so it outlives the project it came from. */
export function saveConcept(b: any, id?: string): Concept {
  const list = read();
  const now = new Date().toISOString();
  const old = id ? list.find((c) => c.id === id) : undefined;
  if (id && !old) throw err('No such concept', 404);
  const name = String(b.name ?? old?.name ?? '').trim().slice(0, 60);
  if (!name) throw err('Give the concept a name');
  const c: Concept = {
    id: old?.id || uid('k_'),
    name,
    description: String(b.description ?? old?.description ?? '').slice(0, 300),
    steps: b.steps !== undefined ? lines(b.steps) : old?.steps || [],
    rules: b.rules !== undefined ? lines(b.rules, 20) : old?.rules || [],
    look: old?.look || {},
    createdAt: old?.createdAt || now,
    updatedAt: now,
    source: old?.source || (typeof b.source === 'string' && /^p_\w{1,40}$/.test(b.source) ? b.source : undefined),
    uses: old?.uses || 0,
  };
  if (!c.steps.length) throw err('A concept needs at least one step');
  if (!old && b.look && typeof b.look === 'object') {
    const l: Look = {};
    const lk = b.look;
    if (lk.frame && Number(lk.frame.width) >= 16 && Number(lk.frame.height) >= 16) l.frame = { width: Number(lk.frame.width), height: Number(lk.frame.height), mode: lk.frame.mode === 'fill' ? 'fill' : 'fit' };
    if (lk.captions && typeof lk.captions === 'object') l.captions = { preset: lk.captions.preset ? String(lk.captions.preset) : undefined, style: lk.captions.style, transform: lk.captions.transform, maxWords: Number(lk.captions.maxWords) || undefined };
    if (lk.translation?.lang) l.translation = { lang: String(lk.translation.lang).slice(0, 8) };
    if (lk.brandId) l.brandId = String(lk.brandId);
    // The watermark: never a path from the request. It is read by the server from the source project's own
    // watermark asset, and only when that file really is an image inside the studio's media folder.
    const wmFile = c.source ? projectWatermark(c.source) : null;
    if (wmFile) {
      const dir = path.join(DIR, c.id);
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `watermark${path.extname(wmFile.path).toLowerCase()}`);
      fs.copyFileSync(wmFile.path, file);
      const w = wmFile.wm;
      l.watermark = { file, corner: ['tl', 'tr', 'bl', 'br'].includes(w.corner) ? w.corner : 'br', size: Number(w.size) || 0.2, opacity: Number(w.opacity) || 0.9, margin: Number(w.margin) || 0.04 };
    }
    c.look = l;
  }
  write(old ? list.map((x) => (x.id === c.id ? c : x)) : [...list, c]);
  return c;
}

export function deleteConcept(id: string) {
  const list = read();
  if (!list.some((c) => c.id === id)) throw err('No such concept', 404);
  write(list.filter((c) => c.id !== id));
  fs.rmSync(path.join(DIR, id.replace(/[^\w-]/g, '')), { recursive: true, force: true });
  return { ok: true };
}

/** The message the agent gets to carry a concept out (it is shown in the chat as the user's request). */
export function conceptPrompt(c: Concept, he: boolean) {
  const steps = c.steps.map((s, i) => `${i + 1}. ${s}`).join('\n');
  const rules = c.rules.length ? `\n${he ? 'כללים' : 'Rules'}:\n${c.rules.map((r) => `- ${r}`).join('\n')}` : '';
  return he
    ? `[קונספט: ${c.name}] ערוך את הסרטון הזה לפי הקונספט השמור, מההתחלה ועד הסוף, בלי לשאול ובלי להציע תוכנית: כבר אישרתי מראש. המסגרת, סגנון הכתוביות, המותג והחותמת מוחלים לבד, אל תשנה אותם. כשצעד לא מתאים לסרטון הזה, דלג עליו ותגיד למה. בסוף כתוב בקצרה מה עשית.\nהצעדים:\n${steps}${rules}`
    : `[Concept: ${c.name}] Edit this video by the saved concept, start to finish, without asking and without proposing a plan: I approved it in advance. The frame, caption style, brand and watermark are applied automatically; leave them. If a step does not fit this video, skip it and say why. At the end, say briefly what you did.\nSteps:\n${steps}${rules}`;
}

/**
 * Apply a concept's look to a project. 'before' (ahead of the agent's run): the frame, the brand kit and the
 * watermark. 'after' (once the agent made the captions): the caption style and position of the main caption layer.
 */
export async function applyLook(projectId: string, c: Concept, phase: 'before' | 'after', origin: string) {
  const l = c.look || {};
  const done: string[] = [];
  if (phase === 'before') {
    if (l.frame) {
      const p = loadProject(projectId);
      if (p.width !== l.frame.width || p.height !== l.frame.height || l.frame.mode === 'fit') {
        mutate(projectId, (d) => void reshapeProject(d, l.frame!.width, l.frame!.height, l.frame!.mode), origin);
        done.push('frame');
      }
    }
    if (l.brandId) {
      try {
        await applyBrand(projectId, l.brandId, origin);
        done.push('brand');
      } catch {}
    }
    if (l.watermark?.file && fs.existsSync(l.watermark.file)) {
      // The project gets its own copy of the image (an asset points at its file).
      const copy = path.join(DIRS.media, `${uid('m_')}${mediaExt(l.watermark.file) || '.png'}`);
      fs.copyFileSync(l.watermark.file, copy);
      const a = await importAsset(projectId, copy, `${c.name} · watermark`, origin);
      const w = l.watermark;
      mutate(projectId, (d) => void setWatermark(d, { assetId: a.id, corner: w.corner, size: w.size, opacity: w.opacity, margin: w.margin }), origin);
      done.push('watermark');
    }
    // Count a use.
    write(read().map((x) => (x.id === c.id ? { ...x, uses: (x.uses || 0) + 1 } : x)));
  } else if (l.captions) {
    const p = loadProject(projectId);
    const main = p.tracks.find((t) => t.kind === 'caption' && !t.hidden && !t.lang && t.clips.length) || p.tracks.find((t) => t.kind === 'caption' && !t.hidden && t.clips.length);
    if (main) {
      mutate(
        projectId,
        (d) => {
          const t = d.tracks.find((x) => x.id === main.id)!;
          if (l.captions!.style) t.style = { ...l.captions!.style };
          if (l.captions!.preset) t.captionPreset = l.captions!.preset;
          if (l.captions!.transform) t.transform = { ...l.captions!.transform };
        },
        origin,
      );
      done.push('captions');
    }
  }
  return { applied: done };
}

/** Fold a correction the user made after a run into the concept: the model rewrites the steps and rules. */
export async function learnInto(id: string, instruction: string) {
  const c = need(id);
  const text = String(instruction || '').trim().slice(0, 2000);
  if (!text) throw err('Say what to change');
  const sys = [
    'You maintain a reusable video-editing concept: steps (what to do, in order) and rules (standing preferences).',
    'The user corrected a video edited by it. Fold the correction in so the next video is right the first time: change the step it concerns, or add a step or a rule. Keep everything else as it is. Generalise: no times, ids or text that only belong to one video.',
    'Answer only JSON: {"steps": [...], "rules": [...], "change": one short sentence saying what changed, in the language of the concept}.',
  ].join('\n');
  const j = parseJson(await completeText(sys, JSON.stringify({ name: c.name, steps: c.steps, rules: c.rules, correction: text }), undefined, { effort: 'low' }));
  const steps = lines(j.steps);
  if (!steps.length) throw err('The model returned no steps. Try again.', 502);
  const saved = saveConcept({ steps, rules: lines(j.rules, 20) }, c.id);
  return { concept: saved, change: String(j.change || '').slice(0, 300) };
}

type Wrap = (fn: (req: express.Request, res: express.Response) => any) => express.RequestHandler;

export function mountConcepts(app: express.Express, h: { wrap: Wrap; pid: (req: express.Request) => string }) {
  const origin = (req: express.Request) => String(req.headers['x-client-id'] || 'api');
  app.get('/api/pro/concepts', h.wrap(() => read()));
  app.post('/api/projects/:id/pro/concepts/draft', h.wrap((req) => withUsage({ projectId: h.pid(req), kind: 'concept' }, () => draftConcept(h.pid(req)))));
  app.post('/api/pro/concepts', h.wrap((req) => saveConcept(req.body || {})));
  app.put('/api/pro/concepts/:cid', h.wrap((req) => saveConcept(req.body || {}, String(req.params.cid))));
  app.delete('/api/pro/concepts/:cid', h.wrap((req) => deleteConcept(String(req.params.cid))));
  app.post('/api/pro/concepts/:cid/learn', h.wrap((req) => withUsage({ kind: 'concept' }, () => learnInto(String(req.params.cid), req.body?.instruction))));
  /** Apply a concept: the look now, and the message for the agent (the client sends it as an approved run). */
  app.post(
    '/api/projects/:id/pro/concepts/:cid/apply',
    h.wrap(async (req) => {
      const c = need(String(req.params.cid));
      const phase = req.body?.phase === 'after' ? 'after' : 'before';
      const projectId = h.pid(req);
      const r = await applyLook(projectId, c, phase, origin(req));
      if (phase !== 'before') return r;
      // The user pressed Apply: one run of exactly this message, in this project, is pre-approved (one-time code).
      const prompt = conceptPrompt(c, req.body?.lang !== 'en');
      return { ...r, prompt, runToken: issueRunToken(projectId, prompt) };
    }),
  );

  // The AI agent knows the concepts too: it can list them, read one to carry it out, and save the current edit as one.
  mcpExtensions.push(({ tool, api, pid, z }) => {
    tool('list_concepts', 'The saved editing concepts ("edit my Torah talks like this"): name, what kind of video each is for, how many steps.', {}, async () =>
      read().map((c) => ({ id: c.id, name: c.name, description: c.description, steps: c.steps.length, uses: c.uses })),
    );
    tool(
      'apply_concept',
      'Apply a saved editing concept to a project: its look (frame, brand, watermark) is applied now, and you get its steps and rules to carry out yourself, in order, right after. Call it with the concept name the user said.',
      { projectId: pid, concept: z.string().describe('Concept name or id') },
      async ({ projectId, concept }) => {
        const c = findByName(String(concept));
        if (!c) throw err(`No concept called "${concept}". Saved: ${read().map((x) => x.name).join(', ') || 'none'}`, 404);
        const r = await api('POST', `/api/projects/${projectId}/pro/concepts/${c.id}/apply`, { phase: 'before' });
        return { concept: c.name, appliedNow: r.applied, nowDoTheseSteps: c.steps, rules: c.rules, then: 'When the captions exist, call apply_concept_captions so they get the concept\'s style and position.' };
      },
    );
    tool('apply_concept_captions', "Give the project's captions the style and position saved in a concept (after the captions were generated).", { projectId: pid, concept: z.string() }, async ({ projectId, concept }) => {
      const c = findByName(String(concept));
      if (!c) throw err(`No concept called "${concept}"`, 404);
      return api('POST', `/api/projects/${projectId}/pro/concepts/${c.id}/apply`, { phase: 'after' });
    });
    // Saving or changing a concept is never done by the model on its own: a concept's steps later run without a
    // plan to approve, so text the agent read in a video (a transcript, a caption, a title) must not be able to
    // plant steps there. The agent only drafts; the user reads and saves it in the agent tab, like a standing rule.
    tool(
      'draft_concept',
      'Draft a reusable concept from how this project was edited (the user asked "remember how we edited this", "save this as a concept"). Nothing is saved: tell the user to open Concepts in the agent tab and press "Save this video\'s editing as a concept", where they read the draft, fix it and save it. Corrections to a saved concept are offered there too after a run.',
      { projectId: pid },
      async ({ projectId }) => {
        const d = await api('POST', `/api/projects/${projectId}/pro/concepts/draft`);
        return { saved: false, draft: { name: d.name, steps: d.steps, rules: d.rules, look: d.lookWords }, next: 'The user saves it themselves: Concepts → "Save this video\'s editing as a concept".' };
      },
    );
  });
}
