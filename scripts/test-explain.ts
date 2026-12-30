// A video that explains (server/pro/explain.ts): what is read, what is refused, and which lines are drawn. No network,
// no model. Run: npm run test:explain
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.STUDIO_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-explain-'));
const { cleanScript, relevant, toDraw } = await import('../server/pro/explain');
let bad = 0;
const ok = (c: boolean, w: string, got?: unknown) => (c || bad++, console.log(c ? 'ok  ' : 'FAIL', w, c ? '' : JSON.stringify(got)?.slice(0, 400)));
const pad = ' It goes on for long enough to be a paragraph and not a caption.';
const article = [`The plane is a fighter.${pad}`, '== Cost ==', `The price rose.${pad}`, `Six cameras feed the helmet.${pad}`, `The helmet shows the ground.${pad}`].join('\n');
const r = relevant(article, ['helmet', 'cameras']);
ok(r.startsWith('The plane is') && r.includes('Six cameras') && !r.includes('price'), 'the opening and the paragraphs with the answer are read, the rest is not', r);
ok(relevant(article, ['helmet'], 120).split('\n').length === 1, 'never more than fits');

const line = (o: any) => ({ say: 'The helmet shows him the ground', key: 'the ground', ...o });
const real = { show: 'a helmet', search: ['F-35 helmet'] };
const draw = { label: '6 cameras', idea: 'six dots light up around a plane' };
const src = 'The aircraft has 6 cameras. The helmet costs $400,000.';
const a = cleanScript({ title: 't', lines: [line({ real }), line({ say: 'It has 6 cameras around it' }), line({ say: 'It costs 900 dollars a day' }), line({ say: 'x' }), line({ draw })] }, src, 9);
ok(a.wrong.length === 1 && a.wrong[0].includes('900'), 'a number the sources do not hold is caught', a.wrong);
ok(a.script.lines.length === 4 && a.script.lines[0].want?.id === '0' && !!a.script.lines[3].draw, 'a line of one word is dropped, and the ids follow the lines', a.script.lines);

const sub = cleanScript({ title: 't', subject: { show: 'an F-35', search: ['F-35'] }, lines: [line({ real })] }, src, 9).script.subject;
ok(sub?.many === 3 && sub.id !== '0', 'three pictures of the subject wait in reserve', sub);

const lines: any[] = [{ want: real }, { want: real, draw }, { draw }, { draw }, {}];
ok(toDraw(lines).join() === '2,3', 'what cannot be filmed is drawn from the start');
ok(toDraw(Array.from({ length: 12 }, () => ({ say: '', key: '', draw }))).length === 6, 'six drawings at most');
console.log(bad ? `${bad} failed` : 'all good');
process.exit(bad ? 1 : 0);
