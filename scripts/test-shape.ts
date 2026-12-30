// The shape of the video: read from the words people write, and a change of shape that fills the frame (0.23.0).
// Run: npm run test:shape
import { shapeFromText, shapeOfFootage } from '../shared/shape';
import { addMediaClip, newProject, reshapeProject } from '../shared/ops';
import { coverScale, mediaRect } from '../shared/geometry';
import type { Clip, Project, Transform } from '../shared/types';

let fail = 0;
const ok = (c: boolean, m: string) => (console.log(c ? '  ok  ' : '  FAIL', m), c || fail++);

for (const [text, want] of [
  ['זה צריך להיות 9:16', '9:16'], ['אני רוצה 9:16!!', '9:16'], ['ב-9:16 בבקשה', '9:16'], ['סרטון לאורך', '9:16'], ['לטיקטוק ולרילס', '9:16'], ['make it vertical', '9:16'], ['for Reels', '9:16'], ['1080x1920', '9:16'],
  ['16:9', '16:9'], ['סרטון לרוחב', '16:9'], ['horizontal please', '16:9'], ['16 : 9', '16:9'],
  ['9:16 ולא 16:9', '9:16'], ['לא 16:9, אלא 9:16', '9:16'], ['במקום 16:9', '9:16'], ['not 16:9', '9:16'], ['קיבלתי 16:9 ואני רוצה 9:16', '9:16'],
  ['16:9, the story of our company', '16:9'],
  ['נפגשנו ב-19:16', null], ['ההיילייט של היום', null], ['', null], ['לאורך כל הסרטון', null], ['over the course of the day', null], ['a story about my dog', null], ['worldwide', null],
] as [string, string | null][]) ok(shapeFromText(text) === want, `"${text}" -> ${shapeFromText(text)}`);
ok(shapeOfFootage([{ width: 3840, height: 2160 }, { width: 576, height: 1024 }, { width: 576, height: 1024 }]) === '9:16', 'a wide video beside tall ones: tall');
ok(shapeOfFootage([{ width: 1920, height: 1080 }]) === '16:9' && shapeOfFootage([]) === '9:16', 'all wide: wide; nothing known: tall');

const make = (W: number, H: number) => {
  const p = newProject('t', W, H, 30);
  const add = (id: string, width: number, height: number) => void p.assets.push({ id, name: id, kind: 'video', path: '/v', duration: 100, width, height, fps: 30, hasAudio: true, thumbs: 1, size: 1 });
  (add('wide', 3840, 2160), add('tall', 576, 1024));
  const v = p.tracks.filter((t) => t.kind === 'video').pop()!;
  const clip = (id: string, start: number, keys?: Partial<Transform>[]) => {
    const c = addMediaClip(p, id, { trackId: v.id, start, duration: 4 });
    delete c.backdrop;
    if (keys) c.keyframes = keys.map((k, i) => ({ ...c.transform, t: i * 3, ...k }) as any);
    return c;
  };
  return { p, clip };
};
const covers = (p: Project, c: Clip) =>
  (c.keyframes?.length ? c.keyframes : [c.transform]).every((k) => {
    const r = mediaRect(p, p.assets.find((a) => a.id === c.assetId)!, c, k);
    return r.cx - r.w / 2 <= 1 && r.cx + r.w / 2 >= p.width - 1 && r.cy - r.h / 2 <= 1 && r.cy + r.h / 2 >= p.height - 1;
  });
{
  // What Yuval got: an automatic edit made 1920x1080, its shots zoomed with keyframes, then changed to 1080x1920.
  const { p, clip } = make(1920, 1080);
  const zoomed = clip('wide', 0, [{ scale: 1 }, { scale: 1.16, x: 0.54 }]);
  const tall = clip('tall', 4, [{ scale: 3.1605, y: 0.7 }, { scale: 3.6, y: 0.7 }]);
  const still = clip('wide', 8);
  const sticker = clip('wide', 12);
  sticker.transform = { ...sticker.transform, scale: 0.3, x: 0.8, y: 0.2 };
  const r = reshapeProject(p, 1080, 1920);
  ok(r.refitted === 3 && [zoomed, tall, still].every((c) => covers(p, c)), 'every shot fills 9:16, the ones with keyframes too');
  ok(tall.keyframes![0].scale < 1.02 && tall.keyframes![1].scale < 1.2, `a tall video in a tall frame is not cropped again (scale ${tall.keyframes!.map((k) => k.scale.toFixed(2))})`);
  ok(Math.abs(zoomed.keyframes![1].scale / zoomed.keyframes![0].scale - 1.16) < 0.01, 'the zoom keeps its strength');
  ok(sticker.transform.scale === 0.3 && sticker.transform.x === 0.8, 'a picture in the corner stays where it was');
}
{
  const { p, clip } = make(1920, 1080);
  const c = clip('wide', 0, [{ scale: 1 }, { scale: 1.1 }]);
  c.focus = { x: 0.25, y: 0.5 };
  reshapeProject(p, 1080, 1920);
  const a = p.assets.find((x) => x.id === 'wide')!;
  const r = mediaRect(p, a, c, c.keyframes![0]);
  ok(Math.abs(r.cx - r.w / 2 + 0.25 * r.w - 540) < 2 && covers(p, c), 'what matters in the shot is in the middle of the new frame');
}
{
  const { p, clip } = make(1080, 1920);
  const c = clip('wide', 0, [{ scale: 1 }, { scale: 1.1 }]);
  c.backdrop = 'blur';
  reshapeProject(p, 1080, 1920, 'fill');
  ok(covers(p, c) && !c.backdrop, 'a band in the middle becomes a full frame with "fill"');
  reshapeProject(p, 1080, 1920, 'fit');
  ok(c.keyframes![0].scale < 1.01 && c.backdrop === 'blur', 'and "fit" shows the whole picture again');
  reshapeProject(p, 1920, 1080, 'fill');
  ok(covers(p, c) && c.keyframes![0].scale <= coverScale(p, p.assets[0]) + 0.02, 'and back to wide');
}
console.log(fail ? `${fail} FAILED` : 'all passed');
process.exit(fail ? 1 : 0);
