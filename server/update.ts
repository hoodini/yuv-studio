// Updates of the studio itself, and save points to go back to (like saving a game). For an installation on someone's
// own computer. Three promises: nothing is installed before a save point was made; projects and media are never part of
// what an update replaces; and a version that does not start is taken back by itself (scripts/updater.mjs).
//
// This file does everything that can be done while the studio works: looking for a version, what changed in it, the
// download, the save. Then it writes data/update/plan.json and exits with 75, and scripts/studio.mjs installs it.
import type express from 'express';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { VERSION, newer, type Release } from '../shared/guide';
import { walk } from '../scripts/updater.mjs';
import { DATA, ROOT, bus, jobs } from './store';

const exec = promisify(execFile);
const PUBLIC = 'https://github.com/hoodini/yuv-studio';
const DIR = path.join(DATA, 'update');
const SAVES = path.join(DATA, 'saves');
const HOUR = 3600_000;
/** The tests do not wait 20 minutes. */
const FAST = Number(process.env.STUDIO_UPDATE_FAST) || 0;
const IDLE = FAST || 20 * 60_000;
/** What a save holds, and what going back can return: small, and enough to have every video as it was. Not media, and not
 *  settings: they hold keys, and a key someone removed must not live on in a save. */
const CONTENT = ['projects', 'brands', 'templates', 'fonts'];
const KEEP_SAVES = { auto: 14, update: 10, manual: 200 } as const;
type Kind = keyof typeof KEEP_SAVES;

export interface Save {
  id: string;
  at: string;
  kind: Kind;
  label: string;
  version: string;
  projects: number;
  /** The exact code: a commit, or true when the save holds a copy of the code itself. */
  commit?: string;
  code?: boolean;
}
export interface UpdateSettings {
  /** Ask GitHub once a day whether there is a new version. Only the question is sent. */
  check: boolean;
  /** Install it alone, when nobody is working. */
  autoUpdate: boolean;
  /** A save point once a day, when something changed. */
  autoSave: boolean;
}
interface State {
  checkedAt?: string;
  latest?: string;
  /** The commit of the new version (git). */
  commit?: string;
  notes?: Release[];
  /** Why it cannot be installed here: 'edited' (files), 'diverged'. */
  blocked?: string;
  files?: string[];
  error?: string;
}

const readJson = <T,>(f: string, fallback: T): T => {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return fallback;
  }
};
const writeJson = (f: string, v: unknown) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f + '.tmp', JSON.stringify(v));
  fs.renameSync(f + '.tmp', f);
};
const fail = (message: string, status = 400): never => {
  throw Object.assign(new Error(message), { status });
};
const settings = (): UpdateSettings => ({ check: true, autoUpdate: false, autoSave: true, ...readJson<Partial<UpdateSettings>>(path.join(DIR, 'settings.json'), {}) });
const state = () => readJson<State>(path.join(DIR, 'state.json'), {});

