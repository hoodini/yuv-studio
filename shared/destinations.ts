// Where a video goes, chosen before the edit: the shape, the length and the file size all follow from it (Yuval,
// 30.12.2026: "is it a story, and then 60 seconds? a reel of 90 or 180? LinkedIn up to 15 minutes, wide?").
// The limits are the networks' own as far as they are published, else the careful end of what others report
// (checked 30.12.2026); they change, so the export only says when a video is too long and never cuts it.
import type { Shape } from './shape';

export type ShapeChoice = Shape | 'both';
export interface Destination {
  id: string;
  he: string;
  en: string;
  shape: Shape;
  /** shared/presets EXPORT_PRESETS: size, frame rate and quality. */
  preset: string;
  /** Lengths to choose from, in seconds. 0 = as long as the material holds up. */
  lengths: number[];
  /** The usual one. */
  length: number;
  /** The longest video it takes, in seconds; absent = hours. */
  max?: number;
  /** The biggest file it takes, in MB; absent = no limit that matters. */
  maxMB?: number;
}
export const DESTINATIONS: Destination[] = [
  { id: 'reel', he: 'ריל', en: 'Reel', shape: '9:16', preset: 'reels', lengths: [30, 60, 90, 180, 300, 0], length: 90, max: 900, maxMB: 300 },
  { id: 'story', he: 'סטורי', en: 'Story', shape: '9:16', preset: 'story', lengths: [15, 30, 60], length: 60, max: 60, maxMB: 100 },
  { id: 'tiktok', he: 'טיקטוק', en: 'TikTok', shape: '9:16', preset: 'tiktok', lengths: [30, 60, 90, 180, 300, 0], length: 90, max: 600, maxMB: 287 },
  { id: 'shorts', he: 'שורטס', en: 'Shorts', shape: '9:16', preset: 'shorts', lengths: [30, 60, 90, 180], length: 60, max: 180 },
  { id: 'youtube', he: 'יוטיוב', en: 'YouTube', shape: '16:9', preset: 'youtube', lengths: [180, 300, 600, 900, 0], length: 0 },
  { id: 'linkedin', he: 'לינקדאין', en: 'LinkedIn', shape: '16:9', preset: 'linkedin-wide', lengths: [60, 90, 180, 300, 600, 900], length: 90, max: 900, maxMB: 5000 },
  { id: 'x', he: 'X', en: 'X', shape: '16:9', preset: 'x', lengths: [30, 60, 90, 140], length: 90, max: 140, maxMB: 512 },
];
export const destinationOf = (id: unknown) => DESTINATIONS.find((d) => d.id === id);
/** The destination whose export this is. */
export const destinationOfPreset = (preset: unknown) => DESTINATIONS.find((d) => d.preset === preset);

export const lengthName = (s: number, he: boolean) =>
  !s ? (he ? 'כמה שצריך' : 'As needed') : s < 120 || s % 60 ? (he ? `${s} שניות` : `${s} s`) : he ? `${s / 60} דקות` : `${s / 60} min`;

/** Known places, each once, in the order they were chosen. */
export const cleanDests = (ids: unknown): Destination[] => [...new Set((Array.isArray(ids) ? ids : []).map(destinationOf).filter(Boolean) as Destination[])];

/** What the server may use of a choice that came from outside. */
export function cleanChoice(b: any): { dest?: Destination; dests: Destination[]; length?: number; shapes?: ShapeChoice } {
  const dests = cleanDests([b?.dest, ...(Array.isArray(b?.dests) ? b.dests : [])]);
  const dest = dests[0];
  const max = Math.min(...dests.map((d) => d.max || 900), 900);
  const n = Number(b?.length);
  const length = b?.length === undefined || b?.length === null || b?.length === '' || !Number.isFinite(n) || n < 0 ? undefined : n === 0 ? 0 : Math.min(max, Math.max(10, Math.round(n)));
  // Places of both shapes need both; one shape said on purpose for places of one shape is kept.
  const both = new Set(dests.map((d) => d.shape)).size > 1;
  return { dest, dests, length: length ?? (dest ? (dest.length ? Math.min(dest.length, max) : max < 900 ? max : 0) : undefined), shapes: both ? 'both' : b?.shapes === 'both' || b?.shapes === '9:16' || b?.shapes === '16:9' ? b.shapes : undefined };
}

/** The length asked for in free text, in seconds ("90 שניות", "2 דקות", "a 60 second video"), or null. */
export function lengthFromText(text: string): number | null {
  let out: number | null = null;
  // A time inside a sentence about the content ("ב-90 שניות הראשונות") is not a wish for the length.
  for (const m of String(text || '').matchAll(/(?<![\p{L}\p{N}.,:])(?:(?:של|באורך|עד|כ)[-־ ]?\s*)?(\d{1,3})[\s-]*(שניות|שנ׳|seconds?|secs?|דקות|דק׳|minutes?|mins?)(?![\p{L}\p{N}])(?!\s+(?:הראשונות|האחרונות|לתוך|into|in\b))/giu)) {
    const s = Number(m[1]) * (/^(דק|min)/i.test(m[2]) ? 60 : 1);
    if (s >= 10 && s <= 1800) out = s;
  }
  return out;
}

/**
 * The most the picture may weigh, in Mbit/s, for a video of `sec` seconds to come out under `maxMB`. A tenth is left
 * for the container and for an encoder that overshoots.
 */
export const fitRate = (maxMB: number, sec: number, soundKbps: number) => Math.max(0.3, (maxMB * 8 * 0.9) / Math.max(1, sec) - soundKbps / 1000);
