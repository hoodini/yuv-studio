// Keys from the owner's own vault (Infisical), so nobody copies a key by hand.
//
// What is kept: only where each chosen key lives (data/vault.json: project, environment, folder, name). The value is
// read into this process's memory when the studio starts and when a service refuses it, and is never written to disk,
// logged, or sent to the browser. The vault is opened with a machine identity given to the process in its environment
// (INFISICAL_UNIVERSAL_AUTH_CLIENT_ID and _SECRET), which the vault's owner can limit and revoke. Searching and
// connecting are the owner's alone (server/who.ts closes every route that is not named there to customers).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { KEY_PAGES } from '../shared/keys';
import { DATA } from './store';

const FILE = path.join(DATA, 'vault.json');
interface Place {
  projectId: string;
  project: string;
  env: string;
  path: string;
  name: string;
}
export type Test = 'works' | 'rejected' | 'no-credit' | 'unknown';
export interface Found {
  id: string;
  provider: string;
  label: string;
  /** The key's name in the vault. Never its value. */
  name: string;
  where: string;
  test: Test;
}

const err = (message: string, status = 400) => Object.assign(new Error(message), { status });
const base = () => {
  const u = (process.env.INFISICAL_API_URL || process.env.INFISICAL_DOMAIN || 'https://us.infisical.com').trim().replace(/\/+$/, '').replace(/\/api$/, '');
  // The identity's secret goes to this address: never in the clear, except to this computer.
  if (!/^https:\/\//i.test(u) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(u)) throw err('The vault address must start with https://');
  return u;
};
const identity = () => ({ id: process.env.INFISICAL_UNIVERSAL_AUTH_CLIENT_ID || '', secret: process.env.INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET || '' });
export const vaultReady = () => !!(identity().id && identity().secret);

let session: { token: string; until: number } | null = null;
async function api(pathname: string, query: Record<string, string> = {}, retry = true): Promise<any> {
  if (!session || session.until < Date.now()) {
    const { id, secret } = identity();
    if (!id || !secret) throw err('The vault is not connected: INFISICAL_UNIVERSAL_AUTH_CLIENT_ID and INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET are not set for the studio');
    const r = await send('/api/v1/auth/universal-auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ clientId: id, clientSecret: secret }) });
    if (!r.ok) throw err(`Infisical did not accept the studio's identity (${r.status})`, 502);
    const d: any = await r.json();
    session = { token: d.accessToken, until: Date.now() + Math.max(30, Math.min(3000, (d.expiresIn || 600) - 60)) * 1000 };
  }
  const q = new URLSearchParams(query).toString();
  const r = await send(`${pathname}${q ? `?${q}` : ''}`, { headers: { authorization: `Bearer ${session.token}` } });
  if (r.status === 401 && retry) {
    session = null;
    return api(pathname, query, false);
  }
  // The body of a failure is not repeated: it could hold something from the vault.
  if (!r.ok) throw err(`Infisical answered ${r.status}`, 502);
  return r.json();
}
const send = (p: string, init: RequestInit) =>
  fetch(base() + p, { ...init, redirect: 'error', signal: AbortSignal.timeout(12000) }).catch((e) => {
    throw err(`Could not reach Infisical: ${e?.cause?.code || e?.name || 'no answer'}`, 502);
  });

/** Names people give their keys. Things that are not a plain API key (admin keys, OAuth, client ids) are left out. */
const NAMES: [string, RegExp][] = [
  ['anthropic', /ANTHROPIC|CLAUDE/],
  ['openrouter', /OPEN_?ROUTER/],
  ['openai', /OPEN_?AI/],
  ['groq', /GROQ/],
  ['xai', /(^|_)X_?AI(_|$)|GROK/],
  ['together', /TOGETHER/],
  ['elevenlabs', /ELEVEN_?LABS/],
  ['cartesia', /CARTESIA/],
];
export function providerOf(name: string): string | null {
  const n = name.toUpperCase().replace(/[-.\s]/g, '_');
  if (!/KEY|TOKEN/.test(n) || /ADMIN|OAUTH|WEBHOOK|SIGNING|PUBLIC|CLIENT|REFRESH|ORG|PROJECT|URL|_ID$/.test(n)) return null;
  return NAMES.find(([, re]) => re.test(n))?.[0] || null;
}
const EXACT = new Set(['ANTHROPIC_API_KEY', 'CLAUDE_API_KEY', 'OPENAI_API_KEY', 'XAI_API_KEY', 'GROQ_API_KEY', 'OPENROUTER_API_KEY', 'TOGETHER_API_KEY', 'ELEVENLABS_API_KEY', 'CARTESIA_API_KEY']);

const PROBE: Record<string, (key: string) => [string, Record<string, string>]> = {
  anthropic: (k) => ['https://api.anthropic.com/v1/models?limit=1', { 'x-api-key': k, 'anthropic-version': '2023-06-01' }],
  openai: (k) => ['https://api.openai.com/v1/models', { authorization: `Bearer ${k}` }],
  xai: (k) => ['https://api.x.ai/v1/models', { authorization: `Bearer ${k}` }],
  groq: (k) => ['https://api.groq.com/openai/v1/models', { authorization: `Bearer ${k}` }],
  openrouter: (k) => ['https://openrouter.ai/api/v1/key', { authorization: `Bearer ${k}` }],
  together: (k) => ['https://api.together.xyz/v1/models', { authorization: `Bearer ${k}` }],
  cartesia: (k) => ['https://api.cartesia.ai/voices?limit=1', { authorization: `Bearer ${k}`, 'cartesia-version': '2026-08-14' }],
  elevenlabs: (k) => ['https://api.elevenlabs.io/v1/user', { 'xi-api-key': k }],
};
/** Ask the key's own service, and only it, whether it accepts the key. Costs nothing. */
export async function testKey(provider: string, key: string): Promise<Test> {
  const p = PROBE[provider]?.(key);
  if (!p || !key || /[^\x21-\x7e]/.test(key)) return key && p ? 'rejected' : 'unknown';
  try {
    const r = await fetch(p[0], { headers: p[1], redirect: 'error', signal: AbortSignal.timeout(9000) });
    if (r.ok) return 'works';
    return r.status === 401 || (r.status === 403 && provider !== 'elevenlabs') || (r.status === 400 && provider === 'xai') ? 'rejected' : r.status === 402 ? 'no-credit' : 'unknown';
  } catch {
    return 'unknown';
  }
}

const read = async (w: Place) => String((await api(`/api/v4/secrets/${encodeURIComponent(w.name)}`, { projectId: w.projectId, environment: w.env, secretPath: w.path }))?.secret?.secretValue || '').trim();

/** What the last search found, for ten minutes: the browser gets an id and names, and sends the id back. */
const found = new Map<string, { place: Place; provider: string; until: number }>();

/** Look for keys of these services in every project the identity can open, and ask each service if its key works. */
export async function findKeys(providers: string[]): Promise<Found[]> {
  const { projects = [] } = await api('/api/v1/projects');
  const spots = projects
    .filter((p: any) => !p.type || p.type === 'secret-manager')
    .flatMap((p: any) => (p.environments || []).map((e: any) => ({ projectId: String(p.id || p._id), project: String(p.name), env: String(e.slug) })))
    .slice(0, 40);
  let refused = 0;
  const lists = await Promise.all(
    spots.map((s: any) =>
      api('/api/v4/secrets', { projectId: s.projectId, environment: s.env, secretPath: '/', recursive: 'true', viewSecretValue: 'false', includeImports: 'false' }).then(
        // Only the names are taken out of the answer.
        (d) => (d.secrets || []).map((x: any): Place => ({ ...s, path: String(x.secretPath || '/'), name: String(x.secretKey) })),
        () => (refused++, []),
      ),
    ),
  );
  if (spots.length && refused === spots.length) throw err('Infisical opened, but the studio has no permission to list the keys in it', 502);
  const hits = lists
    .flat()
    .map((place: Place) => ({ place, provider: providerOf(place.name) }))
    .filter((h: any): h is { place: Place; provider: string } => !!h.provider && providers.includes(h.provider))
    .sort((a: any, b: any) => providers.indexOf(a.provider) - providers.indexOf(b.provider) || +EXACT.has(b.place.name) - +EXACT.has(a.place.name))
    .slice(0, 16);
  for (const [k, v] of found) if (v.until < Date.now()) found.delete(k);
  const seen = new Map<string, Promise<Test>>();
  const out = await Promise.all(
    hits.map(async (h: { place: Place; provider: string }): Promise<Found | null> => {
      const value = await read(h.place).catch(() => '');
      // The same key kept in two places is asked about, and shown, once.
      const mark = `${h.provider} ${crypto.createHash('sha256').update(value).digest('hex')}`;
      if (value && seen.has(mark)) return null;
      if (value) seen.set(mark, testKey(h.provider, value));
      const id = `k_${crypto.randomBytes(9).toString('base64url')}`;
      found.set(id, { place: h.place, provider: h.provider, until: Date.now() + 600_000 });
      return { id, provider: h.provider, label: KEY_PAGES.find((k) => k.id === h.provider)?.label || h.provider, name: h.place.name, where: `${h.place.project} · ${h.place.env}${h.place.path === '/' ? '' : ` · ${h.place.path}`}`, test: value ? await seen.get(mark)! : 'unknown' };
    }),
  );
  const order: Test[] = ['works', 'unknown', 'no-credit', 'rejected'];
  return out.filter((f): f is Found => !!f).sort((a, b) => +(a.test !== 'works') - +(b.test !== 'works') || providers.indexOf(a.provider) - providers.indexOf(b.provider) || order.indexOf(a.test) - order.indexOf(b.test));
}

// ---------------------------------------------------------------- the chosen keys

const values = new Map<string, string>();
const places = (): Record<string, Place> => {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {
    return {};
  }
};
const save = (p: Record<string, Place>) => fs.writeFileSync(FILE, JSON.stringify(p, null, 2), { mode: 0o600 });

/** The key chosen from the vault for this service, if any (in memory only). */
export const vaultKey = (provider: string): string => values.get(provider) || '';
/** Which key it is, for the settings screen. */
export const vaultName = (provider: string): string => (values.has(provider) ? places()[provider]?.name || '' : '');

/** Use this key from now on. The owner pressed "connect" on it. */
export async function chooseKey(id: string, use = ''): Promise<{ provider: string }> {
  const f = found.get(id);
  if (!f || f.until < Date.now()) throw err('That search is old. Look for keys again');
  const value = await read(f.place);
  const label = KEY_PAGES.find((k) => k.id === f.provider)?.label || f.provider;
  if (!value) throw err('The key could not be read from the vault', 502);
  if ((await testKey(f.provider, value)) === 'rejected') throw err(`${label} rejected the API key named ${f.place.name}`, 401);
  save({ ...places(), [use + f.provider]: f.place });
  values.set(use + f.provider, value);
  return { provider: f.provider };
}
/** A key was typed by hand for this service: the vault's one is no longer used. */
export function forgetKey(provider: string) {
  if (!values.delete(provider) && !places()[provider]) return;
  const { [provider]: _, ...rest } = places();
  save(rest);
}

let last = 0;
/** Read the chosen keys again: when the studio starts, and when a service refused one (it may have been replaced). */
export async function refreshKeys(force = false): Promise<void> {
  const all = Object.entries(places());
  if (!all.length || !vaultReady() || (!force && Date.now() - last < 60_000)) return;
  last = Date.now();
  await Promise.all(
    all.map(async ([provider, place]) => {
      const v = await read(place).catch(() => '');
      if (v) values.set(provider, v);
    }),
  );
}
