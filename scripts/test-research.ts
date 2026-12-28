// A video made from an idea: what is read from a page, and that only what a page says reaches the screen
// (npx tsx scripts/test-research.ts). No network.
import { cleanRows, numbersIn, ownPage, readPage } from '../server/pro/research';
import { cleanCard, cleanPlan, cleanReelOptions } from '../server/pro/reel';
import { hangPunctuation } from '../shared/renderText';
import { autoPlan } from '../server/pro/autoedit';

let bad = 0;
const check = (name: string, ok: boolean) => {
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'FAIL', name);
};
const html = `<title>Glasses One</title><script>self.x="https:\\/\\/cdn.maker.com\\/hero.mp4?a=1\\u0026b=2"</script><a href="/one-pro"><b>One Pro</b></a><a href="javascript:alert(1)">x</a><a href="http://10.0.0.1/a">y</a>
<video src="/films/side.mp4"></video><img alt="On a face" srcset="/a.jpg 1x, /a-big.jpg 2x"><img src="/logo.svg"><p>Weighs 1,200 grams &amp; costs $599.00</p>`;
const p = readPage(html, 'https://www.maker.com/one');
check('a film hidden in a script, unescaped', p.videos.includes('https://cdn.maker.com/hero.mp4?a=1&b=2'));
check('a film by a relative address', p.videos.includes('https://www.maker.com/films/side.mp4'));
check('the largest picture, with what it shows; no svg', p.images.some((i) => i.url === 'https://www.maker.com/a-big.jpg' && i.alt === 'On a face') && !p.images.some((i) => i.url.endsWith('.svg')));
check('only https links', p.links.length === 1 && p.links[0].url === 'https://www.maker.com/one-pro' && p.links[0].text === 'One Pro');
check('the text without scripts', p.text.includes('Weighs 1,200 grams & costs') && !p.text.includes('hero.mp4'));

// Pages built to be slow: each of these took minutes with patterns that start over at every character.
const slow = ['<script>', '<a href="x">', '<a ', '<img ', '<title>', '<', 'https:', '&a', '<svg><a href="y">', '<title>' + ' </title>'.repeat(300_000), `<title>${' '.repeat(900_000)}${'</title>'.repeat(200_000)}`].map((x) => {
  const t = Date.now();
  readPage(x.repeat(Math.floor(3_000_000 / x.length)), 'https://www.maker.com/');
  return Date.now() - t;
});
console.log('     ms:', slow.join(' '));
check('a page built to be slow is read in seconds', Math.max(...slow) < 5000);

check('a number that is on the page', numbersIn('1200 גרם', p.text) && numbersIn('$599', p.text));
check('a number that is not', !numbersIn('$699', p.text) && !numbersIn('120', p.text));
check('ounces of the page shown in grams', numbersIn('כ-88 גרם', 'only 3.1 oz on the nose') && !numbersIn('98 גרם', 'only 3.1 oz') && !numbersIn('88 מעלות', 'only 3.1 oz'));
const hung = hangPunctuation([{ text: 'XREAL', w: 5 }, { text: 'Pro+.', w: 5 }], (s) => s.length);
check('a full stop after a Latin name stands left of it in a Hebrew line', hung.map((w) => w.text).join(' ') === '.XREAL Pro+' && hung[0].w === 6 && hung[1].w === 4);
check('a single number, and a name without a stop', hangPunctuation([{ text: '1,299.', w: 6 }], (s) => s.length)[0].text === '.1,299' && hangPunctuation([{ text: '4.5', w: 3 }], (s) => s.length)[0].text === '4.5');
check('a page of exactly this product, and one of its sister', ownPage('Meta VR Glasses', 'https://www.meta.com/vr-glasses/') && !ownPage('Meta VR Glasses', 'https://www.meta.com/smart-glasses/') && ownPage('XREAL 1 Pro+', 'https://www.xreal.com/1-pro-plus') && !ownPage('XREAL 1 Pro+', 'https://www.xreal.com/one-pro') && !ownPage('Meta', 'https://www.meta.com/'));
const rows = cleanRows([{ label: 'מחיר', values: ['$599', '$999'], win: 0 }, { label: 'משקל', values: ['1,200', '300'], win: 1 }, { label: 'ריק', values: ['', ''], win: 0 }], 2, [p.text, 'costs $999, 87 grams']);
check('an invented value drops its row', rows.length === 1 && rows[0].label === 'מחיר' && rows[0].win === 0);
check('a winner without a value is no winner', cleanRows([{ label: 'a', values: ['$599', '$999'], win: 5 }], 2, ['599', '999'])[0].win === -1);

const rs: any = { subjects: ['A', 'B'], rows };
const v: any = cleanCard({ type: 'versus', row: 1, values: ['$1', '$2'] }, rs);
check('a card takes its values from the table, not from the plan', v.values.join() === '$599,$999' && v.win === 0);
check('no card for a row that does not exist', !cleanCard({ type: 'versus', row: 9 }, rs) && !cleanCard({ type: 'stat', row: 0 }, rs) && !cleanCard({ type: 'fun' }, rs) && !cleanCard(null, rs));
const items: any = [{ id: 'v1', asset: { kind: 'video', duration: 10 }, an: { moments: [{ t: 1 }], lines: [] } }];
const beat = (card: any) => ({ say: 'x', shots: ['v1.m1'], card });
const plan = cleanPlan({ beats: [beat({ type: 'names' }), beat({ type: 'names' }), beat({ type: 'versus', row: 1 }), beat(null), beat({ type: 'names' }), beat(null), beat({ type: 'versus', row: 1 })] }, items, cleanReelOptions({}), [], rs);
check('cards: not on the hook, not twice, not in a row', plan.beats.map((b) => (b.card ? 1 : 0)).join('') === '0100001');
const said = (show: string) => cleanPlan({ beats: [beat(null), { ...beat({ type: 'stat', row: 1, subject: 0 }), show }] }, items, cleanReelOptions({}), [], rs).beats[1].card;
check('a huge number is the number being said', !!said(`זה עולה ${rs.rows[0].values[0]}`) && !said('שדה ראייה של 57 מעלות'));
check('a plan that is not a review has no cards', !cleanPlan({ beats: [beat({ type: 'names' }), beat({ type: 'names' })] }, items, cleanReelOptions({})).beats.some((b) => b.card));

const logo: any = { assets: [{ id: 'a', kind: 'image', name: 'Logo · YUV.AI', path: 'x' }] };
check('the brand logo is not footage', autoPlan(logo).kind === 'prompt');
console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
