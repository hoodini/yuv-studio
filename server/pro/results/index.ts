// PRO results: the collector (reads every connected account a few times a day, and on request) and the routes of the
// results dashboard. Reading is all it does: nothing is ever posted, liked or answered from here.
import fs from 'node:fs';
import type express from 'express';
import { loadProject } from '../../store';
import { publishEvents } from '../publish/engine';
import { accountSecret, listAccounts, listPosts, markBroken, updateSecret } from '../publish/store';
import { editFacts } from './edit';
import { insightsFor, key, median, settled, usualViews } from './insights';
import { mountInspire } from './inspire';
import { mountNext } from './next';
import { type Read, readCurve, readInstagram, readX, readYouTube, type Source } from './sources';
import { dailyOf, forgetAccount, getCurve, getItem, getSettings, isGone, type Item, linkItem, listItems, listSources, saveItem, saveSettings, saveSource, snapsOf, type SourceState, thumbFile, welcome } from './store';

type Wrap = (fn: (req: express.Request, res: express.Response) => any) => express.RequestHandler;
const OWNER = 'local';
const DAY = 86_400_000;
const EVERY = 6 * 3600_000;
const fail = (m: string, status = 400) => Object.assign(new Error(m), { status });

/** The accounts whose results can be read: the connected ones, and Instagram's token when it was given to the studio. */
function sources(): Source[] {
  const s = getSettings(OWNER);
  const out: Source[] = [];
  const posts = listPosts(OWNER, 500);
  for (const a of listAccounts(OWNER)) {
    if (a.network !== 'youtube' && a.network !== 'instagram' && a.network !== 'x') continue;
    if (a.network === 'x' && !s.x) continue;
    let secret: any;
    try {
      secret = accountSecret(a.id);
    } catch {
      continue;
    }
    out.push({ account: a.id, network: a.network, label: a.label, secret, saveSecret: (v) => updateSecret(a.id, v), known: posts.flatMap((p) => p.deliveries.filter((d) => d.accountId === a.id && d.remoteId).map((d) => d.remoteId!)) });
  }
  const t = process.env.INSTAGRAM_ACCESS_TOKEN;
  if (t && !out.some((x) => x.network === 'instagram')) out.push({ account: 'instagram_token', network: 'instagram', label: 'Instagram', secret: { token: t, expiresAt: Date.now() + 60 * DAY }, saveSecret: () => {} });
  return out;
}

/** The project a published video came from (the studio's own deliveries), with the facts of its edit. */
function origin(remoteId: string): Pick<Item, 'projectId' | 'edit'> {
  const p = listPosts(OWNER, 500).find((x) => x.deliveries.some((d) => d.remoteId === remoteId));
  if (!p) return {};
  try {
    return { projectId: p.projectId, edit: editFacts(loadProject(p.projectId)) };
  } catch {
    return { projectId: p.projectId };
  }
}

export const reading = { running: false, done: 0, of: 0, what: '', at: 0, error: '' };
/** When each account was last asked, so asking again and again (a person or an agent) does not send a storm of requests. */
const asked = new Map<string, number>();
/** `byHand`: on request. What was read minutes ago is not read again; X, which charges for every read, once an hour. */
export async function collect(byHand = false): Promise<void> {
  if (reading.running) return;
  Object.assign(reading, { running: true, done: 0, of: 0, what: '', error: '' });
  try {
    // An account that was disconnected takes its numbers with it.
    const list = sources();
    const xOff = !getSettings(OWNER).x;
    const alive = new Set([...list.map((s) => s.account), ...listAccounts(OWNER).filter((a) => !(a.network === 'x' && xOff)).map((a) => a.id)]);
    for (const s of listSources(OWNER)) if (!alive.has(s.account)) forgetAccount(s.account);
    for (const s of list) {
      const readAt = Date.parse(listSources(OWNER).find((x) => x.account === s.account)?.readAt || '') || 0;
      if (byHand && (s.network === 'x' ? Date.now() - (asked.get(s.account) || readAt) < 3600_000 : Date.now() - readAt < 5 * 60_000)) continue;
      // Disconnected while the accounts before it were read.
      if (!sources().some((x) => x.account === s.account)) continue;
      welcome(s.account);
      asked.set(s.account, Date.now());
      const old = listSources(OWNER).find((x) => x.account === s.account);
      const state: SourceState = { account: s.account, network: s.network, label: s.label, level: 'full' };
      const have = new Map(listItems(OWNER).filter((i) => i.account === s.account).map((i) => [i.remoteId, i]));
      const at = new Date().toISOString();
      Object.assign(reading, { what: s.network, done: 0, of: 0 });
      const read: Read = {
        state,
        have: (id) => have.get(id),
        progress: (done, of) => Object.assign(reading, { done, of }),
        save: (i) => saveItem(OWNER, { ...i, account: s.account, network: s.network, readAt: at, ...(have.get(i.remoteId)?.edit ? {} : origin(i.remoteId)) }),
      };
      try {
        await (s.network === 'instagram' ? readInstagram : s.network === 'youtube' ? readYouTube : readX)(s, read);
        saveSource(OWNER, { ...state, readAt: at });
      } catch (e: any) {
        if (isGone(s.account)) {
          forgetAccount(s.account);
          continue;
        }
        const broken = !!e?.broken;
        const why = String(e?.message || e).slice(0, 200);
        // The sign-in ended: publishing needs it too, so the publishing center says the same.
        if (broken && s.account.startsWith('acc_')) markBroken(s.account, why);
        saveSource(OWNER, {
          ...(old || state),
          label: old?.label || s.label,
          level: broken ? 'reconnect' : 'error',
          note: broken ? { he: 'החיבור פג. צריך לחבר את החשבון מחדש.', en: 'The sign-in ended. Connect the account again.' } : { he: `הקריאה נכשלה: ${why}`, en: `The read failed: ${why}` },
        });
        reading.error = why;
      }
      // YouTube's rule: numbers may stay only while the permission is checked at least every 30 days.
      const now = listSources(OWNER).find((x) => x.account === s.account);
      if (s.network === 'youtube' && now?.level === 'reconnect' && now.readAt && Date.now() - Date.parse(now.readAt) > 30 * DAY) forgetAccount(s.account);
    }
  } finally {
    Object.assign(reading, { running: false, at: Date.now() });
  }
}
/** The last read, from what is stored (so a restart does not read everything again). */
const lastRead = () => Math.max(reading.at, ...listSources(OWNER).map((s) => Date.parse(s.readAt || '') || 0));

