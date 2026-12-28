// PRO: words that land. The words a speaker builds up to ("easy, available, fast, and above all: right") land one by
// one in sculpted metal in the customer's colour, exactly when they are said, melt into a line, and the last one
// bursts out. The drawing is shared/wordEffect.ts, the same one the panel previews; here it is drawn frame by frame
// into a transparent video, laid above the video, and the captions that say the same words step aside for it (and
// come back when the effect is removed). No AI model and no cost.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type express from 'express';
import { addMediaClip, addTrack, findClip, freeStart } from '../../shared/ops';
import { clipEnd, uid, type Asset, type Clip, type Project, type WordEffectInfo } from '../../shared/types';
import { BAND, cleanWord, drawWordEffect, planWords, type SpokenWord } from '../../shared/wordEffect';
import { mcpExtensions } from '../mcp';
import { FFMPEG, importAsset, run } from '../media';
import { sfxPath } from '../sfx';
import { DIRS, loadProject, mutate, startJob } from '../store';
import { drawFrames } from './motion';

const VERSION = 2;
const FPS = 30;
type Update = (f: number, m?: string) => void;
const err = (message: string, status = 400) => Object.assign(new Error(message), { status });
const PLACES = ['auto', 'top', 'middle', 'bottom'] as const;

export interface WordEffectOptions {
  words: SpokenWord[];
  color: string;
  place: WordEffectInfo['place'];
  hideCaptions: boolean;
  sounds: boolean;
  /** An effect clip this one takes the place of (changing its words or colour). */
  replace?: string;
}

const captionWords = (p: Project) =>
  p.tracks
    .filter((t) => t.kind === 'caption' && !t.hidden)
    .flatMap((t) => t.clips.flatMap((c) => (c.words || []).map((w) => ({ text: cleanWord(w.text), t0: c.start + w.t0, t1: c.start + w.t1 }))))
    .sort((a, b) => a.t0 - b.t0);

/** Words given by an agent as text only: found in the captions, one after the other, the first run after `after`. */
function findWords(p: Project, texts: string[], after: number): SpokenWord[] {
  const said = captionWords(p);
  if (!said.length) throw err('The video has no captions to take the times from. Create captions first, or give each word its time.');
  let from = Math.max(0, after);
  return texts.map((raw) => {
    const want = cleanWord(raw).toLowerCase().split(' ');
    const i = said.findIndex((w, k) => w.t0 >= from - 0.02 && want.every((x, j) => said[k + j]?.text.toLowerCase() === x));
    if (i < 0) throw err(`"${raw}" was not found in the captions after ${from.toFixed(1)} s. Copy the words as they are written there, in the order they are said.`);
    from = said[i + want.length - 1].t0 + 0.05;
    return { text: cleanWord(raw), t0: said[i].t0, t1: said[i + want.length - 1].t1 };
  });
}

