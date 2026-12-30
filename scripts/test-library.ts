// The media library (server/library.ts): what is sent up once stays, over deleted projects, and is used again with no
// second upload. What the studio made itself is not in it. Also the switches of the advanced edit reach the plan.
// Starts a studio on a spare port with an empty data folder. Run: npm run test:library
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 5394;
const BASE = `http://127.0.0.1:${PORT}`;
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-library-'));
let failures = 0;
const check = (name: string, pass: boolean, got?: unknown) => {
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}${pass ? '' : ` ... got ${JSON.stringify(got)?.slice(0, 300)}`}`);
  if (!pass) failures++;
};
const call = async (method: string, url: string, body?: any) => {
  const raw = Buffer.isBuffer(body);
  const r = await fetch(BASE + url, { method, headers: body ? { 'content-type': raw ? 'application/octet-stream' : 'application/json' } : {}, body: body ? (raw ? (body as any) : JSON.stringify(body)) : undefined });
  return { status: r.status, body: (await r.json().catch(() => ({}))) as any };
};
let server: ChildProcess | undefined;
const boot = async () => {
  server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], { env: { ...process.env, PORT: String(PORT), STUDIO_DATA: data, STUDIO_TOKEN: '', STUDIO_ACCESS_TEAM: '' }, stdio: ['ignore', 'ignore', 'inherit'] });
  for (let i = 0; i < 150; i++) {
    if (await fetch(`${BASE}/api/health`).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('the studio did not start');
};
const stop = async () => {
  const s = server;
  server = undefined;
  if (!s || s.exitCode !== null) return;
  await new Promise((r) => (s.once('exit', r), s.kill()));
};
const list = async () => (await call('GET', '/api/library')).body.items as any[];
const make = async (name: string) => (await call('POST', '/api/projects', { name })).body.id as string;
const send = async (id: string, name: string, file: Buffer) => {
  const u = (await call('POST', `/api/projects/${id}/uploads`, { name, size: file.length })).body;
  await call('PUT', `/api/uploads/${u.uploadId}?offset=0`, file);
  return (await call('POST', `/api/uploads/${u.uploadId}/complete`)).body;
};
try {
  const film = path.join(data, 'film.mp4');
  spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x568:r=30:d=3', '-f', 'lavfi', '-i', 'sine=d=3', '-shortest', '-pix_fmt', 'yuv420p', film]);
  spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=teal:s=400x300', '-frames:v', '1', path.join(data, 'pic.png')]);
  await boot();
  check('it starts empty', (await list()).length === 0);
  const a = await make('A');
  const video = await send(a, 'talk.mp4', fs.readFileSync(film));
  await send(a, 'pic.png', fs.readFileSync(path.join(data, 'pic.png')));
  let items = await list();
  check('what was sent is there', items.length === 2 && items.some((x) => x.kind === 'video' && x.duration > 2) && items.some((x) => x.kind === 'image'), items);
  const v = items.find((x) => x.kind === 'video');
  check('with a picture', (await fetch(BASE + v.thumb)).headers.get('content-type')?.startsWith('image/') === true);
  await call('DELETE', `/api/projects/${a}`);
  items = await list();
  check('it stays when its project is deleted', items.length === 2 && fs.existsSync(video.path), items);
  await stop();
  await boot();
  check('and over a restart', (await list()).length === 2);
  const b = await make('B');
  const again = await call('POST', `/api/projects/${b}/assets/reuse`, { assetId: v.assetId });
  check('it goes into a new project with no upload', again.status === 200 && (await call('GET', `/api/projects/${b}`)).body.assets.length === 1, again);
  check('and plays there', (await call('POST', `/api/projects/${b}/ops`, { op: 'add_clip', args: { assetId: again.body.id } })).status === 200);
  check('used twice, listed once', (await list()).filter((x) => x.kind === 'video').length === 1, await list());
  await new Promise((r) => setTimeout(r, 400));
  await call('DELETE', `/api/library/${v.id}`);
  check('deleted while a project uses it: off the list, the project still plays', (await list()).every((x) => x.kind !== 'video') && fs.existsSync(again.body.path));
  const pic = (await list())[0];
  await call('DELETE', `/api/library/${pic.id}`);
  check('deleted when nothing uses it', (await list()).length === 0);
  check('an unknown file is refused', (await call('POST', `/api/projects/${b}/assets/reuse`, { assetId: 'a_nothing' })).status === 404);

  if (fs.existsSync('server/pro/autoedit.ts')) {
    process.env.STUDIO_DATA = data;
    const { autoPlan, autoChoices, autoRequest } = (await import('../server/pro/' + 'autoedit')) as any;
    const file = path.join(data, 'projects', `${b}.json`);
    const p = JSON.parse(fs.readFileSync(file, 'utf8'));
    p.assets[0].duration = 177;
    fs.writeFileSync(file, JSON.stringify(p));
    const off = autoChoices({ silences: false, shorten: false, music: false, effects: false, brand: false });
    check('the switches are read', off.music === false && off.effects === false && off.shorten === false && off.silences === false && off.brand === false, off);
    check('nonsense is not a choice', Object.values(autoChoices({ music: 'x', silences: 1 })).every((x) => x === undefined), autoChoices({ music: 'x', silences: 1 }));
    const r = autoRequest(b, autoPlan(p, 'one'), { ...off, context: '', ui: 'he' });
    check('and reach the edit: everything said stays, no music', r.options.music === false && r.options.keep === true, r);
    check('a voice over a talk is a story', autoPlan(p, 'reel', true).kind === 'reel', autoPlan(p, 'reel', true).kind);
  }
} catch (e: any) {
  console.error(e);
  failures++;
} finally {
  await stop();
  fs.rmSync(data, { recursive: true, force: true });
}
console.log(failures ? `${failures} FAILED` : 'all passed');
process.exit(failures ? 1 : 0);
