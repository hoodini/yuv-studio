// Ready animations: what may be drawn, where it stands (clear of the face and the captions), that changing one keeps
// its place, and that an automatic edit never shows a number nobody said. Draws two for real (needs Chrome and
// ffmpeg). Runs on a temporary data folder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.STUDIO_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yuv-anim-'));
let bad = 0;
const ok = (name: string, pass: boolean, got?: unknown) => {
  if (!pass) bad++;
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}${pass ? '' : ` ${JSON.stringify(got)}`}`);
};
const fails = (fn: () => unknown) => {
  try {
    fn();
    return '';
  } catch (e: any) {
    return String(e.message);
  }
};
const { cleanAnim, animCode, animColors, animHeight, animLayout, animSeconds, hotWord, legible, ANIM_LOOKS } = await import('../shared/anim');
ok('a chart reads "1,200" as a number', (cleanAnim({ kind: 'bars', items: [{ label: 'א', value: '1,200' }, { label: 'ב', value: 3 }] }) as any).items[0].value === 1200);
ok('refused: no number, one bar, a word for a number, below zero, seven items', [{ kind: 'counter' }, { kind: 'bars', items: [{ label: 'a', value: 1 }] }, { kind: 'bars', items: [{ label: 'a', value: 'x' }, { label: 'b', value: 1 }] }, { kind: 'bars', items: [{ label: 'a', value: -1 }, { label: 'b', value: 1 }] }, { kind: 'checklist', items: Array(7).fill('a') }, { kind: 'zzz' }].every((x) => fails(() => cleanAnim(x))));
ok('an empty number is not zero', /needs a number/.test(fails(() => cleanAnim({ kind: 'bars', items: [{ label: 'a', value: '' }, { label: 'b', value: 1 }] }))));
ok('the quotation marks around a quote go, direction characters too', (cleanAnim({ kind: 'quote', text: '"\u200fשלום עולם"' }) as any).text === 'שלום עולם');
ok('longer words stay longer', animSeconds(cleanAnim({ kind: 'quote', text: 'מילה '.repeat(30) })) > animSeconds(cleanAnim({ kind: 'name', name: 'דנה' })));
ok('a near-black brand colour is lifted off the dark, a bright one stays', legible('#0E0E14') !== '#0e0e14' && legible('#17BCCF') === '#17bccf');

ok('so many out of so many: whole numbers, never more than all', (cleanAnim({ kind: 'part', n: '7', of: '10', label: 'x' }) as any).n === 7 && [[11, 10], [1, 1], [2.5, 10], [1, 61], ['', 10]].every(([n, of]) => fails(() => cleanAnim({ kind: 'part', n, of }))));
ok('the word that matters: the longest, or the chosen one', hotWord('הטעות של יוצרים') === 2 && animLayout(cleanAnim({ kind: 'title', text: 'אחת שתיים שלוש', hot: 0 }), 'giant').hot === 0);
ok('a title keeps all its words, in order', ANIM_LOOKS.every((l) => animLayout(cleanAnim({ kind: 'title', text: 'one two three four five six seven eight' }), l).rows!.join(' ') === 'one two three four five six seven eight'));
ok('no brand: the look has its own colours; a chosen colour wins', animColors('', null, 'sport').primary !== animColors('', null, 'hand').primary && animColors('#17bccf', { primary: '#ff0000', accent: '#00ff00' }, 'blocks').primary === '#17bccf');
ok('words cannot break out of the drawing code', !/<\/script|\u2028/.test(animCode(cleanAnim({ kind: 'title', text: 'a</script>"); alert(1)' }), 'giant', animColors('', null, 'giant'))));

const { layAnim, addAnim, cleanAnimOptions, removeAnim } = await import('../server/pro/anim');
const hit = (at: any, b: any) => at.x - at.w * 0.46 < b.x1 && at.x + at.w * 0.46 > b.x0 && at.y - at.h / 2 + 0.005 < b.y1 && at.y + at.h / 2 - 0.005 > b.y0;
const list = cleanAnim({ kind: 'checklist', title: 'כותרת', items: ['אחת', 'שתיים', 'שלוש'] });
const wideFace = { x0: 0.58, x1: 0.78, y0: 0.15, y1: 0.6 };
const a1 = layAnim({ width: 1920, height: 1080 }, list, 'paper', 'auto', { faces: [wideFace], words: [] });
ok('wide: it goes to the side without the face', !hit(a1, wideFace), a1);
const tallFace = { x0: 0.3, x1: 0.7, y0: 0.2, y1: 0.45 };
const caps = { x0: 0.06, x1: 0.94, y0: 0.68, y1: 0.78 };
const small = cleanAnim({ kind: 'counter', value: '87%', label: 'נשארו' });
const a2 = layAnim({ width: 1080, height: 1920 }, small, 'giant', 'auto', { faces: [tallFace], words: [caps] });
ok('tall: between the face and the captions', !hit(a2, tallFace) && !hit(a2, caps) && a2.y + a2.h / 2 <= 0.83, a2);
for (const s of [list, small, cleanAnim({ kind: 'bars', title: 't', items: Array.from({ length: 6 }, (_, i) => ({ label: `x${i}`, value: i })) })])
  for (const look of ANIM_LOOKS)
  for (const [width, height] of [[1080, 1920], [1920, 1080], [1080, 1080]]) {
    const q = layAnim({ width, height }, s, look, 'auto', { faces: [], words: [] });
    ok(`${s.kind} ${look} is inside ${width}x${height}`, q.x - q.w / 2 >= -0.001 && q.x + q.w / 2 <= 1.001 && q.y - q.h / 2 >= 0 && q.y + q.h / 2 <= 1 && Math.abs((q.w * width * animHeight(s, look)) / 1000 - q.h * height) < 1, q);
  }

{
  // A strap and a plain picture, both moving behind: only the writing is found.
  const { detectBurned } = await import('../server/smart');
  const { run, FFMPEG } = await import('../server/media');
  const f = path.join(process.env.STUDIO_DATA!, 'strap.mp4');
  const boxes = async (vf: string) => (await run(FFMPEG, ['-v', 'error', '-f', 'lavfi', '-i', `gradients=s=640x360:d=3:speed=0.1,format=yuv420p${vf}`, '-y', f]), detectBurned({ kind: 'video', path: f, width: 640, height: 360 } as any, 0, 3));
  const font = path.resolve('node_modules/@fontsource/anton/files/anton-latin-400-normal.woff').replace(/\\/g, '/').replace(':', '\\:');
  const found = await boxes(`,drawbox=x=40:y=290:w=560:h=50:color=white:t=fill,drawtext=fontfile='${font}':text='BREAKING NEWS FROM THE STUDIO':fontsize=32:x=90:y=298:fontcolor=black`).catch((e) => String(e.message).slice(0, 200));
  ok('writing that is part of the picture is found, a picture without it is clean', Array.isArray(found) && found.some(([, y0, , y1]) => y0 > 0.78 && y1 < 0.97) && (await boxes('')).length === 0, found);
}

{
  // Behind somebody whose head is near the top of a wide shot: no word may end up behind the head.
  const face = { x0: 0.42, x1: 0.56, y0: 0.08, y1: 0.4 };
  const q = layAnim({ width: 1600, height: 900 }, { kind: 'title', text: 'סוכן אישי' } as any, 'giant', 'auto', { faces: [face], words: [] }, true);
  ok('behind the speaker with no room above: beside the head', q.x + q.w / 2 <= face.x0 + 0.02 || q.x - q.w / 2 >= face.x1 - 0.02, q);
}
const { cleanPicks } = await import('../server/pro/animPick');
const say = (s: string, from = 10) => s.split(' ').map((text, i) => ({ text, t0: from + i * 0.4, t1: from + i * 0.4 + 0.35 }));
const talk = say('הסרטון הזה הגיע ל 12,500 צפיות ביום אחד וזה בגלל שלושה דברים הוק חזק קצב מהיר סוף טוב');
const pick = (m: any) => cleanPicks({ moments: [{ score: 9, first: 1, last: 8, ...m }] }, talk, { max: 2, end: 60 });
ok('a number that was said is shown', pick({ kind: 'counter', value: '12,500', label: 'צפיות ביום אחד' }).length === 1);
const early = pick({ kind: 'counter', value: '12,500', label: 'צפיות ביום אחד' })[0];
ok('not before it is said', Math.abs(early.from - (talk.find((w) => w.text === '12,500')!.t0 - 0.2)) < 1e-6, early.from);
ok('a number nobody said is not', pick({ kind: 'counter', value: '15,000', label: 'צפיות ביום אחד' }).length === 0);
ok('nor one hidden in the label', pick({ kind: 'counter', value: '12,500', label: 'צפיות ב 24 שעות' }).length === 0);
ok('words nobody said are not shown', pick({ kind: 'counter', value: '12,500', label: 'לקוחות משלמים חדשים' }).length === 0);
ok('a weak moment is left alone', pick({ kind: 'counter', value: '12,500', label: 'צפיות', score: 7 }).length === 0);
ok('7 of 10 is shown only when both were said', cleanPicks({ look: 'hand', moments: [{ score: 9, first: 1, last: 6, kind: 'part', n: 7, of: 10, label: 'לקוחות חזרו' }] }, say('רק 7 מתוך 10 לקוחות חזרו אלינו'), { max: 2, end: 60 })[0]?.look === 'hand' && pick({ kind: 'part', n: 7, of: 10, label: 'צפיות' }).length === 0);
const li = pick({ kind: 'checklist', first: 11, last: 18, items: ['הוק חזק', 'קצב מהיר', 'סוף טוב'], at: [13, 15, 17], title: 'שלושה דברים' });
ok('a list is ticked as it is said', li.length === 1 && li[0].spec.kind === 'checklist' && Math.abs(li[0].spec.times![1] - (talk[14].t0 - li[0].from)) < 1e-6, li);
ok('nothing over what is already on the screen', cleanPicks({ moments: [{ score: 9, first: 1, last: 8, kind: 'counter', value: '12,500', label: 'צפיות' }] }, talk, { max: 2, end: 60, busy: [[11, 12]] }).length === 0);

const { firstJson } = await import('../server/pro/landing');
ok('a second object or a brace after the answer does not spoil it', firstJson('Here: {"a":"}{\\"","b":{"c":1}}\n{"x":2} {').b.c === 1 && !!fails(() => firstJson('none')));

const { drawFrames } = await import('../server/pro/motion');
for (const look of ANIM_LOOKS) {
  // Every kind is drawn for real in the sealed page; a thrown frame fails it.
  const kinds = [{ kind: 'title', text: 'הרגע ששינה הכול' }, { kind: 'part', n: 3, of: 8, label: 'x' }, { kind: 'counter', value: '₪3.5M', label: 'y' }, { kind: 'bars', title: 't', items: [{ label: 'a', value: 0 }, { label: 'b', value: 5 }] }, { kind: 'versus', a: { name: 'a' }, b: { name: 'b', text: 'c' }, win: 'a' }, { kind: 'checklist', items: ['a', 'b'] }, { kind: 'name', name: 'דנה' }, { kind: 'quote', text: 'כל יום קצת', by: 'd' }].map((x) => cleanAnim(x));
  const why: string[] = [];
  await Promise.all(kinds.map(async (s) => {
    try {
      const r = await drawFrames(animCode(s, look, animColors('', null, look), 6), { primary: '', accent: '', light: '', dark: '' }, 3, 300, 300, { fps: 6 });
      fs.rmSync(r.frames, { recursive: true, force: true });
    } catch (e: any) {
      why.push(`${s.kind}: ${e.message}`);
    }
  }));
  ok(`${look}: all eight are drawn`, !why.length, why);
}

const { newProject, addMediaClip, importCaptions } = await import('../shared/ops');
const { mediaRect } = await import('../shared/geometry');
const store = await import('../server/store');
const { importAsset, run, FFMPEG } = await import('../server/media');
const { ensureSfx } = await import('../server/sfx');
await ensureSfx();
const src = path.join(process.env.STUDIO_DATA, 'v.mp4');
await run(FFMPEG, ['-v', 'error', '-f', 'lavfi', '-i', 'color=gray:s=270x480:d=8:r=30', '-pix_fmt', 'yuv420p', '-y', src]);
const p = newProject('t', 270, 480, 30);
store.saveProject(p, 'test');
const a = await importAsset(p.id, src);
store.mutate(p.id, (d) => {
  addMediaClip(d, a.id, { start: 0 });
  importCaptions(d, [{ start: 0.5, end: 7, text: 'זה פשוט' }] as any);
});
const load = () => store.loadProject(p.id);
const clipOf = (id: string) => load().tracks.flatMap((t) => t.clips).find((c) => c.id === id)!;
const count = () => load().tracks.flatMap((t) => t.clips).length;
const n0 = count();
ok('refused: past the end of the video, a strange colour', !!fails(() => cleanAnimOptions(load(), { kind: 'name', name: 'א', start: 9 })) && !!fails(() => cleanAnimOptions(load(), { kind: 'name', name: 'א', color: 'red' })));
ok('it never makes the video longer', cleanAnimOptions(load(), { kind: 'name', name: 'א', start: 6, seconds: 10 }).seconds === 2);
const r = await addAnim(p.id, cleanAnimOptions(load(), { kind: 'counter', value: '1,250', label: 'צפיות', start: 1, seconds: 2.5 }), () => {});
const c1 = clipOf(r.clipId);
const as = load().assets.find((x) => x.id === c1.assetId)!;
ok('it is a clear clip on top, with its sounds', !!as.alpha && load().tracks.filter((t) => t.kind === 'video')[0].clips.some((c) => c.id === r.clipId) && as.anim!.soundClips.length === 2 && Math.abs(c1.duration - 2.5) < 0.05, { as, c1 });
const other = await addAnim(p.id, cleanAnimOptions(load(), { kind: 'name', name: 'דנה', start: 1.2, seconds: 2 }), () => {});
const [r1, rO] = [c1, clipOf(other.clipId)].map((c) => mediaRect(load(), load().assets.find((x) => x.id === c.assetId)!, c));
ok('two at the same moment do not cover each other', Math.abs(r1.cy - rO.cy) >= (r1.h + rO.h) / 2 - 18 || Math.abs(r1.cx - rO.cx) >= (r1.w + rO.w) / 2 - 12, [r1, rO]);
removeAnim(p.id, other.clipId);
store.mutate(p.id, (d) => {
  const c = d.tracks.flatMap((t) => t.clips).find((x) => x.id === r.clipId)!;
  c.transform = { ...c.transform, x: 0.4, y: 0.3, scale: c.transform.scale * 0.8 };
});
const w1 = mediaRect(load(), as, clipOf(r.clipId)).w;
const r2 = await addAnim(p.id, cleanAnimOptions(load(), { kind: 'counter', value: '2,000', label: '', seconds: 2, replace: r.clipId }), () => {});
const c2 = clipOf(r2.clipId);
const as2 = load().assets.find((x) => x.id === c2.assetId)!;
ok('changed words stay where the person put them, at their size', c2.start === 1 && c2.transform.x === 0.4 && c2.transform.y === 0.3 && Math.abs(mediaRect(load(), as2, c2).w - w1) < 1 && !clipOf(r.clipId), c2);
ok('the old sounds went with it', count() === n0 + 3, count());
removeAnim(p.id, r2.clipId);
ok('removed without a trace on the timeline', count() === n0);
fs.rmSync(process.env.STUDIO_DATA, { recursive: true, force: true });
console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
