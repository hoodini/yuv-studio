// Edit operations. Every function mutates the project it is given; the UI runs them inside immer,
// the server runs them on the stored project. The REST API and the MCP server call the same code.
import { LAYOUTS, CAPTION_PRESETS, TITLE_PRESETS, baseStyle, neutralFx, noTransition } from './presets';
import { coverScale, mediaRect, slotTransform, EASES, pickTransform, transformAt } from './geometry';
import { addBumper, applyBrandStyle, brandCaptionStyle, brandTitleStyle, clearBrandStyle } from './brand';
import type { Asset, BlendMode, Clip, Ease, Keyframe, Project, TextStyle, Track, TrackKind, Transform, Watermark, Word } from './types';
import { copyClips, deleteLinked, insertLinked, moveLinked, pasteClips, trimLinked } from './linked';
import { audioFades, clamp, clipEnd, projectDuration, uid } from './types';

const EPS = 1e-4;
export const defaultTransform = (): Transform => ({ x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1 });
export const captionTransform = (): Transform => ({ x: 0.5, y: 0.84, scale: 1, rotation: 0, opacity: 1 });
const isHebrew = (s: string) => /[֐-׿]/.test(s);

export function newProject(name = 'Untitled', width = 1920, height = 1080, fps = 60): Project {
  const now = new Date().toISOString();
  return {
    id: uid('p_'),
    name,
    width,
    height,
    fps,
    // Two layers of each from the start, so a clip can be dragged above or below another right away.
    tracks: [
      { id: uid('t_'), kind: 'video', name: 'Video 2', muted: false, hidden: false, clips: [] },
      { id: uid('t_'), kind: 'video', name: 'Video 1', muted: false, hidden: false, clips: [] },
      { id: uid('t_'), kind: 'audio', name: 'Audio 1', muted: false, hidden: false, clips: [] },
      { id: uid('t_'), kind: 'audio', name: 'Audio 2', muted: false, hidden: false, clips: [] },
    ],
    assets: [],
    markIn: null,
    markOut: null,
    rev: 0,
    createdAt: now,
    updatedAt: now,
  };
}

export function findClip(p: Project, id: string) {
  for (const track of p.tracks) {
    const index = track.clips.findIndex((c) => c.id === id);
    if (index >= 0) return { track, clip: track.clips[index], index };
  }
  return null;
}
const need = (p: Project, id: string) => {
  const f = findClip(p, id);
  if (!f) throw new Error(`Clip not found: ${id}`);
  return f;
};
const needTrack = (p: Project, id: string) => {
  const t = p.tracks.find((x) => x.id === id);
  if (!t) throw new Error(`Track not found: ${id}`);
  return t;
};
const sortTrack = (t: Track) => t.clips.sort((a, b) => a.start - b.start);
const snapFrame = (p: Project, t: number) => Math.max(0, Math.round(t * p.fps) / p.fps);

/** Tracks are ordered top layer first: text and captions, then video, then audio. */
/**
 * Close the hairline holes between shots: a gap of up to a frame and a half shows as one black frame, a flicker at the
 * cut (30.12.2026). The clip before is held to the next one; when its file has no more, the next one starts earlier.
 */
export function sealGaps(p: Project): number {
  const most = 1.5 / (p.fps || 30);
  let n = 0;
  for (const t of p.tracks) {
    if (t.kind !== 'video') continue;
    const cs = [...t.clips].sort((a, b) => a.start - b.start);
    for (let i = 1; i < cs.length; i++) {
      const [a, b] = [cs[i - 1], cs[i]];
      const gap = b.start - (a.start + a.duration);
      if (!(gap > 1e-6 && gap <= most)) continue;
      const asset = p.assets.find((x) => x.id === a.assetId);
      const room = a.type !== 'video' || !asset?.duration || a.in + (a.duration + gap) * a.speed <= asset.duration;
      if (room) a.duration = b.start - a.start;
      else {
        b.in = Math.max(0, b.in - (b.type === 'video' ? gap * b.speed : 0));
        b.start -= gap;
        b.duration += gap;
      }
      n++;
    }
  }
  return n;
}

export function addTrack(p: Project, kind: TrackKind, name?: string): Track {
  const count = p.tracks.filter((t) => t.kind === kind).length + 1;
  const label = { video: 'Video', audio: 'Audio', text: 'Text', caption: 'Captions' }[kind];
  const track: Track = { id: uid('t_'), kind, name: name || `${label} ${count}`, muted: false, hidden: false, clips: [] };
  if (kind === 'caption') {
    const preset = p.brand ? CAPTION_PRESETS.find((x) => x.id === p.brand!.captionPreset) || CAPTION_PRESETS[0] : CAPTION_PRESETS[0];
    track.style = p.brand ? brandCaptionStyle(p.brand, preset.id) : { ...preset.style };
    track.transform = captionTransform();
    track.captionPreset = preset.id;
  }
  let index = p.tracks.length;
  if (kind === 'text' || kind === 'caption') index = 0;
  else if (kind === 'video') {
    const i = p.tracks.findIndex((t) => t.kind === 'video' || t.kind === 'audio');
    index = i < 0 ? p.tracks.length : i;
  }
  p.tracks.splice(index, 0, track);
  return track;
}

export function removeTrack(p: Project, trackId: string) {
  needTrack(p, trackId);
  p.tracks = p.tracks.filter((t) => t.id !== trackId);
}

/** Move a track to another layer position: 0 = the top layer. */
export function moveTrack(p: Project, trackId: string, index: number) {
  const i = p.tracks.findIndex((t) => t.id === trackId);
  if (i < 0) throw Object.assign(new Error(`Track not found: ${trackId}`), { status: 404 });
  const [t] = p.tracks.splice(i, 1);
  p.tracks.splice(clamp(Math.round(index), 0, p.tracks.length), 0, t);
  return p.tracks.map((x) => x.id);
}

export function updateTrack(p: Project, trackId: string, patch: Partial<Track>) {
  const t = needTrack(p, trackId);
  const { style, transform, clips, id, kind, ...rest } = patch as any;
  Object.assign(t, rest);
  if (style) t.style = { ...(t.style || baseStyle), ...style };
  if (transform) t.transform = { ...(t.transform || captionTransform()), ...transform };
}

/** First start time >= `start` where a clip of `duration` fits on the track without overlap. */
export function freeStart(track: Track, start: number, duration: number, ignoreId?: string) {
  let s = Math.max(0, start);
  const others = track.clips.filter((c) => c.id !== ignoreId).sort((a, b) => a.start - b.start);
  for (const c of others) {
    if (s + duration <= c.start + EPS) break;
    if (s < clipEnd(c) - EPS) s = clipEnd(c);
  }
  return s;
}

function blankClip(type: Clip['type'], start: number, duration: number): Clip {
  return { id: uid('c_'), type, start, duration, in: 0, speed: 1, volume: 1, muted: false, transform: defaultTransform(), fx: neutralFx(), tin: noTransition(), tout: noTransition() };
}

export interface AddMediaOpts {
  trackId?: string;
  start?: number;
  /** Put the clip on a layer above the main video, muted. */
  broll?: boolean;
  duration?: number;
  in?: number;
}

/** The asset's picture has another shape than the frame (more than 3% apart). */
export const otherShape = (p: Project, a: { width?: number; height?: number }) => !!(a.width && a.height) && Math.abs(a.width / a.height - p.width / p.height) > 0.03 * (p.width / p.height);

export function addMediaClip(p: Project, assetId: string, o: AddMediaOpts = {}): Clip {
  const asset = p.assets.find((a) => a.id === assetId);
  if (!asset) throw new Error(`Asset not found: ${assetId}`);
  const kind: TrackKind = asset.kind === 'audio' ? 'audio' : 'video';
  const inPoint = clamp(o.in ?? 0, 0, Math.max(0, asset.duration - 0.05));
  const duration = o.duration ?? (asset.kind === 'image' ? 4 : Math.max(0.1, asset.duration - inPoint));
  let track: Track | undefined = o.trackId ? needTrack(p, o.trackId) : undefined;
  if (track && track.kind !== kind) throw new Error(`A ${asset.kind} clip cannot go on a ${track.kind} track`);
  const tracksOfKind = p.tracks.filter((t) => t.kind === kind);
  // The first video dropped into an empty project sets the frame size and frame rate.
  const empty = p.tracks.every((t) => t.clips.length === 0);
  if (empty && !p.sizeLocked && asset.kind === 'video' && asset.width && asset.height) {
    p.width = asset.width - (asset.width % 2);
    p.height = asset.height - (asset.height % 2);
    if (asset.fps) p.fps = asset.fps > 49 ? 60 : asset.fps > 27 ? 30 : Math.round(asset.fps);
  }
  let start = o.start;
  if (!track) {
    if (o.broll && kind === 'video') {
      const main = tracksOfKind[tracksOfKind.length - 1];
      const at = start ?? 0;
      track = tracksOfKind.find((t) => t !== main && freeStart(t, at, duration) <= at + EPS) || addTrack(p, 'video');
    } else if (kind === 'video') {
      track = tracksOfKind[tracksOfKind.length - 1] || addTrack(p, 'video');
    } else {
      const at = start ?? 0;
      track = tracksOfKind.find((t) => freeStart(t, at, duration) <= at + EPS) || tracksOfKind[0] || addTrack(p, 'audio');
    }
  }
  if (start == null) start = track.clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0);
  const clip = blankClip(asset.kind, freeStart(track, snapFrame(p, start), duration), duration);
  clip.assetId = asset.id;
  clip.name = asset.name;
  clip.in = inPoint;
  if (o.broll) clip.muted = true;
  if (track.slot && asset.kind !== 'audio') clip.transform = { ...clip.transform, ...slotTransform(p, asset, track.slot) };
  // A picture of another shape than the frame (a 16:9 video in a 9:16 reel) gets a blurred copy of itself behind it
  // instead of black bars. Not for B-roll or a layout slot, which are placed on purpose.
  // (never behind a transparent overlay: its clear parts would show the blurred copy, not the layers below)
  else if (!o.broll && asset.kind !== 'audio' && !asset.alpha && otherShape(p, asset)) clip.backdrop = 'blur';
  track.clips.push(clip);
  sortTrack(track);
  return clip;
}

