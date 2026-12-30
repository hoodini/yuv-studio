// PRO: the usage meter. Every model call (and every narration and composed track) is written as one line to
// data/pro-usage.jsonl with the project and the run it belongs to, and priced from a small table. The dashboard
// (src/pro/Dashboard.tsx) and the MCP tool get_usage read the totals from here.
//
// How a call finds its project and run: jobs run inside an AsyncLocalStorage scope (store.ts jobScope, set below),
// so anything a job calls is attributed to it with no code in the feature itself. Work outside a job wraps itself:
//   withUsage({ projectId, kind: 'concept' }, () => draftConcept(projectId))
// and a module that spends something other than model tokens reports it:
//   recordUsage({ service: 'elevenlabs-music', units: 42, unit: 'seconds' })
// Calls with no scope are kept under projectId '' (unattributed).
import { AsyncLocalStorage } from 'node:async_hooks';
import type express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { projectDuration } from '../../shared/types';
import { mcpExtensions } from '../mcp';
import { costs } from '../shelf';
import { DATA, bus, jobScope, listProjects, loadProject } from '../store';

// ---------- prices ----------
/** USD per million tokens. cacheRead / cacheWrite default to 0.1x and 1.25x of the input price (Anthropic's usual rates). */
export interface ModelPrice {
  input: number;
  output: number;
  cacheRead?: number;
  cacheWrite?: number;
}
export interface Prices {
  /** null: the model is known but its price is not set, so its cost is shown as unknown. */
  models: Record<string, ModelPrice | null>;
  /** USD per unit (a character of narration, a second of music). */
  services: Record<string, number | null>;
}
/**
 * EDITABLE DEFAULTS, not a bill. List prices change; correct or add any of them in data/pro-prices.json:
 *   { "models": { "claude-opus-5-5": { "input": 0, "output": 0 } }, "services": { "cartesia": 0.00003 } }
 * (models: USD per million tokens; services: USD per character or per second). A model that is not here and not in
 * that file has no price: its cost is unknown, never guessed. The four models at the top are left without a price
 * on purpose: set them in the file.
 */
export const DEFAULT_PRICES: Prices = {
  models: {
    'claude-opus-5-5': null,
    'claude-sonnet-5-5': null,
    'claude-haiku-5-5': null,
    'claude-fable-5-2': null,
    'claude-fable-5-1': { input: 10, output: 50 },
    'claude-fable-5': { input: 10, output: 50 },
    'claude-opus-5': { input: 5, output: 25 },
    'claude-opus-4-8': { input: 5, output: 25 },
    'claude-opus-4-7': { input: 5, output: 25 },
    'claude-opus-4-6': { input: 5, output: 25 },
    'claude-opus-4-5': { input: 5, output: 25 },
    'claude-opus-4-1': { input: 15, output: 75 },
    'claude-sonnet-5': { input: 2, output: 10 },
    'claude-sonnet-4-6': { input: 3, output: 15 },
    'claude-sonnet-4-5': { input: 3, output: 15 },
    'claude-haiku-4-5': { input: 1, output: 5 },
    'gpt-5': { input: 1.25, output: 10 },
    'gpt-5-mini': { input: 0.25, output: 2 },
    'gpt-5-nano': { input: 0.05, output: 0.4 },
    'gpt-4.1': { input: 2, output: 8 },
    'gpt-4.1-mini': { input: 0.4, output: 1.6 },
    'gpt-4.1-nano': { input: 0.1, output: 0.4 },
    'gpt-4o': { input: 2.5, output: 10 },
    'gpt-4o-mini': { input: 0.15, output: 0.6 },
  },
  services: { cartesia: null, 'elevenlabs-music': null, 'elevenlabs-tts': null },
};
/** Models that run on this computer cost nothing. */
const FREE = new Set(['ollama', 'lmstudio']);

