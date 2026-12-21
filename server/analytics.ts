// Product analytics, self-hosted and anonymous. The studio learns how it is used - what people click, where they get
// stuck, what they finish, when they are happy - without sending anything to a third party and without collecting
// what they make: no video, no transcript, no prompt, no file name, no project name ever goes into an event.
//
// - The browser sends events only after the person agreed (src/analytics.ts, the consent banner). An event is a
//   name, a few small properties (a button's id, a screen, a duration, a count) and an anonymous id kept in that
//   browser - no account, no email, no IP address (the country comes from the Cloudflare header when there is one).
// - The server adds its own events for what an AI agent does over MCP (which tool, how long, whether it worked).
// - Events are kept as one JSON line each in data/analytics/<day>.jsonl, here, on this computer. A local install
//   forwards nothing unless its owner turns on sharing in the settings (opt-in).
// - A/B experiments: variants by a stable hash of the anonymous id, exposures logged, read in the admin dashboard.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA } from './store';

const DIR = path.join(DATA, 'analytics');
const EXPERIMENTS = path.join(DIR, 'experiments.json');

export interface AEvent {
  /** Event name, snake_case: view, click, upload, auto_edit_start, mcp_tool, rating, error, ... */
  n: string;
  /** Milliseconds since 1970. */
  t: number;
  /** Anonymous id of the browser (or "mcp:<client>" for an agent, "server" for the studio itself). */
  u: string;
  /** Session id (a tab's visit). */
  s?: string;
  /** Small properties: ids, screens, counts, durations. Never content. */
  p?: Record<string, string | number | boolean>;
  /** Context the server adds: device class, language, country, the experiments the id is in. */
  c?: Record<string, string>;
}

const NAME = /^[a-z][a-z0-9_]{1,40}$/;
const clean = (v: unknown, n = 80) => String(v ?? '').replace(/[\r\n\t]/g, ' ').slice(0, n);

/** Keep only small, safe properties: short strings, finite numbers, booleans; at most 16 keys. */
function cleanProps(p: any): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  if (!p || typeof p !== 'object') return out;
  for (const [k, v] of Object.entries(p).slice(0, 16)) {
    if (!/^[a-zA-Z][\w]{0,30}$/.test(k)) continue;
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.round(v * 1000) / 1000;
    else if (typeof v === 'boolean') out[k] = v;
    else if (typeof v === 'string') out[k] = clean(v, 80);
  }
  return out;
}

const dayFile = (t: number) => path.join(DIR, `${new Date(t).toISOString().slice(0, 10)}.jsonl`);

/** Days older than this are deleted (docs/PRIVACY.md promises it). Checked once a day. */
const KEEP_DAYS = 180;
let prunedOn = '';
function prune() {
  const today = new Date().toISOString().slice(0, 10);
  if (prunedOn === today) return;
  prunedOn = today;
  const cutoff = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
  try {
    for (const f of fs.readdirSync(DIR)) if (/^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f) && f.slice(0, 10) < cutoff) fs.rmSync(path.join(DIR, f), { force: true });
  } catch {}
}

/** Append events (already validated). */
function write(events: AEvent[]) {
  if (!events.length) return;
  fs.mkdirSync(DIR, { recursive: true });
  prune();
  const byDay = new Map<string, string[]>();
  for (const e of events) {
    const f = dayFile(e.t);
    byDay.set(f, [...(byDay.get(f) || []), JSON.stringify(e)]);
  }
  for (const [f, lines] of byDay) fs.appendFileSync(f, lines.join('\n') + '\n');
}

/** Events from a browser (consented): validated, stamped with server context, stored. Returns how many were kept. */
export function ingest(body: any, ctx: { device: string; lang: string; country: string }): number {
  const list: any[] = Array.isArray(body?.events) ? body.events.slice(0, 200) : [];
  const now = Date.now();
  const out: AEvent[] = [];
  for (const e of list) {
    const n = String(e?.n || '');
    const u = clean(e?.u, 40);
    if (!NAME.test(n) || !/^[\w-]{8,40}$/.test(u)) continue;
    // A browser clock can be off; never in the future, never older than a day.
    const t = Math.min(now, Math.max(now - 86_400_000, Number(e?.t) || now));
    const exp = assignments(u);
    out.push({ n, t, u, ...(e?.s ? { s: clean(e.s, 40) } : {}), p: cleanProps(e?.p), c: { device: clean(ctx.device, 12), lang: clean(ctx.lang, 8), country: clean(ctx.country, 4), ...Object.fromEntries(Object.entries(exp).map(([k, v]) => [`x_${k}`, v])) } });
  }
  write(out);
  return out.length;
}

