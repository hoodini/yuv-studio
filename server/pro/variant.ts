// The same finished edit in the other shape, as a video of its own beside the first: every shot is framed anew around
// what matters in it, not cropped from the middle. Chosen before the edit ("both"), so nobody edits twice.
import { reshapeProject } from '../../shared/ops';
import type { Shape } from '../../shared/shape';
import { newProject } from '../../shared/ops';
import type { Clip, Project } from '../../shared/types';
import { detectFaces } from '../smart';
import { cleanDests } from '../../shared/destinations';
import { listProjects, loadProject, mutate, saveProject } from '../store';

export const SHAPE_SIZE: Record<Shape, [number, number]> = { '9:16': [1080, 1920], '16:9': [1920, 1080] };
export const shapeOf = (p: { width: number; height: number }): Shape => (p.width > p.height ? '16:9' : '9:16');

/**
 * How one shot moves to the new shape. A tall shot of someone talking keeps the whole picture in a wide frame, over a
 * blurred copy of itself: filling the frame would cut the head off. Everything else fills it, around its subject.
 */
export function shotMode(p: Project, c: Clip, wide: boolean, faces?: Set<string>): 'fill' | 'fit' {
  const a = p.assets.find((x) => x.id === c.assetId);
  const tall = !!a?.width && !!a?.height && a.height > a.width;
  return wide && tall && c.type === 'video' && (faces?.has(c.id) || (!!a?.hasAudio && !c.muted && c.volume >= 0.8)) ? 'fit' : 'fill';
}

/**
 * Words that stand one above the other keep the distance between them: places are parts of the frame, letters are
 * pixels, so in a frame half as high a name and the button under it landed on each other.
 */
export function spaceTexts(p: Project, ratio: number) {
  if (ratio <= 1) return;
  const all = p.tracks.filter((t) => t.kind === 'text').flatMap((t) => t.clips);
  const seen = new Set<Clip>();
  for (const c of all) {
    if (seen.has(c)) continue;
    const group = all.filter((x) => !seen.has(x) && x.start < c.start + c.duration - 0.05 && c.start < x.start + x.duration - 0.05 && Math.abs(x.transform.y - c.transform.y) < 0.25 && Math.abs(x.transform.x - c.transform.x) < 0.25);
    for (const x of group) seen.add(x);
    if (group.length < 2) continue;
    const mid = group.reduce((n, x) => n + x.transform.y, 0) / group.length;
    for (const x of group) {
      const move = Math.min(0.9, Math.max(0.1, mid + (x.transform.y - mid) * ratio)) - x.transform.y;
      x.transform = { ...x.transform, y: x.transform.y + move };
      if (x.keyframes) x.keyframes = x.keyframes.map((k) => ({ ...k, y: k.y + move }));
    }
  }
}

/** The tall shots with a face in them: filling a wide frame would cut the head off, also when nobody speaks in them. */
export async function facesIn(p: Project): Promise<Set<string>> {
  const found = new Set<string>();
  const queue = p.tracks.filter((t) => t.kind === 'video' && !t.slot).flatMap((t) => t.clips).filter((c) => {
    const a = p.assets.find((x) => x.id === c.assetId);
    return c.type === 'video' && !!a?.width && !!a?.height && a.height > a.width;
  });
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let c = queue.shift(); c; c = queue.shift()) {
        const a = p.assets.find((x) => x.id === c!.assetId)!;
        const seen = await detectFaces(a, c.in, c.in + Math.min(6, c.duration * c.speed), () => {}).catch(() => []);
        if (seen.filter((f) => f.u !== null).length > seen.length * 0.25) found.add(c.id);
      }
    }),
  );
  // A profile or a head turned away is missed: footage with a face in one shot is footage of a person in all of them.
  const clips = p.tracks.filter((t) => t.kind === 'video').flatMap((t) => t.clips);
  const people = new Set(clips.filter((c) => found.has(c.id)).map((c) => c.assetId));
  return new Set(clips.filter((c) => people.has(c.assetId)).map((c) => c.id));
}

