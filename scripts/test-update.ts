// Updating the studio, save points and the way back, on copies in a temporary folder: a real git clone and a real
// unpacked ZIP, the real supervisor and the real build. Never touches this folder: node_modules is only pointed at,
// and npm is a stand-in that writes down that it was asked. Run: npx tsx scripts/test-update.ts [git|zip|auto], one
// after another or at once; without a name, git.
import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const HERE = process.cwd();
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-update-'));
let failures = 0;
const ok = (name: string, pass: unknown, got?: unknown) => {
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${process.env.TIMES ? `${Math.round(performance.now() / 1000)}s ` : ''}${name}${pass ? '' : ` ... got ${JSON.stringify(got)?.slice(0, 300)}`}`);
  if (!pass) failures++;
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const git = (cwd: string, ...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', ...a], { cwd, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
const list = (...a: string[]) => git(HERE, ...a).split('\n').filter(Boolean);

// npm: says it was here, changes nothing
const bin = path.join(T, 'bin');
fs.mkdirSync(bin);
fs.writeFileSync(path.join(bin, 'npm.cmd'), '@echo off\r\necho %* >> "%NPM_ASKED%"\r\n');
fs.writeFileSync(path.join(bin, 'npm'), '#!/bin/sh\necho "$@" >> "$NPM_ASKED"\n', { mode: 0o755 });
const pathKey = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH')!;

/** This folder as it is now, also what is not committed. */
const base = path.join(T, 'base');
git(T, 'clone', '-q', HERE, base);
for (const f of new Set([...list('diff', '--name-only', 'HEAD'), ...list('ls-files', '-o', '--exclude-standard')])) {
  const to = path.join(base, f);
  if (!fs.existsSync(path.join(HERE, f))) fs.rmSync(to, { force: true });
  else fs.mkdirSync(path.dirname(to), { recursive: true }), fs.copyFileSync(path.join(HERE, f), to);
}
git(base, 'add', '-A');
git(base, 'commit', '-qm', 'base', '--allow-empty');
const START = JSON.parse(fs.readFileSync(path.join(base, 'package.json'), 'utf8')).version as string;
const [GOOD, BAD] = [`${START.split('.')[0]}.${Number(START.split('.')[1]) + 1}.0`, `${START.split('.')[0]}.${Number(START.split('.')[1]) + 2}.0`];

/** The place new versions come from. */
const next = path.join(T, 'next');
git(T, 'clone', '-q', base, next);
function release(v: string, change: () => void) {
  const edit = (f: string, fn: (s: string) => string) => fs.writeFileSync(path.join(next, f), fn(fs.readFileSync(path.join(next, f), 'utf8')));
  for (const f of ['package.json', 'package-lock.json']) edit(f, (s) => s.replace(/"version": "[\d.]+"/, `"version": "${v}"`));
  edit('shared/guide.ts', (s) => s.replace(/(RELEASES[^=]*= \[\r?\n)/, `$1  { version: '${v}', date: '2027-01-01', title: w('בדיקה', 'Test ${v}'), added: [w('חדש', 'Something new')] },\n`));
  edit('docs/releases.json', (s) => JSON.stringify([{ version: v, date: '2027-01-01', title: { he: 'בדיקה', en: `Test ${v}` }, added: [{ he: 'חדש', en: 'Something new' }] }, ...JSON.parse(s)]));
  change();
  git(next, 'add', '-A');
  git(next, 'commit', '-qm', v);
}
release(GOOD, () => fs.writeFileSync(path.join(next, 'server', 'zz-new.ts'), 'export {};\n'));
git(next, 'tag', `v${GOOD}`);

class Studio {
  child?: ChildProcess;
  exited?: number | null;
  readonly data: string;
  constructor(readonly root: string, readonly port: number, readonly env: Record<string, string>) {
    this.data = path.join(T, `data-${port}`);
    fs.symlinkSync(path.join(HERE, 'node_modules'), path.join(root, 'node_modules'), 'junction');
    fs.cpSync(path.join(HERE, 'dist'), path.join(root, 'dist'), { recursive: true });
  }
  async start(more: Record<string, string> = {}) {
    this.exited = undefined;
    const env = { ...process.env, [pathKey]: bin + path.delimiter + process.env[pathKey], NPM_ASKED: this.asked, PORT: String(this.port), STUDIO_DATA: this.data, STUDIO_TOKEN: '', STUDIO_ALLOWED_HOSTS: '', ...this.env, ...more };
    this.child = spawn(process.execPath, ['scripts/studio.mjs'], { cwd: this.root, env, stdio: ['ignore', 'ignore', 'inherit'] });
    this.child.on('exit', (c) => (this.exited = c));
    await this.until((h) => h.ok);
  }
  get asked() {
    return path.join(T, `npm-${this.port}.txt`);
  }
  health = () => fetch(`http://127.0.0.1:${this.port}/api/health`, { signal: AbortSignal.timeout(3000) }).then((r) => r.json() as any, () => null);
  async until(fn: (h: any) => boolean, seconds = 150) {
    for (let i = 0; i < seconds * 5; i++) {
      const h = await this.health();
      if (h && fn(h)) return h;
      if (this.exited !== undefined) throw new Error(`the studio ended (${this.exited})`);
      await wait(200);
    }
    throw new Error(`port ${this.port}: waited too long`);
  }
  async call(method: string, url: string, body?: unknown) {
    const r = await fetch(`http://127.0.0.1:${this.port}${url}`, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: (await r.json().catch(() => null)) as any };
  }
  /** Ask, and wait for it to go down and come back. */
  async through(url: string, body: unknown = {}) {
    const was = (await this.health()).started;
    const r = await this.call('POST', url, body);
    if (r.status !== 200) return r;
    // Returning only projects is so quick that the page in between can be missed.
    let h: any;
    await this.until((x) => ((h = x.updating ? x : h), x.ok && x.started !== was));
    return { ...r, during: h };
  }
  has = (f: string) => fs.existsSync(path.join(this.root, f));
  stop = async () => {
    this.child?.kill();
    if (process.platform === 'win32' && this.child?.pid) try {
      execFileSync('taskkill', ['/pid', String(this.child.pid), '/t', '/f'], { stdio: 'ignore' });
    } catch {}
    await wait(500);
  };
}

