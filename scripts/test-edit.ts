// Checks insert-drag and speed changes (shared/ops.ts): clips make room the way an editor user expects.
// Run: npm run test:edit
import { OPS, closeGap, moveClips, moveKeyframes, setKeyframe, sharedGaps, addCaption, addMediaClip, addTextClip, addTrack, copyCaptionTrack, insertClip, moveClipToNewTrack, newProject, placeClip, setCaptionPreset, setCaptionTexts, setClipSpeed, trimClip, updateClip } from '../shared/ops';
import { applyStarter } from '../shared/starters';
import { audioFades } from '../shared/types';
import { isAnimating } from '../shared/renderText';
import type { Project } from '../shared/types';

let fail = 0;
const ok = (c: boolean, m: string) => (console.log(c ? '  ok  ' : '  FAIL', m), c || fail++);
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

function base() {
  const p = newProject('t', 1920, 1080, 30);
  p.assets.push({ id: 'a', name: 'v.mp4', kind: 'video', path: '/v', duration: 100, width: 1920, height: 1080, fps: 30, hasAudio: true, thumbs: 1, size: 1 });
  const v1 = p.tracks.filter((t) => t.kind === 'video')[1];
  const ids = [0, 4, 8].map((s) => addMediaClip(p, 'a', { trackId: v1.id, start: s, duration: 4 }).id);
  return { p, v1, ids };
}
const layout = (p: Project, trackId: string) =>
  p.tracks
    .find((t) => t.id === trackId)!
    .clips.map((c) => `${c.id.slice(-3)}@${c.start}`)
    .join(' ');
const order = (p: Project, trackId: string, ids: string[]) => p.tracks.find((t) => t.id === trackId)!.clips.map((c) => ids.indexOf(c.id) + 1).join('');

