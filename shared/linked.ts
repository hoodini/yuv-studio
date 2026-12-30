// What belongs together. A piece of footage carries the captions, sounds, titles and pictures that sit on it: when it
// is copied, moved, pushed or deleted they go with it, so nothing on the other layers slips out of time. Music and
// anything longer than the footage under it belongs to the whole video and stays where it is.
import { uid } from './types';
import type { Clip, Project, Track } from './types';
import { clipEnd } from './types';
import { addTrack, deleteClips, findClip, insertClip, moveClips, slice, splitClip } from './ops';

const EPS = 1e-3;
const MUSIC = /music|מוזיק|מוסיק|soundtrack|פסקול/i;

/** The layer of the footage itself: the lowest video layer with anything on it. */
export const baseTrack = (p: Project): Track | undefined => [...p.tracks].reverse().find((t) => t.kind === 'video' && t.clips.length);

/** Which piece of footage each other clip sits on: the one that holds at least half of it. */
export function anchors(p: Project): Map<string, string> {
  const out = new Map<string, string>();
  const base = baseTrack(p);
  if (!base) return out;
  for (const t of p.tracks) {
    if (t === base || t.id === base.id) continue;
    for (const c of t.clips) {
      if (t.kind === 'audio' && (MUSIC.test(t.name) || (c.volume <= 0.4 && c.duration > 12))) continue;
      let best = '';
      let most = c.duration / 2 - EPS;
      for (const b of base.clips) {
        const over = Math.min(clipEnd(b), clipEnd(c)) - Math.max(b.start, c.start);
        if (over > most) ((most = over), (best = b.id));
      }
      if (best) out.set(c.id, best);
    }
  }
  return out;
}

/** The clips that go with these (without the ones already named). */
export function companions(p: Project, ids: string[]): string[] {
  const a = anchors(p);
  return [...a].filter(([id, b]) => ids.includes(b) && !ids.includes(id)).map(([id]) => id);
}

/** Captions of one layer never lie on each other: one that runs into the next ends where the next begins. */
function tidyCaptions(p: Project) {
  for (const t of p.tracks)
    if (t.kind === 'caption') {
      t.clips.sort((x, y) => x.start - y.start);
      for (let i = 1; i < t.clips.length; i++) {
        const prev = t.clips[i - 1];
        const room = t.clips[i].start - prev.start;
        if (clipEnd(prev) > t.clips[i].start + EPS && room > 0.15) {
          prev.duration = room;
          prev.words = prev.words?.map((w) => ({ ...w, t0: Math.min(w.t0, room), t1: Math.min(w.t1, room) }));
        }
      }
    }
}

/** Change the footage with `fn`; what sits on it follows, by exactly as much as its piece moved, or goes with it. */
export function withLinked<T>(p: Project, link: boolean, fn: () => T): T {
  if (!link) return fn();
  const a = anchors(p);
  const was = new Map(p.tracks.flatMap((t) => t.clips.map((c) => [c.id, c.start] as const)));
  const r = fn();
  const now = new Map(p.tracks.flatMap((t) => t.clips.map((c) => [c.id, c.start] as const)));
  const gone: string[] = [];
  let moved = false;
  for (const t of p.tracks)
    for (const c of t.clips) {
      const b = a.get(c.id);
      if (!b || Math.abs(c.start - was.get(c.id)!) > 1e-6) continue; // moved by hand, together with it
      const at = now.get(b);
      if (at == null) gone.push(c.id);
      else if (Math.abs(at - was.get(b)!) > 1e-6) ((c.start = Math.max(0, c.start + at - was.get(b)!)), (moved = true));
    }
  if (gone.length) deleteClips(p, gone, false);
  if (moved) {
    for (const t of p.tracks) t.clips.sort((x, y) => x.start - y.start);
    tidyCaptions(p);
  }
  return r;
}

const onBase = (p: Project, ids: string[]) => {
  const base = baseTrack(p);
  return base ? ids.filter((id) => base.clips.some((c) => c.id === id)) : [];
};
/** The picked clips without those that will follow another picked one anyway. */
const leaders = (p: Project, ids: string[], link: boolean) => {
  if (!link) return ids;
  const a = anchors(p);
  return ids.filter((id) => !ids.includes(a.get(id) || ''));
};

export interface LinkOpts {
  /** Close the time that is left empty on the footage layer. */
  ripple?: boolean;
  /** What sits on the footage goes with it (default). */
  link?: boolean;
}

/** Move clips by `by` seconds; others make room. On the layers above the footage only what is in the way moves. */
export function moveLinked(p: Project, clipIds: string[], by: number, o: LinkOpts & { trackId?: string } = {}) {
  const link = o.link !== false;
  const ids = leaders(p, clipIds, link);
  const footage = onBase(p, ids).length > 0;
  return withLinked(p, link && footage, () => moveClips(p, ids, by, { trackId: o.trackId, ripple: footage ? o.ripple : false, cascade: !footage, pack: footage && o.ripple }));
}

/** Put one piece in at a time, as insertClip does, with what sits on it and on the pieces it pushes. */
export function insertLinked(p: Project, clipId: string, at: number, o: { trackId?: string; ripple?: boolean; from?: { trackId: string; start: number } } = {}) {
  return withLinked(p, true, () => insertClip(p, clipId, at, o));
}

export function deleteLinked(p: Project, clipIds: string[], o: LinkOpts = {}) {
  const link = o.link !== false;
  const ids = leaders(p, clipIds, link);
  const footage = onBase(p, ids);
  withLinked(p, link, () => {
    // Taking out one caption or sound must not pull the later ones forward, away from what they belong to.
    deleteClips(p, ids.filter((id) => !footage.includes(id)), link ? false : o.ripple);
    deleteClips(p, footage, o.ripple);
  });
}