const PRICES_FILE = path.join(DATA, 'pro-prices.json');
let pricesAt = -1;
let prices: Prices = DEFAULT_PRICES;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
/** The defaults with the user's file over them. A broken or missing file leaves the defaults. */
export function mergePrices(file: any): Prices {
  const out: Prices = { models: { ...DEFAULT_PRICES.models }, services: { ...DEFAULT_PRICES.services } };
  for (const [id, p] of Object.entries<any>(file?.models || {})) {
    const input = num(p?.input);
    const output = num(p?.output);
    if (input == null || output == null) continue;
    const cr = num(p.cacheRead);
    const cw = num(p.cacheWrite);
    out.models[id.toLowerCase()] = { input, output, ...(cr != null ? { cacheRead: cr } : {}), ...(cw != null ? { cacheWrite: cw } : {}) };
  }
  for (const [id, v] of Object.entries<any>(file?.services || {})) if (num(v) != null) out.services[id] = v;
  return out;
}
/**
 * Published list prices, read from the vendors' pages on 2026-12-17, used unless data/pro-prices.json says otherwise:
 * - Anthropic (platform.claude.com/docs/en/about-claude/pricing), per million tokens, 5-minute cache write.
 *   Haiku 5.5 costs five times this for prompts over 100,000 tokens; the lower tier is used.
 * - Cartesia: 1 character = 1 credit, at the Pro plan's overage rate of $65 per million (cartesia.ai/pricing);
 *   credits inside a plan cost less, so this is an upper estimate.
 * - Eleven Music: $0.15 a minute (elevenlabs.io/pricing/api).
 * STUDIO_PRICES=none turns them off (the tests check the "no price" paths with it).
 */
export const LIST_PRICES = {
  models: {
    'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
    'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
    'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
    'claude-fable-5-2': { input: 8, output: 40, cacheRead: 0.2, cacheWrite: 10 },
  },
  services: { cartesia: 0.000065, 'elevenlabs-music': 0.0025 },
};
export function loadPrices(): Prices {
  let at = 0;
  try {
    at = fs.statSync(PRICES_FILE).mtimeMs;
  } catch {}
  if (at === pricesAt) return prices;
  pricesAt = at;
  try {
    prices = at ? mergePrices(JSON.parse(fs.readFileSync(PRICES_FILE, 'utf8'))) : DEFAULT_PRICES;
  } catch {
    prices = DEFAULT_PRICES;
  }
  // The list prices fill what neither the defaults nor the file priced.
  if (process.env.STUDIO_PRICES !== 'none') {
    const models = { ...prices.models };
    const services = { ...prices.services };
    for (const [k, v] of Object.entries(LIST_PRICES.models)) if (models[k] == null) models[k] = v;
    for (const [k, v] of Object.entries(LIST_PRICES.services)) if (services[k] == null) services[k] = v;
    prices = { models, services };
  }
  return prices;
}

/**
 * The price of a model id. Exact names only: a router's prefix ("anthropic/claude-opus-5"), a Bedrock prefix and
 * a date at the end ("-20251001", "-latest") are taken off, and nothing else is assumed, so "gpt-4o-audio" does
 * not get the price of "gpt-4o". undefined: not in the table at all; null: in the table without a price.
 */
export function priceFor(model: string, p: Prices = loadPrices()): ModelPrice | null | undefined {
  let id = String(model || '').trim().toLowerCase();
  if (id in p.models) return p.models[id];
  id = id.slice(id.lastIndexOf('/') + 1).replace(/^anthropic\./, '');
  if (id.startsWith('claude-')) id = id.replace(/\./g, '-');
  if (id in p.models) return p.models[id];
  id = id.replace(/(-\d{8}|-\d{4}-\d{2}-\d{2}|-latest|@\d{8})$/, '');
  return id in p.models ? p.models[id] : undefined;
}

// ---------- the log ----------
export interface UsageLine {
  ts: string;
  projectId: string;
  /** The run: a job id, a chat turn, or '' for a loose call. */
  jobId: string;
  /** What ran: reel, shorts, agent, captions, smart, voice, music... */
  kind: string;
  /** Who was paid: anthropic, openai, ollama..., cartesia, elevenlabs-music. */
  service: string;
  model: string;
  input: number;
  output: number;
  cacheRead?: number;
  cacheWrite?: number;
  /** Not tokens: characters of narration, seconds of music. */
  units?: number;
  unit?: 'chars' | 'seconds';
  /** USD; null when the price is not known. */
  cost: number | null;
  /** The provider sent no token counts: they were estimated from the text. */
  estimated?: boolean;
}

/** What a line costs with these prices; null when there is no price for it. */
export function costOf(u: Pick<UsageLine, 'service' | 'model' | 'input' | 'output' | 'cacheRead' | 'cacheWrite' | 'units'>, p: Prices = loadPrices()): number | null {
  if (FREE.has(u.service)) return 0;
  if (u.units != null) {
    const per = p.services[u.service];
    return per == null ? null : u.units * per;
  }
  const m = priceFor(u.model, p);
  if (!m) return null;
  return ((u.input || 0) * m.input + (u.output || 0) * m.output + (u.cacheRead || 0) * (m.cacheRead ?? m.input * 0.1) + (u.cacheWrite || 0) * (m.cacheWrite ?? m.input * 1.25)) / 1e6;
}