// ---------- the public home page: counted without cookies, without storage, without a third party ----------
// A visitor is a hash of (a secret that changes every day + the address + the browser), made here and never stored
// in a form that can be turned back: the same visitor counts once a day, and tomorrow they are someone new. Nothing
// is kept in the browser, so there is nothing to agree to. Only page-level facts: which section was reached, which
// button was pressed, where the visit came from (the campaign tags and the referring site's host, never its path).
let salt = { day: '', value: '' };
const daySalt = () => {
  const day = new Date().toISOString().slice(0, 10);
  if (salt.day !== day) salt = { day, value: crypto.randomBytes(24).toString('hex') };
  return salt.value;
};
const HOME_EVENTS = new Set(['home_view', 'home_section', 'home_click']);
const HOME_PROPS = ['lang', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'ref', 'section', 'target', 'device'];
/** The home page's own section ids and button kinds: nothing else is stored (public/home/index.html). */
const HOME_SECTIONS = new Set(['free', 'auto', 'film', 'features', 'agent', 'guide', 'plans', 'yuval']);
const HOME_TARGET = /^(join:[a-z]{2,12}|github:[a-z]{2,12}|nav:[a-z]{2,12}|lang)$/;
const hits = new Map<string, { n: number; at: number }>();
/** The whole server's ceiling for home events, on top of the one per address: a minute, and a day. */
let globalMin = { at: 0, n: 0 };
let globalDay = { day: '', n: 0 };
const GLOBAL_PER_MIN = 3000;
const GLOBAL_PER_DAY = 300_000;
/** An address as a key: IPv6 by its /64 (one home network), IPv4 as it is. */
export function ipKey(raw: string) {
  const ip = raw.trim().toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  if (!ip.includes(':')) return ip; // IPv4
  const mapped = /^(?:0*:)*:?ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(ip) || /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(ip);
  if (mapped) return mapped[1];
  // Expand "::" to the missing zero groups, so every spelling of one address gives the same eight groups.
  const [head, tail = ''] = ip.split('::');
  const a = head ? head.split(':') : [];
  const b = ip.includes('::') ? (tail ? tail.split(':') : []) : [];
  const groups = ip.includes('::') ? [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b] : a;
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return `bad:${ip.slice(0, 45)}`;
  return groups
    .slice(0, 4)
    .map((g) => parseInt(g, 16).toString(16))
    .join(':');
}
/** No address may use more than this share of a day's ceiling. */
const PER_ADDRESS_DAY = 2000;
const daily = new Map<string, number>();
let dailyFor = '';
let ceilingLogged = '';
/** Events from the home page: at most 8 a request and 120 a minute per address, with a server-wide ceiling. */
export function ingestHome(body: any, ctx: { ip: string; ua: string; device: string; country: string }): number {
  const now = Date.now();
  const key = ipKey(ctx.ip);
  const list: any[] = Array.isArray(body?.events) ? body.events.slice(0, 8) : [];
  if (!list.length) return 0;
  // Server-wide first: past the ceiling nothing more is written this minute / day.
  if (now - globalMin.at >= 60_000) globalMin = { at: now, n: 0 };
  const today = new Date(now).toISOString().slice(0, 10);
  if (globalDay.day !== today) globalDay = { day: today, n: 0 };
  if (globalMin.n >= GLOBAL_PER_MIN || globalDay.n >= GLOBAL_PER_DAY) {
    if (ceilingLogged !== `${today}:${globalDay.n >= GLOBAL_PER_DAY ? 'day' : Math.floor(now / 60_000)}`) {
      ceilingLogged = `${today}:${globalDay.n >= GLOBAL_PER_DAY ? 'day' : Math.floor(now / 60_000)}`;
      console.warn('[analytics] home page ceiling reached; events dropped');
    }
    return 0;
  }
  // A full table drops only the windows that ended; if it is still full, new addresses wait.
  if (hits.size >= 50_000 && !hits.has(key)) {
    for (const [k, v] of hits) if (now - v.at >= 60_000) hits.delete(k);
    if (hits.size >= 50_000) return 0;
  }
  // Per address: every event sent counts against its minute and its day, accepted or not.
  if (dailyFor !== today) (daily.clear(), (dailyFor = today));
  const day = daily.get(key) || 0;
  if (day + list.length > PER_ADDRESS_DAY || (daily.size >= 200_000 && !daily.has(key))) return 0;
  daily.set(key, day + list.length);
  const h = hits.get(key);
  const cur = h && now - h.at < 60_000 ? h : { n: 0, at: now };
  if (cur.n + list.length > 120) return 0;
  hits.set(key, { n: cur.n + list.length, at: cur.at });
  const u = `web_${crypto.createHash('sha256').update(`${daySalt()}|${ctx.ip}|${ctx.ua}`).digest('hex').slice(0, 16)}`;
  const out: AEvent[] = [];
  for (const e of list) {
    const n = String(e?.n || '');
    if (!HOME_EVENTS.has(n)) continue;
    const p: Record<string, string> = {};
    for (const k of HOME_PROPS) if (typeof e?.p?.[k] === 'string' && e.p[k]) p[k] = clean(e.p[k], 60).replace(/[^\w.\-:/ א-ת]/g, '');
    if (p.ref) p.ref = p.ref.replace(/^https?:\/\//, '').split('/')[0]; // the host only
    if (n === 'home_section' && !HOME_SECTIONS.has(p.section || '')) continue;
    if (n === 'home_click' && !HOME_TARGET.test(p.target || '')) continue;
    if (n !== 'home_section') delete p.section;
    if (n !== 'home_click') delete p.target;
    out.push({ n, t: now, u, p, c: { device: clean(ctx.device, 12), lang: clean(p.lang || '', 8), country: clean(ctx.country, 4) } });
  }
  // The shared ceiling is charged only for what is really written, so junk cannot use it up for everyone.
  globalMin.n += out.length;
  globalDay.n += out.length;
  write(out);
  return out.length;
}

/** The studio's own events (an MCP tool call, a finished job). */
export function serverEvent(n: string, p: Record<string, unknown> = {}, u = 'server') {
  if (!NAME.test(n)) return;
  try {
    write([{ n, t: Date.now(), u: clean(u, 40), p: cleanProps(p), c: { device: 'server' } }]);
  } catch {
    // analytics never breaks the studio
  }
}

// ---------- A/B experiments ----------

export interface Experiment {
  id: string;
  /** What is tested, for the dashboard. */
  name: string;
  variants: { id: string; weight: number }[];
  /** The event that counts as success (e.g. export_done). */
  goal: string;
  active: boolean;
  createdAt: string;
}

export function experiments(): Experiment[] {
  try {
    return JSON.parse(fs.readFileSync(EXPERIMENTS, 'utf8'));
  } catch {
    return [];
  }
}

export function saveExperiment(b: any): Experiment[] {
  const id = clean(b?.id, 40).toLowerCase().replace(/[^a-z0-9_]/g, '_');
  if (!/^[a-z][a-z0-9_]{1,39}$/.test(id)) throw Object.assign(new Error('An experiment needs an id: letters, digits, _'), { status: 400 });
  const variants = (Array.isArray(b?.variants) ? b.variants : [])
    .map((v: any) => ({ id: clean(v?.id, 24).replace(/[^\w-]/g, ''), weight: Math.max(0, Math.min(100, Number(v?.weight) || 0)) }))
    .filter((v: any) => v.id && v.weight > 0)
    .slice(0, 6);
  if (variants.length < 2) throw Object.assign(new Error('An experiment needs at least two variants'), { status: 400 });
  const goal = clean(b?.goal, 40);
  if (!NAME.test(goal)) throw Object.assign(new Error('The goal must be an event name, e.g. export_done'), { status: 400 });
  const list = experiments().filter((x) => x.id !== id);
  const prev = experiments().find((x) => x.id === id);
  list.push({ id, name: clean(b?.name || id, 120), variants, goal, active: b?.active !== false, createdAt: prev?.createdAt || new Date().toISOString() });
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(EXPERIMENTS, JSON.stringify(list, null, 1));
  return list;
}

/** The variant of every active experiment for an anonymous id: stable (a hash), weighted. */
export function assignments(u: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const x of experiments().filter((e) => e.active)) {
    const h = parseInt(crypto.createHash('sha1').update(`${x.id}:${u}`).digest('hex').slice(0, 8), 16) / 0xffffffff;
    const total = x.variants.reduce((s, v) => s + v.weight, 0);
    let acc = 0;
    for (const v of x.variants) {
      acc += v.weight / total;
      if (h <= acc) {
        out[x.id] = v.id;
        break;
      }
    }
    out[x.id] ??= x.variants[x.variants.length - 1].id;
  }
  return out;
}

