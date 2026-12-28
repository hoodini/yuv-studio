// The honest part of the results: a real difference is found, luck is not, too few videos say so. Run: npm run test:results
import { insightsFor, median, rankTest, usualViews } from '../server/pro/results/insights';
import { editFacts, isQuestion } from '../server/pro/results/edit';
import { newProject } from '../shared/ops';
let bad = 0;
const ok = (c: boolean, w: string) => (c || bad++, console.log(c ? 'ok  ' : 'FAIL', w));
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647), seed / 2147483647);
const gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
const NOW = Date.parse('2026-12-28T12:00:00Z');
const make = (n: number, o: { boost?: number; growth?: number; young?: number } = {}) =>
  Array.from({ length: n }, (_, k) => {
    const question = k % 2 === 0;
    const views = Math.round(Math.exp(7 + 0.9 * gauss()) * (question ? o.boost || 1 : 1) * (1 + (o.growth || 0) * k));
    return { account: 'a', network: 'instagram', remoteId: String(k), kind: 'reel', title: 't', text: question ? 'למה זה קורה? הנה' : 'זה קורה כל יום.', url: '', publishedAt: new Date(NOW - (n - k + (o.young ?? 7)) * 86_400_000).toISOString(), duration: 30 + Math.floor(rnd() * 40), metrics: { views, reach: views, saves: Math.round(views * 0.01), shares: 0, skipped: 50 + 8 * gauss() }, readAt: '' } as any;
  });
ok(median([3, 1, 2]) === 2 && median([4, 1, 2, 3]) === 2.5, 'median');
ok(rankTest([1, 2, 3, 4, 5, 6, 7, 8], [11, 12, 13, 14, 15, 16, 17, 18]) < 0.002 && rankTest([1, 3, 5, 7], [2, 4, 6, 8]) > 0.5, 'the rank test tells apart and lets be');
const found = insightsFor('a', make(120, { boost: 3 }), NOW).filter((x) => x.status === 'signal' && x.trait === 'textQuestion' && x.measure === 'views');
ok(found.length === 1 && found[0].a.value! > found[0].b.value! && found[0].refs.length === 5, `a threefold difference is found, with its videos (${found[0]?.en})`);
let lucky = 0;
for (let k = 0; k < 100; k++) lucky += insightsFor('a', make(80), NOW).some((x) => x.status === 'signal') ? 1 : 0;
ok(lucky <= 14, `no difference: "found" something in ${lucky} of 100 made-up accounts (about 10 expected at most)`);
let grown = 0;
for (let k = 0; k < 50; k++) grown += insightsFor('a', make(80, { growth: 0.05 }), NOW).some((x) => x.status === 'signal' && x.measure === 'views') ? 1 : 0;
ok(grown <= 7, `a growing account does not turn into findings (${grown} of 50)`);
const small = insightsFor('a', make(12), NOW);
ok(small.length > 0 && small.every((x) => x.status === 'few' && x.missing! > 0), 'twelve videos: says how many are missing, claims nothing');
ok(insightsFor('a', make(30, { boost: 9, young: -29 }), NOW).every((x) => x.status !== 'signal'), 'videos younger than a week are left out');
{
  // Shorter videos are watched to a larger part. The habit of asking a question, used only in short ones, must not get the credit.
  const list = make(120).map((i, k) => ({ ...i, duration: k % 2 ? 90 : 20, metrics: { ...i.metrics, held: (k % 2 ? 15 : 60) * (1 + 0.2 * gauss()) } }));
  ok(!insightsFor('a', list, NOW).some((x) => x.status === 'signal' && x.trait === 'textQuestion' && x.en.includes('watch time')), 'watch time is judged against videos of the same length');
  // Short: more views. Long: more saves. A trade, so no advice.
  const trade = make(160).map((i, k) => { const s = k % 4 < 2; const v = Math.round(i.metrics.views * (s ? 3 : 1)); return { ...i, text: 'x.', duration: s ? 20 : 90, metrics: { views: v, reach: v + 200, saves: Math.round(v * (s ? 0.005 : 0.03)), shares: 0 } }; });
  const card = insightsFor('a', trade, NOW).filter((x) => x.status === 'signal' && x.trait === 'shorter');
  ok(card.length === 1 && card[0].en.split('\n').length === 3 && !card[0].try, `two directions make one card without advice (${card[0]?.en.replace(/\n/g, ' | ')})`);
}
ok(usualViews(make(4)).size === 0 && usualViews(make(30)).size === 25, 'usual needs five videos before');
ok(isQuestion('למה זה חשוב? כי') && isQuestion('איך עושים את זה') && isQuestion('How do you do it') && !isQuestion('זה חשוב. למה?') && !isQuestion('מהיום הכול משתנה'), 'questions, in Hebrew and English');
const p: any = newProject('t', 1080, 1920, 30);
const c = (o: any) => ({ id: 'x', start: 0, duration: 10, in: 0, speed: 1, volume: 1, muted: false, ...o });
p.tracks = [{ id: 'o', kind: 'video', name: '', clips: [c({ start: 5, duration: 2 })] }, { id: 'v', kind: 'video', name: '', clips: [c({}), c({ start: 10 }), c({ start: 20, speed: 1.1, keyframes: [{}, {}] })] }, { id: 'c', kind: 'caption', name: '', clips: [c({ text: 'למה אנשים', duration: 1 }), c({ start: 1, text: 'מפחדים מזה?', duration: 1 }), c({ start: 8, text: 'כי', duration: 1 })] }, { id: 'm', kind: 'audio', name: '', clips: [c({ duration: 30 })] }];
const f = editFacts(p);
ok(f.duration === 30 && f.cutsPerMinute === 4 && f.broll === 1 && f.zooms === 1 && f.music && f.faster && f.captions && f.opensWithQuestion === true && f.opening === 'למה אנשים מפחדים מזה?', `edit facts (${JSON.stringify(f)})`);
console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
