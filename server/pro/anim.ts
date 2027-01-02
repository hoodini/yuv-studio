// Ready animations on a video: a title, a number that counts, a chart, two sides, a list, a name, a quote, in five looks. The drawing is
// shared/anim.ts, the same one the panel plays; here it is drawn frame by frame into a transparent video and laid
// above the picture, where it covers neither the face nor the captions, or between the speaker and what is behind them. An ordinary clip from then on: it can be
// moved, trimmed and deleted, and opened again to change its words. No AI model and no cost.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type express from 'express';
import { ANIM_KINDS, ANIM_LOOKS, ANIM_MAX, ANIM_MIN, ANIM_PLACES, animBeats, animBox, animCode, animColors, animHeight, animLayout, animSeconds, animTitle, cleanAnim, type AnimInfo, type AnimLook, type AnimPlace, type AnimSpec } from '../../shared/anim';
import { mediaRect, transformAt } from '../../shared/geometry';
import { addMediaClip, addTrack, findClip, freeStart, moveTrack } from '../../shared/ops';
import { clipEnd, projectDuration, uid, type Asset, type Project, type Track } from '../../shared/types';
import { mcpExtensions } from '../mcp';
import { FFMPEG, importAsset, run } from '../media';
import { sfxPath } from '../sfx';
import { detectBurned, detectFaces } from '../smart';
import { DIRS, loadProject, mutate, startJob } from '../store';
import { cutoutAt, speakerClipAt } from '../../src/pro/depthCore';
import { ensureCutouts } from './depth';
import { drawFrames } from './motion';

const VERSION = 9;
type Update = (f: number, m?: string) => void;
const err = (message: string, status = 400) => Object.assign(new Error(message), { status });

export interface AnimOptions {
  spec: AnimSpec;
  look: AnimLook;
  /** Between the speaker and what is behind them: the speaker is cut out first, which takes a while. */
  behind?: boolean;
  start: number;
  seconds: number;
  color: string;
  place: AnimPlace;
  sounds: boolean;
  /** An animation clip this one takes the place of. */
  replace?: string;
}