// ---------- what the dashboard and the agents see ----------

export interface Row extends Item {
  key: string;
  /** Views against the creator's usual at the time (1 = as usual). */
  times?: number;
  /** Younger than a week: still growing. */
  young: boolean;
}
export function overview(q: { days?: number; network?: string }) {
  const days = [7, 28, 90, 365].includes(Number(q.days)) ? Number(q.days) : 28;
  const settings = getSettings(OWNER);
  const states = listSources(OWNER);
  const all = listItems(OWNER).filter((i) => !q.network || i.network === q.network);
  // Numbers computed from YouTube's data need the user's word that its terms for them were accepted.
  const may = (i: { network: string }) => i.network !== 'youtube' || settings.youtubeInsights;
  const usual = usualViews(all.filter(may));
  const from = Date.now() - days * DAY;
  const row = (i: Item): Row => {
    const u = usual.get(key(i));
    return { ...i, key: key(i), young: !settled(i), ...(u && i.metrics.views !== undefined ? { times: Math.round((i.metrics.views / u) * 100) / 100 } : {}) };
  };
  const rows: Row[] = all.filter((i) => Date.parse(i.publishedAt) >= from).map(row);
  const sum = (f: (i: Item) => number | undefined) => {
    const xs = rows.map(f).filter((x): x is number => x !== undefined);
    return xs.length ? xs.reduce((a, b) => a + b, 0) : undefined;
  };
  const mid = (f: (i: Item) => number | undefined) => {
    const m = median(rows.map(f).filter((x): x is number => x !== undefined));
    return m === undefined ? undefined : Math.round(m * 10) / 10;
  };
  const since = new Date(from).toISOString().slice(0, 10);
  const daily = states
    .filter((s) => !q.network || s.network === q.network)
    .flatMap((s) => {
      const d = dailyOf(s.account, since);
      return ['reach', 'views', 'followers'].map((metric) => ({ account: s.account, network: s.network, label: s.label, metric, points: d.filter((x) => x.metric === metric).map((x) => [x.day, x.value] as [string, number]) }))
        // Today and yesterday are not fully counted yet: they would look like a fall. (Followers are a count, not a day.)
        .map((x) => (x.metric === 'followers' ? x : { ...x, points: x.points.filter(([day]) => day < new Date(Date.now() - DAY).toISOString().slice(0, 10)) }))
        .filter((x) => x.points.length > 1);
    });
  const accounts = [...new Set(all.map((i) => i.account))];
  const insights = accounts.filter((a) => may(all.find((i) => i.account === a)!)).flatMap((a) => insightsFor(a, all));
  const cited = new Set(insights.flatMap((i) => i.refs));
  return {
    days,
    network: q.network || null,
    settings,
    reading: { ...reading },
    updatedAt: lastRead() > 0 ? new Date(lastRead()).toISOString() : null,
    accounts: states,
    totals: {
      posts: rows.length,
      views: sum((i) => i.metrics.views),
      typicalViews: mid((i) => i.metrics.views),
      interactions: sum((i) => (['likes', 'comments', 'saves', 'shares'] as const).reduce<number | undefined>((s, k) => (i.metrics[k] === undefined ? s : (s || 0) + i.metrics[k]!), undefined)),
      stayed: mid((i) => (i.metrics.skipped === undefined ? undefined : 100 - i.metrics.skipped)),
      held: mid((i) => i.metrics.held),
      watchHours: ((x) => (x === undefined ? undefined : Math.round(x / 360) / 10))(sum((i) => i.metrics.totalWatch)),
    },
    daily,
    items: rows,
    insights,
    /** The videos the findings name: they look a year back, so they can be older than the range. */
    cited: all.filter((i) => cited.has(key(i))).map(row),
    insightsHeld: accounts.some((a) => !may(all.find((i) => i.account === a)!)),
  };
}
const split = (k: string) => {
  const at = k.indexOf(':');
  const [account, remoteId] = [k.slice(0, at), k.slice(at + 1)];
  if (!/^[\w-]{3,60}$/.test(account) || !/^[\w-]{3,60}$/.test(remoteId)) throw fail('Unknown video', 404);
  return { account, remoteId };
};
export async function detail(k: string) {
  const { account, remoteId } = split(k);
  const i = getItem(OWNER, account, remoteId);
  if (!i) throw fail('Unknown video', 404);
  let curve = getCurve(account, remoteId);
  let curveNote = '';
  if (i.network === 'youtube' && (!curve || Date.now() - Date.parse(curve.readAt) > 3 * DAY)) {
    const s = sources().find((x) => x.account === account);
    try {
      if (s) (await readCurve(s, remoteId), (curve = getCurve(account, remoteId)));
    } catch (e: any) {
      curveNote = String(e?.message || e).slice(0, 200);
    }
  }
  let projectName = '';
  try {
    if (i.projectId) projectName = loadProject(i.projectId).name;
  } catch {}
  return { ...i, key: k, projectName, history: snapsOf(account, remoteId), curve: curve?.points || null, curveNote };
}

