// 0.24.0: where the video goes, how long it is, nothing shown twice, no holes between shots, both shapes, and the cover.
// Run: npm run test:goal
import { splitTitle, coverPrompt } from '../shared/cover';
import { cleanChoice, DESTINATIONS, destinationOf, fitRate, lengthFromText } from '../shared/destinations';
import { ledger, overlap } from '../shared/ledger';
import { addMediaClip, newProject, reshapeProject, sealGaps } from '../shared/ops';
import { EXPORT_PRESETS } from '../shared/presets';
import { fitPlan, planSeconds, shareFootage } from '../server/pro/reel';
import { shotMode } from '../server/pro/variant';

let fail = 0;
const ok = (c: boolean, m: string) => (console.log(c ? '  ok  ' : '  FAIL', m), c || fail++);

// destinations
for (const d of DESTINATIONS) {
  const p = EXPORT_PRESETS.find((x) => x.id === d.preset);
  ok(!!p && p.width > p.height === (d.shape === '16:9'), `${d.id}: its export exists and has its shape`);
  ok(d.lengths.includes(d.length) && d.lengths.every((n) => !d.max || n <= d.max), `${d.id}: every length offered is allowed there`);
  ok(!d.maxMB || p!.maxMB === d.maxMB, `${d.id}: the export knows the file size limit`);
}
ok(cleanChoice({ dest: 'story', length: 300 }).length === 60, 'a story never asks for more than 60 s');
ok(cleanChoice({ dest: 'youtube' }).length === 0 && cleanChoice({ dest: 'reel', length: 0 }).length === 0, '0 = as needed stays 0');
ok(cleanChoice({ dest: 'nowhere', length: 'x', shapes: 'round' }).dest === undefined && cleanChoice({ length: -5 }).length === undefined, 'nonsense from outside is dropped');
ok(destinationOf('x')!.max === 140, 'X: 140 s');
for (const [t, n] of [['סרטון של 90 שניות', 90], ['2 דקות', 120], ['a 60 second video', 60], ['ב-90 שניות הראשונות אני מסביר', null], ['היה 20:30 בערב', null], ['', null]] as [string, number | null][]) ok(lengthFromText(t) === n, `"${t}" -> ${lengthFromText(t)}`);
for (const [mb, sec] of [[100, 60], [300, 900], [287, 600]]) ok(((fitRate(mb, sec, 192) + 0.192) * sec) / 8 <= mb * 0.95, `${sec} s fit in ${mb}MB`);

// nothing twice
const l = ledger();
l.add('a', 0, 2);
ok(l.find('a', 0, 2, 1.5, 2) === null, 'a clip that was shown whole has nothing new');
const at = l.find('a', 0, 6, 1.5, 6)!;
ok(at >= 2, `the next shot of a clip starts after what was shown (${at})`);
l.add('a', at, at + 1.5);
ok(l.repeated() < 0.001 && Math.abs(overlap([[0, 2], [1, 3]]) - 1) < 1e-9, 'repeats are counted');
const k = ledger();
k.skip('b', 6, 8);
k.add('b', 0, 2);
ok(k.count('b') === 1 && k.repeated() === 0 && k.find('b', 5.5, 8, 1.5, 8)! <= 4.5, 'black seconds of a file are never shown, and do not count as shown');
const room = k.room('b', 8, 1)!;
ok(room.from === 2 && room.to === 6 && k.room('b', 8, 5) === null, `the longest unseen part is found (${room.from}-${room.to})`);

// no holes
const p = newProject('t', 1920, 1080, 30);
p.assets.push({ id: 'v', name: 'v', kind: 'video', path: '/v', duration: 100, width: 1080, height: 1920, fps: 30, hasAudio: true, thumbs: 1, size: 1 } as any);
const v = p.tracks.filter((t) => t.kind === 'video').pop()!;
const c1 = addMediaClip(p, 'v', { trackId: v.id, start: 0, duration: 2 });
const c2 = addMediaClip(p, 'v', { trackId: v.id, start: 2.017, duration: 2, in: 10 });
const c3 = addMediaClip(p, 'v', { trackId: v.id, start: 5, duration: 2, in: 20 });
ok(sealGaps(p) === 1 && Math.abs(c1.start + c1.duration - c2.start) < 1e-6, 'a hole of half a frame is closed');
ok(c3.start === 5, 'a gap somebody left on purpose stays');