/** The whole road, the same for both kinds of installation. */
async function road(kind: string, s: Studio, breakIt: () => void) {
  const say = (n: string, p: unknown, g?: unknown) => ok(`${kind}: ${n}`, p, g);
  await s.start();
  const p = (await s.call('POST', '/api/projects', { name: 'first name' })).body;
  const file = path.join(s.data, 'projects', `${p.id}.json`);
  const dana = (await s.call('POST', '/api/members', { name: 'Dana' })).body;
  await s.call('PUT', `/api/projects/${p.id}/owner`, { member: dana.id });
  const mine = (await s.call('POST', '/api/update/saves', { label: '  my   save ' })).body;
  say('the project is a customer\'s in the save', fs.readFileSync(path.join(s.data, 'saves', mine.id, 'content', 'projects', `${p.id}.json`), 'utf8').includes(dana.id));
  say('a save by hand', mine.label === 'my save' && mine.projects === 1 && mine.version === START, mine);
  const second = (await s.call('POST', '/api/update/saves', {})).body;
  say('a save of the same thing takes no room', fs.statSync(path.join(s.data, 'saves', second.id, 'content', 'projects', `${p.id}.json`)).nlink > 1);
  say('a save can be deleted', (await s.call('DELETE', `/api/update/saves/${second.id}`)).status === 200 && (await s.call('GET', '/api/update')).body.saves.length === 1);
  say('nothing outside the saves can be named', (await s.call('DELETE', '/api/update/saves/..%2F..')).status === 404);

  const u = (await s.call('POST', '/api/update/check')).body;
  say('finds the new version and says what changed', u.available?.version === GOOD && u.available.notes.length === 1 && u.available.notes[0].title.en === `Test ${GOOD}`, u);
  fs.appendFileSync(path.join(s.root, 'README.md'), '\nmy own line\n');

  const r = (await s.through('/api/update/install')) as any;
  const after = (await s.call('GET', '/api/update')).body;
  say('updates', r.status === 200 && after.version === GOOD && after.last?.ok && !after.available, [r, after.version, after.last]);
  say('says what it does while it is down', !!r.during?.phase, r.during);
  say('the new code is there', s.has('server/zz-new.ts'));
  say('npm is not asked when no package changed', !fs.existsSync(s.asked));
  say('a save was made first', after.saves[0].kind === 'update' && after.saves[0].version === START);
  say('the project is as it was', (await s.call('GET', `/api/projects/${p.id}`)).body.name === 'first name');

  const later = (await s.call('POST', '/api/projects', { name: 'made later' })).body;
  const now = (await s.call('GET', `/api/projects/${p.id}`)).body;
  await s.call('PUT', `/api/projects/${p.id}`, { ...now, name: 'second name' });
  await wait(1500);
  say('the change is on the disk', fs.readFileSync(file, 'utf8').includes('second name'));
  await s.through(`/api/update/saves/${mine.id}/restore`, {});
  const back = (await s.call('GET', '/api/update')).body;
  say('goes back to the version of the save', back.version === START && back.last.ok && !s.has('server/zz-new.ts'), [back.version, back.last]);
  say('the projects stay as they are now', (await s.call('GET', `/api/projects/${p.id}`)).body.name === 'second name');
  await s.call('DELETE', `/api/members/${dana.id}`);
  await s.through(`/api/update/saves/${mine.id}/restore`, { projects: true });
  say('a customer who was removed does not get it back', !fs.readFileSync(file, 'utf8').includes(dana.id));
  say('and return when asked', (await s.call('GET', `/api/projects/${p.id}`)).body.name === 'first name');
  say('what was made later stays', (await s.call('GET', `/api/projects/${later.id}`)).body.name === 'made later');
  const before = (await s.call('GET', '/api/update')).body.saves[0];
  await s.through(`/api/update/saves/${before.id}/restore`, { projects: true });
  say('going back can itself be taken back', (await s.call('GET', `/api/projects/${p.id}`)).body.name === 'second name');

  breakIt();
  const b = (await s.through('/api/update/install')) as any;
  const kept = (await s.call('GET', '/api/update')).body;
  say('a version that does not start is taken back', b.status === 200 && kept.version === START && kept.last.ok === false && kept.last.to === BAD, [b, kept.version, kept.last]);
  say('packages are installed when they changed', fs.existsSync(s.asked) && fs.readFileSync(s.asked, 'utf8').trim().split('\n').length === 2);
  return kept;
}
const breakNext = () => {
  release(BAD, () => {
    fs.writeFileSync(path.join(next, 'server', 'index.ts'), "throw new Error('broken on purpose');\n");
    const lock = path.join(next, 'package-lock.json');
    const l = JSON.parse(fs.readFileSync(lock, 'utf8'));
    l.packages['node_modules/zz-not-real'] = { version: '1.0.0' };
    fs.writeFileSync(lock, JSON.stringify(l, null, 2) + '\n');
  });
  git(next, 'tag', `v${BAD}`);
};

