// No black flash at a cut: real exports of clips that touch, with cuts off the frame grid, checked frame by frame.
// Needs ffmpeg on the PATH. Run: npm run test:cuts
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuv-cuts-'));
process.env.STUDIO_DATA = dir; // before the server modules are read
const { exportProject } = await import('../server/export');
const { newProject } = await import('../shared/ops');

let bad = 0;
const check = (ok: boolean, what: string) => {
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'FAIL', what);
};
const source = (rate: number, size: string) => {
  const file = path.join(dir, `s${rate}-${size}.mp4`);
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', `color=c=0x3080c0:s=${size}:r=${rate}:d=30`, '-f', 'lavfi', '-i', 'sine=f=300:d=30', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', file]);
  return file;
};
const none = { type: 'none', duration: 0.4 };
type Case = { name: string; fps: number; rate: number; size?: string; clip?: (i: number) => any };
const cases: Case[] = [
  { name: '30 fps, a third of the clips at 1.1x', fps: 30, rate: 30, clip: (i) => (i % 3 === 1 ? { speed: 1.1 } : {}) },
  { name: '60 fps project, 30 fps source, all at 1.1x', fps: 60, rate: 30, clip: () => ({ speed: 1.1 }) },
  { name: '60 fps project, 24 fps source', fps: 60, rate: 24 },
  { name: 'blurred background behind a wide picture', fps: 30, rate: 30, size: '640x160', clip: () => ({ backdrop: 'blur' }) },
  { name: 'keyframed zoom on every clip', fps: 30, rate: 30, clip: () => ({ keyframes: [{ t: 0, x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1 }, { t: 0.5, x: 0.5, y: 0.5, scale: 1.15, rotation: 0, opacity: 1, ease: 'inout' }] }) },
  { name: 'blend mode (screen)', fps: 30, rate: 30, clip: () => ({ blend: 'screen' }) },
];
// One case only: npx tsx scripts/test-export-cuts.ts blend
for (const c of cases.filter((x) => !process.argv[2] || x.name.includes(process.argv[2]))) {
  const p: any = newProject('cuts', 640, 360, c.fps);
  p.assets = [{ id: 'a1', name: 's', kind: 'video', path: source(c.rate, c.size || '640x360'), duration: 30, width: Number((c.size || '640').split('x')[0]), height: Number((c.size || '640x360').split('x')[1]), fps: c.rate, hasAudio: true }];
  const clips: any[] = [];
  let at = 0;
  let from = 0.137;
  for (let i = 0; i < 24; i++) {
    const extra = c.clip?.(i) || {};
    const read = 0.6 + ((i * 37) % 11) / 23;
    const duration = read / (extra.speed || 1);
    clips.push({ id: `c${i}`, type: 'video', assetId: 'a1', name: 'c', start: at, duration, in: from, speed: 1, volume: 1, muted: false, transform: { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1 }, fx: { brightness: 1, contrast: 1, saturation: 1, blur: 0 }, tin: none, tout: none, ...extra });
    at += duration;
    from += read + 0.1;
  }
  p.tracks = [{ id: 't1', kind: 'video', name: 'v', muted: false, hidden: false, clips }];
  const r: any = await exportProject(p, { quality: 'draft', filename: 'cuts' }, 'http://127.0.0.1:1', () => {});
  // Every frame's mean brightness (centre strip): the source is one flat colour, so a frame darker than its own
  // second of video is a hole or a half-drawn frame. (Against its neighbours: many blend layers drift by a shade.)
  const raw = spawnSync('ffmpeg', ['-v', 'error', '-i', r.file, '-vf', 'crop=iw/4:ih/8,scale=1:1:flags=area,format=gray', '-f', 'rawvideo', '-'], { maxBuffer: 1e8 }).stdout;
  const frames = [...raw];
  const around = (i: number) => frames.slice(Math.max(0, i - 15), i + 16).sort((x, y) => x - y);
  const holes = frames.map((v, i) => [v, i]).filter(([v, i]) => v < around(i)[around(i).length >> 1] - 12);
  check(frames.length >= Math.floor(at * c.fps) - 1 && holes.length === 0, `${c.name}: ${frames.length} frames, 23 cuts, ${holes.length} dark${holes.length ? ` (frames ${holes.slice(0, 6).map(([, i]) => i).join(', ')})` : ''}`);
}
fs.rmSync(dir, { recursive: true, force: true });
console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
