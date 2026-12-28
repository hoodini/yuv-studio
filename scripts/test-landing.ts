// The moment an automatic edit chooses for "words that land": only a tight build-up passes, wherever the model points.
// No model and no network: its answers are written here.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.STUDIO_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yuv-landing-'));
let bad = 0;
const ok = (name: string, pass: boolean, got?: unknown) => {
  if (!pass) bad++;
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}${pass ? '' : ` ${JSON.stringify(got)}`}`);
};
const { cleanLandings } = await import('../server/pro/landing');
const words = 'so listen it is easy, it is also fast, it is available, and above all it is right. That is the whole story of what we do here every day'.split(' ');
const said = words.map((text, i) => ({ text, t0: 10 + i * 0.4, t1: 10 + i * 0.4 + 0.35 }));
const at = (w: string) => words.findIndex((x) => x.replace(/\W/g, '') === w) + 1;
const list = [[at('easy')], [at('fast')], [at('available')], [at('right')]];
const pick = (moments: unknown, o: any = {}) => cleanLandings({ moments }, said, { max: 1, ...o });

const good = pick([{ words: list, score: 9 }]);
ok('a build-up passes, clean of commas, at its spoken times', good.length === 1 && good[0].words.map((w) => w.text).join() === 'easy,fast,available,right' && good[0].words[0].t0 === said[at('easy') - 1].t0, good);
ok('words in a row are one item', pick([{ words: [[at('easy')], [at('also'), at('fast')], [at('available')], [at('right')]], score: 9 }])[0]?.words[1].text === 'also fast');
ok('a weak moment is left alone', !pick([{ words: list, score: 6 }]).length);
ok('a pair is a contrast in a lively talk, not enough in a class', pick([{ words: [[at('available')], [at('right')]], score: 9 }]).length === 1 && !pick([{ words: [[at('available')], [at('right')]], score: 9 }], { calm: true }).length);
ok('never a bare "not", never the same word twice', !cleanLandings({ moments: [{ words: [[1], [2], [3]], score: 10 }] }, ['proven', 'not', 'guessed'].map((text, i) => ({ text, t0: i, t1: i + 0.5 })), { max: 1 }).length && !cleanLandings({ moments: [{ words: [[1], [2]], score: 10 }] }, ['Really', 'really.'].map((text, i) => ({ text, t0: i, t1: i + 0.5 })), { max: 1 }).length);
ok('one word is not a build-up', !pick([{ words: [[at('right')]], score: 10 }]).length);
ok('numbers out of order, outside the text or not numbers', !pick([{ words: [[9], [5], [12]], score: 9 }]).length && !pick([{ words: [[1], [999]], score: 9 }]).length && !pick([{ words: [['easy'], ['x']], score: 9 }]).length);
ok('too much said between the words shown', !pick([{ words: [[1], [at('right')]], score: 10 }]).length);
ok('never over what is already on the screen', !pick([{ words: list, score: 9 }], { busy: [[15, 16]] }).length && pick([{ words: list, score: 9 }], { busy: [[0, 6.5], [40, 44]] }).length === 1);
ok('not two on top of each other', pick([{ words: list, score: 9 }, { words: [[at('fast')], [at('available')], [at('right')]], score: 9 }], { max: 2 }).length === 1);
ok('an answer that is not a list', !cleanLandings(null, said, { max: 1 }).length && !cleanLandings({ moments: 'no' }, said, { max: 1 }).length);
const { cleanTaste } = await import('../server/pro/taste');
ok('on unless the creator turned it off', cleanTaste({}).landing === true && cleanTaste({ landing: false }).landing === false);
console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
