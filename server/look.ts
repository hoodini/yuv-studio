// Eyes for AI agents: pictures of the edited video, or of a raw file, at chosen moments. Until now an agent could only
// read the timeline as text; with these it can check its own work (is the title over the face? is the cut clean?).
import { projectDuration, type Project } from '../shared/types';
import { renderStills } from './export';
import { FFMPEG, run } from './media';
import { loadProject } from './store';

export const MAX_FRAMES = 12;
const fail = (m: string, status = 400) => Object.assign(new Error(m), { status });
const finite = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

export interface LookQuery {
  times?: unknown;
  start?: unknown;
  end?: unknown;
  count?: unknown;
  /** Height of each picture, pixels. */
  height?: unknown;
}
/** The moments asked for, or `count` of them spread over the range, each in the middle of its share. */
export function moments(q: LookQuery, total: number): number[] {
  const last = Math.max(0, total - 0.001);
  if (Array.isArray(q.times) && q.times.length) {
    const t = q.times.map(finite).filter((x): x is number => x !== undefined);
    if (!t.length) throw fail('times must be numbers, in seconds');
    if (t.length > MAX_FRAMES) throw fail(`At most ${MAX_FRAMES} pictures in one look. Ask again for the rest.`);
    return [...new Set(t.map((x) => Math.min(last, Math.max(0, x))))].sort((a, b) => a - b);
  }
  const a = Math.min(last, Math.max(0, finite(q.start) ?? 0));
  const b = Math.min(total, Math.max(a, finite(q.end) ?? total));
  const n = Math.min(MAX_FRAMES, Math.max(1, Math.round(finite(q.count) ?? 8)));
  return Array.from({ length: n }, (_, i) => Math.min(last, a + ((b - a) * (i + 0.5)) / n));
}
const size = (q: LookQuery, count: number) => Math.round(Math.min(1080, Math.max(160, finite(q.height) ?? (count <= 3 ? 720 : 480))) / 2) * 2;

const NAME = (p: Project, c: Project['tracks'][number]['clips'][number]) => (c.text ? `"${c.text.replace(/\s+/g, ' ').slice(0, 60)}"` : p.assets.find((a) => a.id === c.assetId)?.name || c.type);
function onScreenAt(p: Project, t: number) {
  return p.tracks.filter((k) => !k.hidden && k.kind !== 'audio').flatMap((k) => k.clips.filter((c) => t >= c.start && t < c.start + c.duration).map((c) => ({ clipId: c.id, layer: k.name || k.kind, what: NAME(p, c) }))).slice(0, 10);
}

// One look at a time: each opens a browser and an ffmpeg.
let queue: Promise<unknown> = Promise.resolve();
const inTurn = <T>(fn: () => Promise<T>): Promise<T> => {
  const mine = queue.then(fn);
  queue = mine.catch(() => {});
  return mine;
};

export async function lookAtProject(id: string, q: LookQuery, baseUrl: string) {
  const p = loadProject(id);
  const total = projectDuration(p);
  if (total <= 0) throw fail('The timeline is empty: there is nothing to see yet. look_at_media shows a raw file.');
  const times = moments(q, total);
  const shots = await inTurn(() => renderStills(p, times, Math.min(size(q, times.length), p.height), baseUrl));
  return { duration: Math.round(total * 100) / 100, frames: shots.map((s) => ({ time: Math.round(s.time * 1000) / 1000, onScreen: onScreenAt(p, s.time + 0.001), jpeg: s.jpeg.toString('base64') })) };
}

export async function lookAtAsset(id: string, assetId: string, q: LookQuery) {
  const a = loadProject(id).assets.find((x) => x.id === assetId);
  if (!a) throw fail('No such file in this project. get_project lists the assets.', 404);
  if (a.kind === 'audio') throw fail('That is a sound file, there is nothing to see in it.');
  const times = a.kind === 'image' ? [0] : moments(q, a.duration);
  const h = size(q, times.length);
  const frames = await inTurn(() =>
    Promise.all(
      times.map(async (t) => {
        const r = await run(FFMPEG, ['-v', 'error', ...(a.kind === 'image' ? [] : ['-ss', t.toFixed(3)]), '-i', a.path, '-frames:v', '1', '-vf', `scale=-2:'min(${h},ih)'`, '-f', 'image2pipe', '-c:v', 'mjpeg', '-pix_fmt', 'yuvj420p', '-q:v', '4', '-'], { binary: true });
        return { time: Math.round(t * 1000) / 1000, jpeg: r.stdout.toString('base64') };
      }),
    ),
  );
  return { name: a.name, duration: a.duration, frames: frames.filter((f) => f.jpeg.length > 200) };
}