export interface UsageScope {
  projectId?: string;
  kind?: string;
  jobId?: string;
}
const scope = new AsyncLocalStorage<UsageScope>();
/** Run `fn` so every model call inside it belongs to this project / kind / run. Nested scopes keep what they do not set. */
export function withUsage<T>(ctx: UsageScope, fn: () => T): T {
  return scope.run({ ...scope.getStore(), ...ctx }, fn);
}
// Every job is a scope of its own: nothing to add in the features that start jobs.
jobScope.run = (job, fn) => withUsage({ projectId: job.projectId, kind: job.kind, jobId: job.id }, fn);

const FILE = path.join(DATA, 'pro-usage.jsonl');
const int = (v: unknown) => Math.max(0, Math.round(Number(v) || 0));

export interface UsageReport extends UsageScope {
  /** A model call: provider + model + tokens. */
  provider?: string;
  model?: string;
  input?: number;
  output?: number;
  cacheRead?: number;
  cacheWrite?: number;
  estimated?: boolean;
  /** Anything else: service + units (+ cost in USD when the module knows it). */
  service?: string;
  units?: number;
  unit?: 'chars' | 'seconds';
  cost?: number | null;
}
/** Write one line. What the report itself says wins over the scope it runs in. Never throws: metering must not break a job. */
export function recordUsage(u: UsageReport): UsageLine | null {
  try {
    const ctx = scope.getStore() || {};
    const service = String(u.service || u.provider || 'unknown');
    const metered = u.units != null;
    const line: UsageLine = {
      ts: new Date().toISOString(),
      projectId: String(u.projectId ?? ctx.projectId ?? ''),
      jobId: String(u.jobId ?? ctx.jobId ?? ''),
      kind: String(u.kind ?? ctx.kind ?? (metered ? (service === 'cartesia' || service === 'elevenlabs-tts' ? 'voice' : service === 'elevenlabs-music' ? 'music' : service) : 'text')),
      service,
      model: String(u.model || ''),
      input: int(u.input),
      output: int(u.output),
      ...(int(u.cacheRead) ? { cacheRead: int(u.cacheRead) } : {}),
      ...(int(u.cacheWrite) ? { cacheWrite: int(u.cacheWrite) } : {}),
      ...(metered ? { units: Math.max(0, Number(u.units) || 0), unit: u.unit || 'chars' } : {}),
      cost: null,
      ...(u.estimated ? { estimated: true } : {}),
    };
    line.cost = typeof u.cost === 'number' && Number.isFinite(u.cost) ? u.cost : costOf(line);
    fs.appendFileSync(FILE, JSON.stringify(line) + '\n');
    return line;
  } catch (e) {
    console.error('[usage]', e);
    return null;
  }
}
// server/agent.ts (every model call) and server/voice.ts (narration) report on the bus; this is the one listener.
bus.on('usage', (u: UsageReport) => void recordUsage(u));

export function parseUsage(text: string): UsageLine[] {
  const out: UsageLine[] = [];
  for (const row of text.split('\n')) {
    if (!row.trim()) continue;
    try {
      const l = JSON.parse(row);
      if (l && typeof l.ts === 'string') out.push(l);
    } catch {}
  }
  return out;
}
let cached: { key: string; lines: UsageLine[] } = { key: '', lines: [] };
export function readUsage(): UsageLine[] {
  let key = '';
  try {
    const st = fs.statSync(FILE);
    key = `${st.size}:${st.mtimeMs}`;
  } catch {
    return [];
  }
  if (key !== cached.key) cached = { key, lines: parseUsage(fs.readFileSync(FILE, 'utf8')) };
  return cached.lines;
}

