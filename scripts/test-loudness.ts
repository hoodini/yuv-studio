// The sound of an export is at the level the networks play at: real exports of quiet, loud and silent projects, measured.
// Needs ffmpeg on the PATH. Run: npm run test:loudness
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuv-loud-'));
process.env.STUDIO_DATA = dir; // before the server modules are read
const { exportProject } = await import('../server/export');
const { gainFor } = await import('../server/loudness');
const { newProject } = await import('../shared/ops');

let bad = 0;
const check = (ok: boolean, what: string) => {
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'FAIL', what);
};

check(gainFor(-20) === 6, 'a quiet mix goes up by the difference');
check(gainFor(-9) === -5, 'a loud mix goes down');
check(gainFor(-14.1) === 0, 'a mix already there is left alone');
check(gainFor(null) === 0 && gainFor(-60) === 0 && gainFor(-Infinity) === 0, 'silence and room noise are not raised');
check(gainFor(-40) === 15, 'never more than 15 dB');

const measure = (file: string) => {
  const e = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-vn', '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const of = (re: RegExp) => Number([...e.matchAll(re)].pop()?.[1] ?? NaN);
  return { lufs: of(/I:\s+(-?[\d.]+) LUFS/g), peak: of(/Peak:\s+(-?[\d.]+|-inf) dBFS/g) };
};
const seconds = (file: string, stream: string) => Number(execFileSync('ffprobe', ['-v', 'error', '-select_streams', stream, '-show_entries', 'stream=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' }));
/** Bursts of noise like syllables, without the highest tones (speech has few, and a draft's AAC drops them), with a sharp click every two seconds: peaks far above the average, as in speech. */
const source = (name: string, gain: number) => {
  const file = path.join(dir, `${name}.wav`);
  const expr = `${gain}*((random(0)-0.5)*0.8*(0.55+0.45*sin(2*PI*3*t))+0.8*lt(mod(t,2),0.002))`;
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', `aevalsrc='${expr}|${expr}':s=48000:d=12`, '-af', 'lowpass=f=4000,lowpass=f=4000', '-c:a', 'pcm_f32le', file]);
  return file;
};
const none = { type: 'none', duration: 0.4 };
const project = (files: string[], volume = 1) => {
  const p: any = newProject('loud', 320, 180, 30);
  p.assets = files.map((f, i) => ({ id: `a${i}`, name: 's', kind: 'audio', path: f, duration: 12, hasAudio: true }));
  p.tracks = files.map((_, i) => ({ id: `t${i}`, kind: 'audio', name: 'a', muted: false, hidden: false, clips: [{ id: `c${i}`, type: 'audio', assetId: `a${i}`, name: 'c', start: 0, duration: 12, in: 0, speed: 1, volume, muted: false, transform: { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1 }, fx: { brightness: 1, contrast: 1, saturation: 1, blur: 0 }, tin: none, tout: none }] }));
  return p;
};
const quiet = source('quiet', 0.35);
const loud = source('loud', 1);
const silence = source('silence', 0);
const out = async (p: any, opts: any = {}) => (await exportProject(p, { quality: 'draft', filename: 'loud', ...opts }, 'http://127.0.0.1:1', () => {})) as any;
const near = (v: number) => Math.abs(v + 14) <= 1;
const say = (m: { lufs: number; peak: number }) => `(${m.lufs} LUFS, peak ${m.peak})`;

try {
  const before = measure(quiet).lufs;
  let r = await out(project([quiet]));
  let m = measure(r.file);
  check(before < -20 && near(m.lufs), `a quiet project comes out at -14, from ${before} ${say(m)}`);
  check(m.peak <= -0.5, `and its peaks stay under full scale ${say(m)}`);
  check(near(r.loudness), `the result says how loud it is (${r.loudness})`);
  check(Math.abs(seconds(r.file, 'v:0') - 12) < 0.1 && Math.abs(seconds(r.file, 'a:0') - 12) < 0.1, 'picture and sound are both the full length');

  m = measure((await out(project([loud, loud, loud]), { audio: 'lossless' })).file);
  check(near(m.lufs) && m.peak <= -1, `three loud layers together, lossless ${say(m)}`);

  r = await out(project([quiet]), { start: 3, end: 8 });
  m = measure(r.file);
  check(near(m.lufs) && Math.abs(seconds(r.file, 'a:0') - 5) < 0.1 && Math.abs(seconds(r.file, 'v:0') - 5) < 0.1, `a part of the timeline ${say(m)}`);

  m = measure((await out(project([quiet]), { loudness: 'keep' })).file);
  check(Math.abs(m.lufs - before) < 1, `loudness 'keep' leaves it as mixed ${say(m)}`);

  r = await out(project([silence]));
  check(r.loudness === null && fs.statSync(r.file).size > 0, 'a silent project is exported, and stays silent');
  r = await out(project([quiet]), { start: 1, end: 1.2 });
  check(fs.statSync(r.file).size > 0, 'a fifth of a second, too short to measure, is exported');
  check(!fs.readdirSync(path.join(dir, 'tmp')).length, 'no working files are left behind');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log(bad ? `${bad} failed` : 'all good');
process.exit(bad ? 1 : 0);
