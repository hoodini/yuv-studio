// The same video twice. A phone changes a few bytes in the header each time it hands a file over, and the studio must
// still know it: no second upload, an upload that was cut off carries on, and finished work is remembered over a
// restart. Also: one video in which someone speaks is never planned as a story that mutes them.
// Starts a studio on a spare port with an empty data folder. Run: npm run test:again
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { joinSplitWords } from '../shared/splitWords';
import { SIG_SAMPLE, sigOf, sigOffsets } from '../shared/fileSig';

const PORT = 5393;
const BASE = `http://127.0.0.1:${PORT}`;
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-again-'));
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
const joined = (s: string) => joinSplitWords(s.split(' ').map((text, i) => ({ text, t0: i, t1: i + 0.9 }))).map((w) => w.text).join(' ');
check('a word the transcription split is one word again', joined("הצ 'יטה שלי 1 .75 ב -12 ה -AI 3 ,000 50 % yuv .ai it 's") === "הצ'יטה שלי 1.75 ב-12 ה-AI 3,000 50% yuv.ai it's", joined("הצ 'יטה שלי 1 .75 ב -12 ה -AI 3 ,000 50 % yuv .ai it 's"));
check('and separate words stay apart', joined("אמר 'שלום' רוץ -רוץ ב 12 , 5") === "אמר 'שלום' רוץ -רוץ ב 12 , 5", joined("אמר 'שלום' רוץ -רוץ ב 12 , 5"));
const sign = (b: Buffer) => sigOf(sigOffsets(b.length).map((at) => new Uint8Array(b.subarray(at, at + SIG_SAMPLE))));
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
  if (!s) return;
  const gone = new Promise((r) => s.once('exit', r));
  s.kill();
  await gone;
};

