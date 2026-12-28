// PRO results: what the numbers can honestly say. No score, no prediction. Each choice a creator can make again (open
// with a question, a shorter video, asking for a comment...) splits their OWN videos in two, and the two halves are
// compared on one number. A difference is reported only when there are enough videos on both sides and it is unlikely
// to be luck, counting that many comparisons were made (Benjamini-Hochberg). It is always "went together with", never
// "caused", and it always names the videos behind it. Otherwise it says: no difference found, or not enough videos.
//
// Views are compared with the creator's usual at the time (the median of the 20 videos before), so a growing account
// does not make every newer habit look good. Videos younger than a week are left out: they are still growing.
import type { Item } from './store';
import { isQuestion } from './edit';

export const MIN_SIDE = 8;
export const MIN_ALL = 20;
/** Fewer views than this say nothing about how a video was watched. */
const MIN_VIEWS = 100;
const DAY = 86_400_000;
export const key = (i: Item) => `${i.account}:${i.remoteId}`;
export const median = (xs: number[]) => {
  if (!xs.length) return undefined;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
export const settled = (i: Item, now = Date.now()) => now - Date.parse(i.publishedAt) >= 7 * DAY;

/** The creator's usual views when each video came out: the median of up to 20 videos of its kind before it. */
export function usualViews(items: Item[]): Map<string, number> {
  const out = new Map<string, number>();
  const groups = new Map<string, Item[]>();
  for (const i of items) groups.set(`${i.account}|${i.kind}`, [...(groups.get(`${i.account}|${i.kind}`) || []), i]);
  for (const g of groups.values()) {
    const s = g.filter((i) => i.metrics.views !== undefined).sort((a, b) => a.publishedAt.localeCompare(b.publishedAt));
    s.forEach((i, k) => {
      const before = s.slice(Math.max(0, k - 20), k).map((x) => x.metrics.views!);
      const m = before.length >= 5 ? median(before) : undefined;
      if (m) out.set(key(i), m);
    });
  }
  return out;
}

/**
 * How much of a video like this one is usually watched: the median of the 15 videos closest to it in length. A longer
 * video is always watched to a smaller part, so without this every habit of short videos would look good.
 */
export function usualHeld(items: Item[]): Map<string, number> {
  const list = items.filter((i) => i.metrics.held !== undefined && i.duration);
  const out = new Map<string, number>();
  if (list.length < 16) return out;
  for (const i of list) {
    const near = list
      .filter((x) => x !== i)
      .sort((a, b) => Math.abs(Math.log(a.duration! / i.duration!)) - Math.abs(Math.log(b.duration! / i.duration!)))
      .slice(0, 15)
      .map((x) => x.metrics.held!);
    const m = median(near);
    if (m) out.set(key(i), m);
  }
  return out;
}

/** Two-sided Mann-Whitney test (normal approximation, ties corrected): could the two groups be the same? */
export function rankTest(a: number[], b: number[]): number {
  const all = [...a.map((v) => ({ v, g: 0 })), ...b.map((v) => ({ v, g: 1 }))].sort((x, y) => x.v - y.v);
  const n = all.length;
  let ra = 0;
  let ties = 0;
  for (let i = 0; i < n; ) {
    let j = i;
    while (j < n && all[j].v === all[i].v) j++;
    const rank = (i + j + 1) / 2;
    for (let k = i; k < j; k++) if (!all[k].g) ra += rank;
    ties += (j - i) ** 3 - (j - i);
    i = j;
  }
  const u = ra - (a.length * (a.length + 1)) / 2;
  const sd = Math.sqrt(((a.length * b.length) / 12) * (n + 1 - ties / (n * (n - 1))));
  if (!sd) return 1;
  const z = Math.max(0, Math.abs(u - (a.length * b.length) / 2) - 0.5) / sd;
  const t = 1 / (1 + 0.2316419 * z);
  return Math.min(1, 2 * 0.3989423 * Math.exp((-z * z) / 2) * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))));
}