export function cleanWordEffect(p: Project, b: any): WordEffectOptions {
  const list = Array.isArray(b?.words) ? b.words.slice(0, 20) : [];
  if (!list.length) throw err('Choose at least one word.');
  const timed = list.every((w: any) => w && typeof w === 'object' && w.t0 != null && Number.isFinite(Number(w.t0)));
  const words: SpokenWord[] = timed
    ? list.map((w: any) => ({ text: String(w.text ?? '').slice(0, 80), t0: Number(w.t0), t1: Number.isFinite(Number(w.t1)) && w.t1 != null ? Number(w.t1) : Number(w.t0) + 0.4 }))
    : findWords(p, list.map((w: any) => String(typeof w === 'string' ? w : w?.text ?? '').slice(0, 80)), Number(b?.after) || 0);
  const color = String(b?.color ?? '').trim();
  const place = PLACES.includes(b?.place) ? b.place : 'auto';
  if (color && !/^(gold|silver|#[0-9a-f]{6})$/i.test(color)) throw err('color is "gold", "silver" or a #rrggbb colour.');
  return { words, color: color || p.brand?.colors.primary || 'gold', place, hideCaptions: b?.hideCaptions !== false, sounds: b?.sounds !== false, replace: b?.replace ? String(b.replace) : undefined };
}

/** Where the words go: just under the captions' line when those step aside, clear of them when they stay. */
function placeY(p: Project, o: WordEffectOptions) {
  const tall = p.height > p.width;
  const low = tall ? 0.79 : 0.76;
  if (o.place === 'top') return tall ? 0.2 : 0.22;
  if (o.place === 'middle') return 0.5;
  if (o.place === 'bottom') return low;
  const cap = p.tracks.find((t) => t.kind === 'caption' && !t.hidden && t.clips.length)?.transform?.y;
  if (cap == null) return 0.74;
  if (!o.hideCaptions) return cap <= 0.7 ? Math.min(0.84, cap + 0.15) : cap - 0.19;
  return Math.max(0.5, Math.min(low, cap + 0.07));
}

/** The part of the width that is clear of the logo, for words between two heights (fractions of the frame). */
function clearOf(p: Project, y0: number, y1: number): [number, number] {
  const side = p.width > p.height ? 0.14 : 0.055;
  let [l, r] = [side, 1 - side];
  for (const m of [p.watermark, ...(p.marks || [])]) {
    const a = m && p.assets.find((x) => x.id === m.assetId);
    if (!m || !a) continue;
    const s = Math.min(p.width, p.height);
    const w = (m.size * s) / p.width;
    const h = (m.size * s * (a.width && a.height ? a.height / a.width : 1)) / p.height;
    const mx = (m.margin * s) / p.width;
    const my = (m.margin * s) / p.height;
    const top = m.corner[0] === 't' ? my : 1 - my - h;
    if (top > y1 || top + h < y0) continue;
    // A wide mark across the bottom cannot be stepped around.
    if (mx + w > 0.45) continue;
    if (m.corner[1] === 'l') l = Math.max(l, mx + w + 0.02);
    else r = Math.min(r, 1 - mx - w - 0.02);
  }
  return [l, r];
}

/** Take an effect off the timeline: its sounds go, and the captions it replaced come back where the effect was. */
function takeOff(d: Project, clipId: string) {
  const f = findClip(d, clipId);
  const info = f && d.assets.find((a) => a.id === f.clip.assetId)?.words;
  if (!f || !info) throw err('This is not a word effect.', 404);
  const at = f.clip.start;
  const gone = new Set([clipId, ...info.soundClips]);
  for (const t of d.tracks) t.clips = t.clips.filter((c) => !gone.has(c.id));
  for (const { trackId, clip } of info.captions) {
    const t = d.tracks.find((x) => x.id === trackId);
    if (!t) continue;
    const back: Clip = { ...JSON.parse(JSON.stringify(clip)), start: Math.max(0, at + clip.start) };
    t.clips = t.clips.filter((c) => c.id !== back.id);
    // Captions made again in the meantime stay: nothing is laid on top of them.
    if (!t.clips.some((c) => c.start < clipEnd(back) - 0.05 && clipEnd(c) > back.start + 0.05)) t.clips.push(back);
    t.clips.sort((a, b) => a.start - b.start);
  }
  return { start: at };
}
export const removeWordEffect = (projectId: string, clipId: string, origin?: string) => mutate(projectId, (d) => takeOff(d, clipId), origin);

export async function addWordEffect(projectId: string, o: WordEffectOptions, update: Update, origin?: string) {
  // Planned on the project as it would be without the effect being replaced: its captions are back.
  const p: Project = JSON.parse(JSON.stringify(loadProject(projectId)));
  if (o.replace) takeOff(p, o.replace);
  if (!p.tracks.some((t) => t.kind === 'video' && t.clips.length)) throw err('There is no video on the timeline.');
  const sorted = [...o.words].sort((a, b) => a.t0 - b.t0);
  const last = sorted[sorted.length - 1];
  // The captions that say these words, and everything between them.
  const covered = (c: Clip) => c.start < last.t1 - 0.05 && clipEnd(c) > sorted[0].t0 + 0.05;
  const caps = p.tracks.filter((t) => t.kind === 'caption' && !t.hidden);
  const next = Math.min(...caps.flatMap((t) => t.clips.filter((c) => !covered(c) && c.start > last.t0).map((c) => c.start)), Infinity);
  const y = placeY(p, o);
  const unit = Math.min(p.width, p.height) / p.height;
  const row = clearOf(p, y - (90 / 1080) * unit, y + (36 / 1080) * unit);
  const lastArea = clearOf(p, y - (115 / 1080) * unit, y + (115 / 1080) * unit);
  const { start, spec } = planWords(sorted, { nextAt: o.hideCaptions ? next : undefined, color: o.color, row, last: lastArea });
  const end = start + spec.dur;

  const W = Math.min(1920, p.width) & ~1;
  const H = Math.round(((W / p.width) * Math.min(p.width, p.height) * BAND) / 2) * 2;
  const key = crypto.createHash('sha1').update(JSON.stringify([VERSION, spec, W, H])).digest('hex').slice(0, 14);
  const file = path.join(DIRS.media, `words-${key}.webm`);
  if (!fs.existsSync(file)) {
    update(0.02, 'Drawing the words');
    // The function's own text goes into the sealed page (tsx wraps inner functions in a name helper; there it is a no-op).
    const code = `const __name = (f) => f;\nconst SPEC = ${JSON.stringify(spec)};\nconst F = ${drawWordEffect.toString()};\nfunction draw(ctx, t, dur, W, H) { F(ctx, t, SPEC, W, H); }`;
    const { frames } = await drawFrames(code, { primary: '', accent: '', light: '', dark: '' }, spec.dur, W, H, { maxMs: 300_000, onFrame: (i, n) => update(0.02 + (0.8 * i) / n) });
    try {
      update(0.84, 'Making the video');
      const tmp = file.replace(/\.webm$/, `.${uid()}.tmp.webm`);
      await run(FFMPEG, ['-v', 'error', '-framerate', String(FPS), '-i', path.join(frames, '%04d.png'), '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', '20', '-row-mt', '1', '-cpu-used', '4', '-auto-alt-ref', '0', '-y', tmp]);
      fs.renameSync(tmp, file);
    } finally {
      fs.rmSync(frames, { recursive: true, force: true });
    }
  }
  update(0.95, 'Placing it on the video');
  const asset = await importAsset(projectId, file, `✦ ${spec.words.map((w) => w.text).join(' · ')}`, origin);
  const sound = new Map<string, Asset>();
  if (o.sounds)
    for (const id of ['pop', 'impact', 'sparkle']) {
      const f = sfxPath(id);
      if (!fs.existsSync(f)) continue;
      sound.set(id, loadProject(projectId).assets.find((a) => a.path === f) || (await importAsset(projectId, f, `SFX · ${id[0].toUpperCase()}${id.slice(1)}`, origin)));
    }

  const anchor = caps.flatMap((t) => t.clips).find((c) => covered(c));
  const r = mutate(
    projectId,
    (d) => {
      if (o.replace && findClip(d, o.replace)) takeOff(d, o.replace);
      // The video may have been cut while the words were drawn: the caption they came from says where they are now.
      const now = anchor && findClip(d, anchor.id);
      const shift = now ? now.clip.start - anchor.start : 0;
      // On a frame, as the clip will be: what is kept beside it counts from there, and comes back exactly.
      const at = Math.max(0, Math.round((start + shift) * d.fps) / d.fps);
      const captions: WordEffectInfo['captions'] = [];
      if (o.hideCaptions)
        for (const t of d.tracks) {
          if (t.kind !== 'caption' || t.hidden) continue;
          t.clips = t.clips.filter((c) => {
            const c0 = c.start - shift;
            const say = c0 < last.t1 - 0.05 && c0 + c.duration > sorted[0].t0 + 0.05;
            const late = !say && c.start < end + shift && clipEnd(c) > end + shift && c0 > last.t0;
            const inside = !say && !late && c0 > last.t0 && clipEnd(c) <= end + shift;
            if (!say && !late && !inside) return true;
            captions.push({ trackId: t.id, clip: JSON.parse(JSON.stringify({ ...c, start: c.start - at })) });
            if (!late) return false;
            // The next caption waits for the last word to leave.
            const by = end + shift - c.start;
            c.start += by;
            c.duration -= by;
            c.words = c.words?.map((w) => ({ ...w, t0: Math.max(0, w.t0 - by), t1: Math.max(0.04, w.t1 - by) }));
            return true;
          });
        }
      const dur = asset.duration || spec.dur;
      const videos = d.tracks.filter((t) => t.kind === 'video');
      const top = videos[0];
      const free = videos.length > 1 && !top.slot && !top.hidden && !top.muted && freeStart(top, at, dur) <= at + 0.001;
      const clip = addMediaClip(d, asset.id, { trackId: (free ? top : addTrack(d, 'video')).id, start: at, broll: true });
      clip.transform = { ...clip.transform, x: 0.5, y, scale: 1 };
      const soundClips: string[] = [];
      const play = (id: string, t: number, volume: number) => {
        const a = sound.get(id);
        if (!a) return;
        const t0 = Math.max(0, at + t);
        const track = d.tracks.find((x) => x.kind === 'audio' && !x.muted && freeStart(x, t0, a.duration) <= t0 + 0.001) || addTrack(d, 'audio');
        const c = addMediaClip(d, a.id, { start: t0, trackId: track.id });
        c.volume = volume;
        soundClips.push(c.id);
      };
      for (const w of spec.words) {
        if (w.role === 'step') play('pop', w.t, 0.35);
        if (w.role === 'final') play('impact', w.t - 0.04, 0.4), play('sparkle', w.t + 0.06, 0.25);
      }
      const mine = d.assets.find((a) => a.id === asset.id)!;
      mine.words = { list: sorted.map((w) => ({ text: cleanWord(w.text), t0: w.t0 + shift - at, t1: w.t1 + shift - at })), color: o.color, place: o.place, sounds: o.sounds, hideCaptions: o.hideCaptions, soundClips, captions };
      return { clipId: clip.id, start: clip.start, end: clipEnd(clip), words: spec.words.map((w) => ({ text: w.text, at: Math.round((at + w.t) * 100) / 100, role: w.role })), captionsReplaced: captions.length };
    },
    origin,
  );
  update(1, 'The words are on the video');
  return r;
}

type Wrap = (fn: (req: express.Request, res: express.Response) => any) => express.RequestHandler;

export function mountWordEffect(app: express.Express, h: { wrap: Wrap; pid: (req: express.Request) => string }) {
  const origin = (req: express.Request) => String(req.headers['x-client-id'] || 'api');
  app.post(
    '/api/projects/:id/pro/words-effect',
    h.wrap((req) => {
      const p = loadProject(h.pid(req));
      const o = cleanWordEffect(p, req.body || {});
      const who = origin(req);
      // What cannot work is said now, not at the end of a job.
      planWords(o.words);
      return startJob('smart', p.id, (update) => addWordEffect(p.id, o, update, who));
    }),
  );
  app.delete('/api/projects/:id/pro/words-effect/:clipId', h.wrap((req) => removeWordEffect(h.pid(req), String(req.params.clipId), origin(req))));

  mcpExtensions.push(({ tool, api, waitJob, pid, z }) => {
    tool(
      'add_word_effect',
      "Words that land: 1-6 words the speaker builds up to appear in sculpted metal exactly when they are said; the last one is the payoff and bursts out big. Use it once or twice in a video, on its strongest moment: a short list that ends in a point (easy, available, fast, and above all: right). Give the words in the order they are said, within 12 seconds, copied from the captions (get_captions); their times are found there. The captions that say the same words step aside and come back if the effect is removed. No AI model and no cost, about half a minute. Look at the result with look_at_video, and move it with update_clip (transform.y) if it covers the face.",
      {
        projectId: pid,
        words: z.array(z.object({ text: z.string(), t0: z.number().optional().describe('When it is said, seconds on the timeline. Give it for all the words or for none'), t1: z.number().optional() })).min(1).max(6).describe('The last one is the payoff'),
        after: z.number().optional().describe('Look for the words from this second on (when they are said more than once)'),
        color: z.string().optional().describe("'gold', 'silver' or #rrggbb. Default: the brand's main colour, else gold"),
        place: z.enum(PLACES).optional().describe('Default auto: where the captions are'),
        hideCaptions: z.boolean().optional().describe('Default true'),
        sounds: z.boolean().optional().describe('Default true'),
        replace: z.string().optional().describe('clipId of a word effect to change: the new one takes its place'),
      },
      async ({ projectId, ...rest }) => waitJob((await api('POST', `/api/projects/${projectId}/pro/words-effect`, rest)).id),
    );
    tool('remove_word_effect', 'Remove a word effect: its clip and sounds go, and the captions it replaced come back.', { projectId: pid, clipId: z.string().regex(/^[\w-]+$/) }, ({ projectId, clipId }) => api('DELETE', `/api/projects/${projectId}/pro/words-effect/${clipId}`));
  });
}
