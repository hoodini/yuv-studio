// What a video has already shown of each source file. The automatic edit picks its shots from here, so the same seconds
// of footage are never on screen twice: 110 of the 226 seconds of one comparison were repeats (30.12.2026).
export interface Ledger {
  /** These seconds of the file are shown. */
  add(id: string, from: number, to: number): void;
  /**
   * Where a shot of `dur` seconds of [t0, t1] can start without showing anything again. `short` accepts a shot that
   * runs past t1 only when the moment itself is shorter than `dur`. null = nothing new is left there.
   */
  find(id: string, t0: number, t1: number, dur: number, total: number, short?: boolean): number | null;
  /** How many times the file was used. */
  count(id: string): number;
  /** Seconds shown more than once, over all files. */
  repeated(): number;
  /** Never show these seconds: black parts of the file itself. */
  skip(id: string, from: number, to: number): void;
  /** The longest part of the file nobody has seen yet; null when none is as long as `min`. */
  room(id: string, total: number, min: number): { from: number; to: number } | null;
}

export function ledger(): Ledger {
  const seen = new Map<string, [number, number][]>();
  const dark = new Map<string, [number, number][]>();
  const of = (id: string) => [...(seen.get(id) || []), ...(dark.get(id) || [])];
  const free = (id: string, a: number, b: number) => !of(id).some(([x, y]) => Math.min(b, y) - Math.max(a, x) > 0.04);
  return {
    add: (id, from, to) => void seen.set(id, [...(seen.get(id) || []), [from, to]]),
    count: (id) => (seen.get(id) || []).length,
    skip: (id, from, to) => void dark.set(id, [...(dark.get(id) || []), [from, to]]),
    room(id, total, min) {
      let best: { from: number; to: number } | null = null;
      let at = 0;
      for (const [a, b] of [...of(id).sort((x, y) => x[0] - y[0]), [total - 0.02, total] as [number, number]]) {
        if (a - at >= min - 0.001 && (!best || a - at > best.to - best.from)) best = { from: at, to: a };
        at = Math.max(at, b);
      }
      return best;
    },
    find(id, t0, t1, dur, total, strict) {
      const last = Math.max(0, total - dur - 0.02);
      const fits = (a: number) => a >= 0 && a <= last + 0.001 && free(id, a, a + dur);
      const lo = Math.min(last, Math.max(0, t0));
      const hi = Math.min(last, Math.max(lo, t1 - dur));
      // The middle of the moment is where it happens; then the ends; then right after and right before each shown part.
      const inside = [(lo + hi) / 2, lo, hi, ...of(id).flatMap(([x, y]) => [y, x - dur])].filter((a) => a >= lo - 0.001 && a <= hi + 0.001);
      const hit = inside.find(fits);
      if (hit !== undefined) return hit;
      if (strict) return null;
      // A little outside it: the seconds around a moment show the same thing.
      const near = of(id).flatMap(([x, y]) => [y, x - dur]).filter((a) => a > t0 - 1.5 && a < t1 + 0.5).sort((a, b) => Math.abs(a - lo) - Math.abs(b - lo));
      return near.find(fits) ?? null;
    },
    repeated: () => [...seen.values()].reduce((n, list) => n + overlap(list), 0),
  };
}

/** Seconds covered more than once by these ranges. */
export function overlap(list: [number, number][]): number {
  const s = [...list].sort((a, b) => a[0] - b[0]);
  let end = -1;
  let n = 0;
  for (const [a, b] of s) {
    n += Math.max(0, Math.min(b, end) - a);
    end = Math.max(end, b);
  }
  return n;
}
