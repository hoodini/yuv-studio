// PRO: depth titles. Pure rules (no React, no files) shared by the server (server/pro/depth.ts) and the inspector
// (src/pro/TextDepth.tsx), so both agree on where a title sits and what a move needs. Private edition only, like
// everything under src/pro and server/pro.
//
// How depth works in the studio: text tracks are drawn between video layers (shared/renderText.ts textBands), so a
// text track placed right under the speaker's cut-out (a video clip whose asset has alpha) and above the original
// below it shows BEHIND the person. A text track above every video layer is IN FRONT.
import type { Clip, Project, Track } from '../../shared/types';
import { clipEnd } from '../../shared/types';

export type Depth = 'behind' | 'front';

const EPS = 1e-3;
/** Names of the text layers this feature makes; such a layer is removed when its last title moves out. */
export const BEHIND_NAME = 'Behind the speaker';
export const FRONT_NAME = 'In front';
export const DEPTH_TRACK_NAMES = new Set([BEHIND_NAME, FRONT_NAME, 'Text behind']);

const covers = (c: Clip, t: number) => t >= c.start - EPS && t < clipEnd(c) - EPS;
// A ready animation is transparent too, but it is not a person.
const alphaOf = (p: Project, c: Clip) => !!p.assets.find((a) => a.id === c.assetId && !a.anim)?.alpha;

/** The speaker's cut-out at time t: the lowest visible video layer whose clip there has a transparent background. */
export function cutoutAt(p: Project, t: number): { track: Track; clip: Clip } | null {
  for (let i = p.tracks.length - 1; i >= 0; i--) {
    const track = p.tracks[i];
    if (track.kind !== 'video' || track.hidden) continue;
    const clip = track.clips.find((c) => c.type === 'video' && covers(c, t) && alphaOf(p, c));
    if (clip) return { track, clip };
  }
  return null;
}

/**
 * The video clip of the speaker at time t that a background removal would cut out: the lowest visible video layer's
 * clip there (B-roll sits above it). Not the untouched copies a removal leaves below a cut-out (ids ending in _bg).
 */
export function speakerClipAt(p: Project, t: number): Clip | null {
  for (let i = p.tracks.length - 1; i >= 0; i--) {
    const track = p.tracks[i];
    if (track.kind !== 'video' || track.hidden) continue;
    const clip = track.clips.find((c) => covers(c, t) && !c.id.endsWith('_bg') && !p.assets.find((a) => a.id === c.assetId)?.anim);
    if (!clip) continue;
    const a = p.assets.find((x) => x.id === clip.assetId);
    return clip.type === 'video' && a?.kind === 'video' && !a.alpha ? clip : null;
  }
  return null;
}

/** Where a text clip sits now: behind when a visible video layer with clips is above its track. */
export function depthOf(p: Project, clipId: string): Depth | null {
  const ti = p.tracks.findIndex((t) => t.clips.some((c) => c.id === clipId));
  if (ti < 0) return null;
  return p.tracks.slice(0, ti).some((t) => t.kind === 'video' && !t.hidden && t.clips.length) ? 'behind' : 'front';
}

const fits = (t: Track, start: number, end: number, ignoreId?: string) => t.clips.every((c) => c.id === ignoreId || clipEnd(c) <= start + EPS || c.start >= end - EPS);

/** What moving a title to a depth needs: nothing, or a background removal of this clip first (and how long it is). */
export function depthPlan(p: Project, clip: Clip, depth: Depth): { ok: true; cutout?: { clipId: string; seconds: number } } | { ok: false; reason: 'no-speaker' } {
  if (depth === 'front') return { ok: true };
  const mid = clip.start + clip.duration / 2;
  if (cutoutAt(p, mid)) return { ok: true };
  const sp = speakerClipAt(p, mid);
  if (!sp) return { ok: false, reason: 'no-speaker' };
  return { ok: true, cutout: { clipId: sp.id, seconds: sp.duration } };
}

/**
 * The text layer a title from `start` to `end` goes on at a depth (made when none is free). `from` is the layer it is
 * on now: kept when it already is at that depth. Behind needs the speaker's cut-out at that time.
 */
export function depthTrack(p: Project, start: number, end: number, depth: Depth, newTrack: (name: string, index: number) => Track, from?: Track, ignoreId?: string): { track: Track; cutout?: Clip } {
  const mid = (start + end) / 2;
  if (depth === 'front') {
    const firstVideo = p.tracks.findIndex((t) => t.kind === 'video');
    const above = p.tracks.slice(0, firstVideo < 0 ? p.tracks.length : firstVideo).filter((t) => t.kind === 'text');
    if (from && above.includes(from)) return { track: from };
    // Not a caption layer: those hold captions only.
    const free = above.find((t) => fits(t, start, end, ignoreId));
    return { track: free || newTrack(FRONT_NAME, 0) };
  }
  const cut = cutoutAt(p, mid);
  if (!cut) throw Object.assign(new Error('There is no cut-out of the speaker at this time. Remove the background first.'), { status: 400 });
  // The text layers right under the cut-out, down to the next video layer (the original or a background).
  const ci = p.tracks.indexOf(cut.track);
  const between: Track[] = [];
  for (let j = ci + 1; j < p.tracks.length && p.tracks[j].kind !== 'video'; j++) if (p.tracks[j].kind === 'text') between.push(p.tracks[j]);
  if (from && between.includes(from)) return { track: from, cutout: cut.clip };
  const free = between.find((t) => fits(t, start, end, ignoreId));
  return { track: free || newTrack(BEHIND_NAME, ci + 1), cutout: cut.clip };
}
