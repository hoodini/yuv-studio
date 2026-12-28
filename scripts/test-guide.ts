// The guide tells the truth: every menu entry is in it, versions agree everywhere, documents are up to date.
// npm run test:guide
import fs from 'node:fs';
import { FEATURES, RELEASES, VERSION, newer } from '../shared/guide';
import { DOCS } from './guide-docs';

let bad = 0;
const check = (name: string, ok: boolean, more = '') => {
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : more);
};
const read = (f: string) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const all = FEATURES.flatMap((g) => g.items);
const opens = new Set(all.map((x) => x.open));

const tools = [...read('src/components/ToolDock.tsx').matchAll(/\{ id: '(\w+)', icon: \w+, he: '([^']+)', en: '([^']+)'/g)].filter((m) => m[1] !== 'edit');
check('the tools beside the video were found', tools.length >= 10);
for (const [, id, he, en] of tools) {
  check(`tool "${en}" is in the guide`, opens.has(`tool:${id}`));
  check(`tool "${en}" has its real name there`, all.some((x) => x.open === `tool:${id}` && x.where.he.includes(he) && x.where.en.includes(en)));
}
const side = [...read('src/components/Sidebar.tsx').matchAll(/<Item id="(\w+)"[^\n]*?label=\{L\('([^']+)'/g)].filter((m) => !['more', 'editor'].includes(m[1]));
check('the side menu was found', side.length >= 7);
for (const [, id, he] of side) check(`side menu "${id}" is in the guide`, all.some((x) => x.where.he.includes(he)), he);

check('every id once', new Set(all.map((x) => x.id)).size === all.length);
check('what needs connecting says what', all.every((x) => x.state !== 'setup' && x.state !== 'limited' ? true : !!x.needs));
check('every feature came in a known version', all.every((x) => x.state === 'planned' || read('CHANGELOG.md').includes(`## ${x.since} · `)));
check('newest version first', RELEASES.every((r, i) => !i || newer(RELEASES[i - 1].version, r.version)));
check('package.json has this version', JSON.parse(read('package.json')).version === VERSION);
const lock = JSON.parse(read('package-lock.json'));
check('package-lock.json has this version and license', lock.version === VERSION && lock.packages[''].version === VERSION && lock.packages[''].license === JSON.parse(read('package.json')).license);
const log = [...read('CHANGELOG.md').matchAll(/^## (\S+)/gm)].map((m) => m[1]);
check('CHANGELOG.md starts with this version', log[0] === VERSION, log[0]);
check('CHANGELOG.md has every version here', RELEASES.every((r) => log.includes(r.version)));
for (const [f, make] of Object.entries(DOCS)) check(`${f} is up to date`, fs.existsSync(f) && read(f) === make(), 'run: npm run guide');
console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
