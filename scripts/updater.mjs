// Installs what data/update/plan.json asks for, while the studio is down. Only node's own modules: it must work when
// node_modules is half way between two versions. The studio (server/update.ts) checked, downloaded and saved everything
// before it went down, so what is left here is short: switch the code, install packages if they changed, build, start.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

/** What belongs to the person or is made on this computer: never copied into a save of the code, never replaced. */
export const KEEP = new Set(['.git', '.env', '.venv', 'venv', 'data', 'node_modules', 'dist', 'dist-next']);
/** Folders that hold only the studio's own code: a file that is gone in the new version is removed here too. */
const CODE = ['server', 'shared', 'src', 'scripts'];

export function walk(dir, rel = '') {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (!rel && KEEP.has(e.name)) return [];
    return e.isDirectory() ? walk(path.join(dir, e.name), r) : e.isFile() ? [r] : [];
  });
}
/** Put a folder of code over the studio's (an installation without git). */
export function putCode(root, from) {
  const files = walk(from);
  if (!files.includes('package.json') || !files.includes('server/index.ts')) throw new Error('The downloaded version is not complete');
  const has = new Set(files);
  for (const f of files) {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.copyFileSync(path.join(from, f), path.join(root, f));
  }
  for (const f of walk(root)) if (CODE.includes(f.split('/')[0]) && !has.has(f)) fs.rmSync(path.join(root, f), { force: true });
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function install({ root, start }) {
  const data = path.resolve(root, process.env.STUDIO_DATA || 'data');
  const dir = path.join(data, 'update');
  const planFile = path.join(dir, 'plan.json');
  const port = Number(process.env.PORT || 5177);
  const host = process.env.HOST || '127.0.0.1';
  let plan;
  try {
    plan = JSON.parse(fs.readFileSync(planFile, 'utf8'));
  } catch {
    return void start();
  }
  // Read once: a crash on the way must not install the same thing in a loop.
  fs.rmSync(planFile, { force: true });
  const log = fs.openSync(path.join(dir, 'update.log'), 'w');
  const say = (s) => (console.log(`[update] ${s}`), fs.writeSync(log, `${new Date().toISOString()} ${s}\n`));

  // While the studio is down its address says what is happening, and the page that asked comes back by itself.
  let phase = 'code';
  const page = http.createServer((req, res) => {
    if (String(req.url).startsWith('/api/')) return void res.writeHead(503, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify({ updating: true, phase }));
    res.writeHead(503, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', refresh: '3' }).end('<!doctype html><meta name="viewport" content="width=device-width"><title>YUV.AI Studio</title><body style="margin:0;min-height:100vh;display:grid;place-content:center;text-align:center;background:#08080c;color:#fff;font:20px system-ui"><p dir="rtl">הסטודיו מתעדכן. הדף ייפתח לבד עוד רגע.</p><p>The studio is updating. This page opens by itself in a moment.</p>');
  });
  page.on('error', () => {});
  const up = () => new Promise((r) => (page.once('error', r), page.listen(port, host, r)));
  const down = () => new Promise((r) => (page.listening ? page.close(r) : r(), page.closeAllConnections()));

  const run = (cmd, args, shell = false) =>
    new Promise((resolve, reject) => {
      say(`${path.basename(cmd)} ${args.join(' ')}`);
      const c = spawn(cmd, args, { cwd: root, stdio: ['ignore', log, log], shell, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
      c.once('error', reject);
      c.once('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${path.basename(cmd)} ${args[0]} failed (${code}); see data/update/update.log`))));
    });
  /** What is installed, without the studio's own version, which changes in every release. */
  const lockOf = () => {
    try {
      const { packages } = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
      return JSON.stringify({ ...packages, '': { ...packages[''], version: '' } });
    } catch {
      return '';
    }
  };
  const clean = () => (plan.mode === 'git' ? run('git', ['checkout', '--', 'package-lock.json']) : Promise.resolve());
  /** From here to the code at `to` (a commit, or a folder), with its packages and its built pages. */
  const go = async (to, forward) => {
    phase = 'code';
    const before = lockOf();
    if (plan.mode === 'git') {
      await clean(); // npm rewrites it on its own; that is not a change a person made
      // Both refuse, and change nothing, when they would run over a file someone edited.
      await run('git', forward ? ['merge', '--ff-only', to] : ['reset', '--keep', to]);
    } else putCode(root, to);
    if (lockOf() !== before || !fs.existsSync(path.join(root, 'node_modules'))) {
      phase = 'packages';
      await run('npm', ['install', '--no-audit', '--no-fund'], process.platform === 'win32');
      await clean();
    }
    phase = 'build';
    fs.rmSync(path.join(root, 'dist-next'), { recursive: true, force: true });
    await run(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', 'dist-next']);
    fs.rmSync(path.join(root, 'dist'), { recursive: true, force: true });
    fs.renameSync(path.join(root, 'dist-next'), path.join(root, 'dist'));
  };
  /** Start the studio and see that it answers. */
  const alive = async () => {
    phase = 'start';
    await down();
    const child = start();
    let gone = false;
    child.once('exit', () => (gone = true));
    for (let i = 0; i < 180 && !gone; i++) {
      await wait(500);
      const ok = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(3000) }).then((r) => r.ok, () => false);
      if (ok) return true;
    }
    if (!gone) {
      child.kill();
      for (let i = 0; i < 40 && !gone; i++) await wait(250);
    }
    return false;
  };
  const tell = (r) => fs.writeFileSync(path.join(dir, 'last.json'), JSON.stringify({ action: plan.action, from: plan.fromVersion, to: plan.toVersion, at: new Date().toISOString(), ...r }));
  const finish = (r) => {
    tell(r);
    fs.rmSync(path.join(dir, 'stage'), { recursive: true, force: true });
    say(r.ok ? `done: ${plan.toVersion}` : `not done: ${r.error}`);
    fs.closeSync(log);
  };

  await up();
  let error = '';
  let touched = false;
  try {
    say(`${plan.action} ${plan.fromVersion} -> ${plan.toVersion}`);
    if (plan.to && plan.to !== plan.from) {
      touched = true;
      await go(plan.to, plan.action === 'update');
    }
    if (plan.content) putContent(plan.content, data);
    // Told before the start, so the page that opens already knows; told again below if it did not come up.
    tell({ ok: true });
    if (await alive()) return finish({ ok: true });
    error = 'The new version did not start';
  } catch (e) {
    error = String(e?.message || e);
  }
  say(`going back to ${plan.fromVersion}: ${error}`);
  try {
    if (!page.listening) await up();
    if (touched) await go(plan.from, false);
    if (plan.contentBefore && plan.content) putContent(plan.contentBefore, data);
  } catch (e) {
    say(`going back failed: ${e?.message || e}`);
  }
  finish({ ok: false, error });
  await down();
  start();
}

/** The projects, brand kits, templates and fonts of a save, over today's. Whatever was made since stays. */
function putContent(from, data) {
  for (const f of walk(from)) {
    const to = path.join(data, f);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    if (!/^projects\/[^/]+\.json$/.test(f)) {
      fs.copyFileSync(path.join(from, f), to);
      continue;
    }
    // Which customer may open a project is decided today, not in the save: someone whose entrance was closed stays out.
    // A project that was deleted since comes back to the owner alone.
    const p = JSON.parse(fs.readFileSync(path.join(from, f), 'utf8'));
    const now = fs.existsSync(to) ? JSON.parse(fs.readFileSync(to, 'utf8')).owner : undefined;
    if (now) p.owner = now;
    else delete p.owner;
    fs.writeFileSync(to, JSON.stringify(p));
  }
}