// ---------- totals ----------
export interface Sum {
  /** Model calls and metered items. */
  calls: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  /** Characters of narration and seconds of music. */
  chars: number;
  seconds: number;
  /** USD of everything that has a price; null when nothing in it has one. */
  cost: number | null;
  /** How many items have no price (so `cost` is a lower bound when both are set). */
  unknown: number;
  /** How many items have estimated token counts. */
  estimated: number;
}
const zero = (): Sum => ({ calls: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, chars: 0, seconds: 0, cost: null, unknown: 0, estimated: 0 });
function add(s: Sum, l: UsageLine, cost: number | null) {
  s.calls++;
  s.input += l.input || 0;
  s.output += l.output || 0;
  s.cacheRead += l.cacheRead || 0;
  s.cacheWrite += l.cacheWrite || 0;
  if (l.unit === 'chars') s.chars += l.units || 0;
  if (l.unit === 'seconds') s.seconds += l.units || 0;
  if (cost == null) s.unknown++;
  else s.cost = (s.cost || 0) + cost;
  if (l.estimated) s.estimated++;
}
export interface ProjectUsage extends Sum {
  projectId: string;
  name: string;
  runs: number;
  lastTs: string;
}
export interface RunUsage extends Sum {
  id: string;
  projectId: string;
  name: string;
  kind: string;
  /** First and last call of the run. */
  ts: string;
  lastTs: string;
  models: string[];
}
export interface DayUsage extends Sum {
  day: string;
}
export interface UsageSummary {
  from: string | null;
  to: string | null;
  totals: Sum & { runs: number };
  projects: ProjectUsage[];
  runs: RunUsage[];
  days: DayUsage[];
  /** Models and services used in the range that have no price. */
  unpriced: string[];
}
/** The local calendar day of a time, as YYYY-MM-DD. */
export const dayOf = (ts: string | number | Date) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/**
 * Totals, per project, per run and per day over the lines in [from, to]. A line logged without a price is priced
 * again with today's table, so setting a price in data/pro-prices.json fills in the past as well. Calls outside
 * any run are grouped by project, kind and day.
 */
export function summarize(lines: UsageLine[], o: { from?: number; to?: number; projectId?: string; names?: Record<string, string>; prices?: Prices; maxRuns?: number } = {}): UsageSummary {
  const p = o.prices || loadPrices();
  const totals = { ...zero(), runs: 0 };
  const projects = new Map<string, ProjectUsage>();
  const runs = new Map<string, RunUsage>();
  const days = new Map<string, DayUsage>();
  const unpriced = new Set<string>();
  const name = (id: string) => o.names?.[id] ?? '';
  for (const l of lines) {
    const t = Date.parse(l.ts);
    if (!Number.isFinite(t) || (o.from != null && t < o.from) || (o.to != null && t > o.to)) continue;
    if (o.projectId != null && l.projectId !== o.projectId) continue;
    const cost = l.cost ?? costOf(l, p);
    if (cost == null) unpriced.add(l.units != null ? l.service : l.model || l.service);
    add(totals, l, cost);
    const day = dayOf(t);
    let d = days.get(day);
    if (!d) days.set(day, (d = { day, ...zero() }));
    add(d, l, cost);
    let pr = projects.get(l.projectId);
    if (!pr) projects.set(l.projectId, (pr = { projectId: l.projectId, name: name(l.projectId), runs: 0, lastTs: l.ts, ...zero() }));
    add(pr, l, cost);
    if (l.ts > pr.lastTs) pr.lastTs = l.ts;
    const rid = l.jobId || `${l.projectId}|${l.kind}|${day}`;
    let r = runs.get(rid);
    if (!r) runs.set(rid, (r = { id: rid, projectId: l.projectId, name: name(l.projectId), kind: l.kind, ts: l.ts, lastTs: l.ts, models: [], ...zero() }));
    add(r, l, cost);
    if (l.ts < r.ts) r.ts = l.ts;
    if (l.ts > r.lastTs) r.lastTs = l.ts;
    const m = l.model || l.service;
    if (m && !r.models.includes(m)) r.models.push(m);
  }
  for (const r of runs.values()) {
    totals.runs++;
    const pr = projects.get(r.projectId);
    if (pr) pr.runs++;
  }
  return {
    from: o.from != null ? new Date(o.from).toISOString() : null,
    to: o.to != null ? new Date(o.to).toISOString() : null,
    totals,
    projects: [...projects.values()].sort((a, b) => (b.cost || 0) - (a.cost || 0) || b.input + b.output - (a.input + a.output)),
    runs: [...runs.values()].sort((a, b) => (a.lastTs < b.lastTs ? 1 : -1)).slice(0, o.maxRuns ?? 200),
    days: [...days.values()].sort((a, b) => (a.day < b.day ? -1 : 1)),
    unpriced: [...unpriced].sort(),
  };
}

