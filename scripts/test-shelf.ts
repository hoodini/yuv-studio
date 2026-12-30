// The project list as videos (server/shelf.ts): what is one video, what a person changes by hand, and that nothing of
// it touches a project. Starts a studio on a spare port with an empty data folder. Run: npm run test:shelf
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 5393;
const BASE = `http://127.0.0.1:${PORT}`;
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-shelf-'));
let failures = 0;
const check = (name: string, pass: boolean, got?: unknown) => {
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}${pass ? '' : ` ... got ${JSON.stringify(got)?.slice(0, 400)}`}`);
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
const videos = async () => (await call('GET', '/api/shelf')).body.videos as any[];
const of = async (id: string) => (await videos()).find((v) => v.versions.some((x: any) => x.id === id));
const has = (v: any, ...ids: string[]) => v?.versions.length === ids.length && ids.every((id) => v.versions.some((x: any) => x.id === id));
const make = async (name: string) => (await call('POST', '/api/projects', { name })).body.id as string;
const send = async (id: string, name: string, file: string, on = true) => {
  const b = fs.readFileSync(file);
  const u = (await call('POST', `/api/projects/${id}/uploads`, { name, size: b.length })).body;
  await call('PUT', `/api/uploads/${u.uploadId}?offset=0`, b);
  const a = (await call('POST', `/api/uploads/${u.uploadId}/complete`)).body;
  if (on) await call('POST', `/api/projects/${id}/ops`, { op: 'add_clip', args: { assetId: a.id } });
  return a;
};
const film = (name: string, color: string, d: number) => {
  const f = path.join(data, name);
  spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=s=320x568:r=30:d=${d}`, '-f', 'lavfi', '-i', 'sine=d=' + d, '-vf', `drawbox=c=${color}:t=fill:w=200:h=200`, '-shortest', '-pix_fmt', 'yuv420p', f]);
  return f;
};
try {
  const [talk, other, opening] = [film('t.mp4', 'red', 6), film('o.mp4', 'blue', 5), film('i.mp4', 'green', 1)];
  await boot();
  const a = await make('IMG_1');
  await send(a, 'IMG_1.mp4', talk);
  const b = await make('IMG_1 2');
  await send(b, 'IMG_1.mp4', talk);
  const c = await make('The other film');
  await send(c, 'other.mp4', other);
  check('the same film sent up twice is one video', has(await of(a), a, b), await of(a));
  check('another film is another video', has(await of(c), c));
  await send(b, 'opening.mp4', opening);
  await send(c, 'opening.mp4', opening);
  check('a shared opening does not make two films one', has(await of(a), a, b) && has(await of(c), c), await videos());
  const s = (await call('POST', `/api/projects/${a}/make-short`, { start: 1, end: 3, title: 'A good line', reframe: false })).body;
  let short = '';
  for (let i = 0; i < 60 && !short; i++) {
    short = (await call('GET', `/api/jobs/${s.id}`)).body.result?.projectId || '';
    await new Promise((r) => setTimeout(r, 250));
  }
  let v = await of(a);
  check('a short clip is inside the video it was cut from', has(v, a, b, short), v);
  check('the video is called by what somebody named', v.name === 'A good line', v.name);
  check('each version says what it is', v.versions.find((x: any) => x.id === short).kind === 'short' && v.versions.find((x: any) => x.id === a).kind === 'source', v.versions);
  const pic = await fetch(BASE + v.versions[0].thumb);
  check('it has a picture', pic.headers.get('content-type')?.startsWith('image/') === true && (await pic.arrayBuffer()).byteLength > 1000);

  const files = () => fs.readdirSync(path.join(data, 'projects')).sort().map((f) => fs.readFileSync(path.join(data, 'projects', f), 'utf8')).join('');
  const before = files();
  await call('POST', '/api/shelf/split', { ids: [a] });
  check('the original can be taken out, and the rest stay together', has(await of(a), a) && has(await of(b), b, short), await videos());
  await call('POST', '/api/shelf/join', { ids: [a], with: b });
  check('and brought back', has(await of(a), a, b, short));
  await call('POST', '/api/shelf/split', { ids: [short] });
  check('a short can stand alone', has(await of(short), short) && has(await of(a), a, b), await videos());
  await call('POST', '/api/shelf/join', { ids: [short], with: c });
  v = await of(c);
  check('two different films can be made one', has(v, c, short) && has(await of(a), a, b), await videos());
  check('it keeps its own name', v.name === 'The other film', v.name);
  const again = await make('IMG_1 3');
  await send(again, 'IMG_1.mp4', talk);
  check('a new try joins the film, and does not pull the one that left', has(await of(again), a, b, again) && has(await of(c), c, short), await videos());
  await call('DELETE', `/api/projects/${again}`);

  const kit = (await call('POST', '/api/brands', { name: 'Customer' })).body.id;
  await call('POST', '/api/shelf/client', { ids: [a, b], client: kit });
  check('a customer on the whole video', (await of(a)).client === kit && (await of(c)).client === '');
  check('an unknown customer is refused', (await call('POST', '/api/shelf/client', { ids: [a], client: 'br_nobody' })).status === 404);
  await call('POST', '/api/shelf/name', { ids: [a, b], name: 'My name' });
  check('a name of its own', (await of(a)).name === 'My name');
  await call('POST', '/api/shelf/hide', { ids: [b] });
  v = await of(a);
  check('one version hidden', !v.hidden && v.versions.find((x: any) => x.id === b).hidden);
  await call('POST', '/api/shelf/hide', { ids: [a] });
  check('all hidden: the video is off the list', (await of(a)).hidden);
  await call('POST', '/api/shelf/hide', { ids: [a, b], hide: false });
  check('and back', !(await of(a)).hidden);
  check('no project was changed by any of it', files() === before);

  const empty = await make('Empty');
  check('a new empty project is on the list', !(await of(empty)).hidden);
  await stop();
  const f = path.join(data, 'projects', `${empty}.json`);
  fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), updatedAt: new Date(Date.now() - 2 * 3600e3).toISOString() }));
  await boot();
  check('an old empty one is not', (await of(empty)).hidden);
  check('all is remembered after a restart', (await of(a)).name === 'My name' && (await of(a)).client === kit && has(await of(c), c, short));
  check('a project that is not there is refused', (await call('POST', '/api/shelf/hide', { ids: ['p_nothere'] })).status === 404);
  await call('DELETE', `/api/projects/${c}`);
  check('a deleted project leaves no trace', !fs.readFileSync(path.join(data, 'shelf.json'), 'utf8').includes(c) && has(await of(short), short));
} catch (e) {
  failures++;
  console.error(e);
} finally {
  await stop();
  fs.rmSync(data, { recursive: true, force: true });
}
console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