/** The same video in the other shape: a new project, or `into` again when it is made anew after changes here. */
export async function otherShape(projectId: string, dests: string[] = [], into?: string): Promise<{ projectId: string; shape: Shape }> {
  const faces = shapeOf(loadProject(projectId)) === '9:16' ? await facesIn(loadProject(projectId)) : undefined;
  // Read after the wait: the video may have been edited meanwhile.
  const src = loadProject(projectId);
  const shape: Shape = shapeOf(src) === '16:9' ? '9:16' : '16:9';
  const [w, h] = SHAPE_SIZE[shape];
  const p: Project = structuredClone(src);
  const fresh = into ? loadProject(into) : newProject(`${src.name.replace(/ · (9:16|16:9)$/, '')} · ${shape}`.slice(0, 120), w, h, src.fps);
  if (into && (fresh.twin !== src.twin || !src.twin || (fresh.owner || '') !== (src.owner || ''))) throw Object.assign(new Error('That is not a version of this video'), { status: 400 });
  if (into && shapeOf(fresh) !== shape) throw Object.assign(new Error('That version has the same shape'), { status: 400 });
  const twin = src.twin || src.id;
  if (!src.twin) mutate(src.id, (d) => void (d.twin = twin), 'versions');
  const places = into ? fresh.dests || (fresh.dest ? [fresh.dest] : []) : cleanDests(dests).filter((d) => d.shape === shape).map((d) => d.id);
  Object.assign(p, { id: fresh.id, name: fresh.name, rev: into ? fresh.rev : 0, createdAt: fresh.createdAt, updatedAt: fresh.updatedAt, from: src.from || src.id, twin, dest: places[0] || (shape === '16:9' ? 'youtube' : 'reel') });
  p.dests = places.length ? places : [p.dest!];
  if (fresh.covers) p.covers = fresh.covers;
  else delete p.covers;
  reshapeProject(p, w, h, (c) => shotMode(p, c, shape === '16:9', faces));
  spaceTexts(p, src.height / h);
  for (const t of p.tracks)
    if (t.kind === 'caption') {
      // Captions sit lower in a wide frame, and above a phone app's own buttons in a tall one.
      if (t.transform) t.transform = { ...t.transform, x: 0.5, y: shape === '16:9' ? 0.86 : 0.72 };
    }
  saveProject(p, 'versions');
  return { projectId: p.id, shape };
}

export interface Version {
  id: string;
  name: string;
  shape: Shape;
  dests: string[];
  updatedAt: string;
}
/** The video in all its shapes, this one first. */
export function versionsOf(projectId: string): Version[] {
  const p = loadProject(projectId);
  const row = (q: Project): Version => ({ id: q.id, name: q.name, shape: shapeOf(q), dests: q.dests || (q.dest ? [q.dest] : []), updatedAt: q.updatedAt });
  if (!p.twin) return [row(p)];
  const rest = listProjects().flatMap((x) => {
    if (!x || x.id === p.id) return [];
    const q = loadProject(x.id);
    // The same video of the same person: a link never reaches into somebody else's project.
    return q.twin === p.twin && (q.owner || '') === (p.owner || '') && shapeOf(q) !== shapeOf(p) ? [row(q)] : [];
  });
  return [row(p), ...rest.slice(0, 1)];
}
/** The places the video goes to. A place of another shape makes that shape, once; nothing is ever deleted here. */
export async function setPlaces(projectId: string, ids: unknown): Promise<Version[]> {
  const all = cleanDests(ids);
  const here = shapeOf(loadProject(projectId));
  const mine = all.filter((d) => d.shape === here).map((d) => d.id);
  const others = all.filter((d) => d.shape !== here).map((d) => d.id);
  const other = versionsOf(projectId)[1];
  const put = (id: string, places: string[]) => mutate(id, (d) => void ((d.dests = places), places[0] && (d.dest = places.includes(d.dest || '') ? d.dest : places[0])), 'versions');
  put(projectId, mine);
  if (other) put(other.id, others);
  else if (others.length) await otherShape(projectId, others);
  return versionsOf(projectId);
}
