// Writes the documents that come from shared/guide.ts: npm run guide
import fs from 'node:fs';
import { FEATURES, RELEASES, STATE_NAMES, VERSION } from '../shared/guide';

type L = 'he' | 'en';
const T = {
  he: { title: 'כל מה שיש בסטודיו', intro: `נכון לגרסה ${VERSION}. אותו מדריך, עם כפתור שפותח כל דבר, נמצא בסטודיו עצמו: תפריט הצד, "מדריך ומה חדש".`, head: '| מה | מה זה עושה | איפה | מצב | מגרסה |', note: 'לשים לב', gen: 'נכתב אוטומטית מתוך shared/guide.ts. לא לערוך כאן: מעדכנים שם ומריצים npm run guide.' },
  en: { title: 'Everything the studio can do', intro: `As of version ${VERSION}. The same guide, with a button that opens each thing, is in the studio: side menu, "Guide and what's new".`, head: '| What | What it does | Where | State | Since |', note: 'Note', gen: 'Written from shared/guide.ts. Do not edit here: change it there and run npm run guide.' },
};
const features = (l: L) => {
  const t = T[l];
  const out = [`<!-- ${t.gen} -->`, `# ${t.title}`, '', t.intro, ''];
  for (const g of FEATURES) {
    out.push(`## ${g.name[l]}`, '', t.head, '|---|---|---|---|---|');
    for (const x of g.items) out.push(`| **${x.name[l]}** | ${x.what[l]} | ${x.where[l]} | ${STATE_NAMES[x.state][l]}${x.needs ? `. ${t.note}: ${x.needs[l]}` : ''} | ${x.since || '-'} |`);
    out.push('');
  }
  return l === 'he' ? `<div dir="rtl">\n\n${out.join('\n')}\n</div>\n` : `${out.join('\n')}`;
};
const notes = () => {
  const out = [`<!-- ${T.he.gen} -->`, '# מה השתנה בכל גרסה', '', 'הפירוט המלא, באנגלית: [CHANGELOG.md](../CHANGELOG.md).', ''];
  for (const r of RELEASES) {
    out.push(`## ${r.version} · ${r.date.split('-').reverse().map(Number).join('.')} · ${r.title.he}`, '');
    for (const [name, list] of [['חדש', r.added], ['השתפר', r.better], ['תוקן', r.fixed]] as const) if (list?.length) out.push(`**${name}**`, '', ...list.map((x) => `- ${x.he}`), '');
  }
  return `<div dir="rtl">\n\n${out.join('\n')}\n</div>\n`;
};
export const DOCS: Record<string, () => string> = { 'docs/FEATURES.md': () => features('en'), 'docs/FEATURES.he.md': () => features('he'), 'docs/RELEASE_NOTES.he.md': notes, 'docs/releases.json': () => JSON.stringify(RELEASES, null, 1) + '\n' };
if (process.argv[1]?.includes('guide-docs')) for (const [f, make] of Object.entries(DOCS)) fs.writeFileSync(f, make()), console.log('wrote', f);
