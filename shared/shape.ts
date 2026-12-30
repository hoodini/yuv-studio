// The shape of the video, in the words people use for it. Someone who writes "9:16" or "לטיקטוק" in the box has
// already chosen, and until 0.23.0 those words were read by nobody (Yuval, 30.12.2026: a reel written as 9:16 came
// out 16:9, twice).
export type Shape = '9:16' | '16:9';

// "לאורך כל היום" is not a shape, and an English "story" is mostly a story.
const PORT = 'לאורך(?!\\s+(?:כל|ה|ש))|אנכי|אנכית|עומד|רילס|רילז|ריל|טיקטוק|שורטס|סטורי|סטוריז|vertical|portrait|reels?|tiktok|shorts|(?:instagram|ig) stor(?:y|ies)';
const LAND = 'לרוחב|אופקי|אופקית|מסך רחב|יוטיוב רגיל|horizontal|landscape|wide ?screen';
const EDGE = '(?<![\\p{L}\\p{N}])';
const END = '(?![\\p{L}\\p{N}])';
const WORDS = new RegExp(`${EDGE}(?:(9\\s*[:/xX×]\\s*16|1080\\s*[xX×]\\s*1920|(?:[ולבהכש]{0,2})(?:${PORT}))|(16\\s*[:/xX×]\\s*9|1920\\s*[xX×]\\s*1080|(?:[ולבהכש]{0,2})(?:${LAND})))${END}`, 'giu');
/** "not 16:9", "במקום 16:9": the shape that was named is the one they do not want. */
const NOT = /(?:^|[^\p{L}])(?:לא|ולא|אל|בלי|במקום|not|no|without|instead of|rather than)\s+(?:(?:be|a|an|the|in|ב|של)\s+)?$/iu;

/** The shape asked for in free text, or null. An exact ratio wins over a word such as "story"; the last one said wins. */
export function shapeFromText(text: string): Shape | null {
  let ratio: Shape | null = null;
  let word: Shape | null = null;
  for (const m of String(text || '').matchAll(WORDS)) {
    const said: Shape = m[1] ? '9:16' : '16:9';
    const no = NOT.test(text.slice(Math.max(0, m.index - 24), m.index));
    const shape: Shape = no ? (said === '9:16' ? '16:9' : '9:16') : said;
    if (/\d/.test(m[0])) ratio = shape;
    else word = shape;
  }
  return ratio || word;
}

/** What to offer before anyone chose: wide only when everything was filmed wide. */
export const shapeOfFootage = (all: { width?: number; height?: number }[]): Shape => {
  const known = all.filter((a) => a.width && a.height);
  return known.length && known.every((a) => a.width! > a.height!) ? '16:9' : '9:16';
};