export function cleanAnimOptions(p: Project, b: any): AnimOptions {
  const spec = cleanAnim(b?.spec ?? b);
  const color = String(b?.color ?? '').trim();
  if (color && !/^#[0-9a-f]{6}$/i.test(color)) throw err('color is a #rrggbb colour.');
  if (!p.tracks.some((t) => t.kind === 'video' && t.clips.length)) throw err('There is no video on the timeline.');
  const replace = b?.replace ? String(b.replace) : undefined;
  const old = replace ? findClip(p, replace) : null;
  if (replace && !(old && p.assets.find((a) => a.id === old.clip.assetId)?.anim)) throw err('This is not an animation.', 404);
  const num = (v: unknown) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  const end = projectDuration(p);
  const start = num(b?.start) ?? old?.clip.start ?? 0;
  if (start < 0 || start > end - 0.5) throw err(`start is between 0 and ${Math.max(0, end - 0.5).toFixed(1)} seconds.`);
  const asked = num(b?.seconds);
  if (asked != null && (asked < ANIM_MIN || asked > ANIM_MAX)) throw err(`seconds is ${ANIM_MIN} to ${ANIM_MAX}.`);
  const look = b?.look ? String(b.look) : (old && p.assets.find((a) => a.id === old.clip.assetId)?.anim?.look) || 'giant';
  if (!ANIM_LOOKS.includes(look as AnimLook)) throw err(`look is one of ${ANIM_LOOKS.join(', ')}.`);
  // Never past the end of the video: it would add a black tail.
  const seconds = Math.round(Math.min(asked ?? animSeconds(spec), end - start) * 30) / 30;
  const behind = b?.behind === true;
  if (behind && !cutoutAt(p, start + seconds / 2) && !speakerClipAt(p, start + seconds / 2)) throw err('There is no video of a speaker at this time, so nothing to go behind.');
  return { spec, look: look as AnimLook, behind, start, seconds, color, place: ANIM_PLACES.includes(b?.place) ? b.place : 'auto', sounds: b?.sounds !== false, replace };
}

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

/** What must stay visible while it plays, as fractions of the frame: faces, captions, titles and logos. */
async function inTheWay(p: Project, from: number, to: number, skip?: string): Promise<{ faces: Box[]; words: Box[] }> {
  const faces: Box[] = [];
  const words: Box[] = [];
  const hits = (c: { start: number; duration: number }) => c.start < to - 0.05 && c.start + c.duration > from + 0.05;
  const shots = p.tracks
    .filter((t) => t.kind === 'video' && !t.hidden)
    .flatMap((t) => t.clips)
    .filter((c) => c.id !== skip && c.type === 'video' && hits(c))
    .filter((c) => !p.assets.find((a) => a.id === c.assetId)?.alpha)
    .slice(0, 6);
  await Promise.all(
    shots.map(async (c) => {
      const a = p.assets.find((x) => x.id === c.assetId);
      if (!a) return;
      const t0 = Math.max(0, from - c.start);
      const t1 = Math.min(c.duration, to - c.start);
      // No Python or OpenCV: no faces are known, and it goes where it usually fits.
      const [all, burned] = await Promise.all([
        detectFaces(a, c.in + t0 * c.speed, c.in + t1 * c.speed, () => {}).catch(() => []),
        detectBurned(a, c.in + t0 * c.speed, c.in + t1 * c.speed).catch(() => []),
      ]);
      for (const [x0, y0, x1, y1] of burned) {
        const r = mediaRect(p, a, c, transformAt(c, (t0 + t1) / 2));
        const at = (u: number, size: number, mid: number, whole: number) => (mid + (u - 0.5) * size) / whole;
        words.push({ x0: at(x0, r.w, r.cx, p.width) - 0.01, x1: at(x1, r.w, r.cx, p.width) + 0.01, y0: at(y0, r.h, r.cy, p.height) - 0.02, y1: at(y1, r.h, r.cy, p.height) + 0.02 });
      }
      const seen = all.filter((f) => f.u != null && f.v != null && f.s != null);
      // A pattern that looks like a face for a moment is not one: a face stays about where it is.
      const real = seen.filter((f) => seen.filter((g) => Math.abs(g.u! - f.u!) < 0.15 && Math.abs(g.v! - f.v!) < 0.15).length >= Math.max(2, all.length * 0.25));
      for (const f of real) {
        const r = mediaRect(p, a, c, transformAt(c, (f.t - c.in) / c.speed));
        const cx = (r.cx + (f.u! - 0.5) * r.w) / p.width;
        const cy = (r.cy + (f.v! - 0.5) * r.h) / p.height;
        // The detector's square is brow to chin: the head is larger.
        const hh = (f.s! * r.h * 0.68) / p.height;
        const hw = (f.s! * r.h * 0.56) / p.width;
        faces.push({ x0: cx - hw, x1: cx + hw, y0: cy - hh, y1: cy + hh });
      }
    }),
  );
  for (const t of p.tracks) {
    if (t.hidden || (t.kind !== 'caption' && t.kind !== 'text')) continue;
    for (const c of t.clips.filter(hits)) {
      const tf = (t.kind === 'caption' && t.transform) || c.transform;
      const half = t.kind === 'caption' ? 0.055 : 0.05;
      words.push({ x0: 0.06, x1: 0.94, y0: tf.y - half, y1: tf.y + half });
    }
  }
  // Another animation at the same moment: two cards on top of each other read as a mistake.
  for (const c of p.tracks.filter((t) => t.kind === 'video' && !t.hidden).flatMap((t) => t.clips)) {
    const a = c.id !== skip && hits(c) && p.assets.find((x) => x.id === c.assetId);
    if (!a || !a.anim) continue;
    const r = mediaRect(p, a, c);
    words.push({ x0: (r.cx - r.w / 2) / p.width, x1: (r.cx + r.w / 2) / p.width, y0: (r.cy - r.h / 2) / p.height, y1: (r.cy + r.h / 2) / p.height });
  }
  for (const m of [p.watermark, ...(p.marks || [])]) {
    const a = m && p.assets.find((x) => x.id === m.assetId);
    if (!m || !a) continue;
    const s = Math.min(p.width, p.height);
    const w = (m.size * s) / p.width;
    const h = (m.size * s * (a.width && a.height ? a.height / a.width : 1)) / p.height;
    const [mx, my] = [(m.margin * s) / p.width, (m.margin * s) / p.height];
    const x0 = m.corner[1] === 'l' ? mx : 1 - mx - w;
    const y0 = m.corner[0] === 't' ? my : 1 - my - h;
    words.push({ x0, x1: x0 + w, y0, y1: y0 + h });
  }
  return { faces, words };
}

/** Its size and place: the share of the width it takes, and its centre, as fractions of the frame. */
export function layAnim(p: Pick<Project, 'width' | 'height'>, spec: AnimSpec, look: AnimLook, place: AnimPlace, way: { faces: Box[]; words: Box[] }, behind = false) {
  const ratio = animHeight(spec, look) / 1000;
  const wide = p.width > p.height * 1.15;
  const rtl = /[\u0590-\u05FF\u0600-\u06FF]/.test(JSON.stringify(spec));
  const loud = spec.kind === 'title' || behind;
  const most = behind ? (wide ? 0.8 : 0.96) : spec.kind === 'name' ? (wide ? 0.42 : 0.8) : wide ? (loud ? 0.56 : 0.5) : p.width < p.height * 0.8 ? 0.94 : 0.8;
  const size = (w: number) => ({ w, h: (w * p.width * ratio) / p.height });
  const tall = !wide && p.height > p.width * 1.3;
  // A phone app's own buttons lie over the lowest part of a tall video.
  const lo = tall ? 0.06 : 0.04;
  const hi = tall ? 0.82 : 0.96;
  let first = size(most);
  if (first.h > (hi - lo) * 0.8) first = size((most * (hi - lo) * 0.8) / first.h);
  const side = rtl ? 1 : -1;
  if (behind) {
    // Behind the head, not hidden by it: the hair only touches the last row. In Hebrew the foot of a letter is what tells נ from ר.
    const rows = animLayout(spec, look).rows?.length || 1;
    const head = way.faces.length ? Math.min(...way.faces.map((f) => f.y0)) : 0.3;
    // Little room above the head: smaller words, down to half, before any of them is lost behind it.
    const fits = (head - lo * 0.8) / (1 - 0.1 / rows) / first.h;
    if (fits < 0.5 && place === 'auto') {
      // No room there, as in a wide shot of somebody near the top: beside them, clear of the shoulders too.
      const bodies = way.faces.map((f) => ({ x0: f.x0 - (f.x1 - f.x0) * 1.1, x1: f.x1 + (f.x1 - f.x0) * 1.1, y0: f.y1, y1: 1 }));
      return layAnim(p, spec, look, place, { faces: way.faces, words: [...way.words, ...bodies] });
    }
    const { w, h } = size(first.w * Math.min(1, Math.max(0.5, fits)));
    const y = place === 'top' ? lo + h / 2 : place === 'middle' ? 0.5 : place === 'bottom' ? hi - h / 2 : Math.max(lo * 0.8 + h / 2, head + (h * 0.1) / rows - h / 2);
    return { w, h, x: 0.5, y, cost: 0 };
  }
  let best: { w: number; h: number; x: number; y: number; cost: number } | null = null;
  for (const k of [1, 0.9, 0.8, 0.7, 0.6]) {
    const { w, h } = size(first.w * k);
    const edge = 0.5 - w / 2 - (wide ? 0.03 : 0.01);
    const xs = spec.kind === 'name' ? [side * edge, -side * edge] : wide ? [side * edge, -side * edge, 0] : [0];
    const y0 = lo + h / 2;
    const y1 = hi - h / 2;
    const ys = place === 'top' ? [y0] : place === 'middle' ? [0.5] : place === 'bottom' ? [y1] : Array.from({ length: 17 }, (_, i) => y0 + ((y1 - y0) * i) / 16);
    // The usual place, when nothing is in the way anywhere.
    const like = spec.kind === 'name' ? (tall ? 0.66 : 0.82) : tall ? 0.56 : wide ? 0.45 : 0.3;
    for (const [i, dx] of xs.entries())
      for (const y of ys) {
        const x = 0.5 + dx;
        const b = { x0: x - w * 0.48, x1: x + w * 0.48, y0: y - h / 2, y1: y + h / 2 };
        const area = Math.max(1e-6, (b.x1 - b.x0) * (b.y1 - b.y0));
        // Each face counts by how much of it is hidden; the worst moment matters, not the average one.
        const face = Math.max(0, ...way.faces.map((f) => overlap(b, { ...f, y0: f.y0 - (f.y1 - f.y0) * 0.05 }) / Math.max(1e-6, (f.x1 - f.x0) * (f.y1 - f.y0))));
        const text = Math.max(0, ...way.words.map((f) => overlap(b, f) / Math.min(area, Math.max(1e-6, (f.x1 - f.x0) * (f.y1 - f.y0)))));
        // Smaller is better than over somebody's forehead.
        const cost = (face > 0.01 ? 2 : 0) + face * 10 + text * 7 + (1 - k) * 4 + Math.abs(y - like) * 0.5 + i * 0.06;
        if (!best || cost < best.cost - 1e-9) best = { w, h, x, y, cost };
      }
  }
  return best!;
}

/** Take an animation off the timeline, with its own sounds. */
function takeOff(d: Project, clipId: string) {
  const f = findClip(d, clipId);
  const info = f && d.assets.find((a) => a.id === f.clip.assetId)?.anim;
  if (!f || !info) throw err('This is not an animation.', 404);
  const gone = new Set([clipId, ...info.soundClips]);
  for (const t of d.tracks) t.clips = t.clips.filter((c) => !gone.has(c.id));
  d.tracks = d.tracks.filter((t) => t.clips.length || t.name !== 'Animations');
}
export const removeAnim = (projectId: string, clipId: string, origin?: string) => (mutate(projectId, (d) => takeOff(d, clipId), origin), { ok: true });

/** A layer of its own right below the speaker's cut-out, above the picture they were cut from. */
function under(d: Project, cut: Track) {
  const t = addTrack(d, 'video', 'Animations');
  moveTrack(d, t.id, d.tracks.indexOf(cut) + 1);
  return t;
}

export async function addAnim(projectId: string, o: AnimOptions, update: Update, origin?: string) {
  const p = loadProject(projectId);
  const { spec } = o;
  const { look } = o;
  const colors = animColors(o.color, p.brand?.colors, look);
  const box = animBox(spec, look);
  const fps = p.fps >= 50 ? 60 : 30;
  const end = o.start + o.seconds;
  update(0.01, 'Looking for a clear place');
  const at = layAnim(p, spec, look, o.place, await inTheWay(p, o.start, end, o.replace), o.behind);
  const W = Math.max(2, Math.round((at.w * Math.min(1920, p.width) * box.w) / 2000) * 2);
  const H = Math.round((W * box.h) / box.w / 2) * 2;
  const key = crypto.createHash('sha1').update(JSON.stringify([VERSION, spec, look, colors, o.seconds, fps, W, H])).digest('hex').slice(0, 14);
  const file = path.join(DIRS.media, `anim-${key}.webm`);
  if (!fs.existsSync(file)) {
    update(0.06, 'Drawing the animation');
    const code = animCode(spec, look, colors, fps);
    const { frames } = await drawFrames(code, { primary: '', accent: '', light: '', dark: '' }, o.seconds, W, H, { maxMs: 600_000, fps, pages: Math.min(6, Math.max(1, Math.floor(os.cpus().length / 3))), onFrame: (i, n) => update(0.06 + (0.76 * i) / n) });
    try {
      update(0.84, 'Making the video');
      const tmp = file.replace(/\.webm$/, `.${uid()}.tmp.webm`);
      await run(FFMPEG, ['-v', 'error', '-framerate', String(fps), '-i', path.join(frames, '%04d.png'), '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', '20', '-row-mt', '1', '-cpu-used', '5', '-auto-alt-ref', '0', '-y', tmp]);
      fs.renameSync(tmp, file);
    } finally {
      fs.rmSync(frames, { recursive: true, force: true });
    }
  }
  if (o.behind) await ensureCutouts(projectId, Array.from({ length: Math.ceil(o.seconds / 0.2) }, (_, i) => o.start + 0.05 + i * 0.2).filter((t) => t < end), 'quality', (f, m) => update(0.3 + 0.64 * f, m));
  update(0.95, 'Placing it on the video');
  const asset = await importAsset(projectId, file, `▣ ${animTitle(spec).slice(0, 60)}`, origin);
  const sound = new Map<string, Asset>();
  if (o.sounds)
    for (const id of ['swish', 'pop', 'sparkle']) {
      const f = sfxPath(id);
      if (!fs.existsSync(f)) continue;
      sound.set(id, loadProject(projectId).assets.find((a) => a.path === f) || (await importAsset(projectId, f, `SFX · ${id[0].toUpperCase()}${id.slice(1)}`, origin)));
    }
  const r = mutate(
    projectId,
    (d) => {
      // Changed, not new: it stays exactly where the person put it, at the size they gave it.
      const old = o.replace ? findClip(d, o.replace) : null;
      const info = old && d.assets.find((a) => a.id === old.clip.assetId)?.anim;
      const before = old && info ? { behind: !!info.behind, outer: animBox(info.spec, info.look).w, tf: { ...old.clip.transform }, asset: d.assets.find((a) => a.id === old.clip.assetId)!, place: info.place, start: old.clip.start } : null;
      if (before) takeOff(d, o.replace!);
      const t0 = Math.max(0, Math.round(o.start * d.fps) / d.fps);
      const dur = Math.min(asset.duration || o.seconds, o.seconds);
      const videos = d.tracks.filter((t) => t.kind === 'video');
      const top = videos[0];
      const cut = o.behind ? cutoutAt(d, t0 + dur / 2) : null;
      const free = !cut && videos.length > 1 && !top.slot && !top.hidden && !top.muted && freeStart(top, t0, dur) <= t0 + 0.001;
      const clip = addMediaClip(d, asset.id, { trackId: (cut ? under(d, cut.track) : free ? top : addTrack(d, 'video')).id, start: t0, duration: dur, broll: true });
      const fit = (w: number) => w / mediaRect(d, asset, { ...clip, transform: { ...clip.transform, scale: 1 } }).w;
      clip.transform = { ...clip.transform, x: at.x, y: at.y, scale: fit((at.w * d.width * box.w) / 1000) };
      if (before && before.place === o.place && before.behind === !!cut) {
        const width = mediaRect(d, before.asset, { ...clip, transform: before.tf }).w;
        clip.transform = { ...before.tf, scale: fit((width * box.w) / before.outer) };
      }
      const soundClips: string[] = [];
      for (const [what, t] of animBeats(spec)) {
        const a = sound.get(what === 'in' ? 'swish' : what === 'tick' ? 'pop' : 'sparkle');
        if (!a || t > dur - 0.2) continue;
        const s0 = t0 + t;
        const track = d.tracks.find((x) => x.kind === 'audio' && !x.muted && freeStart(x, s0, a.duration) <= s0 + 0.001) || addTrack(d, 'audio');
        const c = addMediaClip(d, a.id, { start: s0, trackId: track.id });
        c.volume = what === 'in' ? 0.25 : 0.3;
        soundClips.push(c.id);
      }
      const mine: AnimInfo = { spec, look, ...(cut ? { behind: true } : {}), seconds: o.seconds, color: o.color, place: o.place, sounds: o.sounds, soundClips };
      d.assets.find((a) => a.id === asset.id)!.anim = mine;
      return { clipId: clip.id, start: clip.start, end: clipEnd(clip), kind: spec.kind, x: clip.transform.x, y: clip.transform.y };
    },
    origin,
  );
  update(1, 'The animation is on the video');
  return r;
}

type Wrap = (fn: (req: express.Request, res: express.Response) => any) => express.RequestHandler;

export function mountAnim(app: express.Express, h: { wrap: Wrap; pid: (req: express.Request) => string }) {
  const origin = (req: express.Request) => String(req.headers['x-client-id'] || 'api');
  app.post(
    '/api/projects/:id/pro/anim',
    h.wrap((req) => {
      const p = loadProject(h.pid(req));
      const o = cleanAnimOptions(p, req.body || {});
      const who = origin(req);
      return startJob('smart', p.id, (update) => addAnim(p.id, o, update, who));
    }),
  );
  app.delete('/api/projects/:id/pro/anim/:clipId', h.wrap((req) => removeAnim(h.pid(req), String(req.params.clipId), origin(req))));

  mcpExtensions.push(({ tool, api, waitJob, pid, z }) => {
    const side = z.object({ name: z.string(), text: z.string().optional() });
    tool(
      'add_animation',
      "A ready animation over the video, in the brand's colours and one of five looks: title (a sentence that lands big, one word of it in colour), counter (a number that counts up, with a line under it), part (so many out of so many: 7 of 10 people), bars (a chart that grows, 2-6 bars), versus (two things side by side, one may win), checklist (1-6 items ticked one by one), name (who is speaking and what they do), quote (words that come one after the other). Keep one look through a video. Use it when something said is a number, a comparison, a list or a name. Only numbers and facts from the video or from the user: never invent one. Hebrew and English. Placed clear of the face and the captions; look at the result with look_at_video. It is an ordinary clip: move, trim or delete it. No AI model and no cost, a few seconds to draw.",
      {
        projectId: pid,
        kind: z.enum(ANIM_KINDS),
        look: z.enum(ANIM_LOOKS).optional().describe('giant: huge bare poster type, hard cuts of colour. paper: cut and torn paper, newsprint, a marker; for stories, history, calm subjects. blocks: solid 3D blocks that turn; playful, products, numbers. sport: slanted broadcast plates at speed; energy, contests. hand: drawn on the video with a marker; personal, explaining. Default giant'),
        behind: z.boolean().optional().describe('Behind the speaker, who covers a little of it: strong for a title or a number. Cuts the speaker out first (minutes, on this computer)'),
        hot: z.number().int().optional().describe('title, quote: which word gets the colour, from 0. Default: the longest'),
        n: z.number().int().optional().describe('part: how many'),
        of: z.number().int().optional().describe('part: out of how many, 2-60'),
        start: z.number().optional().describe('Seconds on the timeline. Default 0, or where the replaced one was'),
        seconds: z.number().optional().describe(`How long it stays, ${ANIM_MIN}-${ANIM_MAX}. Default: long enough to read`),
        value: z.string().optional().describe('counter: the number as shown, with its sign: "12,500", "87%", "₪3.5M"'),
        label: z.string().optional().describe('counter, part: what is counted'),
        title: z.string().optional().describe('bars, versus, checklist'),
        unit: z.string().optional().describe('bars: after every number, e.g. "%" or "min"'),
        items: z.array(z.union([z.string(), z.object({ label: z.string(), value: z.number() })])).optional().describe('checklist: texts. bars: {label, value}'),
        times: z.array(z.number()).optional().describe('checklist: when each item comes, seconds from the start of the animation, so each is ticked as it is said'),
        a: side.optional().describe('versus: the first side'),
        b: side.optional().describe('versus: the second side'),
        win: z.enum(['', 'a', 'b']).optional().describe('versus: the side that wins, if one does'),
        name: z.string().optional().describe('name: the name'),
        role: z.string().optional().describe('name: what they do'),
        text: z.string().optional().describe('title: the words. quote: the words, exactly as said'),
        by: z.string().optional().describe('quote: who said it'),
        color: z.string().optional().describe("#rrggbb. Default: the brand's colours"),
        place: z.enum(ANIM_PLACES).optional().describe('Default auto: clear of the face and the captions'),
        sounds: z.boolean().optional().describe('Default true'),
        replace: z.string().optional().describe('clipId of an animation to change: the new one takes its place'),
      },
      async ({ projectId, ...rest }) => waitJob((await api('POST', `/api/projects/${projectId}/pro/anim`, rest)).id),
    );
    tool('remove_animation', 'Remove a ready animation and its sounds.', { projectId: pid, clipId: z.string().regex(/^[\w-]+$/) }, ({ projectId, clipId }) => api('DELETE', `/api/projects/${projectId}/pro/anim/${clipId}`));
  });
}