export interface AddTextOpts {
  text?: string;
  preset?: string;
  start?: number;
  duration?: number;
  trackId?: string;
  style?: Partial<TextStyle>;
  transform?: Partial<Transform>;
}

export function addTextClip(p: Project, o: AddTextOpts = {}): Clip {
  const preset = TITLE_PRESETS.find((x) => x.id === o.preset) || TITLE_PRESETS[0];
  const duration = o.duration ?? 3;
  const start = snapFrame(p, o.start ?? 0);
  let track = o.trackId ? needTrack(p, o.trackId) : p.tracks.find((t) => t.kind === 'text' && freeStart(t, start, duration) <= start + EPS);
  if (!track) track = addTrack(p, 'text');
  if (track.kind !== 'text') throw new Error('Text clips go on text tracks');
  const clip = blankClip('text', freeStart(track, start, duration), duration);
  clip.text = o.text ?? preset.sample;
  clip.name = clip.text;
  clip.style = { ...(p.brand ? brandTitleStyle(p.brand, preset.id) : preset.style), ...(o.style || {}) };
  clip.preset = preset.id;
  clip.transform = { ...defaultTransform(), y: preset.y ?? 0.5, ...(o.transform || {}) };
  track.clips.push(clip);
  sortTrack(track);
  return clip;
}

/** The part of clip `c` that covers the timeline range [a, b). */
/**
 * The keyframes of the part of a clip that starts `delta` seconds in and lasts `duration`: the ones inside it,
 * shifted, plus one at each end with the value the move had there.
 */
function rebaseKeyframes(c: Clip, delta: number, duration: number): Keyframe[] {
  const src = c.keyframes || [];
  const inside = src.filter((k) => k.t > delta + EPS && k.t < delta + duration - EPS).map((k) => ({ ...k, t: k.t - delta }));
  const after = src.find((k) => k.t >= delta + duration - EPS);
  return [{ ...transformAt(c, delta), t: 0, ease: 'linear' as Ease }, ...inside, { ...transformAt(c, delta + duration), t: duration, ease: after?.ease || 'linear' }];
}
const cleanKeyframes = (clip: Clip, list: any[]): Keyframe[] => {
  const base = clip.transform;
  const num = (v: any, d: number) => (Number.isFinite(Number(v)) ? Number(v) : d);
  const out = list
    .map((k) => ({
      t: clamp(num(k?.t, 0), 0, clip.duration),
      x: num(k?.x, base.x),
      y: num(k?.y, base.y),
      scale: clamp(num(k?.scale, base.scale), 0.01, 20),
      rotation: num(k?.rotation, base.rotation),
      opacity: clamp(num(k?.opacity, base.opacity), 0, 1),
      ease: (EASES.includes(k?.ease) ? k.ease : 'ease-in-out') as Ease,
    }))
    .sort((a, b) => a.t - b.t);
  // two keyframes on the same moment: the later one in the list wins
  return out.filter((k, i) => i === out.length - 1 || out[i + 1].t - k.t > EPS);
};

/**
 * Set (or move) a keyframe at a timeline time. Values not given keep what the clip shows at that moment, so
 * "add a keyframe here, then change the scale" works. The first keyframe of a clip starts from its fixed transform.
 */
export function setKeyframe(p: Project, clipId: string, time: number, values: Partial<Transform> = {}, ease?: Ease): Keyframe {
  const { clip } = need(p, clipId);
  if (clip.type === 'audio' || clip.type === 'caption') throw new Error('Only video, image and text clips can be animated');
  const t = clamp(snapFrame(p, time) - clip.start, 0, clip.duration);
  const list = clip.keyframes || [];
  const half = 0.5 / p.fps;
  const old = list.find((k) => Math.abs(k.t - t) <= half);
  const kf: Keyframe = { ...transformAt(clip, t), ...pickPatch(values), t: old ? old.t : t, ease: ease && EASES.includes(ease) ? ease : old?.ease || 'ease-in-out' };
  clip.keyframes = cleanKeyframes(clip, [...list.filter((k) => k !== old), kf]);
  return kf;
}
const pickPatch = (v: Partial<Transform>) => {
  const out: Partial<Transform> = {};
  for (const key of ['x', 'y', 'scale', 'rotation', 'opacity'] as const) if (v[key] != null && Number.isFinite(Number(v[key]))) out[key] = Number(v[key]);
  return out;
};

/** Remove the keyframe at a timeline time, or every keyframe when no time is given. The clip keeps how it looked. */
export function removeKeyframes(p: Project, clipId: string, time?: number) {
  const { clip } = need(p, clipId);
  const list = clip.keyframes || [];
  if (!list.length) return 0;
  if (time == null) {
    clip.transform = pickTransform(list[0]);
    delete clip.keyframes;
    return list.length;
  }
  const t = snapFrame(p, time) - clip.start;
  const hit = list.reduce((best, k) => (Math.abs(k.t - t) < Math.abs(best.t - t) ? k : best), list[0]);
  if (Math.abs(hit.t - t) > 0.5 / p.fps + EPS) return 0;
  const rest = list.filter((k) => k !== hit);
  if (rest.length) clip.keyframes = rest;
  else {
    clip.transform = pickTransform(hit);
    delete clip.keyframes;
  }
  return 1;
}

/**
 * Change a clip's transform the way the editor does: a clip that is animated gets a keyframe at `time`,
 * a clip that is not simply changes.
 */
export function applyTransform(p: Project, clipId: string, values: Partial<Transform>, time: number) {
  const { clip } = need(p, clipId);
  if (clip.keyframes?.length) setKeyframe(p, clipId, time, values);
  else clip.transform = { ...clip.transform, ...pickPatch(values) };
}

export interface ZoomOpts {
  /** Timeline time the zoom starts. Default: the start of the clip. */
  start?: number;
  /** Timeline time the picture is back to normal. Without it the clip stays zoomed to its end. */
  end?: number;
  /** How much closer: 1.5 = one and a half times the clip's current size. Below 1 zooms out. */
  scale?: number;
  /** The point to zoom towards, as fractions of the frame (0.5, 0.5 = the centre). */
  x?: number;
  y?: number;
  /** Seconds the move in (and the move back) takes. Default 0.6, or the whole span for a slow push. */
  ramp?: number;
  ease?: Ease;
}
/**
 * Zoom towards a point and (with `end`) back out. It writes ordinary keyframes: one where the move starts,
 * one where it arrives, and, when it returns, one where it leaves and one where it is back.
 */
export function addZoom(p: Project, clipId: string, o: ZoomOpts = {}): Keyframe[] {
  const { clip } = need(p, clipId);
  const from = clamp(o.start ?? clip.start, clip.start, clipEnd(clip));
  const to = o.end != null ? clamp(o.end, from, clipEnd(clip)) : undefined;
  const span = (to ?? clipEnd(clip)) - from;
  if (span < 2 / p.fps) throw new Error('The zoom needs at least two frames of the clip');
  const z = clamp(Number(o.scale) || 1.5, 0.05, 20);
  const ease: Ease = o.ease && EASES.includes(o.ease) ? o.ease : 'ease-in-out';
  const ramp = clamp(Number(o.ramp) || (to == null ? Math.min(0.6, span) : Math.min(0.6, span / 2)), 1 / p.fps, to == null ? span : span / 2);
  const fx = o.x ?? 0.5;
  const fy = o.y ?? 0.5;
  // Zooming about a point: the centre moves away from it by the same factor the picture grows.
  const zoomed = (b: Transform): Partial<Transform> => ({ scale: b.scale * z, x: fx + (b.x - fx) * z, y: fy + (b.y - fy) * z });
  const base = transformAt(clip, from - clip.start);
  const made = [setKeyframe(p, clipId, from, base, 'linear'), setKeyframe(p, clipId, from + ramp, zoomed(base), ease)];
  if (to != null) {
    const back = transformAt(clip, to - clip.start);
    if (to - ramp > from + ramp + EPS) made.push(setKeyframe(p, clipId, to - ramp, zoomed(base), 'linear'));
    made.push(setKeyframe(p, clipId, to, { ...back, scale: base.scale, x: base.x, y: base.y }, ease));
  }
  return made;
}

export function slice(c: Clip, a: number, b: number, keepId = false): Clip | null {
  a = Math.max(a, c.start);
  b = Math.min(b, clipEnd(c));
  if (b - a < EPS) return null;
  const delta = a - c.start;
  const n: Clip = JSON.parse(JSON.stringify(c));
  if (!keepId) n.id = uid('c_');
  n.start = a;
  n.duration = b - a;
  if (c.type === 'video' || c.type === 'audio') n.in = c.in + delta * c.speed;
  if (delta > EPS) n.tin = noTransition();
  if (clipEnd(c) - b > EPS) n.tout = noTransition();
  if (c.keyframes?.length) n.keyframes = rebaseKeyframes(c, delta, n.duration);
  if (c.words?.length) {
    n.words = c.words
      .filter((w) => (w.t0 + w.t1) / 2 >= delta && (w.t0 + w.t1) / 2 < delta + n.duration)
      .map((w) => ({ ...w, t0: Math.max(0, w.t0 - delta), t1: Math.min(n.duration, w.t1 - delta) }));
    if (!n.words.length) return null;
    n.text = n.words.map((w) => w.text).join(' ');
    n.name = n.text;
  }
  return n;
}

export function splitClip(p: Project, clipId: string, t: number): Clip | null {
  const { track, clip, index } = need(p, clipId);
  t = snapFrame(p, t);
  if (t <= clip.start + EPS || t >= clipEnd(clip) - EPS) return null;
  const left = slice(clip, clip.start, t, true);
  const right = slice(clip, t, clipEnd(clip));
  const parts = [left, right].filter(Boolean) as Clip[];
  track.clips.splice(index, 1, ...parts);
  return right;
}

/** Split every clip under time `t` (or only the given clips). */
export function splitAt(p: Project, t: number, clipIds?: string[]): string[] {
  const made: string[] = [];
  for (const track of p.tracks) {
    for (const c of [...track.clips]) {
      if (clipIds?.length && !clipIds.includes(c.id)) continue;
      const r = splitClip(p, c.id, t);
      if (r) made.push(r.id);
    }
  }
  return made;
}

