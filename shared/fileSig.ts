// Is this the file that already came up? A phone hands over the same video under the same name with a few different
// bytes in its header every time it is picked (85 of 381 million, measured 29.12.2026), so a hash of the whole file
// never matches. The size and three samples from the body of the file do. Not a security check: it only ever chooses
// between files the same person may already open.

const SAMPLE = 64 * 1024;
/** Under this the header is too large a part of the file to step around: it simply goes up again. */
export const SIG_MIN = 1024 * 1024;

/** Where the samples start: past the header, spread over the file. */
export const sigOffsets = (size: number) => [0.3, 0.55, 0.8].map((k) => Math.floor(size * k));
export const SIG_SAMPLE = SAMPLE;

/** Two 32-bit rolling hashes over the samples, as text. */
export function sigOf(parts: Uint8Array[]): string {
  let a = 0x811c9dc5;
  let b = 0x1b873593;
  for (const p of parts)
    for (let i = 0; i < p.length; i++) {
      a = Math.imul(a ^ p[i], 0x01000193);
      b = Math.imul(b + p[i] + 1, 0x5bd1e995) ^ (b >>> 13);
    }
  return `${(a >>> 0).toString(16).padStart(8, '0')}${(b >>> 0).toString(16).padStart(8, '0')}`;
}