// ---------------------------------------------------------------- copy and paste

interface Piece {
  clip: Clip;
  track: Pick<Track, 'id' | 'kind' | 'name' | 'style' | 'transform' | 'captionPreset'>;
  footage: boolean;
}
/** Copied clips. Times are from the start of the copy. */
export interface Fragment {
  duration: number;
  footage: boolean;
  pieces: Piece[];
}

const plain = <T,>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

export function copyClips(p: Project, clipIds: string[], o: { link?: boolean } = {}): Fragment {
  const link = o.link !== false;
  const main = onBase(p, clipIds);
  const a = link ? anchors(p) : new Map<string, string>();
  const pieces: Piece[] = [];
  const add = (c: Clip, t: Track, at: number, footage: boolean) =>
    pieces.push({ clip: { ...plain(c), start: Math.max(0, at) }, track: plain({ id: t.id, kind: t.kind, name: t.name, style: t.style, transform: t.transform, captionPreset: t.captionPreset }), footage });
  let at = 0;
  const taken = new Set<string>();
  if (main.length) {
    const base = baseTrack(p)!;
    // Pieces of footage are put one after the other: time that was between them is not copied.
    for (const b of base.clips.filter((c) => main.includes(c.id)).sort((x, y) => x.start - y.start)) {
      add(b, base, at, true);
      taken.add(b.id);
      for (const t of p.tracks)
        for (const c of t.clips) {
          if (a.get(c.id) !== b.id) continue;
          const part = slice(c, b.start, clipEnd(b));
          if (part) add(part, t, at + part.start - b.start, false);
          taken.add(c.id);
        }
      at += b.duration;
    }
  }
  const rest = clipIds.filter((id) => !taken.has(id)).flatMap((id) => findClip(p, id) || []);
  const all = clipIds.flatMap((id) => findClip(p, id)?.clip || []);
  const t0 = all.length ? Math.min(...all.map((c) => c.start)) : 0;
  for (const f of rest) add(f.clip, f.track, f.clip.start - t0, false);
  return { duration: main.length ? at : Math.max(0, ...pieces.map((x) => clipEnd(x.clip))), footage: main.length > 0, pieces };
}

const overlap = (t: Track, clips: { start: number; duration: number }[]) => {
  // The tail of a caption that runs over the edge is trimmed, not a reason for another layer.
  const slack = t.kind === 'caption' ? 0.6 : 0.02;
  return clips.some((n) => t.clips.some((c) => Math.min(clipEnd(c), n.start + n.duration) - Math.max(c.start, n.start) > slack));
};

/**
 * Put a copy in at a time. Footage goes in between: the piece under that time is split and everything after moves
 * right, with what sits on it. Anything else goes on its own layer, or on a new one when there is no room.
 */
export function pasteClips(p: Project, f: Fragment, time: number, o: { link?: boolean } = {}): string[] {
  const link = o.link !== false;
  for (const x of f.pieces) if (x.clip.assetId && !p.assets.some((a) => a.id === x.clip.assetId)) throw Object.assign(new Error('The copied clip uses a file that is not in this project. Add the file to this project first.'), { status: 400 });
  if (!f.pieces.length) return [];
  let at = Math.max(0, Math.round(time * p.fps) / p.fps);
  const base = baseTrack(p);
  if (f.footage && base) {
    // Right by an edge means at the edge: no sliver of a clip is left behind.
    for (const c of base.clips) for (const e of [c.start, clipEnd(c)]) if (Math.abs(e - at) < 0.1) at = e;
    const under = base.clips.find((c) => at > c.start + EPS && at < clipEnd(c) - EPS);
    if (under) {
      if (link) {
        const a = anchors(p);
        for (const t of p.tracks)
          for (const c of [...t.clips]) if (a.get(c.id) === under.id && at > c.start + EPS && at < clipEnd(c) - EPS && (t.kind === 'caption' || t.kind === 'video' || c.assetId === under.assetId)) splitClip(p, c.id, at);
      }
      splitClip(p, under.id, at);
    }
    if (base.clips.some((c) => c.start < at + f.duration - EPS && clipEnd(c) > at + EPS))
      withLinked(p, link, () => {
        for (const c of base.clips) if (c.start >= at - EPS) c.start += f.duration;
      });
  }
  const made: string[] = [];
  const groups = new Map<string, Piece[]>();
  for (const x of f.pieces) groups.set(`${x.track.id}${x.footage}`, [...(groups.get(`${x.track.id}${x.footage}`) || []), x]);
  for (const list of groups.values()) {
    const src = list[0].track;
    const clips = list.map((x) => ({ ...plain(x.clip), id: uid('c_'), start: at + x.clip.start }));
    const fits = (t?: Track) => !!t && t.kind === src.kind && !overlap(t, clips);
    let to = list[0].footage ? base : p.tracks.find((t) => t.id === src.id && fits(t)) || p.tracks.find((t) => t.name === src.name && t !== base && fits(t));
    if (!to) {
      to = addTrack(p, src.kind, src.name);
      Object.assign(to, plain({ style: src.style, transform: src.transform, captionPreset: src.captionPreset }));
    }
    to.clips.push(...clips);
    to.clips.sort((x, y) => x.start - y.start);
    made.push(...clips.map((c) => c.id));
  }
  tidyCaptions(p);
  return made;
}