/** Delete clips. With `ripple`, later clips on the same track move left to close the gap. */
export function deleteClips(p: Project, ids: string[], ripple = false) {
  for (const id of ids) {
    const f = findClip(p, id);
    if (!f) continue;
    const { track, clip } = f;
    track.clips = track.clips.filter((c) => c.id !== id);
    if (ripple) for (const c of track.clips) if (c.start >= clipEnd(clip) - EPS) c.start = Math.max(0, c.start - clip.duration);
  }
}

/** Remove the timeline range [t0, t1) from every track and close the gap. */
export function cutRange(p: Project, t0: number, t1: number, trackIds?: string[]) {
  t0 = snapFrame(p, Math.min(t0, t1));
  t1 = snapFrame(p, Math.max(t0, t1));
  const len = t1 - t0;
  if (len < EPS) return 0;
  for (const track of p.tracks) {
    if (trackIds?.length && !trackIds.includes(track.id)) continue;
    const out: Clip[] = [];
    for (const c of track.clips) {
      const e = clipEnd(c);
      if (e <= t0 + EPS) out.push(c);
      else if (c.start >= t1 - EPS) out.push({ ...c, start: c.start - len });
      else {
        const left = c.start < t0 - EPS ? slice(c, c.start, t0, true) : null;
        const right = e > t1 + EPS ? slice(c, t1, e, !left) : null;
        if (left) out.push(left);
        if (right) out.push({ ...right, start: t0 });
      }
    }
    track.clips = out;
    sortTrack(track);
  }
  if (p.markIn != null || p.markOut != null) {
    p.markIn = null;
    p.markOut = null;
  }
  return len;
}

export function sourceLimit(p: Project, c: Clip) {
  if (c.type !== 'video' && c.type !== 'audio') return Infinity;
  return p.assets.find((a) => a.id === c.assetId)?.duration ?? Infinity;
}

/**
 * Drag a clip edge. `edge: 'start'` trims the beginning, `'end'` trims the end. A longer end stops at the next clip on
 * its layer. With `push` it moves that clip and the ones after it along (a gap before them is used up first), and
 * clips that touch the end follow it back when it gets shorter. Nothing is ever covered or removed.
 */
export function trimClip(p: Project, clipId: string, edge: 'start' | 'end', t: number, push = false) {
  const { track, clip } = need(p, clipId);
  t = snapFrame(p, t);
  const others = track.clips.filter((c) => c.id !== clip.id);
  const min = 1 / p.fps;
  if (edge === 'start') {
    const prevEnd = others.filter((c) => clipEnd(c) <= clip.start + EPS).reduce((m, c) => Math.max(m, clipEnd(c)), 0);
    const earliest = clip.type === 'video' || clip.type === 'audio' ? clip.start - clip.in / clip.speed : 0;
    const ns = clamp(t, Math.max(prevEnd, earliest, 0), clipEnd(clip) - min);
    const delta = ns - clip.start;
    if (clip.type === 'video' || clip.type === 'audio') clip.in = Math.max(0, clip.in + delta * clip.speed);
    if (clip.words) clip.words = clip.words.map((w) => ({ ...w, t0: w.t0 - delta, t1: w.t1 - delta }));
    if (clip.keyframes?.length) clip.keyframes = delta > 0 ? rebaseKeyframes(clip, delta, clip.duration - delta) : clip.keyframes.map((k) => ({ ...k, t: k.t - delta }));
    clip.duration -= delta;
    clip.start = ns;
  } else {
    const oldEnd = clipEnd(clip);
    const after = others.filter((c) => c.start >= oldEnd - EPS);
    const nextStart = after.reduce((m, c) => Math.min(m, c.start), Infinity);
    const latest = clip.start + (sourceLimit(p, clip) - clip.in) / clip.speed;
    const d = clamp(t, clip.start + min, Math.min(push ? Infinity : nextStart, latest)) - clip.start;
    if (clip.keyframes?.length && clip.keyframes.some((k) => k.t > d + EPS)) clip.keyframes = rebaseKeyframes(clip, 0, d);
    clip.duration = d;
    const by = clipEnd(clip) - nextStart;
    if (push && after.length && (by > EPS || nextStart - oldEnd < EPS)) for (const c of after) c.start += by;
  }
}

export function moveClip(p: Project, clipId: string, start: number, trackId?: string) {
  const { track, clip } = need(p, clipId);
  let target = trackId ? needTrack(p, trackId) : track;
  const kindOf = (c: Clip): TrackKind => (c.type === 'image' ? 'video' : (c.type as TrackKind));
  if (target.kind !== kindOf(clip)) target = track;
  if (target !== track) {
    track.clips = track.clips.filter((c) => c.id !== clip.id);
    target.clips.push(clip);
    // In a layout, a clip moved to another layer takes that layer's place in the frame.
    if (!clip.keyframes?.length && (target.slot || track.slot)) {
      const asset = p.assets.find((a) => a.id === clip.assetId);
      clip.transform = { ...clip.transform, ...(target.slot ? slotTransform(p, asset, target.slot) : { x: 0.5, y: 0.5, scale: 1 }) };
    }
  }
  clip.start = freeStart(target, snapFrame(p, start), clip.duration, clip.id);
  sortTrack(target);
}

const kindOfClip = (c: Clip): TrackKind => (c.type === 'image' ? 'video' : (c.type as TrackKind));
/** Move a clip onto a layer, refitting it when it leaves or enters a layout slot. */
function changeTrack(p: Project, clip: Clip, from: Track, to: Track) {
  if (from === to) return;
  from.clips = from.clips.filter((c) => c.id !== clip.id);
  to.clips.push(clip);
  if (!clip.keyframes?.length && (to.slot || from.slot)) {
    const asset = p.assets.find((a) => a.id === clip.assetId);
    clip.transform = { ...clip.transform, ...(to.slot ? slotTransform(p, asset, to.slot) : { x: 0.5, y: 0.5, scale: 1 }) };
  }
}

/** While dragging: put a clip anywhere, overlaps allowed. `insertClip` settles it when the clip is let go. */
export function placeClip(p: Project, clipId: string, start: number, trackId?: string) {
  const { track, clip } = need(p, clipId);
  const target = trackId ? needTrack(p, trackId) : track;
  if (target.kind === kindOfClip(clip)) changeTrack(p, clip, track, target);
  clip.start = Math.max(0, start);
  sortTrack(target.kind === kindOfClip(clip) ? target : track);
}

/**
 * An overlay (light leak, film grain, dust, flare...): on a new video layer above everything, filling the frame,
 * muted, mixed with `screen` so its black disappears and only the light stays.
 */
export function addOverlayClip(p: Project, assetId: string, o: { start?: number; duration?: number; blend?: BlendMode } = {}): Clip {
  const asset = p.assets.find((a) => a.id === assetId);
  if (!asset || asset.kind === 'audio') throw Object.assign(new Error('An overlay must be a video or an image in the project'), { status: 400 });
  const clip = addMediaClip(p, assetId, { start: o.start ?? 0, duration: o.duration, broll: true });
  moveClipToNewTrack(p, clip.id, 'above', clip.start);
  const c = need(p, clip.id).clip;
  c.blend = o.blend || 'screen';
  c.muted = true;
  c.transform = { ...c.transform, x: 0.5, y: 0.5, scale: coverScale(p, asset) };
  return c;
}

/**
 * Drop a clip into a layer the way editors like CapCut do: it goes in at `at` and the clips from there on move right
 * to make room. Dropped inside another clip, it goes before it (first half) or after it (second half).
 * With `ripple`, the gap it left behind closes. `from` is where the clip was before the drag started.
 */
export function insertClip(p: Project, clipId: string, at: number, o: { trackId?: string; ripple?: boolean; from?: { trackId: string; start: number } } = {}) {
  const { track: now, clip } = need(p, clipId);
  let target = o.trackId ? needTrack(p, o.trackId) : now;
  if (target.kind !== kindOfClip(clip)) target = now;
  const dur = clip.duration;
  now.clips = now.clips.filter((c) => c.id !== clip.id);
  const from = o.from && p.tracks.find((t) => t.id === o.from!.trackId);
  if (o.ripple && from) {
    const gapEnd = o.from!.start + dur;
    for (const c of from.clips) if (c.start >= gapEnd - EPS) c.start = Math.max(0, c.start - dur);
    if (from === target && at >= gapEnd - EPS) at -= dur;
  }
  at = Math.max(0, at);
  const hit = target.clips.find((c) => at > c.start + EPS && at < clipEnd(c) - EPS);
  if (hit) at = at < hit.start + hit.duration / 2 ? hit.start : clipEnd(hit);
  at = snapFrame(p, at);
  const after = target.clips.filter((c) => c.start >= at - EPS);
  const first = after.reduce((m, c) => Math.min(m, c.start), Infinity);
  const push = Math.max(0, at + dur - first);
  if (push > EPS) for (const c of after) c.start += push;
  now.clips.push(clip);
  changeTrack(p, clip, now, target);
  clip.start = at;
  sortTrack(target);
  if (from) sortTrack(from);
  return { start: at, trackId: target.id, pushed: push > EPS ? after.length : 0 };
}

/** The parts of [a, b] that no clip in `clips` covers. */
function freeParts(clips: { start: number; duration: number }[], a: number, b: number): [number, number][] {
  const out: [number, number][] = [];
  let at = a;
  for (const c of [...clips].sort((x, y) => x.start - y.start)) {
    if (c.start >= b) break;
    if (c.start > at + EPS) out.push([at, c.start]);
    at = Math.max(at, c.start + c.duration);
  }
  if (b > at + EPS) out.push([at, b]);
  return out;
}

/**
 * Move several clips by the same amount, on one layer or many: the distances between them never change. Where there
 * is room they simply slide. When they land on other clips, or pass over one, they go in between: the clips after
 * them move right on every layer involved, and with `ripple` the time they left empty on all their layers closes.
 * `trackId` moves them to another layer of the same kind, when they all come from one layer.
 * `cascade`: only the clips in the way move, by as little as it takes. `pack`: put in between, never leaving a gap.
 */