const only = process.argv[2] || 'git';
const PORT = { git: 5381, zip: 5382, auto: 5384 }[only] || 5381;
const root = path.join(T, 'app');
let newest = GOOD;
// A ZIP installation asks GitHub over the web: this answers in its place.
const hub = http.createServer((req, res) => {
  if (req.url === '/latest.json') return void res.end(JSON.stringify({ tag_name: `v${newest}` }));
  if (req.url === '/releases.json') return void res.end(git(next, 'show', `v${newest}:docs/releases.json`));
  res.end(execFileSync('git', ['archive', '--format=tar.gz', '--prefix=yuv-studio/', `v${newest}`], { cwd: next, maxBuffer: 1e9 }));
});
if (only === 'git') git(T, 'clone', '-q', '-c', 'core.autocrlf=false', base, root);
else {
  fs.mkdirSync(root);
  git(base, 'archive', '--format=tar', '-o', path.join(T, 'base.tar'), 'HEAD');
  execFileSync('tar', ['-xf', '../base.tar'], { cwd: root });
  await new Promise<void>((r) => hub.listen(PORT + 100, '127.0.0.1', r));
}
const s = new Studio(root, PORT, only === 'git' ? { STUDIO_UPDATE_FROM: next } : { STUDIO_UPDATE_ZIP: `http://127.0.0.1:${PORT + 100}` });
try {
  if (only === 'auto') {
    await s.start({ STUDIO_UPDATE_FAST: '3000' });
    const p = (await s.call('POST', '/api/projects', { name: 'one' })).body;
    await wait(7000);
    const quiet = (await s.call('GET', '/api/update')).body;
    ok('by itself: saves, looks, and does not install unasked', quiet.saves.filter((x: any) => x.kind === 'auto').length === 1 && quiet.available?.version === GOOD && quiet.version === START, [quiet.saves, quiet.available?.version, quiet.version]);
    ok('by itself: turned on', (await s.call('PUT', '/api/update/settings', { autoUpdate: true })).body.autoUpdate === true);
    // Someone who keeps working is not interrupted.
    let cut = false;
    for (let i = 0; i < 8; i++) await wait(1000), (cut ||= (await s.call('POST', '/api/update/saves', { label: 'working' })).status !== 200);
    ok('by itself: waits while someone works', !cut && (await s.call('GET', '/api/update')).body.version === START);
    await s.until((h) => h.updating, 30);
    await s.until((h) => h.ok);
    ok('by itself: installs when nobody works', (await s.call('GET', '/api/update')).body.version === GOOD && (await s.call('GET', `/api/projects/${p.id}`)).body.name === 'one');
  } else {
    await road(only, s, () => (breakNext(), (newest = BAD)));
    if (only === 'git') {
      ok('git: an edit of mine that is not in the way is kept', fs.readFileSync(path.join(root, 'README.md'), 'utf8').includes('my own line'));
      fs.appendFileSync(path.join(root, 'shared', 'guide.ts'), '\n// mine\n');
      const u = (await s.call('POST', '/api/update/check')).body;
      ok('git: an edit that is in the way is named', u.available?.blocked === 'edited' && u.available.files.includes('shared/guide.ts'), u.available);
      ok('git: and is not run over', (await s.call('POST', '/api/update/install')).status === 409 && fs.readFileSync(path.join(root, 'shared', 'guide.ts'), 'utf8').includes('// mine'));
    }
  }
  // Stopping the studio still stops everything: the restart scripts count on it.
  const pid = execFileSync(process.platform === 'win32' ? 'powershell' : 'lsof', process.platform === 'win32' ? ['-NoProfile', '-Command', `(Get-NetTCPConnection -LocalPort ${PORT} -State Listen).OwningProcess`] : ['-ti', `:${PORT}`, '-sTCP:LISTEN']).toString().trim();
  process.kill(Number(pid));
  for (let i = 0; i < 50 && s.exited === undefined; i++) await wait(100);
  ok(`${only}: when the studio is stopped, nothing brings it back`, s.exited !== undefined && !(await s.health()));
} catch (e: any) {
  ok('the road to its end', false, e?.stack || String(e));
  const log = path.join(s.data, 'update', 'update.log');
  if (fs.existsSync(log)) console.log(fs.readFileSync(log, 'utf8').slice(-1500));
} finally {
  await s.stop();
  hub.close();
  // The pointer first, so nothing can follow it into the real node_modules.
  if (fs.lstatSync(path.join(root, 'node_modules')).isSymbolicLink()) fs.unlinkSync(path.join(root, 'node_modules'));
  fs.rmSync(T, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
