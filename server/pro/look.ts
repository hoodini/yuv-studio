// PRO: a customer's look, taken from a project they approved and laid on every automatic edit after it. The
// approved clip of a rabbi's class had his name in gold with a gold rule and his title under it in the first
// seconds, big white captions with the spoken word in a white box, the hook as a gold marker title, kicker bubbles
// with an emoji on the beats, his court's logo top left and a designed poster at the end; the automatic edit of his
// next video had none of it (21.12.2026). "Save this project's look to the style" keeps all of that once; every
// clip in the style then gets it (server/pro/shorts.ts).
import fs from 'node:fs';
import path from 'node:path';
import type { Clip, Keyframe, Project, TextStyle, Transform, Transition } from '../../shared/types';
import { projectDuration } from '../../shared/types';
import { getBrand } from '../brands';
import { DATA, DIRS, loadProject } from '../store';
import { setOutro } from './house';

export interface LookText {
  text: string;
  start: number;
  duration: number;
  style: TextStyle;
  transform: Transform;
  preset?: string;
  tin?: Transition;
  tout?: Transition;
}
export interface Look {
  /** The project it was taken from. */
  from: string;
  at: string;
  captions?: { style: TextStyle; transform?: Transform; captionPreset?: string };
  /** The title over the first seconds. */
  hook?: { style: TextStyle; transform: Transform; preset?: string };
  /** The opening credit: name, rule, title, at their times from the start. */
  intro?: LookText[];
  /** The bubbles that mark the beats of the talk. */
  overlay?: { style: TextStyle; transform: Transform; preset?: string };
  logo?: { corner: 'tl' | 'tr' | 'bl' | 'br'; size: number; opacity: number; margin?: number };
  /** How the end slide moves (its file is the style's outro). */
  end?: { duration: number; tin?: Transition; tout?: Transition; keyframes?: Keyframe[] };
}

const file = (brandId: string) => {
  if (!/^br_[a-z0-9]+$/.test(brandId)) throw Object.assign(new Error('Unknown brand kit'), { status: 404 });
  return path.join(DATA, 'brands', brandId, 'look.json');
};

export function getLook(brandId: string): Look | null {
  try {
    return JSON.parse(fs.readFileSync(file(brandId), 'utf8'));
  } catch {
    return null;
  }
}

export function removeLook(brandId: string) {
  fs.rmSync(file(brandId), { force: true });
  return { ok: true };
}

const end = (c: Clip) => c.start + c.duration;
/** Only files the studio keeps in its own media folder are copied into a style (never a path a project points elsewhere). */
export function inMedia(file: string) {
  try {
    const real = fs.realpathSync(file);
    const root = fs.realpathSync(DIRS.media);
    return real.startsWith(root + path.sep);
  } catch {
    return false;
  }
}
const pick = (c: Clip): LookText => ({ text: c.text || '', start: Math.round(c.start * 1000) / 1000, duration: Math.round(c.duration * 1000) / 1000, style: structuredClone(c.style!), transform: structuredClone(c.transform), ...(c.preset ? { preset: c.preset } : {}), ...(c.tin ? { tin: c.tin } : {}), ...(c.tout ? { tout: c.tout } : {}) });