export function moveClips(p: Project, clipIds: string[], by: number, o: { trackId?: string; ripple?: boolean; cascade?: boolean; pack?: boolean } = {}) {
  const ids = new Set(clipIds);
  const picked = [...ids].map((id) => need(p, id));
  if (!picked.length) return { by: 0, pushed: 0 };
  const first = Math.min(...picked.map((x) => x.clip.start));
  const from = first;
  by = Math.max(-first, Math.round(by * p.fps) / p.fps);
  const sources = [...new Set(picked.map((x) => x.track))];
  const others = (t: Track) => t.clips.filter((c) => !ids.has(c.id));
  // The time they leave empty on all of their layers.
  let spans = freeParts([], first, Math.max(...picked.map((x) => clipEnd(x.clip))));
  spans = spans.flatMap(([a, b]) => {
    const taken = picked.map((x) => x.clip).filter((c) => c.start < b && clipEnd(c) > a);
    const empty = freeParts(taken, a, b);
    return freeParts(empty.map(([s, e]) => ({ start: s, duration: e - s })), a, b);
  });
  for (const t of sources) spans = spans.flatMap(([a, b]) => freeParts(others(t), a, b));

  const target = o.trackId && sources.length === 1 ? needTrack(p, o.trackId) : null;
  const changed = !!target && target !== sources[0] && picked.every((x) => kindOfClip(x.clip) === target.kind);
  const mid = (c: Clip) => c.start + c.duration / 2;
  let between = changed;
  if (!changed) for (const { track, clip } of picked) for (const c of others(track)) if (mid(c) > mid(clip) !== mid(c) > mid(clip) + by) between = true;
  const offset = new Map(picked.map((x) => [x.clip.id, x.clip.start - first]));
  if (changed) for (const { clip } of picked) changeTrack(p, clip, sources[0], target!);
  const layers = changed ? [target!] : sources;
  const mine = (t: Track) => t.clips.filter((c) => ids.has(c.id));
  let at = first + by;
  for (const t of layers) for (const m of mine(t)) for (const c of others(t)) if (at + offset.get(m.id)! < clipEnd(c) - EPS && at + offset.get(m.id)! + m.duration > c.start + EPS) between = true;

  let pushed = 0;
  if (between) {
    const starts = (t: Track) => Math.min(...mine(t).map((c) => offset.get(c.id)!));
    const ends = (t: Track) => Math.max(...mine(t).map((c) => offset.get(c.id)! + c.duration));
    // The edge that leads the way decides: a clip is passed once that edge is over its middle.
    const right = by > 0 && !changed;
    if (!right) {
      const lead = layers.find((t) => mine(t).some((c) => offset.get(c.id)! < EPS))!;
      const hit = others(lead).find((c) => at > c.start + EPS && at < clipEnd(c) - EPS);
      if (hit) at = at < mid(hit) ? hit.start : clipEnd(hit);
    }
    const after = new Set(layers.flatMap((t) => others(t).filter((c) => mid(c) >= (right ? at + ends(t) : at) - EPS)));
    if (o.ripple) {
      for (const [a, b] of [...spans].reverse()) {
        for (const t of sources) for (const c of others(t)) if (c.start >= b - EPS) c.start = Math.max(0, c.start - (b - a));
        if (!changed) at -= clamp(at - a, 0, b - a);
      }
    }
    for (const t of layers) for (const c of others(t)) if (!after.has(c)) at = Math.max(at, clipEnd(c) - starts(t));
    if (o.pack && layers.some((t) => others(t).some((c) => after.has(c) && c.start < at + ends(t) - EPS))) {
      const before = layers.flatMap((t) => others(t).filter((c) => !after.has(c)).map((c) => clipEnd(c) - starts(t)));
      at = Math.max(0, ...before);
    }
    at = snapFrame(p, at);
    // The time that closed behind them opens again in front: what comes after both places stays where it was.
    if (o.cascade)
      for (const t of layers) {
        let free = at + ends(t);
        for (const c of others(t).filter((x) => after.has(x)).sort((x, y) => x.start - y.start)) {
          if (c.start < free - EPS) ((c.start = free), pushed++);
          free = clipEnd(c);
        }
      }
    let push = o.ripple && !changed ? spans.reduce((n, [a, b]) => n + b - a, 0) : 0;
    for (const t of layers) for (const c of others(t)) if (after.has(c) && !o.cascade) push = Math.max(push, at + ends(t) - c.start);
    if (push > EPS) for (const c of after) (c.start += push), pushed++;
  }
  for (const { clip } of picked) clip.start = Math.max(0, at + offset.get(clip.id)!);
  for (const t of new Set([...sources, ...layers])) sortTrack(t);
  return { by: at - from, pushed };
}

/** The empty times shared by every layer, between the start and the last clip (at least one frame long). */
export function sharedGaps(p: Project): [number, number][] {
  const clips = p.tracks.flatMap((t) => t.clips);
  return clips.length ? freeParts(clips, 0, projectDuration(p)).filter(([a, b]) => b - a >= 1 / p.fps - EPS) : [];
}

/** Close the shared gap at a time (every gap, without one): all the layers move left together, so nothing goes out of sync. */
export function closeGap(p: Project, time?: number): number {
  const gaps = sharedGaps(p).filter(([a, b]) => time == null || (time >= a - EPS && time < b));
  let removed = 0;
  for (const [a, b] of gaps.reverse()) {
    const len = b - a;
    for (const t of p.tracks) for (const c of t.clips) if (c.start >= b - EPS) c.start = Math.max(0, c.start - len);
    if (p.markIn != null) p.markIn -= clamp(p.markIn - a, 0, len);
    if (p.markOut != null) p.markOut -= clamp(p.markOut - a, 0, len);
    if (p.markIn != null && p.markOut != null && p.markOut - p.markIn < EPS) p.markIn = p.markOut = null;
    removed += len;
  }
  return removed;
}

/**
 * Change a clip's speed. Slower makes it longer, so the clips after it on its layer move right; faster makes it
 * shorter and, with `ripple`, they follow it left.
 */
export function setClipSpeed(p: Project, clipId: string, speed: number, ripple = true) {
  const { track, clip } = need(p, clipId);
  const oldEnd = clipEnd(clip);
  updateClip(p, clipId, { speed });
  const delta = clipEnd(clip) - oldEnd;
  if (delta > EPS || (ripple && delta < -EPS)) for (const c of track.clips) if (c !== clip && c.start >= oldEnd - EPS) c.start = Math.max(0, c.start + delta);
  sortTrack(track);
  return clip;
}

/**
 * Split a video clip's sound off onto an audio layer, so the two can be moved and trimmed apart. The new audio clip
 * plays the same part of the source at the same time; the video clip is muted. Returns the audio clip.
 */
export function detachAudio(p: Project, clipId: string): Clip {
  const { clip } = need(p, clipId);
  const asset = p.assets.find((a) => a.id === clip.assetId);
  if (clip.type !== 'video' || !asset?.hasAudio) throw Object.assign(new Error('Only a video clip with sound can have its audio split off'), { status: 400 });
  if (clip.muted) throw Object.assign(new Error('This clip is muted: its audio was already split off or turned off'), { status: 400 });
  const [fadeIn, fadeOut] = audioFades(clip);
  const audioTracks = p.tracks.filter((t) => t.kind === 'audio');
  const track = audioTracks.find((t) => freeStart(t, clip.start, clip.duration) <= clip.start + EPS) || addTrack(p, 'audio');
  const a = blankClip('audio', clip.start, clip.duration);
  Object.assign(a, { assetId: asset.id, name: clip.name || asset.name, in: clip.in, speed: clip.speed, volume: clip.volume, fadeIn, fadeOut });
  track.clips.push(a);
  sortTrack(track);
  clip.muted = true;
  return a;
}

/**
 * Move a clip onto a new layer of its kind, made right above the topmost layer of that kind ('above') or right
 * below the lowest one ('below'). This is what dragging a clip above or below every layer does.
 */
export function moveClipToNewTrack(p: Project, clipId: string, where: 'above' | 'below', start?: number): Track {
  const { clip } = need(p, clipId);
  const kind: TrackKind = clip.type === 'image' ? 'video' : (clip.type as TrackKind);
  const track = addTrack(p, kind);
  const same = p.tracks.filter((t) => t.kind === kind && t !== track);
  if (same.length) {
    // Positions are counted without the new layer, which is where moveTrack puts it back.
    const rest = p.tracks.filter((t) => t !== track);
    moveTrack(p, track.id, where === 'above' ? rest.indexOf(same[0]) : rest.indexOf(same[same.length - 1]) + 1);
  }
  moveClip(p, clipId, start ?? clip.start, track.id);
  return track;
}

export function updateClip(p: Project, clipId: string, patch: Partial<Clip>) {
  const { clip } = need(p, clipId);
  const { transform, fx, tin, tout, style, id, type, keyframes, ...rest } = patch as any;
  if (rest.blend !== undefined && rest.blend !== null && !BLEND_MODES.includes(rest.blend)) throw Object.assign(new Error(`Blend modes: ${BLEND_MODES.join(', ')}`), { status: 400 });
  if (rest.blend === 'normal' || rest.blend === null) rest.blend = undefined;
  // backdrop: 'blur' or nothing (false, null, 'none' turn it off)
  if ('backdrop' in rest) rest.backdrop = rest.backdrop === 'blur' || rest.backdrop === true ? 'blur' : undefined;
  // null forgets a fade set by hand: the sound follows the clip's transition again (audioFades)
  for (const side of ['fadeIn', 'fadeOut']) if (rest[side] === null) rest[side] = undefined;
  if (rest.speed != null) {
    const speed = clamp(rest.speed, 0.1, 8);
    // the animation keeps its place in the picture: it stretches with the clip
    if (clip.keyframes?.length && (clip.type === 'video' || clip.type === 'audio')) clip.keyframes = clip.keyframes.map((k) => ({ ...k, t: (k.t * clip.speed) / speed }));
    // Keep the same piece of source: the clip gets shorter or longer on the timeline.
    if (clip.type === 'video' || clip.type === 'audio') clip.duration = (clip.duration * clip.speed) / speed;
    rest.speed = speed;
  }
  Object.assign(clip, rest);
  if (transform) {
    clip.transform = { ...clip.transform, ...transform };
    // an animated clip: the same change applies to every keyframe (use set_keyframe to change one moment)
    if (clip.keyframes?.length && keyframes === undefined) clip.keyframes = clip.keyframes.map((k) => ({ ...k, ...pickPatch(transform) }));
  }
  if (keyframes !== undefined) {
    if (Array.isArray(keyframes) && keyframes.length) clip.keyframes = cleanKeyframes(clip, keyframes);
    else delete clip.keyframes;
  }
  if (fx) clip.fx = { ...clip.fx, ...fx };
  if (tin) clip.tin = { ...clip.tin, ...tin };
  if (tout) clip.tout = { ...clip.tout, ...tout };
  if (style) clip.style = { ...(clip.style || baseStyle), ...style };
  if (rest.text != null && clip.type === 'text') clip.name = rest.text;
  if (rest.text != null && clip.type === 'caption') {
    // Re-spread the word timings over the edited text so the karaoke highlight keeps working.
    const tokens = String(rest.text).split(/\s+/).filter(Boolean);
    const old = clip.words || [];
    clip.words = tokens.map((text, i) => {
      if (old.length === tokens.length) return { ...old[i], text };
      return { text, t0: (clip.duration * i) / tokens.length, t1: (clip.duration * (i + 1)) / tokens.length };
    });
    clip.name = rest.text;
  }
  clip.duration = Math.max(1 / p.fps, clip.duration);
  clip.start = Math.max(0, clip.start);
}

