// The recorder's script follows the reader: it moves with the voice, waits in silence, and learns (src/pro/pace.ts).
import { LETTERS, Reader, VoiceGate, fitSpeed, linesOf } from '../src/pro/pace';

let failed = 0;
const ok = (name: string, pass: boolean, more: unknown = '') => (console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}`, pass ? '' : JSON.stringify(more)), pass || failed++);
const clip = (start: number, duration: number, text: string) => ({ id: text, type: 'caption', start, duration, text }) as any;

const lines = linesOf([clip(0, 1, 'one two'), clip(1, 1, 'three four.'), clip(2.1, 1, 'five'), clip(6, 1, 'six seven')], 0);
ok('short captions become sentences', lines.length === 3 && lines[0].text === 'one two three four.' && lines[0].end === 2, lines);
ok('reading starts from the playhead', linesOf([clip(0, 1, 'a'), clip(5, 1, 'b')], 3).length === 1);

const run = (r: Reader, seconds: number, voice: boolean) => {
  for (let i = 0; i < seconds * 50; i++) r.tick(0.02, voice);
};
const r = new Reader(lines);
run(r, 5, false);
ok('silence: the words wait', r.line === 0 && r.at === 0);
run(r, 0.8, true);
ok('voice: they move', r.at > 8 && r.line === 0, r.at);
const before = r.speed;
r.next();
ok('asking for the next line early makes it faster', r.line === 1 && r.speed > before, r.speed);
run(r, 1, true);
const v = r.speed;
r.back();
r.back();
ok('going back makes it slower', r.speed < v && r.line <= 1, [r.speed, r.line]);
run(r, 60, true);
ok('it ends, and measures against the last word on the video', r.done && r.target() === 7, r.target());
for (let i = 0; i < 50; i++) r.faster(0.1);
ok('the speed has a limit', r.speed <= 2.2 && LETTERS > 0);

const g = new VoiceGate();
let on = 0;
for (let i = 0; i < 200; i++) on += +g.heard(-55 + (i % 3), i * 16);
ok('a quiet room is not a voice', on === 0, on);
ok('a voice is', g.heard(-25, 4000) && g.heard(-60, 4200) && !g.heard(-60, 4400));

ok('a longer take plays faster', fitSpeed(11, 10)?.speed === 1.1 && fitSpeed(11, 10)!.exact);
ok('no more than sounds natural', fitSpeed(30, 10)?.speed === 1.35 && !fitSpeed(30, 10)!.exact);
ok('nothing to fix when it fits', fitSpeed(10.1, 10) === null);
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