export function mountResults(app: express.Express, h: { wrap: Wrap }) {
  mountNext(app, h);
  mountInspire(app, h);
  app.get('/api/pro/results', h.wrap((req) => overview({ days: Number(req.query.days), network: ['youtube', 'instagram', 'x'].includes(String(req.query.network)) ? String(req.query.network) : undefined })));
  app.get('/api/pro/results/status', h.wrap(() => ({ ...reading, updatedAt: lastRead() > 0 ? new Date(lastRead()).toISOString() : null })));
  /** Read the accounts now. Answers at once; the status route follows it. */
  app.post(
    '/api/pro/results/refresh',
    h.wrap(() => {
      if (!sources().length) throw fail('No account to read. Connect YouTube or Instagram in the publishing center.', 409);
      void collect(true);
      return { ok: true };
    }),
  );
  app.put(
    '/api/pro/results/settings',
    h.wrap((req) => {
      const s = saveSettings(OWNER, req.body || {});
      if (req.body?.x === true) void collect(true);
      return s;
    }),
  );
  app.get('/api/pro/results/items/:key', h.wrap((req) => detail(String(req.params.key))));
  /** The project a video was made in, when it was posted by hand and the studio cannot know (null unlinks). */
  app.put(
    '/api/pro/results/items/:key/project',
    h.wrap((req) => {
      const { account, remoteId } = split(String(req.params.key));
      if (!getItem(OWNER, account, remoteId)) throw fail('Unknown video', 404);
      const id = req.body?.projectId;
      if (id !== null && !/^p_\w+$/.test(String(id || ''))) throw fail('Bad project');
      linkItem(OWNER, account, remoteId, id, id === null ? null : editFacts(loadProject(id)));
      return detail(String(req.params.key));
    }),
  );
  app.get('/api/pro/results/items/:key/cover', (req, res) => {
    try {
      const { account, remoteId } = split(String(req.params.key));
      const f = thumbFile(account, remoteId);
      if (!getItem(OWNER, account, remoteId) || !fs.existsSync(f)) return void res.status(404).end();
      const head = fs.readFileSync(f).subarray(0, 12);
      const type = head[0] === 0xff ? 'image/jpeg' : head[0] === 0x89 ? 'image/png' : 'image/webp';
      res.set({ 'cache-control': 'private, max-age=604800', 'content-type': type, 'content-security-policy': "sandbox; default-src 'none'" }).sendFile(f, { headers: { 'content-type': type } });
    } catch {
      res.status(404).end();
    }
  });

  // A few times a day, and soon after a post goes out (its edit is noted while the project is still as it was).
  const tick = () => {
    if (getSettings(OWNER).auto && !reading.running && Date.now() - lastRead() > EVERY && (sources().length || listSources(OWNER).length)) void collect();
  };
  setTimeout(tick, 60_000).unref?.();
  setInterval(tick, 10 * 60_000).unref?.();
  publishEvents.on('delivered', (e: any) => {
    if (e?.ok) setTimeout(() => void collect(), 20 * 60_000).unref?.();
  });
}
