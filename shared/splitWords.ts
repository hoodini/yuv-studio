// Whisper sometimes hands one word over in two: "צ" + "'יטה", "1" + ".75", "ב" + "-12". On the screen that reads as a
// mistake of whoever made the captions, so the halves go back together (one word, from the first one's start).

const joins = (a: string, b: string) =>
  // צ'יטה, ג'ירפה, לג'נרט
  (/[גזצתדטחע]$/.test(a) && /^['’׳][א-ת]/.test(b)) ||
  // it's, we're
  (/[a-z]$/i.test(a) && /^['’](s|re|t|ll|ve|m|d)\b/i.test(b)) ||
  // 1.75, 3,000, 50%
  (/\d$/.test(a) && /^(\.\d|,\d{3}(?!\d)|%)/.test(b)) ||
  // yuv.ai
  (/[a-z\d]$/i.test(a) && /^\.[a-z]{2,}/i.test(b)) ||
  // ה-AI, ב-12, meta-ads
  (/^[ובכלמשה]{1,3}$/.test(a) && /^-[\da-zא-ת]/i.test(b)) ||
  (/[a-z\d]$/i.test(a) && /^-[a-z]/i.test(b));

export function joinSplitWords<T extends { text: string; t0: number; t1: number }>(words: T[]): T[] {
  const out: T[] = [];
  for (const w of words) {
    const last = out[out.length - 1];
    const text = w.text.trim();
    if (last && w.t0 - last.t1 < 0.35 && joins(last.text.trim(), text)) out[out.length - 1] = { ...last, text: last.text.trimEnd() + text, t1: Math.max(last.t1, w.t1) };
    else out.push(w);
  }
  return out;
}
