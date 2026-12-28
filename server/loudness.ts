// The loudness of a finished video. Social networks play everything at about -14 LUFS: they turn a loud video down,
// but most of them leave a quiet one quiet, so it sounds weak next to its neighbours. The export measures the whole
// mix and moves it to that level with one gain, so the balance between voice, music and effects stays as it was set.
import { FFMPEG, run } from './media';

/** What the big networks play at, integrated LUFS. */
export const TARGET_LUFS = -14;
/** The highest peak, dBTP. AAC overshoots a little, so it stays under 0 after encoding. */
const PEAK_DB = -1.5;
/** Quieter than this is silence or room noise, not a mix: raising it would only bring up hiss. */
const FLOOR_LUFS = -45;
const MAX_GAIN_DB = 15;

/** The gain in dB that brings a mix to the target. 0 when it cannot be measured, is close to silent, or is already there. */
export function gainFor(lufs: number | null) {
  if (lufs == null || !Number.isFinite(lufs) || lufs < FLOOR_LUFS) return 0;
  const g = Math.min(MAX_GAIN_DB, TARGET_LUFS - lufs);
  return Math.abs(g) < 0.3 ? 0 : Math.round(g * 100) / 100;
}

/**
 * Gain, then a limiter. The limiter works at four times the sample rate, so it also catches peaks between samples.
 * level=disabled: by default alimiter raises its output back to full scale, which undoes the ceiling.
 */
export const levelFilter = (gainDb: number) =>
  `volume=${gainDb.toFixed(2)}dB:precision=double,aresample=192000,alimiter=limit=${Math.pow(10, PEAK_DB / 20).toFixed(4)}:level=disabled,aresample=48000`;

/** Integrated loudness of a file (after `filter`, if given). null when it is too short or silent. */
export async function measureLufs(file: string, filter = ''): Promise<number | null> {
  const r = await run(FFMPEG, ['-hide_banner', '-nostats', '-i', file, '-vn', '-af', `${filter ? `${filter},` : ''}ebur128`, '-f', 'null', '-']);
  const m = [...r.stderr.matchAll(/I:\s+(-?[\d.]+) LUFS/g)].pop();
  const v = m ? Number(m[1]) : NaN;
  return Number.isFinite(v) && v > -70 ? v : null;
}

/** The filter that brings a mix to the target, and the loudness before and after it. */
export async function levelMix(file: string): Promise<{ filter: string; before: number | null; after: number | null }> {
  const before = await measureLufs(file);
  let gain = gainFor(before);
  if (!gain) return { filter: levelFilter(0), before, after: before };
  let after = await measureLufs(file, levelFilter(gain));
  // The limiter takes a little loudness away when it holds many peaks: made up once.
  if (gain > 0 && after != null && TARGET_LUFS - after > 0.5 && gain < MAX_GAIN_DB) {
    gain = Math.min(MAX_GAIN_DB, gain + Math.min(3, TARGET_LUFS - after));
    after = await measureLufs(file, levelFilter(gain));
  }
  return { filter: levelFilter(gain), before, after };
}