/**
 * Move one keyframe to another moment of its clip (seconds on the timeline). Returns false when another keyframe
 * already sits there; the clip keeps its look at every other keyframe.
 */
export function moveKeyframe(p: Project, clipId: string, from: number, to: number): boolean {
  const { clip } = need(p, clipId);
  const half = 0.5 / p.fps;
  const kfs = clip.keyframes || [];
  const k = kfs.find((x) => Math.abs(x.t - (from - clip.start)) <= half);
  if (!k) throw Object.assign(new Error('No keyframe at that time'), { status: 404 });
  const t = snapFrame(p, clamp(to - clip.start, 0, clip.duration));
  if (kfs.some((x) => x !== k && Math.abs(x.t - t) <= half)) return false;
  k.t = t;
  kfs.sort((a, b) => a.t - b.t);
  return true;
}

/**
 * Move several keyframes by the same amount, on one clip or many. They stop together when the first of them reaches
 * the edge of its clip. Returns how far they moved: 0 when one would land on a keyframe that is not moving.
 */
export function moveKeyframes(p: Project, items: { clipId: string; time: number }[], by: number): number {
  const half = 0.5 / p.fps;
  const picked = items.map(({ clipId, time }) => {
    const { clip } = need(p, clipId);
    const k = (clip.keyframes || []).find((x) => Math.abs(x.t - (time - clip.start)) <= half);
    if (!k) throw Object.assign(new Error('No keyframe at that time'), { status: 404 });
    return { clip, k };
  });
  if (!picked.length) return 0;
  by = Math.round(by * p.fps) / p.fps;
  by = by < 0 ? Math.min(0, Math.max(by, ...picked.map((x) => -x.k.t))) : Math.max(0, Math.min(by, ...picked.map((x) => x.clip.duration - x.k.t)));
  const moving = new Set(picked.map((x) => x.k));
  for (const { clip, k } of picked) if (clip.keyframes!.some((x) => !moving.has(x) && Math.abs(x.t - (k.t + by)) <= half)) return 0;
  for (const k of moving) k.t += by;
  for (const { clip } of picked) clip.keyframes!.sort((a, b) => a.t - b.t);
  return by;
}

export const BLEND_MODES: BlendMode[] = ['normal', 'screen', 'multiply', 'overlay', 'lighten'];
export function setBlend(p: Project, clipId: string, blend: BlendMode) {
  const { clip } = need(p, clipId);
  if (clip.type !== 'video' && clip.type !== 'image') throw Object.assign(new Error('Only video and image clips can blend'), { status: 400 });
  if (!BLEND_MODES.includes(blend)) throw Object.assign(new Error(`Blend modes: ${BLEND_MODES.join(', ')}`), { status: 400 });
  if (blend === 'normal') delete clip.blend;
  else clip.blend = blend;
}

export function duplicateClip(p: Project, clipId: string): Clip {
  const { track, clip } = need(p, clipId);
  const n: Clip = JSON.parse(JSON.stringify(clip));
  n.id = uid('c_');
  n.start = freeStart(track, clipEnd(clip), clip.duration);
  track.clips.push(n);
  sortTrack(track);
  return n;
}

/** Set or change the logo watermark (assetId: an image in the project), or remove it with null. */
export function setWatermark(p: Project, w: (Partial<Watermark> & { assetId?: string }) | null) {
  if (!w) return void (p.watermark = null);
  const assetId = w.assetId ?? p.watermark?.assetId;
  const asset = p.assets.find((a) => a.id === assetId);
  if (!asset || asset.kind !== 'image') throw Object.assign(new Error('The watermark must be an image in the project (a PNG with a transparent background works best)'), { status: 400 });
  const cur = p.watermark || { assetId: asset.id, corner: 'br' as const, size: 0.14, opacity: 0.85, margin: 0.035 };
  p.watermark = {
    assetId: asset.id,
    corner: (['tl', 'tr', 'bl', 'br'] as const).includes(w.corner as any) ? (w.corner as Watermark['corner']) : cur.corner,
    size: clamp(w.size ?? cur.size, 0.03, 0.6),
    opacity: clamp(w.opacity ?? cur.opacity, 0.05, 1),
    margin: clamp(w.margin ?? cur.margin, 0, 0.2),
  };
}

/**
 * Arrange the video layers in a layout (see LAYOUTS): the top layers get its slots, and the clips on them are
 * fitted in (animated clips keep their own motion). 'single' takes the slots away and puts clips back full frame.
 */
export function applyLayout(p: Project, id: string) {
  const layout = LAYOUTS.find((l) => l.id === id);
  if (!layout) throw Object.assign(new Error(`Unknown layout "${id}". Layouts: ${LAYOUTS.map((l) => l.id).join(', ')}`), { status: 400 });
  while (p.tracks.filter((t) => t.kind === 'video').length < layout.slots.length) addTrack(p, 'video');
  const videos = p.tracks.filter((t) => t.kind === 'video');
  videos.forEach((t, i) => {
    const had = !!t.slot;
    const slot = layout.slots[i] || undefined;
    if (slot) t.slot = { ...slot };
    else delete t.slot;
    if (!slot && !had) return;
    for (const c of t.clips) {
      if (c.keyframes?.length || c.type === 'audio') continue;
      const asset = p.assets.find((a) => a.id === c.assetId);
      c.transform = { ...c.transform, ...(slot ? slotTransform(p, asset, slot) : { x: 0.5, y: 0.5, scale: 1 }) };
    }
  });
  p.layout = id;
}

export function setProjectSettings(p: Project, s: Partial<Pick<Project, 'name' | 'width' | 'height' | 'fps'>>) {
  if (s.name != null) p.name = String(s.name);
  if (s.width || s.height) p.sizeLocked = true;
  if (s.width) p.width = Math.round(s.width / 2) * 2;
  if (s.height) p.height = Math.round(s.height / 2) * 2;
  if (s.fps) p.fps = clamp(Math.round(s.fps), 1, 120);
}

/**
 * Change the frame's shape, e.g. a horizontal recording into a 9:16 reel, and lay the picture out again. Every clip
 * that is the picture of its moment (it reaches across the frame) is framed anew: `fill` (default) covers the new
 * frame around the point the old frame was looking at, `fit` shows the whole picture on a blurred copy of itself.
 * Zooms made with keyframes keep their rhythm in the new shape. A sticker, a placed logo or a picture in a corner
 * keeps its spot, and captions and titles keep their relative place.
 *
 * Until 0.23.0 clips with keyframes were skipped. An automatic edit gives every shot keyframes, so a change to 9:16
 * left the wide shots as a band in the middle and the tall ones cropped three times over (Yuval, 30.12.2026).
 */
export function reshapeProject(p: Project, width: number, height: number, how: 'fill' | 'fit' | ((c: Clip) => 'fill' | 'fit') = 'fill') {
  if (!(width >= 16 && height >= 16 && width <= 7680 && height <= 7680)) throw Object.assign(new Error('width and height must be 16-7680'), { status: 400 });
  const old = { ...p, width: p.width, height: p.height } as Project;
  setProjectSettings(p, { width, height });
  let refitted = 0;
  for (const t of p.tracks) {
    if (t.kind !== 'video' || t.slot) continue;
    for (const c of t.clips) {
      const a = c.assetId ? p.assets.find((x) => x.id === c.assetId) : undefined;
      if (!a || a.kind === 'audio') continue;
      const mode = typeof how === 'function' ? how(c) : how;
      const was = c.keyframes?.length ? c.keyframes : [c.transform];
      if (!was.some((k) => isPicture(old, a, c, k))) continue;
      const cover = coverScale(old, a);
      // The least zoomed moment is the framing; what the others add to it is the movement.
      const rest = Math.min(...was.map((k) => k.scale));
      const whole = rest < cover * 0.98;
      const frame = <T extends Transform>(k: T): T => {
        const move = clamp(k.scale / (whole ? rest : cover), 1, whole ? 1.6 : 4);
        if (mode === 'fit') return { ...k, x: 0.5, y: 0.5, scale: move };
        // The point of the picture that was in the middle of the old frame. A picture shown whole has no such point.
        const r = mediaRect(old, a, c, k);
        const u = c.focus && move < 1.35 ? c.focus.x : whole ? 0.5 : clamp(0.5 + (old.width / 2 - r.cx) / r.w, 0, 1);
        const v = c.focus && move < 1.35 ? c.focus.y : whole ? 0.5 : clamp(0.5 + (old.height / 2 - r.cy) / r.h, 0, 1);
        const scale = coverScale(p, a) * move;
        const n = mediaRect(p, a, c, { ...k, scale });
        return {
          ...k,
          scale,
          x: clamp(p.width / 2 + (0.5 - u) * n.w, p.width - n.w / 2, n.w / 2) / p.width,
          y: clamp(p.height / 2 + (0.5 - v) * n.h, p.height - n.h / 2, n.h / 2) / p.height,
        };
      };
      if (c.keyframes?.length) c.keyframes = c.keyframes.map(frame);
      c.transform = frame(c.transform);
      // Fit: the whole picture, with a blurred copy of it filling the rest of the frame (never black bars).
      if (mode === 'fit' && otherShape(p, a)) c.backdrop = 'blur';
      else delete c.backdrop;
      refitted++;
    }
  }
  return { width: p.width, height: p.height, refitted };
}