// ---------- routes and the MCP tool ----------
type Wrap = (fn: (req: express.Request, res: express.Response) => any) => express.RequestHandler;
/** from / to as a time in ms: an ISO date, a number of ms, or (from only) `days` back from now. */
function range(q: any): { from?: number; to?: number } {
  const at = (v: unknown, end = false) => {
    if (v == null || v === '') return undefined;
    const s = String(v);
    const t = /^\d+$/.test(s) ? Number(s) : Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T${end ? '23:59:59.999' : '00:00:00'}` : s);
    return Number.isFinite(t) ? t : undefined;
  };
  const days = Math.min(3650, Math.max(0, Number(q.days) || 0));
  // "7 days" is today and the six days before it, from midnight.
  const from = at(q.from) ?? (days ? new Date(new Date().setHours(0, 0, 0, 0)).getTime() - (days - 1) * 86_400_000 : undefined);
  return { from, to: at(q.to, true) };
}
const projectNames = () => Object.fromEntries((listProjects() as any[]).map((p) => [p.id, p.name]));

export function mountUsage(app: express.Express, h: { wrap: Wrap; pid: (req: express.Request) => string; base: string }) {
  /** Totals, per project, per run, per day. ?from=&to= (ISO dates or ms) or ?days=7. */
  app.get('/api/pro/usage', h.wrap((req) => summarize(readUsage(), { ...range(req.query), names: projectNames() })));
  /** One project: its totals, runs and days (all time unless a range is given). */
  app.get(
    '/api/pro/usage/project/:id',
    h.wrap((req) => {
      const id = String(req.params.id);
      const s = summarize(readUsage(), { ...range(req.query), projectId: id, names: projectNames() });
      return { projectId: id, from: s.from, to: s.to, totals: s.totals, runs: s.runs, days: s.days, unpriced: s.unpriced };
    }),
  );
  costs.of = () => new Map(summarize(readUsage(), { maxRuns: 0 }).projects.map((p) => [p.projectId, p.cost]));
  /** Every project for the dashboard's grid: its shape, length, media, a picture, and what it has cost so far. */
  app.get(
    '/api/pro/dashboard',
    h.wrap(() => {
      const spent = new Map(summarize(readUsage(), { maxRuns: 0 }).projects.map((p) => [p.projectId, p]));
      return {
        projects: (listProjects() as any[]).map((row) => {
          const p = loadProject(row.id);
          // Never a sticker, a logo tile or other studio-made overlay: the creator's own picture.
          const shown = (a: any) => a && (a.kind === 'video' || a.kind === 'image') && !a.alpha && !/^(VO|SFX|FX|Music|Credit|Logo) · /.test(a.name || '');
          // The picture: the first clip on the timeline that has one, or else the first video or photo in the media.
          const onTimeline = p.tracks.flatMap((t: any) => t.clips || []).map((c: any) => p.assets.find((a) => a.id === c.assetId)).find(shown);
          const pic = onTimeline || p.assets.find(shown);
          const u = spent.get(p.id);
          return {
            ...row,
            createdAt: (p as any).createdAt || row.updatedAt,
            // The customer it belongs to: the brand kit its look follows.
            brandId: p.brand?.id || null,
            duration: projectDuration(p),
            assets: p.assets.length,
            thumb: pic ? `/api/projects/${p.id}/assets/${pic.id}/thumb/0` : null,
            usage: u ? { cost: u.cost, unknown: u.unknown, estimated: u.estimated, runs: u.runs, input: u.input, output: u.output, lastTs: u.lastTs } : null,
          };
        }),
      };
    }),
  );
  /** The price table in use (defaults + data/pro-prices.json), so the dashboard can say which prices are missing. */
  app.get('/api/pro/usage/prices', h.wrap(() => loadPrices()));

  mcpExtensions.push(({ tool, api, z }) => {
    tool(
      'get_usage',
      "What the studio's AI has used and cost: token totals and USD for the last N days (default 30), and the same per project with its number of runs. With projectId: that project's totals and its runs (what ran, model, tokens, cost, when). cost null = no price set for that model (see unpriced; prices are set in data/pro-prices.json); estimated = token counts estimated because the provider sent none.",
      { days: z.number().optional().describe('How many days back, today included. Default 30; 0 = all time'), projectId: z.string().optional() },
      async ({ days, projectId }) => {
        const q = days === 0 ? '' : `?days=${Math.max(1, Math.round(days || 30))}`;
        if (projectId) return api('GET', `/api/pro/usage/project/${encodeURIComponent(projectId)}${q}`);
        const s = await api('GET', `/api/pro/usage${q}`);
        return { from: s.from, to: s.to, totals: s.totals, projects: s.projects, unpriced: s.unpriced };
      },
    );
  });
}