/** Read the look of a project, as the person left it. */
export function readLook(p: Project): Omit<Look, 'from' | 'at'> & { endAssetId?: string } {
  const look: Omit<Look, 'from' | 'at'> & { endAssetId?: string } = {};
  const cap = p.tracks.find((t) => t.kind === 'caption' && !t.hidden && t.clips.length && t.style);
  if (cap) look.captions = { style: structuredClone(cap.style!), ...(cap.transform ? { transform: structuredClone(cap.transform) } : {}), ...(cap.captionPreset ? { captionPreset: cap.captionPreset } : {}) };
  const texts = p.tracks.filter((t) => t.kind === 'text' && !t.hidden).flatMap((t) => t.clips).filter((c) => c.style && c.text?.trim());
  // The opening credit: lines in the lower part of the frame that come in during the first seconds.
  const intro = texts.filter((c) => c.start < 2.5 && end(c) <= 12 && (c.transform?.y ?? 0.5) > 0.6).sort((a, b) => a.start - b.start);
  if (intro.length) look.intro = intro.slice(0, 5).map(pick);
  // The hook: the biggest title in the upper part over the first seconds.
  const hook = texts.filter((c) => c.start < 1 && (c.transform?.y ?? 0.5) < 0.45 && !intro.includes(c)).sort((a, b) => (b.style!.fontSize || 0) - (a.style!.fontSize || 0))[0];
  if (hook) look.hook = { style: structuredClone(hook.style!), transform: structuredClone(hook.transform), ...(hook.preset ? { preset: hook.preset } : {}) };
  // The beat bubbles: the most used look among the other titles.
  const rest = texts.filter((c) => c !== hook && !intro.includes(c) && c.start > 2);
  const count = new Map<string, Clip[]>();
  for (const c of rest) {
    const k = `${c.preset}|${c.style!.bgColor}|${c.style!.fontSize}`;
    count.set(k, [...(count.get(k) || []), c]);
  }
  const most = [...count.values()].sort((a, b) => b.length - a.length)[0];
  // Its place: the most central of them (a bubble pushed to a side was placed for that moment only).
  const model = most?.length >= 2 ? [...most].sort((a, b) => Math.abs((a.transform?.x ?? 0.5) - 0.5) - Math.abs((b.transform?.x ?? 0.5) - 0.5))[0] : undefined;
  if (model) look.overlay = { style: structuredClone(model.style!), transform: structuredClone(model.transform), ...(model.preset ? { preset: model.preset } : {}) };
  if (p.watermark) look.logo = { corner: p.watermark.corner, size: p.watermark.size, opacity: p.watermark.opacity, ...(p.watermark.margin != null ? { margin: p.watermark.margin } : {}) };
  // The end slide: a picture that covers the last seconds alone.
  const total = projectDuration(p);
  const last = p.tracks
    .filter((t) => t.kind === 'video' && !t.hidden)
    .flatMap((t) => t.clips)
    .filter((c) => (c.type === 'image' || c.type === 'video') && c.assetId && end(c) >= total - 0.1 && c.start >= total - 15 && c.duration <= 15)
    .sort((a, b) => b.start - a.start)[0];
  if (last && last.start > 1) {
    look.endAssetId = last.assetId;
    look.end = { duration: Math.round(last.duration * 1000) / 1000, ...(last.tin ? { tin: last.tin } : {}), ...(last.tout ? { tout: last.tout } : {}), ...(last.keyframes?.length ? { keyframes: structuredClone(last.keyframes) } : {}) };
  }
  return look;
}

/** Keep a project's look as the style's look; its end picture becomes the style's end slide. */
export function captureLook(brandId: string, projectId: string): Look & { parts: string[] } {
  getBrand(brandId);
  if (!/^p_[a-z0-9]+$/.test(projectId)) throw Object.assign(new Error('Unknown project'), { status: 404 });
  const p = loadProject(projectId);
  const { endAssetId, ...rest } = readLook(p);
  if (endAssetId) {
    const a = p.assets.find((x) => x.id === endAssetId);
    if (a && inMedia(a.path)) {
      const ext = path.extname(a.path).toLowerCase();
      const type = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm' }[ext];
      if (type) setOutro(brandId, fs.readFileSync(a.path), type);
      else delete rest.end;
    }
  }
  const look: Look = { from: projectId, at: new Date().toISOString(), ...rest };
  fs.mkdirSync(path.dirname(file(brandId)), { recursive: true });
  fs.writeFileSync(file(brandId), JSON.stringify(look, null, 1));
  const parts = [look.captions && 'captions', look.hook && 'hook', look.intro && `intro (${look.intro.length})`, look.overlay && 'beat bubbles', look.logo && 'logo', look.end && 'end slide'].filter(Boolean) as string[];
  return { ...look, parts };
}
