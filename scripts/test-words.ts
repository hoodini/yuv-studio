// Words that land: what lands when, the metal of a colour, and that captions step aside and come back exactly.
// Draws one short effect for real (needs Chrome and ffmpeg). Runs on a temporary data folder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.STUDIO_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yuv-words-'));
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
const { planWords, metal, cleanWord } = await import('../shared/wordEffect');
const said = [
  ['נוח,', 51, 51.5],
  ['זמין', 52.34, 52.9],
  ['מהיר', 53.62, 54.2],
  ['ובעיקר', 54.22, 55.3],
  ['נכון.', 55.74, 56.5],
].map(([text, t0, t1]) => ({ text, t0, t1 }) as { text: string; t0: number; t1: number });
const plan = planWords(said, { nextAt: 56.5 });
ok('each word lands when it is said', plan.spec.words.every((w, i) => Math.abs(plan.start + w.t - said[i].t0) < 1e-9), plan);
ok('the connector is small, the last one is the peak', plan.spec.words.map((w) => w.role).join() === 'step,step,step,bridge,final' && plan.spec.words[4].text === 'נכון', plan.spec.words);
ok('the peak holds at least 1.2 s even when the next caption is near', Math.abs(plan.spec.dur - (55.74 - plan.start + 1.2)) < 1e-9, plan.spec.dur);
ok('one word alone, at second zero', planWords([{ text: 'Now', t0: 0, t1: 0.3 }]).start === 0 && !planWords([{ text: 'Now', t0: 0, t1: 0.3 }]).spec.rtl);
ok('refused: nothing, too many, too far apart, too long', !!fails(() => planWords([])) && !!fails(() => planWords(Array.from({ length: 7 }, (_, i) => ({ text: 'a', t0: i, t1: i })))) && !!fails(() => planWords([{ text: 'a', t0: 0, t1: 1 }, { text: 'b', t0: 13, t1: 14 }])) && !!fails(() => planWords([{ text: 'x'.repeat(25), t0: 0, t1: 1 }])));
ok('gershayim stay, punctuation goes', cleanWord('"צה״ל,"') === 'צה״ל' && cleanWord('50%') === '50%', [cleanWord('"צה״ל,"'), cleanWord('50%')]);
ok('a brand colour makes metal, black makes silver', metal('#7A6BFF').bright !== metal('gold').bright && metal('#000000').mid === metal('silver').mid && /^#[0-9a-f]{6}$/.test(metal('#7A6BFF').ink));

ok('a flat brand gold shines like gold, a yellow stays yellow', metal('#C9A04A').bright === metal('gold').bright && metal('#FFD600').bright !== metal('gold').bright);

const { newProject, addMediaClip, importCaptions } = await import('../shared/ops');
const store = await import('../server/store');
const { importAsset, run, FFMPEG } = await import('../server/media');
const { ensureSfx } = await import('../server/sfx');
const { addWordEffect, cleanWordEffect, removeWordEffect } = await import('../server/pro/wordEffect');
await ensureSfx();
const src = path.join(process.env.STUDIO_DATA, 'v.mp4');
await run(FFMPEG, ['-v', 'error', '-f', 'lavfi', '-i', 'color=gray:s=270x480:d=6:r=30', '-pix_fmt', 'yuv420p', '-y', src]);
const p = newProject('t', 270, 480, 30);
store.saveProject(p, 'test');
const a = await importAsset(p.id, src);
store.mutate(p.id, (d) => {
  addMediaClip(d, a.id, { start: 0 });
  importCaptions(d, [{ start: 0.5, end: 1.4, text: 'זה פשוט' }, { start: 1.5, end: 2.4, text: 'וזה נכון' }, { start: 2.5, end: 5, text: 'ולכן זה עובד' }] as any);
});
const caps = () => JSON.stringify(store.loadProject(p.id).tracks.find((t) => t.kind === 'caption')!.clips);
const before = caps();
const o = cleanWordEffect(store.loadProject(p.id), { words: ['פשוט', 'נכון'] });
const r = await addWordEffect(p.id, o, () => {});
const now = store.loadProject(p.id);
const clip = now.tracks.find((t) => t.clips.some((c) => c.id === r.clipId))!;
const asset = now.assets.find((x) => x.words)!;
ok('the video is transparent, above the video, silent', !!asset.alpha && now.tracks.indexOf(clip) < now.tracks.findIndex((t) => t.clips.some((c) => c.assetId === a.id)) && clip.clips[0].muted);
ok('captions with those words are gone, the next one waits for the end', r.captionsReplaced === 3 && now.tracks.find((t) => t.kind === 'caption')!.clips.length === 1 && Math.abs(now.tracks.find((t) => t.kind === 'caption')!.clips[0].start - r.end) < 0.05, r);
ok('sounds on the words', asset.words!.soundClips.length === 3, asset.words!.soundClips);
const r2 = await addWordEffect(p.id, cleanWordEffect(store.loadProject(p.id), { words: asset.words!.list.map((w) => ({ ...w, t0: w.t0 + r.start, t1: w.t1 + r.start })), color: '#7A6BFF', replace: r.clipId }), () => {});
const mid = store.loadProject(p.id);
ok('changed in place: one effect, one set of sounds', mid.tracks.flatMap((t) => t.clips).filter((c) => mid.assets.find((x) => x.id === c.assetId)?.words).length === 1 && mid.tracks.filter((t) => t.kind === 'audio').flatMap((t) => t.clips).length === 3);
removeWordEffect(p.id, r2.clipId);
const near = (x: any, y: any): boolean => (typeof x === 'number' ? Math.abs(x - y) < 1e-6 : x && typeof x === 'object' ? Object.keys(x).length === Object.keys(y || {}).length && Object.keys(x).every((k) => near(x[k], y[k])) : x === y);
ok('removed: the captions are exactly as they were', near(JSON.parse(before), JSON.parse(caps())), [before, caps()]);
console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
