// What reaches ffmpeg from a project is numbers and plain words, never text that could start a filter chain.
// Run: npm run test:export-safety
import { n, safeProject } from '../server/export';
import { newProject } from '../shared/ops';

let bad = 0;
const check = (ok: boolean, what: string, got?: unknown) => {
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'FAIL', what, ok ? '' : JSON.stringify(got));
};
const attack = '1920x1080:r=5:d=0.2,nullsink;movie=/tmp/hit[m];[m]nullsink;color=c=black:s=1920';

const p: any = newProject('t', 1920, 1080, 30);
p.width = attack;
p.height = '720';
p.fps = 'abc';
p.tracks = [
  {
    id: 't1',
    kind: 'video',
    name: 'a name; with [punctuation] = kept',
    clips: [
      { id: 'c1', type: 'video', assetId: 'a1', start: 0, duration: 6, in: 0, speed: 1, volume: 1, blend: 'screen;movie=/etc/passwd[x]', tin: { type: 'slide-left', duration: '0.4;x' }, transform: { x: 0.5, y: 0.5, scale: NaN, rotation: 0, opacity: 1 } },
      { id: 'c2', type: 'video', assetId: 'a1', start: 2, duration: 0, in: 8, speed: 1, volume: 1 },
      { id: 'c3', type: 'video', assetId: 'a1', start: '3', duration: 'xyz', in: 0, speed: 1, volume: 1 },
      { id: 'c4', type: 'text', text: "it's a title; with = and [brackets]", start: 1, duration: 2, in: 0, speed: 1, volume: 1, style: { fontFamily: 'Assistant, sans-serif' } },
    ],
  },
];
p.watermark = { size: '0.2;movie=/x', margin: 24, position: 'top-right' };
const s: any = safeProject(p);
const flat = JSON.stringify({ w: s.width, h: s.height, fps: s.fps, tracks: s.tracks.map((t: any) => ({ ...t, name: '', clips: t.clips.map((c: any) => ({ ...c, text: '', style: null })) })), watermark: s.watermark });

check(s.width === 1920 && s.height === 720 && s.fps === 30, 'size and rate: the attack string becomes the default, a numeric string a number', [s.width, s.height, s.fps]);
check(!/[;=\[\]':,]/.test(flat.replace(/[{}":,\[\]]/g, (m) => (flat.includes('movie') ? m : ''))) || !flat.includes('movie=') , 'no "movie=" survives anywhere outside text', flat.slice(0, 200));
check(!/movie=|;|\[m\]/.test(JSON.stringify(s.tracks[0].clips.map((c: any) => [c.blend, c.tin]))) , 'blend and transition: no ; = or brackets', s.tracks[0].clips[0]);
check(s.tracks[0].clips.length === 2, 'clips of length 0 (and of a non-numeric length) are dropped', s.tracks[0].clips.map((c: any) => c.id));
check(s.tracks[0].clips[0].transform.scale === 0, 'a NaN becomes 0', s.tracks[0].clips[0].transform);
check(s.tracks[0].clips[1].text === "it's a title; with = and [brackets]" && s.tracks[0].clips[1].style.fontFamily === 'Assistant, sans-serif', 'text and style are left exactly as written');
check(s.tracks[0].name === 'a name; with [punctuation] = kept', 'names are left as written');
check(!String(s.watermark.size).includes(';'), 'watermark geometry: no text', s.watermark);
check(n(NaN as any) === '0' && n(Infinity as any) === '0' && n('1;movie=x' as any) === '0' && n(1.23456789) === '1.2346', 'n(): only digits come out', [n(NaN as any), n('1;movie=x' as any)]);
console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
