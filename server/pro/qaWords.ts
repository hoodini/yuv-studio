// PRO: comparing what a narration line should say with what was heard back (pure: no studio state, easy to test).

const NIQQUD = /[֑-ׇ]/g;
const FINALS: Record<string, string> = { ך: 'כ', ם: 'מ', ן: 'נ', ף: 'פ', ץ: 'צ' };

const norm = (w: string) =>
  w
    .replace(NIQQUD, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
    .replace(/[ךםןףץ]/g, (c) => FINALS[c]);

/**
 * A word's consonant skeleton: vav and yod after the first letter dropped. Narration written with niqqud spells
 * "כּוֹל" (with vav) or "שִׁשִּׁים" (without yod), the transcription writes "כל" and "שישים": the same word.
 */
const skeleton = (w: string) => (w.length > 2 ? w[0] + w.slice(1).replace(/[וי]/g, '') : w);
const NUMBERS = new Set(
  'אחד אחת שתיים שניים שני שתי שלוש שלושה ארבע ארבעה חמש חמישה שש שישה שבע שבעה שמונה תשע תשעה עשר עשרה עשרים שלושים ארבעים חמישים שישים שבעים שמונים תשעים מאה מאות מאתיים אלף אלפים אלפיים מיליון מיליארד חצי אפס'
    .split(' ')
    .map((w) => skeleton(w.replace(/[ךםןףץ]/g, (c) => FINALS[c]))),
);
/** A number said in words (with up to two prefix letters: ו, ב, ל, מ, ה, ש). */
const isNumber = (w: string) => [w, w.slice(1), w.slice(2)].some((x) => x.length > 1 && NUMBERS.has(skeleton(x)));

/** Edit distance (insert, delete, replace one letter). */
function lev(a: string, b: string) {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cur = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return row[b.length];
}

/** The words of `expected` the take did not say, by aligning the two word lists (longest common subsequence). */
export function missingWords(expected: string, heard: string, shown?: string): { miss: string[]; words: number } {
  // The transcription often writes names in their Latin spelling (NVIDIA, OpenAI) even when they were said right:
  // the line as shown (names in Latin) is a second reference, and the reading with fewer misses counts.
  if (shown && shown !== expected) {
    const a = missingWords(expected, heard);
    const b = missingWords(shown, heard);
    return b.miss.length < a.miss.length ? b : a;
  }
  const a = expected.split(/\s+/).map(norm).filter(Boolean);
  // The transcription writes "50 %" where "fifty percent" was said.
  const b = heard.replace(/%/g, ' אחוז ').split(/\s+/).map(norm).filter(Boolean);
  // Same word: equal, or equal without a one-letter Hebrew prefix (ו, ה, ב, ל, מ, ש, כ) on either side.
  const strip = (w: string) => w.replace(/^[והבלמשכ]/, '');
  // The transcription mishears too: a long word one or two letters off (ניעון for נאון, כינות for קינוט) or a name
  // in Latin spelled close (Cloud for Claude) is the word said right. Short words stay strict: כל said as קל is caught.
  const isLatin = (w: string) => /^[a-z]+[a-z0-9]*$/.test(w);
  const near = (x: string, y: string) => {
    const n = Math.max(x.length, y.length);
    // An acronym heard with its letters in another order (AIM for IAM) is the acronym said right. Short Latin words
    // are otherwise held to one letter: at two, AWS passed for AIM and the real IAM beside it was reported missing.
    if (isLatin(x) && isLatin(y) && x.length <= 4 && x.length === y.length && [...x].sort().join('') === [...y].sort().join('')) return true;
    const d = n >= 5 ? 2 : n >= 4 || (isLatin(x) && isLatin(y)) ? 1 : 0;
    return d > 0 && Math.abs(x.length - y.length) <= d && lev(x, y) <= d;
  };
  // A name in Latin letters on one side and Hebrew letters on the other, at the same place in the line, is the same
  // name written two ways (the narration spells it in Hebrew, the transcription often in Latin, or the other way).
  const crossScript = (x: string, y: string) => isLatin(x) !== isLatin(y) && /\p{L}/u.test(x) && /\p{L}/u.test(y);
  const eq = (x: string, y: string) => x === y || skeleton(x) === skeleton(y) || near(x, y) || crossScript(x, y);
  const same = (x: string, y: string) => eq(x, y) || eq(strip(x), y) || eq(x, strip(y)) || (x.length > 3 && eq(strip(x), strip(y)));
  const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) dp[i][j] = same(a[i], b[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const miss: string[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length) {
    if (j < b.length && same(a[i], b[j])) (i++, j++);
    else if (j < b.length && dp[i][j + 1] >= dp[i + 1][j]) j++;
    else {
      if (a[i].length > 1 && !isNumber(a[i]) && !/\d/.test(a[i])) miss.push(a[i]);
      i++;
    }
  }
  return { miss, words: a.length };
}

