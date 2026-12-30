// The same finished edit in the other shape, as a video of its own beside the first: every shot is framed anew around
// what matters in it, not cropped from the middle. Chosen before the edit ("both"), so nobody edits twice.
import { reshapeProject } from '../../shared/ops';
import type { Shape } from '../../shared/shape';
import { newProject } from '../../shared/ops';
import type { Clip, Project } from '../../shared/types';
import { DESTINATIONS } from '../../shared/destinations';
import { loadProject, saveProject } from '../store';

export const SHAPE_SIZE: Record<Shape, [number, number]> = { '9:16': [1080, 1920], '16:9': [1920, 1080] };
export const shapeOf = (p: { width: number; height: number }): Shape => (p.width > p.height ? '16:9' : '9:16');

/**
 * How one shot moves to the new shape. A tall shot of someone talking keeps the whole picture in a wide frame, over a
 * blurred copy of itself: filling the frame would cut the head off. Everything else fills it, around its subject.
 */
export function shotMode(p: Project, c: Clip, wide: boolean): 'fill' | 'fit' {
  const a = p.assets.find((x) => x.id === c.assetId);
  const tall = !!a?.width && !!a?.height && a.height > a.width;
  return wide && tall && c.type === 'video' && !!a?.hasAudio && !c.muted && c.volume >= 0.8 ? 'fit' : 'fill';
}

export function otherShape(projectId: string, dest?: string): { projectId: string; shape: Shape } {
  const src = loadProject(projectId);
  const shape: Shape = shapeOf(src) === '16:9' ? '9:16' : '16:9';
  const [w, h] = SHAPE_SIZE[shape];
  const p: Project = structuredClone(src);
  const fresh = newProject(`${src.name} · ${shape}`.slice(0, 120), w, h, src.fps);
  Object.assign(p, { id: fresh.id, name: fresh.name, rev: 0, createdAt: fresh.createdAt, updatedAt: fresh.updatedAt, from: src.from || src.id, dest: DESTINATIONS.find((d) => d.id === dest && d.shape === shape)?.id || (shape === '16:9' ? 'youtube' : 'reel') });
  delete p.covers;
  reshapeProject(p, w, h, (c) => shotMode(p, c, shape === '16:9'));
  for (const t of p.tracks)
    if (t.kind === 'caption') {
      // Captions sit lower in a wide frame, and above a phone app's own buttons in a tall one.
      if (t.transform) t.transform = { ...t.transform, x: 0.5, y: shape === '16:9' ? 0.86 : 0.72 };
    }
  saveProject(p);
  return { projectId: p.id, shape };
}
