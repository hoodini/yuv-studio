// What sits on a piece of footage goes with it: copy, paste, drag, push, delete (shared/linked.ts).
import { addMediaClip, addTrack, newProject, splitAt } from '../shared/ops';
import { baseTrack, companions, copyClips, deleteLinked, moveLinked, pasteClips, restorePoint, trimLinked } from '../shared/linked';
import type { Project } from '../shared/types';
import { clipEnd } from '../shared/types';

let failed = 0;
const ok = (name: string, pass: boolean, more: unknown = '') => (console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}`, pass ? '' : JSON.stringify(more)), pass || failed++);
const near = (a: number, b: number) => Math.abs(a - b) < 0.02;

/** Four pieces of 10 s; every second a caption that names its second of the source; a sound at 12; music under all. */
function make(): Project {
  const p = newProject('t', 1080, 1920, 30);
  p.tracks = [];
  p.assets.push({ id: 'v', kind: 'video', name: 'v', duration: 40, width: 1080, height: 1920, hasAudio: true, thumbs: 1 } as any, { id: 's', kind: 'audio', name: 's', duration: 1, hasAudio: true } as any, { id: 'm', kind: 'audio', name: 'm', duration: 40, hasAudio: true } as any);
  const v = addTrack(p, 'video');
  const c = addTrack(p, 'caption');
  const s = addTrack(p, 'audio', 'SFX');
  const m = addTrack(p, 'audio', 'Music');
  const first = addMediaClip(p, 'v', { trackId: v.id, start: 0 });
  for (const t of [10, 20, 30]) splitAt(p, t, v.clips.map((x) => x.id));
  void first;
  for (let i = 0; i < 40; i++) c.clips.push({ ...JSON.parse(JSON.stringify(v.clips[0])), id: `c_${i}`, type: 'caption', assetId: undefined, text: String(i), name: String(i), start: i + 0.1, duration: 0.8, in: 0, words: [{ text: String(i), t0: 0, t1: 0.7 }] });
  addMediaClip(p, 's', { trackId: s.id, start: 12 });
  addMediaClip(p, 'm', { trackId: m.id, start: 0 });
  return p;
}
const V = (p: Project) => baseTrack(p)!.clips;
const caps = (p: Project) => p.tracks.filter((t) => t.kind === 'caption').flatMap((t) => t.clips);
/** Every caption is over the moment of the source it names, and none lies on another. */
const sync = (p: Project) => caps(p).every((c) => V(p).some((v) => c.start > v.start - 0.02 && c.start < clipEnd(v) && near(v.in + c.start - v.start, Number(c.text) + 0.1))) && caps(p).sort((a, b) => a.start - b.start).every((c, i, l) => !i || clipEnd(l[i - 1]) <= c.start + 0.01);
const sfx = (p: Project) => p.tracks.find((t) => t.name === 'SFX')!.clips.map((c) => c.start);
const solid = (p: Project) => V(p).every((v, i, l) => (i ? near(clipEnd(l[i - 1]), v.start) : near(v.start, 0)));

{
  const p = make();
  const two = V(p)[1].id;
  ok('a piece knows its captions and sound, not the music', companions(p, [two]).length === 11, companions(p, [two]));
  const f = copyClips(p, [two]);
  ok('the copy holds them', f.pieces.length === 12 && f.duration === 10, f.pieces.length);
  pasteClips(p, f, 0);
  ok('pasted at the start: 5 pieces, 50 captions', V(p).length === 5 && caps(p).length === 50 && V(p)[0].in === 10, [V(p).length, caps(p).length]);
  ok('everything is still in sync', sync(p));
  ok('the sound was copied and the first one moved', sfx(p).length === 2 && near(sfx(p)[0], 2) && near(sfx(p)[1], 22), sfx(p));
  ok('the music did not move or split', p.tracks.find((t) => t.name === 'Music')!.clips.length === 1 && p.tracks.find((t) => t.name === 'Music')!.clips[0].start === 0);
  ok('no new caption layer was made', p.tracks.filter((t) => t.kind === 'caption').length === 1);
}
{
  const p = make();
  pasteClips(p, copyClips(p, [V(p)[3].id]), 15);
  ok('pasted in the middle of a piece: it is split, in sync', V(p).length === 6 && sync(p) && solid(p), V(p).map((v) => [v.start, v.in]));
  const q = make();
  pasteClips(q, copyClips(q, [V(q)[0].id]), 10.05);
  ok('next to an edge it goes at the edge', V(q).length === 5 && near(V(q)[1].start, 10) && sync(q));
  const r = make();
  pasteClips(r, copyClips(r, [V(r)[0].id]), 60);
  ok('after the end nothing moves', near(V(r)[4].start, 60) && V(r)[3].start === 30 && caps(r).length === 50);
  const u = make();
  pasteClips(u, copyClips(u, [V(u)[0].id, V(u)[2].id]), 40);
  ok('two pieces are put one after the other', near(V(u)[5].start, 50) && sync(u), V(u).map((v) => v.start));
}
{
  const p = make();
  const f = copyClips(p, [V(p)[1].id]);
  deleteLinked(p, [V(p)[1].id], { ripple: true });
  ok('cut: its captions and sound go, the rest closes in sync', V(p).length === 3 && caps(p).length === 30 && sfx(p).length === 0 && sync(p) && solid(p));
  pasteClips(p, f, 20);
  ok('and pasted elsewhere', V(p).length === 4 && caps(p).length === 40 && sync(p) && solid(p) && near(sfx(p)[0], 22), sfx(p));
}
for (const by of [-12, -6, -3, 0.5, 4, 6, 12, 18, 27]) {
  const p = make();
  const id = V(p)[1].id;
  moveLinked(p, [id], by, { ripple: true });
  ok(`a drag of ${by} s keeps everything in sync, without a hole`, sync(p) && (solid(p) || by >= 27) && caps(p).length === 40, V(p).map((v) => [v.start, v.in]));
}
{
  const p = make();
  moveLinked(p, [V(p)[1].id], -7, { ripple: true });
  ok('dragged back past the middle it takes the first place', V(p)[0].in === 10);
  const q = make();
  moveLinked(q, ['c_5'], 0.5, { ripple: true });
  const at = (n: number) => caps(q).find((c) => c.id === `c_${n}`)!.start;
  ok('a caption pushes only what is in its way', near(at(5), 5.6) && near(at(6), 6.4) && near(at(7), 7.2) && near(at(20), 20.1), [at(5), at(6), at(7), at(12)]);
  deleteLinked(q, ['c_1'], { ripple: true });
  ok('taking out a caption does not pull the others', near(at(20), 20.1));
  const r = make();
  pasteClips(r, copyClips(r, ['c_1', 'c_2']), 5);
  ok('captions pasted over captions get a layer of their own', r.tracks.filter((t) => t.kind === 'caption').length === 2 && caps(r).length === 42 && V(r).length === 4);
  const o = make();
  moveLinked(o, [V(o)[1].id], 12, { ripple: true, link: false });
  ok('switched off, the captions stay', near(caps(o).find((c) => c.id === 'c_12')!.start, 12.1));
  let said = '';
  try {
    pasteClips(newProject('x'), copyClips(o, [V(o)[0].id]), 0);
  } catch (e: any) {
    said = e.message;
  }
  ok('a file that is not in the project is said', /not in this project/.test(said));
}
// ---- pulling an edge brings back what was cut, and everything makes room
/** The second piece loses its last 4 s and the third its first 2 s, with their captions: a removed pause. */
function gapped() {
  const p = make();
  const [, b, c] = V(p).map((x) => x.id);
  trimLinked(p, b, 'end', 16, { ripple: true });
  trimLinked(p, c, 'start', 18, { ripple: true });
  return { p, b, c };
}
{
  const { p, b, c } = gapped();
  ok('shortening closes, in sync', solid(p) && sync(p) && caps(p).length === 34 && near(clipEnd(V(p)[3]), 34), [V(p).map((v) => [v.start, v.in, v.duration]), caps(p).length]);
  ok('the restore point is what was cut between them', near(restorePoint(p, b, 'end')!, 22) && near(restorePoint(p, c, 'start')!, 10), [restorePoint(p, b, 'end'), restorePoint(p, c, 'start')]);
  trimLinked(p, b, 'end', 22, { ripple: true });
  ok('a longer end pushes the rest with its captions', solid(p) && sync(p) && near(V(p)[1].duration, 12) && near(V(p)[2].start, 22) && near(clipEnd(V(p)[3]), 40), V(p).map((v) => [v.start, v.in, v.duration]));
  ok('and the captions that were cut off with it are back', caps(p).length === 38 && !V(p)[1].aside, [caps(p).length, V(p)[1].aside?.length]);
  ok('the music did not move', p.tracks.find((t) => t.name === 'Music')!.clips[0].start === 0);
}
{
  const { p, c } = gapped();
  trimLinked(p, c, 'start', 10, { ripple: true });
  ok('a longer start pushes too, its own captions as well', solid(p) && sync(p) && near(V(p)[2].start, 16) && near(V(p)[2].in, 16) && near(clipEnd(V(p)[3]), 40), V(p).map((v) => [v.start, v.in, v.duration]));
}
{
  const p = make();
  const a = V(p)[0].id;
  trimLinked(p, a, 'start', 3, { ripple: true });
  ok('the first clip, shorter at its start', solid(p) && sync(p) && near(V(p)[0].in, 3) && near(sfx(p)[0], 9), [V(p).map((v) => [v.start, v.in]), sfx(p)]);
  trimLinked(p, a, 'start', -9, { ripple: true });
  ok('with its captions', caps(p).length === 40, caps(p).length);
  ok('and back to the beginning of the file, from time 0', solid(p) && sync(p) && near(V(p)[0].in, 0) && near(V(p)[0].duration, 10) && near(sfx(p)[0], 12), V(p).map((v) => [v.start, v.in, v.duration]));
}
{
  const p = make();
  trimLinked(p, V(p)[1].id, 'end', 16, { ripple: false });
  ok('with Close gaps off the place stays', near(V(p)[2].start, 20) && caps(p).length === 40);
  trimLinked(p, V(p)[1].id, 'end', 23, { ripple: false });
  ok('growing fills the free time first, then pushes', near(V(p)[2].start, 23) && solid(p), V(p).map((v) => v.start));
  trimLinked(p, V(p)[3].id, 'end', 99, {});
  ok('never past the end of the file', near(V(p)[3].in + V(p)[3].duration, 40), V(p)[3]);
}
{
  const p = make();
  const s = p.tracks.find((t) => t.name === 'SFX')!;
  p.assets.find((x) => x.id === 's')!.duration = 5;
  s.clips[0].duration = 2;
  s.clips.push({ ...JSON.parse(JSON.stringify(s.clips[0])), id: 's2', start: 14, in: 3, duration: 2 }, { ...JSON.parse(JSON.stringify(s.clips[0])), id: 's3', start: 30, duration: 2 });
  trimLinked(p, s.clips[0].id, 'end', 15);
  ok('a sound pushes only what is in its way', sfx(p).join() === '12,15,30' && solid(p), sfx(p));
}
{
  // A long extra clip on a layer below does not become the footage: the captions still follow the talk.
  const p = make();
  const low = addTrack(p, 'video', 'Low');
  addMediaClip(p, 'v', { trackId: low.id, start: 0 });
  low.clips[0].duration = 7;
  p.tracks = [...p.tracks.filter((t) => t !== low), low];
  ok('the footage is the layer that covers the most', V(p).length === 4 && sync(p), V(p).length);
}
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
