// 0.25.0: several places for one video, its versions, and AI edits of the footage (what is sent, and what is not).
// Run: npm run test:places
import { cleanChoice, cleanDests } from '../shared/destinations';
import { addMediaClip, newProject } from '../shared/ops';
import type { Project } from '../shared/types';
import { aiParts, aiPrompt, planAiEdit } from '../server/pro/aiEdit';
import { shotMode, spaceTexts } from '../server/pro/variant';
import { memberMay } from '../server/who';

let fail = 0;
const ok = (c: boolean, m: string) => (console.log(c ? '  ok  ' : '  FAIL', m), c || fail++);

// places
ok(cleanDests(['reel', 'reel', 'nope', 7, 'youtube']).map((d) => d.id).join() === 'reel,youtube', 'known places, each once, in order');
ok(cleanDests('reel').length === 0 && cleanDests(null).length === 0, 'anything else is nothing');
const two = cleanChoice({ dest: 'reel', dests: ['youtube'], length: 600 });
ok(two.shapes === 'both' && two.dest?.id === 'reel', 'a tall and a wide place need both shapes, the first leads');
ok(two.length === cleanChoice({ dest: 'reel', length: 600 }).length, 'one length for all: the shortest maximum');
ok(cleanChoice({ dests: ['story', 'reel'], length: 90 }).length === 60, 'a story among them keeps it to 60 s');
ok(cleanChoice({ dests: ['reel', 'tiktok'] }).shapes !== 'both', 'places of one shape share one video');
ok(cleanChoice({ dest: 'youtube', shapes: '9:16' }).shapes === '9:16', 'a shape said on purpose is kept');

// words one above the other
const p = newProject('t', 1920, 1080, 30) as Project;
const word = (id: string, y: number, start = 0) => ({ id, type: 'text', text: id, start, duration: 3, in: 0, speed: 1, volume: 1, transform: { x: 0.5, y, scale: 1, rotation: 0, opacity: 1 } }) as any;
p.tracks.push({ id: 'tx', kind: 'text', name: 'T', clips: [word('a', 0.44), word('b', 0.52), word('later', 0.5, 10)] } as any);
spaceTexts(p, 1920 / 1080);
const [a, b, later] = p.tracks.at(-1)!.clips.length === 3 ? p.tracks.find((t) => t.id === 'tx')!.clips : p.tracks.flatMap((t) => t.clips);
ok(Math.abs((b.transform.y - a.transform.y) * 1080 - 0.08 * 1920) < 1, 'a name and the button under it stay as far apart, in pixels');
ok(later.transform.y === 0.5, 'words on their own stay in place');

// a face is never cut off
const file = (id: string, extra = {}) => ({ id, kind: 'video', name: `${id}.mov`, path: `/x/${id}.mov`, url: '', width: 1080, height: 1920, duration: 60, hasAudio: false, ...extra }) as any;
const v = newProject('v', 1080, 1920, 30) as Project;
v.assets.push(file('me'), file('screen', { broll: true }), file('FX', { name: 'FX · glow' }));
const put = (assetId: string, start: number, from: number, d: number) => {
  const c = addMediaClip(v, assetId, { start } as any) as any;
  const clip = v.tracks.flatMap((t) => t.clips).find((x) => x.id === (c?.id || c?.clip?.id)) || v.tracks.flatMap((t) => t.clips).at(-1)!;
  Object.assign(clip, { assetId, start, in: from, duration: d, speed: 1 });
  return clip;
};
const c1 = put('me', 0, 1, 4);
const c2 = put('me', 4, 5.5, 3);
const c3 = put('me', 7, 40, 0.6);
put('screen', 8, 0, 3);
put('FX', 11, 0, 3);
ok(shotMode(v, c1, true) === 'fill' && shotMode(v, c1, true, new Set([c1.id])) === 'fit' && shotMode(v, c1, false, new Set([c1.id])) === 'fill', 'a tall shot with a face stays whole in a wide frame');

// what is sent to the model
const parts = aiParts(v);
ok(parts.length === 2 && parts[0].clipIds.length === 2, 'near shots go together; effects and brought pictures stay out');
ok(parts[1].to - parts[1].from >= 1.5, 'a very short shot is sent with a little around it');
ok(aiParts(v, { clipIds: [c3.id] }).length === 1, 'only what was chosen');
const plan = planAiEdit(v);
ok(plan.credits > 0 && plan.tooLong === 0, `the price is known first (${plan.credits} credits)`);
c2.duration = 40;
ok(planAiEdit(v, { clipIds: [c2.id] }).tooLong === 1, 'a shot too long for the model is said, not cut');
v.assets.push(file('done', { name: 'AI · me', ai: { from: 'me', at: 5.4, prompt: '' } }));
Object.assign(c2, { assetId: 'done', in: 0.1, duration: 3 });
ok(!aiParts(v).some((x) => x.clipIds.includes(c2.id)), 'a changed shot is not paid for twice');
const again = aiParts(v, { clipIds: [c2.id] })[0];
ok(again.assetId === 'me' && Math.abs(again.from - 5.4) < 0.01, 'chosen by hand it is made again, from what was filmed');
const said = await aiPrompt(v, { light: 'neon', top: 'black', bottom: 'jeans', words: 'a <b>bold</b> look' });
ok(/face, age, body/.test(said) && /stay exactly the same/.test(said) && /everyday and modest/.test(said) && !/[<>]/.test(said), 'every request keeps the person as filmed');
ok(await aiPrompt(v, { light: '__proto__', top: 'constructor' }).then(() => false, () => true), 'nothing chosen, nothing sent');

// it spends the owner's credits
ok(['GET', 'POST', 'DELETE'].every((m) => !memberMay(m, '/api/projects/p_1/pro/ai-edit')) && memberMay('POST', '/api/projects/p_1/versions'), 'customers cannot start it, and can fit their own video to more places');
console.log(fail ? `\n${fail} FAILED` : '\nall ok');
process.exit(fail ? 1 : 0);