{
  // Drag the third clip onto the first half of the first: it goes in at 0, the others move right, its old place closes.
  const { p, v1, ids } = base();
  const from = { trackId: v1.id, start: 8 };
  placeClip(p, ids[2], 0.5, v1.id);
  insertClip(p, ids[2], 0, { trackId: v1.id, ripple: true, from });
  ok(order(p, v1.id, ids) === '312' && layout(p, v1.id).endsWith('@8'), `3 dragged to the front: order ${order(p, v1.id, ids)} (${layout(p, v1.id)})`);
}
{
  // Drag the first clip onto the second half of the second: it goes after it.
  const { p, v1, ids } = base();
  const from = { trackId: v1.id, start: 0 };
  placeClip(p, ids[0], 6, v1.id);
  insertClip(p, ids[0], 8, { trackId: v1.id, ripple: true, from });
  const starts = p.tracks.find((t) => t.id === v1.id)!.clips.map((c) => c.start).join(',');
  ok(order(p, v1.id, ids) === '213' && starts === '0,4,8', `1 dragged after 2: order ${order(p, v1.id, ids)}, starts ${starts}`);
}
{
  // Without Close gaps the old place stays empty, but the insert still pushes.
  const { p, v1, ids } = base();
  insertClip(p, ids[2], 0, { trackId: v1.id, ripple: false, from: { trackId: v1.id, start: 8 } });
  const starts = p.tracks.find((t) => t.id === v1.id)!.clips.map((c) => c.start).join(',');
  ok(order(p, v1.id, ids) === '312' && starts === '0,4,8', `no ripple: starts ${starts}`);
}
{
  // To another layer: the clips there make room, the source layer closes its gap.
  const { p, v1, ids } = base();
  const v2 = p.tracks.filter((t) => t.kind === 'video')[0];
  const x = addMediaClip(p, 'a', { trackId: v2.id, start: 0, duration: 4 }).id;
  insertClip(p, ids[1], 1, { trackId: v2.id, ripple: true, from: { trackId: v1.id, start: 4 } });
  const top = p.tracks.find((t) => t.id === v2.id)!.clips.map((c) => `${c.id === x ? 'x' : 'm'}@${c.start}`).join(' ');
  const low = p.tracks.find((t) => t.id === v1.id)!.clips.map((c) => c.start).join(',');
  ok(top === 'm@0 x@4' && low === '0,4', `to another layer: top ${top}, below ${low}`);
}
{
  // Free space: no push when the clip fits.
  const { p, v1, ids } = base();
  insertClip(p, ids[0], 20, { trackId: v1.id, ripple: false, from: { trackId: v1.id, start: 0 } });
  ok(layout(p, v1.id).split(' ').map((x) => x.split('@')[1]).join(',') === '4,8,20', 'dropped in empty space: nothing else moves');
}
{
  // Slower: the clip gets longer and pushes the rest. Faster with Close gaps: they follow it.
  const { p, v1 } = base();
  const first = p.tracks.find((t) => t.id === v1.id)!.clips[0].id;
  const q = clone(p);
  setClipSpeed(p, first, 0.5, true);
  const s1 = p.tracks.find((t) => t.id === v1.id)!.clips.map((c) => `${c.start}+${c.duration}`).join(' ');
  ok(s1 === '0+8 8+4 12+4', `0.5x pushes: ${s1}`);
  setClipSpeed(q, first, 2, true);
  const s2 = q.tracks.find((t) => t.id === v1.id)!.clips.map((c) => `${c.start}+${c.duration}`).join(' ');
  ok(s2 === '0+2 2+4 6+4', `2x pulls in: ${s2}`);
}
{
  // A new layer above every video layer, or below them all.
  const { p, ids } = base();
  const t = moveClipToNewTrack(p, ids[0], 'above');
  const vids = p.tracks.filter((x) => x.kind === 'video');
  ok(vids[0] === t && t.clips[0]?.id === ids[0], `new layer above: it is the top video layer (${vids.map((x) => x.name).join(', ')})`);
  const b = moveClipToNewTrack(p, ids[1], 'below');
  const vids2 = p.tracks.filter((x) => x.kind === 'video');
  ok(vids2[vids2.length - 1] === b, `new layer below: it is the lowest video layer (${vids2.map((x) => x.name).join(', ')})`);
}
{
  // Translated captions keep their times; a copy for two languages sits one line higher.
  const p = newProject('t', 1920, 1080, 30);
  const cap = p.tracks.find((x) => x.kind === 'caption') || addTrack(p, 'caption');
  addCaption(p, 0, 'שלום לכולם', 2, cap.id);
  addCaption(p, 2, 'מה שלומך', 2, cap.id);
  const copy = copyCaptionTrack(p, cap.id, 'Captions (English)');
  setCaptionTexts(p, copy.id, ['Hello everyone', 'How are you doing'], 'en');
  const c = copy.clips[1];
  ok(
    copy.clips.map((x) => x.start).join(',') === '0,2' && c.words!.length === 4 && Math.abs(c.words![3].t1 - 2) < 1e-6 && cap.clips[0].text === 'שלום לכולם' && copy.lang === 'en',
    `translation keeps times, spreads the words, leaves the original (${copy.clips.map((x) => x.text).join(' / ')})`,
  );
  ok((copy.transform!.y ?? 0) < (cap.transform?.y ?? 0.8) && p.tracks.indexOf(copy) < p.tracks.indexOf(cap), `the copy is above the original (y ${copy.transform!.y?.toFixed(2)})`);
}
{
  // A brand kit restyles captions and titles (keeping sizes people set), new ones follow it, and an intro moves the edit.
  const { p } = base();
  p.assets.push({ id: 'bg', name: 'card', kind: 'image', path: '/bg', duration: 0, width: 1920, height: 1080, hasAudio: false, thumbs: 1, size: 1 });
  p.assets.push({ id: 'logo', name: 'logo', kind: 'image', path: '/logo', duration: 0, width: 512, height: 512, hasAudio: false, thumbs: 1, size: 1 });
  const cap = addTrack(p, 'caption');
  setCaptionPreset(p, cap.id, 'marker');
  const title = addTextClip(p, { preset: 'cta', text: 'Go', start: 1 });
  title.style!.fontSize = 77;
  const brand = { name: 'Acme', colors: { primary: '#112233', accent: '#FFCC00', light: '#FFFFFF', dark: '#000000' }, fonts: { heading: 'Anton', body: 'Inter' }, captionPreset: 'glass', cta: 'Buy now' };
  const r = OPS.set_brand_style(p, { brand }) as any;
  ok(r.titles === 1 && cap.style!.highlightColor === '#FFCC00' && cap.style!.fontFamily === 'Inter', `captions take the accent and body font (${cap.style!.highlightColor}, ${cap.style!.fontFamily})`);
  ok(title.style!.bgColor === '#112233' && title.style!.fontSize === 77 && title.style!.color === '#FFFFFF', `the button takes the primary, keeps its size 77 (${title.style!.bgColor}, ${title.style!.fontSize})`);
  const big = addTextClip(p, { preset: 'title', text: 'Hi', start: 6 });
  ok(big.style!.fontFamily === 'Anton' && big.style!.fontWeight === 400 && big.preset === 'title', `a new title uses the heading font in its one weight (${big.style!.fontFamily} ${big.style!.fontWeight})`);
  const firstStart = p.tracks.flatMap((t) => t.clips).filter((c) => c.type === 'video').reduce((m, c) => Math.min(m, c.start), Infinity);
  const out = OPS.add_bumper(p, { kind: 'intro', backgroundAssetId: 'bg', logoAssetId: 'logo', duration: 2 }) as any;
  const moved = p.tracks.flatMap((t) => t.clips).filter((c) => c.assetId === 'a').reduce((m, c) => Math.min(m, c.start), Infinity);
  const bgTrack = p.tracks.find((t) => t.name === 'Brand background')!;
  const firstMain = p.tracks.findIndex((t) => t.kind === 'video' && t.clips.some((c) => c.assetId === 'a'));
  ok(moved === firstStart + 2 && out.clipIds.length === 3 && p.tracks.indexOf(bgTrack) < firstMain, `the intro moves the edit by 2s (${firstStart} -> ${moved}) and covers it`);
  const outro = OPS.add_bumper(p, { kind: 'outro', backgroundAssetId: 'bg' }) as any;
  const cta = p.tracks.flatMap((t) => t.clips).find((c) => c.id === outro.clipIds[1]);
  ok(cta?.text === 'Buy now' && Math.abs(outro.start - 14) < 1e-6, `the outro starts at the end with the call to action (${outro.start}, "${cta?.text}")`);
}
{
  // Starters lay out the canvas, the caption look and the titles.
  const p = newProject('s', 1920, 1080, 30);
  applyStarter(p, 'podcast', 'he');
  const cap = p.tracks.find((t) => t.kind === 'caption')!;
  const titles = p.tracks.filter((t) => t.kind === 'text').flatMap((t) => t.clips);
  ok(p.width === 1080 && p.height === 1920 && p.layout === 'stack' && cap.captionPreset === 'night' && titles.length === 2 && titles.some((c) => c.text === 'מנחה'), `podcast starter: ${p.width}x${p.height}, ${p.layout}, ${titles.map((c) => c.text).join(' + ')}`);
}
{
  // A longer end: stops at the next clip, or pushes what follows. Nothing is ever covered.
  const { p, v1, ids } = base();
  const row = () => p.tracks.find((t) => t.id === v1.id)!.clips.map((c) => `${c.start}+${c.duration}`).join(' ');
  const steps: [string, number, boolean, string][] = [
    ['stops at the next clip', 6, false, '0+4 4+4 8+4'],
    ['pushes', 6, true, '0+6 6+4 10+4'],
    ['clips that touch follow it back', 3, true, '0+3 3+4 7+4'],
    ['without push a gap opens', 1, false, '0+1 3+4 7+4'],
    ['a gap is used up first', 2, true, '0+2 3+4 7+4'],
    ['then the rest move', 5, true, '0+5 5+4 9+4'],
    ['not past the end of the footage', 500, true, '0+100 100+4 104+4'],
  ];
  for (const [name, to, push, want] of steps) {
    OPS.trim_clip(p, { clipId: ids[0], edge: 'end', time: to, push });
    ok(row() === want, `longer end: ${name} (${row()})`);
  }
  trimClip(p, ids[2], 'end', 107, true);
  ok(row().endsWith('104+3'), 'the last clip has nothing to push');
}
{
  // The sound fades with the transition, until a fade is set by hand; null goes back.
  const { p, ids } = base();
  const c = p.tracks.flatMap((t) => t.clips).find((x) => x.id === ids[1])!;
  updateClip(p, ids[1], { tin: { type: 'dissolve', duration: 0.8 } } as any);
  const auto = audioFades(c)[0];
  updateClip(p, ids[1], { fadeIn: 0.2 });
  const own = audioFades(c)[0];
  updateClip(p, ids[1], { fadeIn: null } as any);
  ok(auto === 0.8 && own === 0.2 && audioFades(c)[0] === 0.8 && !('fadeIn' in clone(c)), `fade follows the transition (${auto}, ${own}, ${audioFades(c)[0]})`);
}
{
  // The exit has its own length; without one it is as long as the entrance.
  const { p } = base();
  const clip = addTextClip(p, { text: 'hi', start: 0, duration: 4 } as any);
  const moving = (t: number, own?: number) => isAnimating({ clip, track: { kind: 'text' }, style: { ...clip.style!, animIn: 'fade', animOut: 'fade', animDuration: 0.25, animOutDuration: own } } as any, t);
  ok(!moving(3) && moving(3.9) && moving(3, 1.5) && !moving(2, 1.5) && !moving(1, 1.5), 'the exit has its own length');
}
// Several clips together, several keyframes together, and gaps shared by every layer.
{
  const starts = (p: Project, ids: string[]) => ids.map((id) => Math.round(p.tracks.flatMap((t) => t.clips).find((c) => c.id === id)!.start * 1000) / 1000).join(',');
  const clear = (p: Project) => p.tracks.every((t) => t.clips.every((c, i) => !i || c.start >= t.clips[i - 1].start + t.clips[i - 1].duration - 1e-3));
  const two = () => {
    const b = base();
    const v2 = b.p.tracks.filter((t) => t.kind === 'video')[0];
    const top = addMediaClip(b.p, 'a', { trackId: v2.id, start: 5, duration: 2 }).id;
    return { ...b, v2, top };
  };
  {
    const { p, ids, top } = two();
    moveClips(p, [ids[2], top], 3, { ripple: false });
    ok(starts(p, [...ids, top]) === '0,4,11,8', `two layers, room ahead: both slide by 3 (${starts(p, [...ids, top])})`);
  }
  {
    const { p, ids, top } = two();
    const r = moveClips(p, [ids[1], top], -30, { ripple: false });
    const [, b, , t] = starts(p, [...ids, top]).split(',').map(Number);
    ok(r.by === -4 && t - b === 1 && b === 0 && clear(p), `stops at 0 with the distance kept (${starts(p, [...ids, top])})`);
  }
  {
    const { p, ids } = base();
    moveClips(p, [ids[0], ids[1]], 6, { ripple: true });
    ok(starts(p, ids) === '4,8,0' && clear(p), `1 and 2 dragged past 3: 3 comes first, no hole (${starts(p, ids)})`);
  }
  {
    const { p, v1, ids } = base();
    const far = addMediaClip(p, 'a', { trackId: v1.id, start: 20, duration: 2 }).id;
    moveClips(p, [ids[0], ids[1]], 6, { ripple: true });
    ok(starts(p, [...ids, far]) === '4,8,0,20', `changing the order leaves what comes later in place (${starts(p, [...ids, far])})`);
  }
  {
    const { p, ids } = base();
    moveClips(p, [ids[1], ids[2]], -4, { ripple: true });
    ok(starts(p, ids) === '8,0,4' && clear(p), `2 and 3 dragged to the front (${starts(p, ids)})`);
  }
  {
    const { p, ids } = base();
    moveClips(p, [ids[0], ids[1]], 1, { ripple: false });
    ok(starts(p, ids) === '1,5,9' && clear(p), `without Close gaps the next clip gives way by 1 (${starts(p, ids)})`);
  }
  {
    const { p, ids, v2, top } = two();
    moveClips(p, [ids[0], ids[1]], 0, { trackId: v2.id, ripple: false });
    ok(v2.clips.length === 3 && clear(p) && Number(starts(p, [ids[1]])) - Number(starts(p, [ids[0]])) === 4, `one layer to another: the clip there makes room (${starts(p, [...ids, top])})`);
  }
  {
    let bad = 0;
    let rnd = 7;
    const r = (n: number) => (rnd = (rnd * 1103515245 + 12345) % 2147483648) % n;
    for (let i = 0; i < 3000; i++) {
      const p = newProject('t', 1920, 1080, 30);
      p.assets.push(base().p.assets[0]);
      const all: string[] = [];
      for (const t of p.tracks.filter((x) => x.kind === 'video')) for (let s = r(3), k = 0; k < 4; k++) {
        const d = 1 + r(5);
        all.push(addMediaClip(p, 'a', { trackId: t.id, start: s, duration: d }).id);
        s += d + r(3);
      }
      const ids = all.filter(() => r(3) === 0);
      if (!ids.length) continue;
      const before = starts(p, ids).split(',').map(Number);
      moveClips(p, ids, r(41) - 20, { ripple: r(2) === 0 });
      const after = starts(p, ids).split(',').map(Number);
      if (!clear(p) || after.some((v, k) => v < 0 || Math.abs(v - after[0] - (before[k] - before[0])) > 0.01)) bad++;
    }
    ok(!bad, `3000 random moves: nothing overlaps and distances stay (${bad} bad)`);
  }
  {
    const { p, ids, top } = two();
    setKeyframe(p, ids[1], 5, { scale: 1.2 });
    setKeyframe(p, ids[1], 6, { scale: 1.5 });
    setKeyframe(p, top, 6, { scale: 2 });
    const kf = (id: string) => p.tracks.flatMap((t) => t.clips).find((c) => c.id === id)!.keyframes!.map((k) => Math.round(k.t * 1000) / 1000).join(',');
    const by = moveKeyframes(p, [{ clipId: ids[1], time: 6 }, { clipId: top, time: 6 }], 5);
    ok(by === 1 && kf(ids[1]) === '1,3' && kf(top) === '2', `keyframes on two layers move together and stop at the first clip edge (${by}: ${kf(ids[1])} | ${kf(top)})`);
    ok(moveKeyframes(p, [{ clipId: ids[1], time: 7 }], -2) === 0 && kf(ids[1]) === '1,3', 'a keyframe never lands on another');
    ok(moveKeyframes(p, [{ clipId: ids[1], time: 5 }, { clipId: ids[1], time: 7 }], -1) === -1 && kf(ids[1]) === '0,2', 'two on one clip move together');
  }
  {
    const { p, ids, top } = two();
    moveClips(p, [ids[2], top], 10, { ripple: false }); // 0-4, 4-8, 18-22 and 15-17 above
    ok(JSON.stringify(sharedGaps(p)) === '[[8,15],[17,18]]', `shared gaps ${JSON.stringify(sharedGaps(p))}`);
    p.markIn = 10;
    p.markOut = 19;
    ok(closeGap(p, 9) === 7 && starts(p, [...ids, top]) === '0,4,11,8' && p.markIn === 8 && p.markOut === 12, `one gap closes on both layers (${starts(p, [...ids, top])})`);
    ok(closeGap(p) === 1 && !sharedGaps(p).length && closeGap(p, 2) === 0, 'all the rest close; a moment with a clip is not a gap');
  }
}

console.log(fail ? `${fail} FAILED` : 'all passed');
process.exit(fail ? 1 : 0);