try {
  // Noise, so the file is large enough (over one piece of 8 MB) and every part of it differs.
  const f = path.join(data, 'clip.mp4');
  spawnSync(process.env.FFMPEG || 'ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:d=6:r=25,noise=alls=100:allf=t', '-f', 'lavfi', '-i', 'sine=d=6', '-c:v', 'libx264', '-preset', 'ultrafast', '-b:v', '16M', '-minrate', '16M', '-maxrate', '16M', '-bufsize', '16M', '-pix_fmt', 'yuv420p', '-shortest', '-y', f]);
  const file = fs.readFileSync(f);
  check('the test video is over one piece', file.length > 8.5 * 1024 * 1024, file.length);
  // What a phone does: other bytes in the header, the same size.
  const second = Buffer.from(file);
  for (let i = 0; i < 40; i++) second[60 + i * 5000] ^= 0x15;
  check('a changed header keeps the signature', sign(file) === sign(second));
  const other = Buffer.from(file);
  other[Math.floor(file.length * 0.55) + 100] ^= 1;
  check('another body does not', sign(file) !== sign(other));

  await boot();
  const make = async (name: string) => (await call('POST', '/api/projects', { name })).body.id as string;
  const sig = sign(file);
  const CH = 8 * 1024 * 1024;

  // ---- an upload that is cut off, then picked again ----
  const a = await make('A');
  const u = (await call('POST', `/api/projects/${a}/uploads`, { name: 'IMG_1.mp4', size: file.length, sig, fresh: true })).body;
  await call('PUT', `/api/uploads/${u.uploadId}?offset=0`, file.subarray(0, CH));
  const now = (await call('POST', `/api/projects/${await make('busy')}/uploads`, { name: 'IMG_1.mp4', size: file.length, sig, fresh: true })).body;
  check('an upload that is still going is not taken over', now.uploadId !== u.uploadId);
  await call('DELETE', `/api/uploads/${now.uploadId}`);
  // As if the phone had been away for a minute.
  const meta = path.join(data, 'uploads');
  const metaPath = [meta, path.join(data, 'tmp', 'uploads'), path.join(data, 'media', 'uploads')].map((d) => path.join(d, `${u.uploadId}.json`)).find((x) => fs.existsSync(x));
  check('the upload is kept', !!metaPath);
  const old = new Date(Date.now() - 60_000);
  fs.utimesSync(metaPath!, old, old);
  const l1 = (await call('GET', '/api/uploads')).body;
  check('the cut-off upload is listed', l1.unfinished.length === 1 && l1.unfinished[0].received === CH, l1);
  const b = await make('B');
  const r = (await call('POST', `/api/projects/${b}/uploads`, { name: 'IMG_1.mp4', size: file.length, sig, fresh: true })).body;
  check('picked again, it carries on', r.uploadId === u.uploadId && r.done?.length === 1, r);
  check('the empty project it left is gone', (await call('GET', `/api/projects/${a}`)).status === 404);
  await call('PUT', `/api/uploads/${u.uploadId}?offset=${CH}`, file.subarray(CH));
  const asset = (await call('POST', `/api/uploads/${u.uploadId}/complete`)).body;
  check('and becomes a video in the new project', asset.kind === 'video' && (await call('GET', `/api/projects/${b}`)).body.assets.length === 1, asset);

  // ---- the same video again, from the phone ----
  const c = await make('C');
  const files = () => fs.readdirSync(path.join(data, 'media')).filter((x) => x.endsWith('.mp4')).length;
  const before = files();
  const twin = (await call('POST', `/api/projects/${c}/uploads`, { name: 'IMG_1.mp4', size: second.length, sig: sign(second), fresh: true })).body;
  check('the same video is known, with no upload', twin.asset?.kind === 'video' && !twin.uploadId, twin);
  check('and takes no more space', files() === before, [before, files()]);
  check('it plays in the new project', (await call('POST', `/api/projects/${c}/ops`, { op: 'add_clip', args: { assetId: twin.asset.id } })).status < 500 && (await call('GET', `/api/projects/${c}`)).body.assets.length === 1);
  const l2 = (await call('GET', '/api/uploads')).body;
  check('the list shows it once', l2.videos.length === 1 && !l2.unfinished.length, l2);
  const d = await make('D');
  const re = await call('POST', `/api/projects/${d}/assets/reuse`, { projectId: l2.videos[0].projectId, assetId: l2.videos[0].assetId });
  check('and it can be chosen from the list', re.status === 200 && re.body.kind === 'video', re);
  await call('DELETE', `/api/projects/${b}`);
  check('deleting one project leaves the video of the others', fs.existsSync(re.body.path) && (await call('GET', '/api/uploads')).body.videos.length === 1);
  const diff = (await call('POST', `/api/projects/${d}/uploads`, { name: 'x.mp4', size: other.length, sig: sign(other) })).body;
  check('a different video goes up', !!diff.uploadId && !diff.asset);

  // ---- a restart ----
  await new Promise((r) => setTimeout(r, 500));
  const jobsFile = path.join(data, 'jobs.json');
  await stop();
  const base = { kind: 'smart', projectId: c, progress: 1, message: '', createdAt: new Date().toISOString(), auto: c };
  fs.writeFileSync(jobsFile, JSON.stringify([{ ...base, id: 'j_done', status: 'done', result: { kind: 'polish' } }, { ...base, id: 'j_mid', status: 'running', progress: 0.4 }]));
  await boot();
  const jobs = (await call('GET', '/api/jobs')).body as any[];
  check('finished work is remembered', jobs.find((j) => j.id === 'j_done')?.status === 'done', jobs);
  check('work that was cut says so', jobs.find((j) => j.id === 'j_mid')?.status === 'error' && /restarted/.test(jobs.find((j) => j.id === 'j_mid')?.error), jobs);

  // ---- the plan ----
  if (fs.existsSync('server/pro/autoedit.ts')) {
    process.env.STUDIO_DATA = data;
    const { autoPlan } = (await import('../server/pro/' + 'autoedit')) as any;
    const v = (id: string, duration: number, hasAudio = true, kind = 'video') => ({ id, name: `${id}.mov`, kind, duration, hasAudio, width: 1080, height: 1920, path: id });
    const plan = (assets: any[], want?: string) => autoPlan({ assets, tracks: [] }, want);
    const talk = [v('t', 177)];
    check('one talk stays one video in their own voice', plan(talk, 'one').kind === 'polish' && plan(talk, 'reel').kind === 'polish', [plan(talk, 'one').kind, plan(talk, 'reel').kind]);
    check('several short ones when asked', plan(talk, 'clips').kind === 'clips' && plan(talk).kind === 'clips');
    const withOwn = [...talk, v('p1', 0, false, 'image'), v('p2', 9), v('p3', 60), v('p4', 80)];
    check('their own pictures beside it do not change that', plan(withOwn, 'one').kind === 'polish' && plan(withOwn, 'one').main.assetId === 't');
    check('many clips are a story, and it is known that someone speaks', plan(withOwn, 'reel').kind === 'reel' && plan(withOwn, 'reel').speaks === true);
    check('a silent clip is a story', plan([v('s', 60, false)], 'one').kind === 'reel');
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