// both shapes
c1.volume = 1;
c2.muted = true;
ok(shotMode(p, c1, true) === 'fit' && shotMode(p, c2, true) === 'fill' && shotMode(p, c1, false) === 'fill', 'a tall talking shot keeps the head in a wide frame; other shots fill it');
reshapeProject(p, 1080, 1920, (c) => shotMode(p, c, false));
ok(p.width === 1080 && p.height === 1920, 'the project changed shape');

// the length is a promise
const o: any = { narration: { on: false, lang: 'he' } };
const beat = (shots: string[], speech?: any) => ({ say: '', text: '', shots, speech });
const plan: any = { beats: [beat(['v1.m1', 'v2.m1']), beat([], { src: 'v1', from: 0, to: 9 }), beat(['v1.m2', 'v1.m3', 'v1.m4', 'v2.m2']), beat([], { src: 'v2', from: 0, to: 12 }), beat(['v3.m1', 'v1.m5']), beat([], { src: 'v1', from: 20, to: 32 }), beat(['v2.m3', 'v1.m6'])] };
const before = planSeconds(plan, o);
fitPlan(plan, 30, o);
ok(before > 40 && planSeconds(plan, o) <= 31 && planSeconds(plan, o) > 18, `${before.toFixed(0)} s planned, 30 asked: ${planSeconds(plan, o).toFixed(1)}`);
ok(plan.beats.some((b: any) => b.shots.includes('v3.m1')), 'the only shot of a clip is never dropped for length');
ok(plan.beats[0].shots.length > 0 && plan.beats.at(-1).shots.length > 0, 'the opening and the end stay');

const spokenPlan = () => ({ beats: Array.from({ length: 12 }, (_, i) => ({ say: 'one two three four five six seven eight nine ten', text: '', shots: [`v${i}.m1`] })) }) as any;
const slow = planSeconds(spokenPlan(), { narration: { on: true, voice: 'mine', lang: 'en', pace: 0.8 } } as any);
ok(slow > planSeconds(spokenPlan(), { narration: { on: true, voice: 'mine', lang: 'en' } } as any) * 1.15, 'a slow voice makes the plan longer, so fewer words are written for it');
const own = { narration: { on: true, voice: 'record', lang: 'en' } } as any;
ok(planSeconds(spokenPlan(), own) > planSeconds(spokenPlan(), { narration: { on: true, voice: 'mine', lang: 'en' } } as any) * 1.15, 'a narration the creator records is counted at their own, relaxed pace');
const ends = { beats: [], follow: { say: Array(20).fill('word').join(' '), shots: [] } } as any;
ok(planSeconds(ends, own) > 7, 'a long closing line is counted by its words');

// a product with little footage
const say = (shots: string[], card?: any) => ({ say: 'x', text: '', shots, key: 'no cable', card }) as any;
const duel = [say(['a.m1']), say(['b.m1']), say(['a.m2']), say(['a.m3', 'b.m2']), say(['a.m4'], { type: 'table' }), say(['a.m5']), say(['b.m3'])];
const parts = shareFootage(duel, () => 4, (k) => k[0], new Map([['a', 10], ['b', 100]]));
const used = 4 + [...parts.values()].reduce((n, x) => n + x, 0);
ok(!parts.has(0) && !parts.has(1) && !parts.has(6) && parts.get(4) === 0 && used <= 10, `10 s of footage are shared, not repeated (${used.toFixed(1)} s used)`);
ok(duel[2].card?.value === 'no cable' && duel[4].card.type === 'table' && duel[3].shots.join() === 'b.m2', 'its lines get their key words; a line about both shows the other product');
ok(shareFootage([say(['a.m1']), say(['b.m1'])], () => 4, (k) => k[0], new Map([['a', 10], ['b', 10]])).size === 0, 'enough footage: nothing changes');

// the cover
ok(JSON.stringify(splitTitle('הטלפון שלי הפך לקונסולה')) === JSON.stringify({ pre: 'הטלפון שלי', main: 'הפך לקונסולה' }), 'a title in two lines');
ok(splitTitle('Wow').main === 'Wow' && splitTitle('').main === '', 'one word, no words');
const q = coverPrompt({ pre: 'הטלפון שלי', main: 'קונסולה', shape: '9:16', about: 'a phone' });
ok(/9:16/.test(q) && /right to left/.test(q) && q.includes('קונסולה') && !/undefined/.test(q), 'the request for an image model');

console.log(fail ? `\n${fail} failed` : '\nall good');
process.exit(fail ? 1 : 0);