/** The clip is the picture of its moment: it reaches from side to side or from top to bottom, over the middle. */
function isPicture(p: Project, a: Asset, c: Clip, k: Transform) {
  const r = mediaRect(p, a, c, k);
  const spans = r.w >= p.width * 0.98 || r.h >= p.height * 0.98;
  return spans && Math.abs(r.cx - p.width / 2) <= r.w / 2 && Math.abs(r.cy - p.height / 2) <= r.h / 2;
}

/** Set, change or remove (null) the extra mark of one slot ('text', 'social'...): an image in the project, like the logo. */
export function setMark(p: Project, slot: string, w: (Partial<Watermark> & { assetId?: string }) | null) {
  const marks = (p.marks || []).filter((m) => m.slot !== slot);
  const cur = (p.marks || []).find((m) => m.slot === slot);
  if (!w) return void (p.marks = marks);
  const assetId = w.assetId ?? cur?.assetId;
  const asset = p.assets.find((a) => a.id === assetId);
  if (!asset || asset.kind !== 'image') throw Object.assign(new Error('A mark must be an image in the project'), { status: 400 });
  const base = cur || { assetId: asset.id, corner: 'br' as const, size: 0.2, opacity: 0.9, margin: 0.035 };
  p.marks = [
    ...marks,
    {
      slot,
      assetId: asset.id,
      corner: (['tl', 'tr', 'bl', 'br'] as const).includes(w.corner as any) ? (w.corner as Watermark['corner']) : base.corner,
      size: clamp(w.size ?? base.size, 0.03, 0.8),
      opacity: clamp(w.opacity ?? base.opacity, 0.05, 1),
      margin: clamp(w.margin ?? base.margin, 0, 0.2),
    },
  ];
}

export function removeAsset(p: Project, assetId: string) {
  if (p.marks?.length) p.marks = p.marks.filter((m) => m.assetId !== assetId);
  if (p.watermark?.assetId === assetId) p.watermark = null;
  p.assets = p.assets.filter((a) => a.id !== assetId);
  for (const t of p.tracks) t.clips = t.clips.filter((c) => c.assetId !== assetId);
}

// ---------- captions ----------

export interface CaptionOpts {
  maxWords?: number;
  maxChars?: number;
  /** Start a new caption when the speaker pauses longer than this (seconds). */
  gap?: number;
  preset?: string;
  trackId?: string;
}

/** Invisible direction marks (LRM, RLM, embeddings, isolates, BOM). Transcription models sometimes emit them. */
export const BIDI_MARKS = /[‎‏‪-‮⁦-⁩﻿]/g;

/**
 * Phrases Whisper is known to invent in silence or under music: the "thank you" and subtitle credits it learned
 * from the end of YouTube videos, and laughter written as letters.
 */
