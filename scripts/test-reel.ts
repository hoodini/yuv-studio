// The story plan: vowel marks (niqqud) help the voice and never reach the screen, and moments outside the story are
// known by clip or by moment (npx tsx scripts/test-reel.ts).
import { cleanPlan, cleanReelOptions } from '../server/pro/reel';

const items: any = [{ id: 'v1', asset: { kind: 'video', duration: 10 }, an: { moments: [{ t: 1 }], lines: [] } }];
const raw = {
  title: 'מִי הַבּוֹס בַּבַּיִת?',
  name: 'לוֹגָן',
  beats: [{ say: 'הוּא הִסְתַּכֵּל עָלַיי', text: 'שָׁלוֹם', shots: ['v1.m1'] }],
  cta: { word: 'תּוּכִּי', say: 'כִּתְבוּ תּוּכִּי', text: 'כִּתְבוּ לִי־עַכְשָׁיו', shots: [] },
  follow: { say: 'עִקְבוּ', shots: [] },
};
const two: any = ['v1', 'v2'].map((id) => ({ ...items[0], id, an: { moments: [{ t: 1 }, { t: 5 }], lines: [] } }));
const marks = /[\u0591-\u05BD\u05BF-\u05C7]/;
let bad = 0;
const check = (name: string, ok: boolean) => {
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'FAIL', name);
};
for (const on of [true, false]) {
  const p = cleanPlan(raw, items, cleanReelOptions({ narration: { on }, cta: { on: true }, follow: 'Dana' }));
  const shown = [p.title, p.name, p.cta?.word, p.cta?.text, p.cta?.show, p.follow?.show, ...p.beats.flatMap((b) => [b.text, b.show])];
  check(`narration ${on}: nothing on screen has vowel marks`, !shown.some((t) => marks.test(t || '')));
  check(`narration ${on}: the words themselves stay`, p.title === 'מי הבוס בבית?' && p.cta?.text === 'כתבו לי־עכשיו');
  if (on) check('the voice still gets its vowel marks', marks.test(p.beats[0].say) && marks.test(p.cta?.say || ''));
}
const skip = (v: any) => cleanPlan({ ...raw, skip: v }, two, cleanReelOptions({})).skip.join(' ');
check('a whole clip outside the story', skip(['v2']) === 'v2.m1 v2.m2');
check('one moment, and ids that do not exist', skip(['v1.m2', 'v9', 7]) === 'v1.m2');
check('nothing outside', skip(undefined) === '');
console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