// ---------- reading, for the admin dashboard ----------

export function readEvents(fromMs: number, toMs = Date.now()): AEvent[] {
  let files: string[] = [];
  try {
    files = fs.readdirSync(DIR).filter((f) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f));
  } catch {
    return [];
  }
  const fromDay = new Date(fromMs).toISOString().slice(0, 10);
  const toDay = new Date(toMs).toISOString().slice(0, 10);
  const out: AEvent[] = [];
  for (const f of files.filter((x) => x.slice(0, 10) >= fromDay && x.slice(0, 10) <= toDay).sort()) {
    for (const line of fs.readFileSync(path.join(DIR, f), 'utf8').split('\n')) {
      if (!line) continue;
      try {
        const e = JSON.parse(line) as AEvent;
        if (e.t >= fromMs && e.t <= toMs) out.push(e);
      } catch {}
    }
  }
  return out;
}

/** Delete every event of one anonymous id (the person's right to be forgotten). */
export function forget(u: string) {
  if (!/^[\w-]{8,40}$/.test(u)) return { removed: 0 };
  let removed = 0;
  try {
    for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.jsonl'))) {
      const file = path.join(DIR, f);
      const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
      const keep = lines.filter((l) => {
        try {
          return JSON.parse(l).u !== u;
        } catch {
          return true;
        }
      });
      removed += lines.length - keep.length;
      if (keep.length !== lines.length) fs.writeFileSync(file, keep.length ? keep.join('\n') + '\n' : '');
    }
  } catch {}
  return { removed };
}