const PHANTOM_PHRASES = new Set(['תודה', 'תודה רבה', 'תודה רבה לכם', 'תודה שצפיתם', 'תודה על הצפייה', 'כתוביות', 'תרגום', 'thank you', 'thanks', 'thank you for watching', 'thanks for watching', 'subtitles by the amaraorg community']);
const LAUGH = /^(ח{3,}|(חה){2,}ח?|h?(ah){2,}h?|(ha){2,}h?)$/i;
const norm = (s: string) => s.replace(BIDI_MARKS, '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim();

/**
 * Drop words Whisper made up. A phrase from the list above, or laughter, is dropped only when it stands alone,
 * with a pause of `gap` seconds before and after it; when the local engine says the stretch was likely not speech
 * (`ns`, its no-speech probability), a real "thank you" said after a pause is kept.
 */
export function dropPhantoms(words: Word[], gap = 0.5): Word[] {
  const runs: Word[][] = [];
  for (const w of words) {
    const run = runs[runs.length - 1];
    if (run && w.t0 - run[run.length - 1].t1 < gap) run.push(w);
    else runs.push([w]);
  }
  return runs
    .filter((run) => {
      const text = norm(run.map((w) => w.text).join(' '));
      const laugh = text.split(' ').every((t) => LAUGH.test(t));
      if (!laugh && !PHANTOM_PHRASES.has(text)) return true;
      const ns = run.map((w) => w.ns).filter((n): n is number => typeof n === 'number');
      return !laugh && ns.length > 0 && Math.max(...ns) < 0.2;
    })
    .flat();
}

/** Map the transcripts of the source files onto the timeline, following every cut and speed change. */
export function timelineWords(p: Project, transcripts: Record<string, Word[]>, o: { skipBackground?: boolean } = {}): Word[] {
  // A clip turned down to 40% or less is background (music, the sound of a generated shot under a narration):
  // when the project has speech at full level too, the background is not captioned.
  const level = (c: Clip) => (c.muted ? 0 : c.volume ?? 1);
  const speechAt = (min: number) => p.tracks.some((t) => !t.muted && (t.kind === 'video' || t.kind === 'audio') && t.clips.some((c) => c.assetId && transcripts[c.assetId]?.length && level(c) > min));
  const quietCut = o.skipBackground && speechAt(0.4) ? 0.4 : -1;
  const out: Word[] = [];
  for (const track of p.tracks) {
    if (track.muted || (track.kind !== 'video' && track.kind !== 'audio')) continue;
    for (const c of track.clips) {
      const words = c.assetId && !c.muted && level(c) > quietCut ? transcripts[c.assetId] : undefined;
      if (!words) continue;
      const srcEnd = c.in + c.duration * c.speed;
      for (const w of words) {
        const mid = (w.t0 + w.t1) / 2;
        if (mid < c.in || mid >= srcEnd) continue;
        const t0 = c.start + (Math.max(w.t0, c.in) - c.in) / c.speed;
        const t1 = c.start + (Math.min(w.t1, srcEnd) - c.in) / c.speed;
        out.push({ text: w.text.replace(BIDI_MARKS, '').trim(), t0, t1: Math.max(t1, t0 + 0.04) });
      }
    }
  }
  return out.filter((w) => w.text).sort((a, b) => a.t0 - b.t0);
}

/** Rebuild the caption track from transcripts. Returns the caption track. */
export function buildCaptions(p: Project, transcripts: Record<string, Word[]>, o: CaptionOpts = {}): Track {
  const clean = Object.fromEntries(Object.entries(transcripts).map(([id, w]) => [id, dropPhantoms(w)]));
  const words = timelineWords(p, clean, { skipBackground: true });
  const portrait = p.height > p.width;
  const maxWords = o.maxWords ?? (portrait ? 4 : 7);
  const maxChars = o.maxChars ?? (portrait ? 22 : 42);
  const gap = o.gap ?? 0.6;
  let track = o.trackId ? needTrack(p, o.trackId) : p.tracks.find((t) => t.kind === 'caption');
  if (!track) track = addTrack(p, 'caption');
  if (o.preset) setCaptionPreset(p, track.id, o.preset);
  const groups: Word[][] = [];
  let cur: Word[] = [];
  const flush = () => {
    if (cur.length) groups.push(cur);
    cur = [];
  };
  for (const w of words) {
    const prev = cur[cur.length - 1];
    const chars = cur.reduce((n, x) => n + x.text.length + 1, 0);
    if (prev && (w.t0 - prev.t1 > gap || cur.length >= maxWords || chars + w.text.length > maxChars)) flush();
    cur.push(w);
    if (/[.?!…]$/.test(w.text)) {
      // The last word of a sentence, left alone by the length limit, takes one back from the piece before it: alone it
      // would flash by, or open the next sentence's caption.
      const before = groups[groups.length - 1];
      if (cur.length === 1 && before?.length >= 3 && !/[.?!…]$/.test(before[before.length - 1].text) && w.t0 - before[before.length - 1].t1 <= gap && before[before.length - 1].text.length + 1 + w.text.length <= maxChars) cur.unshift(before.pop()!);
      if (cur.length >= 2) flush();
    }
  }
  flush();
  track.clips = groups.map((g, i) => {
    const start = g[0].t0;
    const nextStart = groups[i + 1]?.[0].t0 ?? Infinity;
    const end = Math.min(g[g.length - 1].t1 + 0.18, nextStart);
    const clip = blankClip('caption', start, Math.max(0.1, end - start));
    clip.words = g.map((w) => ({ text: w.text, t0: w.t0 - start, t1: w.t1 - start }));
    clip.text = g.map((w) => w.text).join(' ');
    clip.name = clip.text;
    return clip;
  });
  return track;
}

/**
 * Put new text (a translation) on a caption track, one string per caption in order. Times stay; the word
 * timings for the highlight are spread over each caption by word length, since a translation's words do not
 * line up with the spoken ones.
 */
export function setCaptionTexts(p: Project, trackId: string, texts: string[], lang?: string) {
  const track = needTrack(p, trackId);
  if (track.kind !== 'caption') throw Object.assign(new Error('Not a caption track'), { status: 400 });
  if (texts.length !== track.clips.length) throw Object.assign(new Error(`Expected ${track.clips.length} captions, got ${texts.length}`), { status: 400 });
  track.clips.forEach((c, i) => {
    const text = String(texts[i] ?? '').replace(/\s+/g, ' ').trim() || c.text || '';
    const tokens = text.split(' ').filter(Boolean);
    const total = tokens.reduce((n, w) => n + w.length + 1, 0) || 1;
    let at = 0;
    c.words = tokens.map((w) => {
      const t0 = (at / total) * c.duration;
      at += w.length + 1;
      return { text: w, t0, t1: (at / total) * c.duration };
    });
    c.text = text;
    c.name = text;
  });
  if (lang) track.lang = lang;
  return track;
}

/** Languages written in Latin letters: a translation into one of them is set in capitals. */
const LATIN = /^(en|es|fr|de|it|pt|nl|ro|pl|tr|id|sv|da|no|nb|fi|cs|hu|vi|ms|tl)$/;

/**
 * A copy of a caption track (same captions and timing) for a second language. `secondary` (a translation under the
 * original): just below the main captions, about 62% of their size, not bold, and in capitals when `lang` is written
 * in Latin letters; if the frame has no room under them, both lines move up together. Without it: an exact copy
 * one line above.
 */
export function copyCaptionTrack(p: Project, trackId: string, name?: string, o: { secondary?: boolean; lang?: string } = {}): Track {
  const src = needTrack(p, trackId);
  const t: Track = JSON.parse(JSON.stringify(src));
  t.id = uid('t_');
  t.name = name || `${src.name} 2`;
  for (const c of t.clips) c.id = uid('c_');
  const tr = src.transform || captionTransform();
  if (!o.secondary) {
    t.transform = { ...tr, y: Math.max(0.05, (tr.y ?? 0.8) - 0.1 * (tr.scale ?? 1)) };
    p.tracks.splice(p.tracks.indexOf(src), 0, t);
    return t;
  }
  const base: TextStyle = { ...(src.style || CAPTION_PRESETS.find((x) => x.id === src.captionPreset)?.style || CAPTION_PRESETS[0].style) } as TextStyle;
  const ratio = 0.62;
  t.style = { ...base, fontSize: Math.round(base.fontSize * ratio), fontWeight: Math.min(base.fontWeight || 700, 500), uppercase: !!o.lang && LATIN.test(o.lang) };
  t.captionPreset = undefined;
  // Heights as fractions of the frame: one line of the main captions, one of the translation, a small gap.
  const k = (Math.min(p.width, p.height) / 1080) * (tr.scale ?? 1);
  const mainH = (base.fontSize * k * (base.lineHeight || 1.15)) / p.height;
  const subH = mainH * ratio;
  const gap = mainH * 0.18;
  let y = tr.y ?? 0.8;
  let ySub = y + mainH / 2 + gap + subH / 2;
  const over = ySub + subH / 2 - 0.95;
  if (over > 0) (y -= over), (ySub -= over);
  src.transform = { ...tr, y };
  t.transform = { ...tr, y: ySub };
  // Under the original in the layer list too, so the main captions draw on top if they ever meet.
  p.tracks.splice(p.tracks.indexOf(src) + 1, 0, t);
  return t;
}

export function setCaptionPreset(p: Project, trackId: string, presetId: string) {
  const track = needTrack(p, trackId);
  const preset = CAPTION_PRESETS.find((x) => x.id === presetId);
  if (!preset) throw new Error(`Unknown caption preset: ${presetId}. Options: ${CAPTION_PRESETS.map((x) => x.id).join(', ')}`);
  track.style = p.brand ? brandCaptionStyle(p.brand, preset.id) : { ...preset.style };
  track.captionPreset = preset.id;
  if (!track.transform) track.transform = captionTransform();
}

const captionTrack = (p: Project, trackId?: string) => {
  const track = trackId ? needTrack(p, trackId) : p.tracks.find((t) => t.kind === 'caption');
  if (!track || track.kind !== 'caption') throw new Error('No caption track yet. Generate captions first.');
  return track;
};

/** Add an empty caption by hand, e.g. for a line the transcription missed. */
export function addCaption(p: Project, start: number, text = '', duration = 2, trackId?: string): Clip {
  let track = trackId ? needTrack(p, trackId) : p.tracks.find((t) => t.kind === 'caption');
  if (!track) track = addTrack(p, 'caption');
  start = snapFrame(p, start);
  const next = track.clips.filter((c) => c.start > start + EPS).reduce((m, c) => Math.min(m, c.start), Infinity);
  const clip = blankClip('caption', freeStart(track, start, 0.2), Math.max(0.2, Math.min(duration, next - start)));
  track.clips.push(clip);
  sortTrack(track);
  updateClip(p, clip.id, { text });
  return clip;
}

/** Join a caption with the one after it. Word timings are kept. */
export function mergeCaptions(p: Project, clipId: string): Clip {
  const { track, clip, index } = need(p, clipId);
  const next = track.clips[index + 1];
  if (track.kind !== 'caption' || !next) throw new Error('There is no caption after this one to merge with');
  const shift = next.start - clip.start;
  const spread = (c: Clip): Word[] => c.words?.length ? c.words : (c.text || '').split(/\s+/).filter(Boolean).map((text, i, a) => ({ text, t0: (c.duration * i) / a.length, t1: (c.duration * (i + 1)) / a.length }));
  clip.words = [...spread(clip), ...spread(next).map((w) => ({ ...w, t0: w.t0 + shift, t1: w.t1 + shift }))];
  clip.text = clip.words.map((w) => w.text).join(' ');
  clip.name = clip.text;
  clip.duration = clipEnd(next) - clip.start;
  track.clips.splice(index + 1, 1);
  return clip;
}

/** Fix a word that was heard wrong everywhere at once. Returns how many captions changed. */
export function replaceInCaptions(p: Project, find: string, replace: string, trackId?: string): number {
  if (!find) return 0;
  let n = 0;
  for (const c of captionTrack(p, trackId).clips) {
    if (!c.text?.includes(find)) continue;
    updateClip(p, c.id, { text: c.text.split(find).join(replace) });
    n++;
  }
  return n;
}

export function listCaptions(p: Project) {
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return p.tracks.filter((t) => t.kind === 'caption').flatMap((t) => t.clips.map((c) => ({ id: c.id, start: r(c.start), end: r(clipEnd(c)), text: c.text || '' })));
}

/** The captions as an .srt subtitle file. */
export function toSrt(p: Project): string {
  const tc = (t: number) => {
    const ms = Math.round(t * 1000);
    const pad = (v: number, l = 2) => String(v).padStart(l, '0');
    return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
  };
  return listCaptions(p)
    .sort((a, b) => a.start - b.start)
    .map((c, i) => `${i + 1}\n${tc(c.start)} --> ${tc(c.end)}\n${c.text}\n`)
    .join('\n');
}

/** One subtitle from a file: when it shows (seconds) and its text. */
export interface Cue {
  start: number;
  end: number;
  text: string;
}

/**
 * Read a subtitle file: SubRip (.srt), WebVTT (.vtt) or YouTube's SubViewer (.sbv, "0:00:01.200,0:00:04.000" with no
 * arrow and no numbers, "[br]" for a new line). Forgiving on purpose, because files come from many tools:
 * a byte-order mark, Windows line ends, a comma or a dot before the milliseconds, times without hours (VTT),
 * missing cue numbers, VTT headers, notes, regions and cue settings, and tags such as <i>, <b>, <c.yellow> or
 * {\an8} are all handled. Cues come back in time order; an empty or broken cue is skipped.
 */
export function parseSubtitles(src: string): Cue[] {
  const time = /(?:(\d{1,3}):)?(\d{1,2}):(\d{1,2})[.,](\d{1,3})/;
  const arrow = new RegExp(`${time.source}\\s*-->\\s*${time.source}`);
  // The whole row, so that a spoken line that mentions two times is not taken for one.
  const sbv = new RegExp(`^\\s*${time.source}\\s*,\\s*${time.source}\\s*$`);
  const times = (r: string) => arrow.exec(r) || sbv.exec(r);
  const sec = (h: string | undefined, m: string, s: string, ms: string) => Number(h || 0) * 3600 + Number(m) * 60 + Number(s) + Number(ms.padEnd(3, '0')) / 1000;
  const cues: Cue[] = [];
  for (const block of src.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n{2,}/)) {
    const rows = block.split('\n');
    const at = rows.findIndex((r) => times(r));
    if (at < 0) continue;
    const m = times(rows[at])!;
    const start = sec(m[1], m[2], m[3], m[4]);
    const end = sec(m[5], m[6], m[7], m[8]);
    const text = rows
      .slice(at + 1)
      .flatMap((r) => r.split(/\[br\]/i))
      .map((r) => r.replace(/<[^>]*>/g, '').replace(/\{\\[^}]*\}/g, '').trim())
      .filter(Boolean)
      .join('\n');
    if (text && end > start) cues.push({ start, end, text });
  }
  return cues.sort((a, b) => a.start - b.start);
}

/**
 * Put subtitles from a file on the caption layer, each at its own time. `replace` clears the layer first; without it
 * they are added to what is there. A cue that would run into the next one ends where the next begins. A new layer
 * takes the default caption look (the brand's when the project has one).
 */
export function importCaptions(p: Project, cues: Cue[], o: { replace?: boolean; trackId?: string; preset?: string } = {}): Track {
  if (!cues.length) throw new Error('No subtitles were found in the file. It should be an .srt, .vtt or .sbv subtitle file.');
  let track = o.trackId ? needTrack(p, o.trackId) : p.tracks.find((t) => t.kind === 'caption');
  if (!track) track = addTrack(p, 'caption');
  if (track.kind !== 'caption') throw new Error('That is not a caption layer.');
  if (o.preset || !track.style) setCaptionPreset(p, track.id, o.preset || track.captionPreset || CAPTION_PRESETS[0].id);
  if (o.replace) track.clips = [];
  const sorted = [...cues].sort((a, b) => a.start - b.start);
  sorted.forEach((c, i) => {
    const start = snapFrame(p, c.start);
    const stop = Math.min(c.end, sorted[i + 1]?.start ?? Infinity);
    const clip = blankClip('caption', start, Math.max(0.2, snapFrame(p, stop) - start));
    track!.clips.push(clip);
    updateClip(p, clip.id, { text: c.text });
  });
  sortTrack(track);
  return track;
}

// ---------- silence removal ----------

export interface Peaks {
  /** Samples per second. */
  rate: number;
  /** Peak amplitude 0..1 per sample window. */
  peaks: number[];
}
export interface SilenceOpts {
  thresholdDb?: number;
  minSilence?: number;
  /** Breathing room kept on each side of the speech, seconds. */
  padding?: number;
}