interface Trait {
  id: string;
  /** Which side a video is on; undefined = not known for this video. */
  side: (i: Item, m: { duration?: number; cuts?: number }) => boolean | undefined;
  /** The videos that have it, and those that do not. */
  he: [string, string];
  en: [string, string];
  /** What to try, when the first side did better / when the second did. */
  tryHe: [string, string];
  tryEn: [string, string];
}
const il = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', hour12: false, weekday: 'short' });
const when = (i: Item) => {
  const p = Object.fromEntries(il.formatToParts(new Date(i.publishedAt)).map((x) => [x.type, x.value]));
  return { hour: Number(p.hour) % 24, day: p.weekday };
};
const COMMENT_WORD = /(תגיב|הגיב|כתב(ו|י)|רשמ(ו|י)|תרשמ|תכתב)[^\n]{0,40}(תגוב|בתגוב|["'״׳:])|(תגיבו|הגיבו)\s|comment\s+["'“”]?\w+/i;
export const TRAITS: Trait[] = [
  {
    id: 'opensWithQuestion',
    side: (i) => i.edit?.opensWithQuestion,
    he: ['סרטונים שנפתחים בשאלה', 'סרטונים שנפתחים במשפט רגיל'],
    en: ['videos that open with a question', 'videos that open with a statement'],
    tryHe: ['לפתוח את הסרטון הבא בשאלה', 'לפתוח את הסרטון הבא בקביעה ולא בשאלה'],
    tryEn: ['open the next one with a question', 'open the next one with a statement, not a question'],
  },
  {
    id: 'fastCuts',
    side: (i, m) => (i.edit && m.cuts !== undefined ? i.edit.cutsPerMinute > m.cuts : undefined),
    he: ['סרטונים עם יותר חיתוכים', 'סרטונים עם פחות חיתוכים'],
    en: ['videos with more cuts', 'videos with fewer cuts'],
    tryHe: ['לערוך את הסרטון הבא בקצב מהיר', 'לערוך את הסרטון הבא בקצב רגוע'],
    tryEn: ['edit the next one at the fast pace', 'edit the next one at the calm pace'],
  },
  {
    id: 'broll',
    side: (i) => (i.edit ? i.edit.broll > 0 : undefined),
    he: ['סרטונים עם B-roll', 'סרטונים בלי B-roll'],
    en: ['videos with B-roll', 'videos without B-roll'],
    tryHe: ['להוסיף B-roll לסרטון הבא', 'לערוך את הסרטון הבא בלי B-roll'],
    tryEn: ['add B-roll to the next one', 'edit the next one without B-roll'],
  },
  {
    id: 'music',
    side: (i) => i.edit?.music,
    he: ['סרטונים עם מוזיקה', 'סרטונים בלי מוזיקה'],
    en: ['videos with music', 'videos without music'],
    tryHe: ['להוסיף מוזיקה שקטה', 'לנסות בלי מוזיקה'],
    tryEn: ['add quiet music', 'try without music'],
  },
  {
    id: 'shorter',
    side: (i, m) => (i.duration && m.duration ? i.duration < m.duration : undefined),
    he: ['הסרטונים הקצרים שלך', 'הסרטונים הארוכים שלך'],
    en: ['your shorter videos', 'your longer videos'],
    tryHe: ['לקצר את הסרטון הבא', 'לתת לסרטון הבא יותר זמן'],
    tryEn: ['make the next one shorter', 'give the next one more time'],
  },
  {
    id: 'textQuestion',
    side: (i) => (i.text.trim() ? isQuestion(i.text) : undefined),
    he: ['פוסטים שהטקסט שלהם נפתח בשאלה', 'פוסטים שהטקסט שלהם נפתח במשפט רגיל'],
    en: ['posts whose text opens with a question', 'posts whose text opens with a statement'],
    tryHe: ['לפתוח את טקסט הפוסט בשאלה', 'לפתוח את טקסט הפוסט בקביעה'],
    tryEn: ['open the post text with a question', 'open the post text with a statement'],
  },
  {
    id: 'asksComment',
    side: (i) => (i.text.trim() ? COMMENT_WORD.test(i.text) : undefined),
    he: ['פוסטים שמבקשים להגיב', 'פוסטים שלא מבקשים להגיב'],
    en: ['posts that ask for a comment', 'posts that do not ask for a comment'],
    tryHe: ['לבקש תגובה בסרטון הבא', 'לוותר על בקשת התגובה'],
    tryEn: ['ask for a comment in the next one', 'skip asking for a comment'],
  },
  {
    id: 'evening',
    side: (i) => when(i).hour >= 17 && when(i).hour < 24,
    he: ['סרטונים שעלו בערב (17:00 עד חצות)', 'סרטונים שעלו בשעות אחרות'],
    en: ['videos posted in the evening (17:00 to midnight)', 'videos posted at other hours'],
    tryHe: ['לפרסם את הבא בערב', 'לפרסם את הבא לפני הערב'],
    tryEn: ['post the next one in the evening', 'post the next one before the evening'],
  },
  {
    id: 'weekend',
    side: (i) => ['Fri', 'Sat'].includes(when(i).day),
    he: ['סרטונים שעלו בשישי או בשבת', 'סרטונים שעלו באמצע השבוע'],
    en: ['videos posted on Friday or Saturday', 'videos posted on weekdays'],
    tryHe: ['לתזמן את הבא לשישי או למוצאי שבת', 'לתזמן את הבא לאמצע השבוע'],
    tryEn: ['schedule the next one for the weekend', 'schedule the next one for a weekday'],
  },
];
type Measure = 'views' | 'stayed' | 'held' | 'kept' | 'talked';
const MEASURES: Record<Measure, { of: (i: Item, usual?: number, heldUsual?: number) => number | undefined; big: (a: number, b: number) => boolean; he: string; en: string }> = {
  // Times the usual at the moment it came out.
  views: { of: (i, usual) => (usual && i.metrics.views !== undefined ? i.metrics.views / usual : undefined), big: (a, b) => Math.max(a, b) / Math.max(0.01, Math.min(a, b)) >= 1.2, he: 'צפיות', en: 'views' },
  stayed: { of: (i) => (i.metrics.skipped !== undefined ? 100 - i.metrics.skipped : undefined), big: (a, b) => Math.abs(a - b) >= 3, he: 'נשארו אחרי 3 שניות', en: 'stayed past 3 seconds' },
  // Against the creator's videos of about the same length.
  held: { of: (i, _, h) => (h && i.metrics.held !== undefined ? i.metrics.held / h : undefined), big: (a, b) => Math.max(a, b) / Math.max(0.01, Math.min(a, b)) >= 1.15, he: 'זמן צפייה', en: 'watch time' },
  // Saves and shares for every 1,000 people reached: what people kept or passed on.
  kept: { of: (i) => (i.metrics.reach && i.metrics.reach >= 100 && (i.metrics.saves !== undefined || i.metrics.shares !== undefined) ? (((i.metrics.saves || 0) + (i.metrics.shares || 0)) / i.metrics.reach) * 1000 : undefined), big: (a, b) => Math.max(a, b) / Math.max(0.5, Math.min(a, b)) >= 1.2, he: 'שמירות ושיתופים לכל 1,000 אנשים', en: 'saves and shares per 1,000 people' },
  talked: { of: (i) => (i.metrics.reach && i.metrics.reach >= 100 && i.metrics.comments !== undefined ? (i.metrics.comments / i.metrics.reach) * 1000 : undefined), big: (a, b) => Math.max(a, b) / Math.max(0.5, Math.min(a, b)) >= 1.2, he: 'תגובות לכל 1,000 אנשים', en: 'comments per 1,000 people' },
};

export interface Insight {
  id: string;
  account: string;
  trait: string;
  measure: Measure;
  /** signal: a difference unlikely to be luck. same: enough videos, no clear difference. few: not enough videos yet. */
  status: 'signal' | 'same' | 'few';
  he: string;
  en: string;
  try?: { he: string; en: string };
  /** signal: the two sides by name, and each number that differs (for a small table). */
  sides?: { he: [string, string]; en: [string, string] };
  lines?: { he: string; en: string; a: string; b: string; better: 'a' | 'b' }[];
  /** The numbers pull in two directions: a choice, not advice. */
  trade?: boolean;
  /** The two sides, for the first line of the text: how many videos, and the typical (median) value of each. */
  a: { n: number; value?: number };
  b: { n: number; value?: number };
  /** few: how many more videos are needed. */
  missing?: number;
  /** The videos behind it: the best of the side that did better, then the best of the other. */
  refs: string[];
}
const shown = (m: Measure, v: number) => (m === 'views' || m === 'held' ? `×${v.toFixed(2).replace(/\.?0+$/, '')}` : m === 'kept' || m === 'talked' ? v.toFixed(1).replace(/\.0$/, '') : `${Math.round(v)}%`);

/** Everything that can be said about one account's videos of one kind. */
export function insightsFor(account: string, all: Item[], now = Date.now()): Insight[] {
  const usual = usualViews(all.filter((i) => i.account === account));
  const mine = all.filter((i) => i.account === account && settled(i, now) && now - Date.parse(i.publishedAt) < 400 * DAY && (i.metrics.views ?? MIN_VIEWS) >= MIN_VIEWS);
  // The kind the creator makes most: a carousel and a reel are not compared with each other.
  const kinds = new Map<string, Item[]>();
  for (const i of mine) kinds.set(i.kind, [...(kinds.get(i.kind) || []), i]);
  const items = [...kinds.values()].sort((a, b) => b.length - a.length)[0] || [];
  if (!items.length) return [];
  const held = usualHeld(items);
  const mid = { duration: median(items.flatMap((i) => (i.duration ? [i.duration] : []))), cuts: median(items.flatMap((i) => (i.edit ? [i.edit.cutsPerMinute] : []))) };
  const tests: (Insight & { p: number; big: boolean; w: 0 | 1 })[] = [];
  // "Shorter" and "longer" mean something only with the number they turn on.
  const edge = mid.duration ? (mid.duration >= 90 ? `${(mid.duration / 60).toFixed(1).replace(/\.0$/, '')}` : `${Math.round(mid.duration)}`) : '';
  const longer = (mid.duration || 0) >= 90;
  const heSide = (t: Trait, k: number) => (t.id === 'shorter' ? `${t.he[k]} (${k ? 'מעל' : 'עד'} ${edge} ${longer ? 'דקות' : 'שניות'})` : t.he[k]);
  const enSide = (t: Trait, k: number) => (t.id === 'shorter' ? `${t.en[k]} (${k ? 'over' : 'under'} ${edge} ${longer ? 'minutes' : 'seconds'})` : t.en[k]);
  const few: Insight[] = [];
  for (const t of TRAITS) {
    const known = items.filter((i) => t.side(i, mid) !== undefined);
    const A = known.filter((i) => t.side(i, mid));
    const B = known.filter((i) => !t.side(i, mid));
    const short = Math.max(MIN_SIDE - Math.min(A.length, B.length), MIN_ALL - known.length, 0);
    if (short > 0) {
      few.push({ id: `${account}:${t.id}`, account, trait: t.id, measure: 'views', status: 'few', he: `${t.he[0]} מול ${t.he[1]}: יש ${A.length} ו-${B.length}.`, en: `${t.en[0]} against ${t.en[1]}: ${A.length} and ${B.length} so far.`, a: { n: A.length }, b: { n: B.length }, missing: short, refs: [] });
      continue;
    }
    for (const m of ['views', 'stayed', 'held', 'kept', 'talked'] as Measure[]) {
      // Watch time is compared among videos of the same length, so it cannot judge length itself.
      if (t.id === 'shorter' && m === 'held') continue;
      const val = (i: Item) => MEASURES[m].of(i, usual.get(key(i)), held.get(key(i)));
      const a = A.filter((i) => val(i) !== undefined);
      const b = B.filter((i) => val(i) !== undefined);
      if (Math.min(a.length, b.length) < MIN_SIDE || a.length + b.length < MIN_ALL) continue;
      const ma = median(a.map((i) => val(i)!))!;
      const mb = median(b.map((i) => val(i)!))!;
      const up = ma >= mb;
      const best = (l: Item[], n: number) => [...l].sort((x, y) => val(y)! - val(x)!).slice(0, n).map(key);
      const [w, l] = up ? ([0, 1] as const) : ([1, 0] as const);
      const than = m === 'views' ? [' מהרגיל שלך', ' your usual'] : m === 'held' ? [' מסרטונים שלך באורך דומה', ' your videos of about the same length'] : ['', ''];
      tests.push({
        w,
        id: `${account}:${t.id}:${m}`,
        account,
        trait: t.id,
        measure: m,
        status: 'same',
        he: `${heSide(t, w)}: ${MEASURES[m].he} ${shown(m, up ? ma : mb)}${than[0]}. ${heSide(t, l)}: ${shown(m, up ? mb : ma)}.`,
        en: `${enSide(t, w)}: ${MEASURES[m].en} ${shown(m, up ? ma : mb)}${than[1]}. ${enSide(t, l)}: ${shown(m, up ? mb : ma)}.`,
        try: { he: t.tryHe[w], en: t.tryEn[w] },
        a: { n: a.length, value: ma },
        b: { n: b.length, value: mb },
        refs: [...best(up ? a : b, 3), ...best(up ? b : a, 2)],
        p: rankTest(a.map((i) => val(i)!), b.map((i) => val(i)!)),
        big: MEASURES[m].big(ma, mb),
      });
    }
  }
  // Many comparisons were made, so some would look good by luck: keep the ones that survive a 10% false-discovery rate.
  const order = [...tests].sort((x, y) => x.p - y.p);
  let cut = -1;
  order.forEach((x, k) => x.p <= (0.1 * (k + 1)) / order.length && (cut = k));
  order.forEach((x, k) => x.big && k <= cut && (x.status = 'signal'));
  const clean = ({ p, big, w, ...x }: (typeof tests)[number]): Insight => (x.status === 'signal' ? x : { ...x, try: undefined, refs: [] });
  // One card for each choice, with a line for each number that differs. When the numbers pull in two directions (short
  // videos get more views, long ones are saved more), it is a trade the creator decides on, so no advice is given.
  const signals = TRAITS.flatMap((t) => {
    const mine = order.filter((x) => x.status === 'signal' && x.trait === t.id);
    if (!mine.length) return [];
    const both = mine.some((x) => x.w !== mine[0].w);
    const first = clean(mine[0]);
    const than = (m: Measure, he: boolean) => (m === 'views' ? (he ? ' (מול הרגיל שלך)' : ' (against your usual)') : m === 'held' ? (he ? ' (מול סרטונים באורך דומה)' : ' (against videos of similar length)') : '');
    const lines = mine.map((x) => ({ he: MEASURES[x.measure].he + than(x.measure, true), en: MEASURES[x.measure].en + than(x.measure, false), a: shown(x.measure, x.a.value!), b: shown(x.measure, x.b.value!), better: (x.w ? 'b' : 'a') as 'a' | 'b' }));
    return [{ p: mine[0].p, x: { ...first, id: `${account}:${t.id}`, sides: { he: [heSide(t, 0), heSide(t, 1)], en: [enSide(t, 0), enSide(t, 1)] }, lines, ...(both ? { trade: true } : {}), he: mine.map((x) => x.he).join('\n') + (both ? '\nכל צד טוב במשהו אחר, אז זה תלוי במה שחשוב לך.' : ''), en: mine.map((x) => x.en).join('\n') + (both ? '\nEach side is better at something else, so it depends on what you want.' : ''), ...(both ? { try: undefined } : {}) } as Insight }];
  })
    .sort((a, b) => a.p - b.p)
    .map((s) => s.x);
  // One "no clear difference" line per choice, for choices with no finding at all.
  const same = TRAITS.filter((t) => tests.some((x) => x.trait === t.id) && !signals.some((s) => s.trait === t.id)).map((t) => {
    const x = clean(tests.find((y) => y.trait === t.id)!);
    return { ...x, id: `${account}:${t.id}`, he: `${t.he[0]} מול ${t.he[1]}: אין הבדל ברור.`, en: `${t.en[0]} against ${t.en[1]}: no clear difference.` };
  });
  return [...signals, ...same, ...few.sort((x, y) => (x.missing || 0) - (y.missing || 0))];
}