const git = async (...a: string[]) => (await exec('git', a, { cwd: ROOT, windowsHide: true, timeout: 120_000, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' } })).stdout.trim();
let mode: Promise<'git' | 'zip'> | undefined;
/** Installed with git clone, or from a downloaded ZIP. A ZIP inside someone's own repository is still a ZIP. */
const installedBy = () => (mode ??= fs.existsSync(path.join(ROOT, '.git')) ? git('rev-parse', 'HEAD').then(() => 'git' as const, () => 'zip' as const) : Promise.resolve('zip' as const));

/** Where new versions come from: this copy's own origin when it is the studio's repository, else the public one (a fork). */
async function source() {
  if (process.env.STUDIO_UPDATE_FROM) return process.env.STUDIO_UPDATE_FROM;
  const url = await git('remote', 'get-url', 'origin').catch(() => '');
  return /[/:]hoodini\/yuv-studio(-cloud)?(\.git)?\/?$/i.test(url) ? 'origin' : `${PUBLIC}.git`;
}
const web = async (url: string) => {
  const r = await fetch(url, { headers: { 'user-agent': 'yuv-studio' }, signal: AbortSignal.timeout(120_000) });
  if (!r.ok) fail(`GitHub answered ${r.status}`, 502);
  return r;
};
// Another address for the tests of a ZIP installation: <base>/latest.json, <base>/releases.json, <base>/code.tar.gz
const ZIP = process.env.STUDIO_UPDATE_ZIP;
const zipUrl = {
  latest: ZIP ? `${ZIP}/latest.json` : 'https://api.github.com/repos/hoodini/yuv-studio/releases/latest',
  notes: (v: string) => (ZIP ? `${ZIP}/releases.json` : `https://raw.githubusercontent.com/hoodini/yuv-studio/v${v}/docs/releases.json`),
  code: (v: string) => (ZIP ? `${ZIP}/code.tar.gz` : `https://codeload.github.com/hoodini/yuv-studio/tar.gz/refs/tags/v${v}`),
};
const VERSION_TAG = /^v(\d+\.\d+\.\d+)$/;
const news = (list: unknown): Release[] => (Array.isArray(list) ? (list as Release[]).filter((r) => typeof r?.version === 'string' && r.title && newer(r.version, VERSION)) : []);

async function look(): Promise<State> {
  const s: State = { checkedAt: new Date().toISOString() };
  if ((await installedBy()) === 'zip') {
    const tag = String(((await (await web(zipUrl.latest)).json()) as any).tag_name || '');
    const v = VERSION_TAG.exec(tag)?.[1];
    if (!v || !newer(v, VERSION)) return s;
    return { ...s, latest: v, notes: news(await web(zipUrl.notes(v)).then((r) => r.json()).catch(() => [])) };
  }
  const from = await source();
  const v = (await git('ls-remote', '--tags', '--refs', from))
    .split('\n')
    .map((l) => VERSION_TAG.exec(l.split('refs/tags/')[1] || '')?.[1])
    .filter((x): x is string => !!x)
    .reduce((a, b) => (newer(b, a) ? b : a), '0.0.0');
  if (!newer(v, VERSION)) return s;
  // Into a place of our own: the person's branches and tags stay as they are.
  await git('fetch', '--quiet', '--no-tags', from, `+refs/tags/v${v}:refs/studio/next`);
  const commit = await git('rev-parse', 'refs/studio/next^{commit}');
  Object.assign(s, { latest: v, commit, notes: news(JSON.parse(await git('show', `${commit}:docs/releases.json`).catch(() => '[]'))) });
  return Object.assign(s, await obstacle(commit));
}
/** Someone who changed the code keeps their changes: the update waits and says what is in the way. */
async function obstacle(commit: string): Promise<Partial<State>> {
  if (!(await git('merge-base', '--is-ancestor', 'HEAD', commit).then(() => true, () => false))) return { blocked: 'diverged' };
  const names = (t: string) => t.split('\n').filter((f) => f && f !== 'package-lock.json');
  const edited = new Set(names(await git('diff', '--name-only', 'HEAD')));
  const files = names(await git('diff', '--name-only', 'HEAD', commit)).filter((f) => edited.has(f));
  return files.length ? { blocked: 'edited', files: files.slice(0, 20) } : {};
}

let looking: Promise<State> | undefined;
export const checkForUpdate = () =>
  (looking ??= look()
    .catch((e): State => {
      console.error('[update]', e?.message || e);
      return { ...state(), checkedAt: new Date().toISOString(), error: 'Could not reach GitHub to look for a new version. Check the internet connection and try again.' };
    })
    .then((s) => (writeJson(path.join(DIR, 'state.json'), s), s))
    .finally(() => (looking = undefined)));

// ---------- save points ----------

const saveDir = (id: string) => (/^b_\d+$/.test(id) ? path.join(SAVES, id) : fail('Unknown save point', 404));
export const listSaves = (): Save[] =>
  (fs.existsSync(SAVES) ? fs.readdirSync(SAVES) : [])
    .filter((id) => /^b_\d+$/.test(id))
    .map((id) => readJson<Save | null>(path.join(SAVES, id, 'save.json'), null))
    .filter((s): s is Save => !!s)
    .sort((a, b) => (a.at < b.at ? 1 : -1));

/** Copy a file into the save, or point at the copy in the save before when it did not change: a save costs only what is new. */
function keep(from: string, to: string, before?: string) {
  const st = fs.statSync(from);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  if (before) {
    try {
      const old = fs.statSync(before);
      if (old.size === st.size && Math.abs(old.mtimeMs - st.mtimeMs) < 2) return fs.linkSync(before, to);
    } catch {
      // not in the save before, or a disk that cannot link: a plain copy
    }
  }
  fs.copyFileSync(from, to);
  fs.utimesSync(to, st.atime, st.mtime);
}

export async function makeSave(kind: Kind, label = ''): Promise<Save> {
  const last = listSaves()[0];
  let at = Date.now();
  while (fs.existsSync(path.join(SAVES, `b_${at}`))) at++;
  const id = `b_${at}`;
  const dir = saveDir(id);
  const old = last && saveDir(last.id);
  const s: Save = { id, at: new Date(at).toISOString(), kind, label: String(label || '').replace(/\s+/g, ' ').trim().slice(0, 80), version: VERSION, projects: 0 };
  const byGit = (await installedBy()) === 'git';
  if (byGit) {
    s.commit = await git('rev-parse', 'HEAD');
    // Git throws away what no branch leads to: this keeps the commit for as long as the save exists.
    await git('update-ref', `refs/studio/saves/${id}`, s.commit);
  }
  try {
    for (const top of CONTENT)
      for (const f of walk(path.join(DATA, top))) {
        if (f.endsWith('.tmp')) continue;
        keep(path.join(DATA, top, f), path.join(dir, 'content', top, f), old && path.join(old, 'content', top, f));
        if (top === 'projects' && /^[\w-]+\.json$/.test(f)) s.projects++;
      }
    if (!byGit) {
      s.code = true;
      // Only the studio's own folders: whatever else someone put beside them is not ours to copy.
      const ours = (f: string) => (f.includes('/') ? /^(server|shared|src|scripts|public|docs|\.github)\//.test(f) : fs.statSync(path.join(ROOT, f)).size < 5e6);
      for (const f of walk(ROOT).filter(ours)) keep(path.join(ROOT, f), path.join(dir, 'code', f), old && path.join(old, 'code', f));
    }
    writeJson(path.join(dir, 'save.json'), s);
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw e;
  }
  for (const x of listSaves().filter((x) => x.kind === kind).slice(KEEP_SAVES[kind])) await dropSave(x.id);
  return s;
}
export async function dropSave(id: string) {
  const dir = saveDir(id);
  if (!fs.existsSync(dir)) fail('Unknown save point', 404);
  fs.rmSync(dir, { recursive: true, force: true });
  if ((await installedBy()) === 'git') await git('update-ref', '-d', `refs/studio/saves/${id}`).catch(() => '');
}

// ---------- installing and going back ----------

let working = 0;
let active = Date.now();
let leaving = false;
const running = () => [...jobs.values()].some((j) => j.status === 'running' || j.status === 'queued');

function mayLeave() {
  if (leaving) fail('The studio is already updating');
  if (process.env.STUDIO_SUPERVISED !== '1') fail('The studio was not started with "npm start", so it cannot restart itself. Close it, start it with npm start, and try again.', 409);
  // The request that asks for it is one; anything more is an upload or an edit on its way.
  if (running() || working > 1) fail('Something is being made or uploaded right now. Try again when it is done.', 409);
}
function leave(plan: Record<string, unknown>) {
  writeJson(path.join(DIR, 'plan.json'), { fromVersion: VERSION, ...plan });
  leaving = true;
  bus.emit('updating', { to: plan.toVersion });
  // Long enough for the answer to arrive and for the open pages to hear of it.
  setTimeout(() => process.exit(75), 800);
}

export async function installUpdate() {
  mayLeave();
  const s = await checkForUpdate();
  if (s.error) fail(s.error, 502);
  if (!s.latest) fail('This is already the newest version');
  if (s.blocked === 'diverged') fail('This copy of the studio has changes of its own, so it cannot move to the new version by itself. Merge it with git.', 409);
  if (s.blocked) fail(`These files were changed on this computer, and the new version changes them too: ${s.files!.join(', ')}. Undo or commit the changes first.`, 409);
  const byGit = (await installedBy()) === 'git';
  let to = s.commit!;
  if (!byGit) {
    const stage = path.join(DIR, 'stage');
    fs.rmSync(stage, { recursive: true, force: true });
    fs.mkdirSync(path.join(stage, 'code'), { recursive: true });
    fs.writeFileSync(path.join(stage, 'code.tar.gz'), Buffer.from(await (await web(zipUrl.code(s.latest!))).arrayBuffer()));
    // Relative names: GNU tar reads "C:" as another computer. The archive's one top folder is dropped.
    await exec('tar', ['-xzf', '../code.tar.gz', '--strip-components=1'], { cwd: path.join(stage, 'code'), windowsHide: true, timeout: 120_000 });
    to = path.join(stage, 'code');
    if (readJson<any>(path.join(to, 'package.json'), {}).version !== s.latest) fail('The downloaded version is not complete. Try again.', 502);
  }
  const save = await makeSave('update', '');
  mayLeave(); // the download took a while: something may have started since
  leave({ action: 'update', mode: byGit ? 'git' : 'zip', to, toVersion: s.latest, from: byGit ? save.commit : path.join(SAVES, save.id, 'code') });
  return { updating: true, to: s.latest, save: save.id };
}

/** Back to a save: the version that ran then, and when asked also the projects as they were. Videos made since stay. */
export async function goBack(id: string, content: boolean) {
  mayLeave();
  const s = listSaves().find((x) => x.id === id) || fail('Unknown save point', 404);
  const byGit = (await installedBy()) === 'git';
  if (byGit ? !s.commit : !s.code) fail('This save point was made by another kind of installation');
  const now = await makeSave('update', '');
  mayLeave();
  const at = (x: Save) => (byGit ? x.commit : path.join(SAVES, x.id, 'code'));
  const same = byGit ? s.commit === now.commit : s.version === VERSION;
  if (same && !content) fail('This version is already running');
  leave({ action: 'restore', mode: byGit ? 'git' : 'zip', from: at(now), to: same ? at(now) : at(s), toVersion: s.version, ...(content ? { content: path.join(SAVES, s.id, 'content'), contentBefore: path.join(SAVES, now.id, 'content') } : {}) });
  return { updating: true, to: s.version, save: now.id };
}

export const updateState = async () => {
  const s = state();
  const fresh = !!s.latest && newer(s.latest, VERSION);
  return {
    version: VERSION,
    available: fresh ? { version: s.latest, notes: news(s.notes), blocked: s.blocked, files: s.files } : null,
    checkedAt: s.checkedAt,
    error: s.error,
    settings: settings(),
    /** The studio can restart itself. */
    ready: process.env.STUDIO_SUPERVISED === '1',
    last: readJson<unknown>(path.join(DIR, 'last.json'), null),
    saves: listSaves(),
  };
};

/** Count what is on its way, and when someone last did something. Goes before every route. */
export const noteWork: express.RequestHandler = (req, res, next) => {
  // An agent's connection stays open while its tools (requests of their own) work; the usage counters are not work.
  if (req.method === 'GET' || req.method === 'HEAD' || /^\/(mcp|api\/(activity|a\/.*))\/?$/i.test(req.path)) return next();
  if (leaving) return void res.status(503).json({ error: 'The studio is updating. It is back in a moment.' });
  working++;
  active = Date.now();
  res.once('close', () => (working--, (active = Date.now())));
  next();
};

async function tick() {
  if (leaving) return;
  const set = settings();
  const s = state();
  const age = (t?: string) => (t ? Date.now() - Date.parse(t) : Infinity);
  if (set.check && age(s.checkedAt) > (s.error ? HOUR : 24 * HOUR)) await checkForUpdate();
  const last = listSaves()[0];
  if (set.autoSave && age(last?.at) > 24 * HOUR) {
    const since = last ? Date.parse(last.at) : 0;
    const projects = path.join(DATA, 'projects');
    if (fs.readdirSync(projects).some((f) => f.endsWith('.json') && fs.statSync(path.join(projects, f)).mtimeMs > since)) await makeSave('auto');
  }
  if (!set.autoUpdate || process.env.STUDIO_SUPERVISED !== '1' || working || running() || Date.now() - active < IDLE) return;
  const { latest, blocked } = state();
  const tried = readJson<{ ok?: boolean; from?: string; to?: string; action?: string } | null>(path.join(DIR, 'last.json'), null);
  // A version that did not start, or one the person went back from, is not forced on them again.
  const refused = tried?.action === 'restore' ? !!tried.from && !newer(latest || '0.0.0', tried.from) : tried?.ok === false && tried.to === latest;
  if (latest && newer(latest, VERSION) && !blocked && !refused) await installUpdate();
}

export function mountUpdate(app: express.Express, wrap: (fn: (req: express.Request) => unknown) => express.RequestHandler, dev: boolean) {
  app.get('/api/update', wrap(() => updateState()));
  app.post('/api/update/check', wrap(async () => (await checkForUpdate(), updateState())));
  app.post('/api/update/install', wrap(() => installUpdate()));
  app.put(
    '/api/update/settings',
    wrap((req) => {
      const next = settings();
      for (const k of ['check', 'autoUpdate', 'autoSave'] as const) if (typeof req.body?.[k] === 'boolean') next[k] = req.body[k];
      if (next.autoUpdate) next.check = true;
      writeJson(path.join(DIR, 'settings.json'), next);
      return next;
    }),
  );
  app.post('/api/update/saves', wrap((req) => makeSave('manual', req.body?.label)));
  app.post('/api/update/saves/:sid/restore', wrap((req) => goBack(String(req.params.sid), req.body?.projects === true)));
  app.delete('/api/update/saves/:sid', wrap((req) => dropSave(String(req.params.sid))));
  if (dev) return;
  // One at a time: a slow look at GitHub must not meet the next round, or both would save.
  let busy = false;
  const go = () => {
    if (busy) return;
    busy = true;
    void tick()
      .catch((e) => console.error('[update]', e?.message || e))
      .finally(() => (busy = false));
  };
  setTimeout(go, FAST || 60_000).unref();
  setInterval(go, FAST || 10 * 60_000).unref();
}