export function findSilences(p: Project, peaks: Record<string, Peaks>, o: SilenceOpts = {}): [number, number][] {
  const threshold = Math.pow(10, (o.thresholdDb ?? -34) / 20);
  const minSilence = o.minSilence ?? 0.6;
  const pad = o.padding ?? 0.12;
  const rate = 50;
  const total = projectDuration(p);
  const n = Math.ceil(total * rate);
  const loud = new Float32Array(n);
  let covered = false;
  for (const track of p.tracks) {
    if (track.muted || (track.kind !== 'video' && track.kind !== 'audio')) continue;
    for (const c of track.clips) {
      const pk = c.assetId ? peaks[c.assetId] : undefined;
      if (!pk || c.muted) continue;
      covered = true;
      const a = Math.floor(c.start * rate);
      const b = Math.min(n, Math.ceil(clipEnd(c) * rate));
      for (let i = a; i < b; i++) {
        const src = c.in + (i / rate - c.start) * c.speed;
        const v = (pk.peaks[Math.floor(src * pk.rate)] || 0) * c.volume;
        if (v > loud[i]) loud[i] = v;
      }
    }
  }
  if (!covered) return [];
  const ranges: [number, number][] = [];
  let runStart = -1;
  for (let i = 0; i <= n; i++) {
    const quiet = i < n && loud[i] < threshold;
    if (quiet && runStart < 0) runStart = i;
    if (!quiet && runStart >= 0) {
      const t0 = runStart / rate + (runStart === 0 ? 0 : pad);
      const t1 = i / rate - (i >= n ? 0 : pad);
      if (t1 - t0 >= minSilence - 2 * pad && i / rate - runStart / rate >= minSilence) ranges.push([t0, t1]);
      runStart = -1;
    }
  }
  return ranges;
}

export function removeSilences(p: Project, peaks: Record<string, Peaks>, o: SilenceOpts = {}) {
  const ranges = findSilences(p, peaks, o);
  for (const [a, b] of [...ranges].reverse()) cutRange(p, a, b);
  return { cuts: ranges.length, removed: ranges.reduce((s, [a, b]) => s + (b - a), 0) };
}

// ---------- a single entry point for the API and MCP ----------

export const OPS = {
  copy_clips: (p: Project, a: any) => ({ newClipIds: pasteClips(p, copyClips(p, a.clipIds || [a.clipId], { link: a.linked ?? true }), Number(a.start) || 0, { link: a.linked ?? true }) }),
  set_project: (p: Project, a: any) => (setProjectSettings(p, a), { width: p.width, height: p.height, fps: p.fps, name: p.name }),
  reshape: (p: Project, a: any) => reshapeProject(p, Number(a.width), Number(a.height), a.mode === 'fit' ? 'fit' : 'fill'),
  add_track: (p: Project, a: any) => addTrack(p, a.kind, a.name),
  remove_track: (p: Project, a: any) => removeTrack(p, a.trackId),
  update_track: (p: Project, a: any) => (a.patch?.index != null ? moveTrack(p, a.trackId, a.patch.index) : null, updateTrack(p, a.trackId, a.patch || {})),
  move_track: (p: Project, a: any) => ({ order: moveTrack(p, a.trackId, a.index) }),
  add_clip: (p: Project, a: any) => addMediaClip(p, a.assetId, a),
  add_text: (p: Project, a: any) => addTextClip(p, a),
  update_clip: (p: Project, a: any) => (updateClip(p, a.clipId, a.patch || {}), need(p, a.clipId).clip),
  set_keyframe: (p: Project, a: any) => ({ keyframe: setKeyframe(p, a.clipId, a.time, a.transform || a, a.ease), keyframes: need(p, a.clipId).clip.keyframes }),
  remove_keyframes: (p: Project, a: any) => ({ removed: removeKeyframes(p, a.clipId, a.time), keyframes: need(p, a.clipId).clip.keyframes || [] }),
  add_zoom: (p: Project, a: any) => ({ added: addZoom(p, a.clipId, a), keyframes: need(p, a.clipId).clip.keyframes }),
  apply_layout: (p: Project, a: any) => (applyLayout(p, a.layout), { layout: p.layout, tracks: p.tracks.filter((t) => t.slot).map((t) => ({ id: t.id, name: t.name, slot: t.slot })) }),
  set_watermark: (p: Project, a: any) => (setWatermark(p, a?.remove ? null : a), { watermark: p.watermark }),
  set_mark: (p: Project, a: any) => (setMark(p, String(a?.slot || 'text').slice(0, 20), a?.remove ? null : a), { marks: p.marks || [] }),
  set_brand_style: (p: Project, a: any) => (a?.remove ? (clearBrandStyle(p), { brand: null }) : applyBrandStyle(p, a.brand || a)),
  add_bumper: (p: Project, a: any) =>
    addBumper(p, a.kind === 'outro' ? 'outro' : 'intro', { logoAssetId: a.logoAssetId, backgroundAssetId: a.backgroundAssetId, duration: a.duration, text: a.text }, { addTrack, moveTrack, addMediaClip, addTextClip }),
  // Without `from` (API and MCP callers) the clip's place before the move is where it is now.
  insert_clip: (p: Project, a: any) => {
    const { track, clip } = need(p, a.clipId);
    return (a.linked ? insertLinked : insertClip)(p, a.clipId, a.start, { trackId: a.trackId, ripple: a.ripple ?? true, from: a.from ?? { trackId: track.id, start: clip.start } });
  },
  set_speed: (p: Project, a: any) => setClipSpeed(p, a.clipId, a.speed, a.ripple ?? true),
  detach_audio: (p: Project, a: any) => detachAudio(p, a.clipId),
  move_clip_to_new_track: (p: Project, a: any) => moveClipToNewTrack(p, a.clipId, a.where === 'below' ? 'below' : 'above', a.start),
  move_clip: (p: Project, a: any) => (moveClip(p, a.clipId, a.start, a.trackId), need(p, a.clipId).clip),
  move_clips: (p: Project, a: any) => (a.linked ? moveLinked : moveClips)(p, a.clipIds || [], Number(a.by) || 0, { trackId: a.trackId, ripple: a.ripple ?? true }),
  close_gap: (p: Project, a: any) => ({ removedSeconds: closeGap(p, a?.time) }),
  trim_clip: (p: Project, a: any) => (a.push === true && !['caption', 'text'].includes(need(p, a.clipId).track.kind) ? trimLinked(p, a.clipId, a.edge, Number(a.time), { ripple: a.ripple !== false, link: a.linked !== false }) : trimClip(p, a.clipId, a.edge, a.time, a.push === true), need(p, a.clipId).clip),
  split: (p: Project, a: any) => ({ newClipIds: splitAt(p, a.time, a.clipIds || (a.clipId ? [a.clipId] : undefined)) }),
  delete_clips: (p: Project, a: any) => (a.linked ? deleteLinked(p, a.clipIds || [a.clipId], { ripple: a.ripple ?? true }) : deleteClips(p, a.clipIds || [a.clipId], a.ripple ?? true), { ok: true }),
  cut_range: (p: Project, a: any) => ({ removedSeconds: cutRange(p, a.start, a.end, a.trackIds) }),
  duplicate_clip: (p: Project, a: any) => duplicateClip(p, a.clipId),
  move_keyframe: (p: Project, a: any) => ({ moved: moveKeyframe(p, a.clipId, a.from, a.to) }),
  move_keyframes: (p: Project, a: any) => ({ movedBy: moveKeyframes(p, a.keyframes || [], Number(a.by) || 0) }),
  set_blend: (p: Project, a: any) => (setBlend(p, a.clipId, a.blend), { blend: a.blend }),
  add_overlay: (p: Project, a: any) => addOverlayClip(p, a.assetId, { start: a.start, duration: a.duration, blend: a.blend }),
  set_caption_style: (p: Project, a: any) => {
    const track = a.trackId ? needTrack(p, a.trackId) : p.tracks.find((t) => t.kind === 'caption');
    if (!track) throw new Error('No caption track yet. Generate captions first.');
    if (a.preset) setCaptionPreset(p, track.id, a.preset);
    const style = a.style ? { ...a.style } : undefined;
    // In the "word" highlight the spoken word is drawn in highlightTextColor and highlightColor is not used, so a
    // caller that sets only highlightColor ("highlight in cyan") gets that colour on the word instead of nothing.
    const mode = style?.highlight ?? track.style?.highlight;
    if (style?.highlightColor && !style.highlightTextColor && mode === 'color') style.highlightTextColor = style.highlightColor;
    updateTrack(p, track.id, { style, transform: a.transform } as any);
    return { trackId: track.id, preset: track.captionPreset };
  },
  remove_asset: (p: Project, a: any) => (removeAsset(p, a.assetId), { ok: true }),
  add_caption: (p: Project, a: any) => addCaption(p, a.start, a.text, a.duration, a.trackId),
  merge_captions: (p: Project, a: any) => mergeCaptions(p, a.clipId),
  replace_in_captions: (p: Project, a: any) => ({ changed: replaceInCaptions(p, String(a.find || ''), String(a.replace ?? ''), a.trackId) }),
} as const;
export type OpName = keyof typeof OPS;

/** A compact, readable view of the timeline for an AI agent. */
export function summarize(p: Project) {
  const r = (n: number) => Math.round(n * 1000) / 1000;
  return {
    id: p.id,
    name: p.name,
    width: p.width,
    height: p.height,
    fps: p.fps,
    duration: r(projectDuration(p)),
    assets: p.assets.map((a: Asset) => ({ id: a.id, name: a.name, kind: a.kind, duration: r(a.duration), width: a.width, height: a.height, fps: a.fps, hasAudio: a.hasAudio, path: a.path })),
    tracks: p.tracks.map((t, i) => ({
      id: t.id,
      layer: i === 0 ? 'top' : i,
      kind: t.kind,
      name: t.name,
      muted: t.muted,
      hidden: t.hidden,
      captionPreset: t.captionPreset,
      clips: t.clips.map((c) => ({
        id: c.id,
        type: c.type,
        assetId: c.assetId,
        start: r(c.start),
        end: r(clipEnd(c)),
        sourceIn: c.assetId ? r(c.in) : undefined,
        speed: c.speed !== 1 ? c.speed : undefined,
        muted: c.muted || undefined,
        text: c.text,
        transform: c.type !== 'audio' && c.type !== 'caption' ? c.transform : undefined,
        // seconds from the start of the clip; while these exist they replace `transform`
        keyframes: c.keyframes?.length ? c.keyframes.map((k) => ({ ...k, t: r(k.t), x: r(k.x), y: r(k.y), scale: r(k.scale) })) : undefined,
      })),
    })),
  };
}

export { isHebrew };
