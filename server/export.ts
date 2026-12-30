import { BLEND_MODES, sealGaps } from '../shared/ops';
import { destinationOfPreset, fitRate } from '../shared/destinations';
import { currentMember, memberPrefix } from './who';
import type { BlendMode } from '../shared/types';
// Export: one ffmpeg run builds the whole timeline. Video and image layers are stacked with overlay
// filters, audio is mixed, and the text layer comes from pictures rendered in headless Chrome with
// the same drawing code as the preview.
import fs from 'node:fs';
import path from 'node:path';
import puppeteer, { type Browser, type Page } from 'puppeteer-core';
import { markRects, BLUR_PX, SPIN_DEG, ZOOMING, mediaRect } from '../shared/geometry';
import { brandCardRanges } from '../shared/brand';
import { EXPORT_PRESETS } from '../shared/presets';
import { overlaySegments, textBands } from '../shared/renderText';
import type { Clip, Ease, Keyframe, Project, Transition } from '../shared/types';
import { audioFades, clipEnd, projectDuration, uid } from '../shared/types';
import { levelFilter, levelMix } from './loudness';
import { FFMPEG, graphArgs, hasNvenc, run } from './media';
import { DIRS } from './store';

export interface ExportOpts {
  quality?: 'high' | 'medium' | 'draft';
  /** Output height, e.g. 720. Default: the project height. */
  height?: number;
  fps?: number;
  /** Export only this part of the timeline, seconds. */
  start?: number;
  end?: number;
  filename?: string;
  /** A social preset id (shared/presets EXPORT_PRESETS): sets the output size, frame rate and bitrate ceiling. */
  preset?: string;
  /** Output size when it differs from the project's shape; `fit` keeps the whole picture, `fill` crops. */
  width?: number;
  reframe?: 'fit' | 'fill';
  /** 'lossless' keeps the sound uncompressed-quality (ALAC). Not for social networks, which expect AAC. */
  audio?: 'aac' | 'lossless';
  /** 'keep' leaves the mix at the level it was made. Default: moved to what the networks play at (server/loudness.ts). */
  loudness?: 'social' | 'keep';
}

/** A number for an ffmpeg filter string. Whatever arrives, only digits (and a sign, a dot) come out: never text. */
export const n = (v: number) => {
  const x = Number(v);
  return Number.isFinite(x) ? (Math.round(x * 10000) / 10000).toString() : '0';
};

const num = (v: unknown, fallback: number, min = -Infinity, max = Infinity) => {
  const x = typeof v === 'string' && v.trim() !== '' ? Number(v) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(x) ? Math.min(max, Math.max(min, x)) : fallback;
};
/** Enum-like values (a transition type, a blend mode, an ease) keep only letters, digits, - _ . and #. */
const word = (v: unknown) => String(v ?? '').replace(/[^A-Za-z0-9_.#-]/g, '');
/** Keys whose text is drawn by the browser (titles, captions, names): it never reaches ffmpeg and is left alone. */
const TEXT_KEYS = new Set(['text', 'name', 'words', 'style', 'title', 'lang']);

/**
 * The project as the exporter may use it. Project files are written by the editor, but also arrive over REST and MCP
 * and can be edited by hand, and the exporter builds ffmpeg filter strings from them: a width such as
 * "1920x1080;movie=/etc/passwd" would start a new filter chain and make ffmpeg read any file or fetch any URL
 * (reported in issue #11 of the public repository). So before anything is built:
 * - the frame size and rate are whole numbers in a sane range;
 * - inside tracks, clips and the watermark, every value under a non-text key is a finite number, a boolean, or a
 *   word made of letters, digits, - _ . and # (no ; , : = [ ] ' or spaces can survive);
 * - a clip with no length is dropped: as an input option ffmpeg reads `-t 0` as "no limit", so such a clip mixed a
 *   whole extra copy of its file into the sound (issue #8).
 */
export function safeProject(p: Project): Project {
  const clean = (v: any, key = ''): any => {
    if (TEXT_KEYS.has(key)) return v;
    if (Array.isArray(v)) return v.map((x) => clean(x, key));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x, k)]));
    if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
    if (typeof v === 'string') return word(v);
    return v;
  };
  p.width = Math.round(num(p.width, 1920, 16, 7680) / 2) * 2;
  p.height = Math.round(num(p.height, 1080, 16, 7680) / 2) * 2;
  p.fps = num(p.fps, 30, 1, 120);
  const NUMERIC = ['start', 'duration', 'in', 'speed', 'volume'] as const;
  p.tracks = (Array.isArray(p.tracks) ? p.tracks : []).map((t) => {
    const track = clean(t) as typeof t;
    track.clips = (Array.isArray(track.clips) ? track.clips : [])
      .map((c: any) => {
        for (const k of NUMERIC) c[k] = num(c[k], k === 'speed' || k === 'volume' ? 1 : 0, 0);
        c.speed = Math.min(16, Math.max(0.05, c.speed || 1));
        return c;
      })
      .filter((c: any) => c.duration > 0);
    return track;
  });
  for (const key of ['watermark', 'marks'] as const) if ((p as any)[key]) (p as any)[key] = clean((p as any)[key]);
  if (Array.isArray(p.assets)) sealGaps(p);
  return p;
}
const ff = (p: string) => p.replace(/\\/g, '/');

function findBrowser() {
  const c = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
  const hit = c.find((x) => x && fs.existsSync(x));
  if (!hit) throw new Error('Chrome or Edge is needed to render text. Set CHROME_PATH.');
  return hit;
}

/** Render the text layer to PNGs plus an ffmpeg concat list. Returns null when there is no text. */
async function renderTextLayer(p: Project, dir: string, baseUrl: string, totalFrames: number, update: (f: number) => void): Promise<string | null> {
  const segs = overlaySegments(p, totalFrames);
  if (!segs.some((s) => !s.empty)) return null;
  // A profile folder the studio owns: without one, puppeteer makes a temporary profile and deletes it on close, and
  // on some Windows machines one of its folders cannot be deleted (EPERM), so close() never returned and the export
  // stayed at "Rendering text" with every later export queued behind it (issue #1 of the public repository).
  const browser = await puppeteer.launch({ executablePath: findBrowser(), headless: true, userDataDir: path.join(DIRS.cache, 'text-renderer-profile'), args: ['--no-sandbox', '--disable-gpu', '--force-color-profile=srgb'] });
  try {
    const page = await browser.newPage();
    await page.goto(`${baseUrl}/render.html`, { waitUntil: 'load' });
    await page.waitForFunction('window.__ready === true', { timeout: 30000 });
    await page.evaluate((proj) => (window as any).__setProject(proj), p as any);
    const empty = path.join(dir, 'empty.png');
    fs.writeFileSync(empty, Buffer.from(((await page.evaluate(() => (window as any).__renderEmpty())) as string).split(',')[1], 'base64'));
    const lines: string[] = ['ffconcat version 1.0'];
    let last = empty;
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      let file = empty;
      if (!s.empty) {
        file = path.join(dir, `t${i}.png`);
        const url = (await page.evaluate((t) => (window as any).__renderAt(t), s.t)) as string;
        fs.writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
      }
      lines.push(`file '${ff(file)}'`, `duration ${(s.frames / p.fps).toFixed(6)}`);
      last = file;
      if (i % 20 === 0) update(i / segs.length);
    }
    lines.push(`file '${ff(last)}'`);
    const list = path.join(dir, 'text.ffconcat');
    fs.writeFileSync(list, lines.join('\n'));
    return list;
  } finally {
    // Closing the browser never holds up the export: after 15 seconds its process is killed instead.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const closed = await Promise.race([browser.close().then(() => true, () => true), new Promise<boolean>((r) => (timer = setTimeout(() => r(false), 15000)))]);
    clearTimeout(timer);
    if (!closed) {
      console.warn('[export] the text renderer did not close within 15 s, killing it');
      try {
        browser.process()?.kill();
      } catch {
        // already gone
      }
    }
  }
}

/** ffmpeg expression for a transition's progress 0..1 at main-timeline time `t`. */
const progressExpr = (clip: Clip, tr: Transition, isIn: boolean) => (isIn ? `min(1,max(0,(t-${n(clip.start)})/${n(tr.duration)}))` : `min(1,max(0,(${n(clipEnd(clip))}-t)/${n(tr.duration)}))`);
const easeExpr = (p: string) => `(1-pow(1-${p},3))`;

/** The curves of shared/geometry.ts easeFn, as ffmpeg expressions of a progress `u` that runs 0..1. */
const curveExpr = (ease: Ease, u: string) => (ease === 'ease-in' ? `pow(${u},3)` : ease === 'ease-out' ? `(1-pow(1-${u},3))` : ease === 'ease-in-out' ? `if(lt(${u},0.5),4*pow(${u},3),1-pow(2-2*${u},3)/2)` : u);
/**
 * One keyframed value as an ffmpeg expression of `v`, the seconds since the clip started: the first value
 * before the first keyframe, the last after the last, and the eased glide in between (transformAt, in ffmpeg).
 */
function keyExpr(kfs: Keyframe[], get: (k: Keyframe) => number, v: string): string {
  const vals = kfs.map(get);
  if (vals.every((x) => Math.abs(x - vals[0]) < 1e-6)) return n(vals[0]);
  let e = n(vals[vals.length - 1]);
  for (let i = kfs.length - 1; i >= 1; i--) {
    const a = kfs[i - 1];
    const b = kfs[i];
    const A = vals[i - 1];
    const B = vals[i];
    const u = `((${v}-${n(a.t)})/${n(Math.max(1e-4, b.t - a.t))})`;
    const seg = Math.abs(B - A) < 1e-6 || b.ease === 'hold' ? n(A) : `(${n(A)}+(${n(B - A)})*${curveExpr(b.ease, u)})`;
    e = `if(lt(${v},${n(b.t)}),${seg},${e})`;
  }
  return `if(lt(${v},${n(kfs[0].t)}),${n(vals[0])},${e})`;
}
const varies = (kfs: Keyframe[] | null, get: (k: Keyframe) => number) => !!kfs && kfs.some((k) => Math.abs(get(k) - get(kfs[0])) > 1e-6);

/** How long an encode may show no progress at all before it counts as frozen. */
const STALL_MS = Number(process.env.STUDIO_STALL_MS) || 90_000;

/**
 * Pictures of the finished video at the given times (seconds), as JPEG: what an export shows there, with captions,
 * titles, zooms and logo, because the export's own graph draws them. Each picture reads only its own moment, so it
 * takes about a second however long the video is.
 */
export async function renderStills(src: Project, times: number[], height: number, baseUrl: string): Promise<{ time: number; jpeg: Buffer }[]> {
  let browser: Browser | null = null;
  // A studio that was stopped in the middle left its own behind.
  for (const d of fs.existsSync(DIRS.tmp) ? fs.readdirSync(DIRS.tmp) : []) if (/^stills_\w+$/.test(d)) fs.rm(path.join(DIRS.tmp, d), { recursive: true, force: true }, () => {});
  const profile = path.join(DIRS.tmp, uid('stills_'));
  // One page draws the text of all the pictures, one at a time.
  let page: Promise<Page> | null = null;
  let turn: Promise<unknown> = Promise.resolve();
  const text = (p: Project, t: number) => {
    page ||= (async () => {
      browser = await puppeteer.launch({ executablePath: findBrowser(), headless: true, userDataDir: profile, args: ['--no-sandbox', '--disable-gpu', '--force-color-profile=srgb'] });
      const pg = await browser.newPage();
      await pg.goto(`${baseUrl}/render.html`, { waitUntil: 'load' });
      await pg.waitForFunction('window.__ready === true', { timeout: 30000 });
      return pg;
    })();
    const ready = page;
    const mine = turn.then(async () => {
      const url = (await (await ready).evaluate((proj, at) => ((window as any).__setProject(proj), (window as any).__renderAt(at)), p as any, t)) as string;
      return Buffer.from(url.split(',')[1], 'base64');
    });
    turn = mine.catch(() => {});
    return mine;
  };
  try {
    const out: { time: number; jpeg: Buffer }[] = new Array(times.length);
    let next = 0;
    const worker = async () => {
      while (next < times.length) {
        const i = next++;
        const still: Still = { at: times[i], text };
        await exportProject(src, { height }, baseUrl, () => {}, still);
        out[i] = { time: still.at, jpeg: still.jpeg! };
      }
    };
    await Promise.all(Array.from({ length: Math.min(3, times.length) }, worker));
    return out;
  } finally {
    const b = browser as Browser | null;
    if (b) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([b.close().catch(() => {}), new Promise((r) => (timer = setTimeout(r, 5000)))]);
      clearTimeout(timer);
      b.process()?.kill();
    }
    // Windows can hold a file of the closed browser for a moment: the leftovers are temporary files.
    fs.rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }, () => {});
  }
}
/** One picture instead of a video: the moment asked for (set to the frame it landed on), and the picture. */
interface Still {
  at: number;
  text: (p: Project, t: number) => Promise<Buffer>;
  jpeg?: Buffer;
}
export async function exportProject(src: Project, opts: ExportOpts, baseUrl: string, update: (p: number, m?: string) => void, still?: Still) {
  const p: Project = safeProject(JSON.parse(JSON.stringify(src)));
  const preset = opts.preset ? EXPORT_PRESETS.find((x) => x.id === opts.preset) : undefined;
  if (opts.preset && !preset) throw Object.assign(new Error(`Unknown preset "${opts.preset}". Presets: ${EXPORT_PRESETS.map((x) => x.id).join(', ')}`), { status: 400 });
  if (preset) opts = { ...opts, width: preset.width, height: preset.height, fps: opts.fps || preset.fps };
  // The output size and rate arrive from the request: numbers in range, or not used.
  opts = { ...opts, width: opts.width ? Math.round(num(opts.width, 0, 16, 7680)) || undefined : undefined, height: opts.height ? Math.round(num(opts.height, 0, 16, 7680)) || undefined : undefined, fps: opts.fps ? num(opts.fps, 0, 1, 120) || undefined : undefined };
  if (opts.fps) p.fps = opts.fps;
  const { width: W, height: H, fps } = p;
  const total = projectDuration(p);
  if (total <= 0) throw new Error('The timeline is empty, there is nothing to export');
  const totalFrames = Math.ceil(total * fps - 1e-6);
  // A still: the same graph, but its streams begin at the wanted frame S instead of at 0, and each clip is read from
  // half a second before it. Times stay timeline times, so zooms and transitions are where they are in the export.
  const S = still ? Math.min(totalFrames - 1, Math.max(0, Math.floor(still.at * fps + 1e-6))) : 0;
  if (still) {
    still.at = S / fps;
    const near = (c: Clip) => c.start < S / fps + 0.5 && clipEnd(c) > S / fps - 0.5;
    p.tracks = p.tracks.filter((t) => t.kind !== 'audio').map((t) => ({ ...t, muted: true, clips: t.clips.filter(near) }));
  }
  const shift = still ? `setpts=PTS+${S}/${fps}/TB,` : '';
  const D = totalFrames / fps;
  const work = path.join(DIRS.tmp, uid('x_'));
  fs.mkdirSync(work, { recursive: true });

  // Text layers are drawn by the browser, one picture stream per band: the text tracks that sit between the same two
  // video layers. Usually all text is above all video (one band, laid over last); a title placed below a video
  // layer, such as text behind a person whose background was removed, gets its own band under that layer.
  const bands = textBands(p);
  update(0, 'Rendering text');
  const bandLists = new Map<number, string>();
  for (const [bi, band] of bands.entries()) {
    const dir = path.join(work, `text${bi}`);
    fs.mkdirSync(dir, { recursive: true });
    const only: Project = { ...p, tracks: p.tracks.filter((t) => (t.kind !== 'text' && t.kind !== 'caption') || band.ids.has(t.id)) };
    if (still) {
      if (!overlaySegments(only, totalFrames).some((s) => !s.empty && S >= s.frame && S < s.frame + s.frames)) continue;
      const png = path.join(dir, 'still.png');
      fs.writeFileSync(png, await still.text(only, (S + 0.5) / fps));
      bandLists.set(band.below, png);
      continue;
    }
    const list = await renderTextLayer(only, dir, baseUrl, totalFrames, (f) => update(((bi + f) / bands.length) * 0.15, 'Rendering text'));
    if (list) bandLists.set(band.below, list);
  }
  const textList = bandLists.get(-1) || null;
  const overlayText = (list: string, tag: string) => {
    const idx = still ? addInput('-loop', '1', '-framerate', String(fps), '-t', n(3 / fps), '-i', list) : addInput('-f', 'concat', '-safe', '0', '-i', list);
    filters.push(`[${idx}:v]${shift}fps=${fps},format=rgba[txt${tag}]`, `${last}[txt${tag}]overlay=eof_action=pass:format=auto[otxt${tag}]`);
    last = `[otxt${tag}]`;
  };

  const inputs: string[] = [];
  const filters: string[] = [];
  let ni = 0;
  const addInput = (...args: string[]) => (inputs.push(...args), ni++);
  addInput('-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:r=${fps}:d=${n(still ? 3 / fps : D)}`);
  const silent = addInput('-f', 'lavfi', '-t', n(D), '-i', 'anullsrc=r=48000:cl=stereo');
  let last = '[base]';
  filters.push(`[0:v]${shift}format=yuv420p[base]`);
  const audio: string[] = [`[${silent}:a]`];
  let label = 0;
  const k = Math.min(W, H) / 1080;

  const audioChain = (idx: number, clip: Clip) => {
    const f: string[] = ['asetpts=PTS-STARTPTS'];
    let s = clip.speed;
    while (s < 0.5) (f.push('atempo=0.5'), (s /= 0.5));
    while (s > 2) (f.push('atempo=2'), (s /= 2));
    if (Math.abs(s - 1) > 1e-3) f.push(`atempo=${n(s)}`);
    f.push('aresample=48000', 'aformat=sample_fmts=fltp:channel_layouts=stereo', `atrim=duration=${n(clip.duration)}`);
    if (clip.volume !== 1) f.push(`volume=${n(clip.volume)}`);
    const [fin, fout] = audioFades(clip);
    if (fin > 0) f.push(`afade=t=in:st=0:d=${n(fin)}`);
    if (fout > 0) f.push(`afade=t=out:st=${n(Math.max(0, clip.duration - fout))}:d=${n(fout)}`);
    f.push(`adelay=${Math.round(clip.start * 1000)}:all=1`);
    const out = `[a${label++}]`;
    filters.push(`[${idx}:a]${f.join(',')}${out}`);
    audio.push(out);
  };

  // Bottom layer first.
  for (let ti = p.tracks.length - 1; ti >= 0; ti--) {
    const track = p.tracks[ti];
    if (track.kind === 'audio') {
      if (track.muted) continue;
      for (const clip of track.clips) {
        const asset = p.assets.find((a) => a.id === clip.assetId);
        if (!asset || clip.muted || clip.volume <= 0) continue;
        audioChain(addInput('-ss', n(clip.in), '-t', n(clip.duration * clip.speed), '-i', asset.path), clip);
      }
      continue;
    }
    if (track.kind !== 'video') continue;
    const band = bandLists.get(ti);
    if (band) overlayText(band, `b${ti}`);
    for (const clip of track.clips) {
      const asset = p.assets.find((a) => a.id === clip.assetId);
      if (!asset) continue;
      const audible = asset.hasAudio && !clip.muted && !track.muted && clip.volume > 0;
      if (track.hidden && !audible) continue;
      // Frames of the clip a still does not need to read (images and gifs are read whole: they are light).
      // A whole number of the source's own frames, so the picture is the very frame the export shows, not its neighbour.
      const perSec = (asset.fps || fps) * clip.speed;
      const skip = still && clip.type !== 'image' ? Math.max(0, Math.floor((S / fps - clip.start - 0.5) * perSec)) / perSec : 0;
      const seek = ['-ss', n(clip.in + skip * clip.speed), '-t', n(still ? Math.min(clip.duration - skip, 1) * clip.speed : clip.duration * clip.speed)];
      let idx: number;
      if (clip.type === 'image') {
        idx = /\.gif$/i.test(asset.path) ? addInput('-ignore_loop', '0', '-t', n(clip.duration), '-i', asset.path) : addInput('-loop', '1', '-framerate', String(fps), '-t', n(clip.duration), '-i', asset.path);
      } else if (asset.alpha) {
        // ffmpeg's built-in VP9 decoder drops the alpha channel; libvpx keeps it.
        idx = addInput('-c:v', 'libvpx-vp9', ...seek, '-i', asset.path);
      } else idx = addInput(...seek, '-i', asset.path);
      if (audible) audioChain(idx, clip);
      if (track.hidden) continue;

      // Keyframes: the picture is prepared at its largest size, then shrunk frame by frame, so a zoom stays sharp.
      const kfs = clip.keyframes?.length ? clip.keyframes : null;
      const first = kfs ? kfs[0] : clip.transform;
      const sMax = kfs ? Math.max(...kfs.map((q) => q.scale)) : clip.transform.scale;
      const moveS = varies(kfs, (q) => q.scale);
      const moveR = varies(kfs, (q) => q.rotation);
      const moveO = varies(kfs, (q) => q.opacity);
      const local = 't'; // filters before the final setpts see the clip's own time
      const main = `(t-${n(clip.start)})`; // the overlay sees timeline time
      const r = mediaRect(p, asset, clip, { ...first, scale: sMax });
      const w0 = Math.max(2, Math.round(r.w / 2) * 2);
      const h0 = Math.max(2, Math.round(r.h / 2) * 2);
      // The clip's place on the frame grid: it shows frames f0 .. f1 - 1. Its picture starts exactly on f0 and its
      // window opens and closes half way between two frames, so two clips that touch always meet: no frame is left
      // to the black base, wherever the cut falls. (A start written as a rounded decimal could land a hair after its
      // frame, and that one frame flashed black.) The hair less than a half keeps "end of this" and "start of the
      // next", the same moment computed twice, on the same frame.
      const grid = (t: number) => Math.round(t * fps - 1e-4);
      const f0 = grid(clip.start);
      const f1 = clipEnd(clip) > D - 1 / fps ? Math.ceil(D * fps) + 1 : Math.max(f0 + 1, grid(clipEnd(clip))); // the last clip also covers a last, partial frame
      // The picture can come out a few frames short of its slot (a slower source, a speed change): its last frame is
      // held for a tenth of a second more. Holding it to the end of the video would do too, but costs 3x the time.
      const hold = `tpad=stop=${Math.ceil(fps * 0.1)}:stop_mode=clone`;
      const place = `setpts=PTS+${f0}/${fps}/TB`;
      const own = `setpts=(PTS-STARTPTS)/${n(clip.speed)}${skip ? `+${n(skip)}/TB` : ''}`;
      const f: string[] = [own, `fps=${fps}`, hold, `scale=${w0}:${h0}:flags=bicubic`, 'setsar=1'];
      const { fx, tin, tout } = clip;
      const tf = first;
      if (fx.brightness !== 1) f.push(`colorchannelmixer=rr=${n(fx.brightness)}:gg=${n(fx.brightness)}:bb=${n(fx.brightness)}`);
      if (fx.contrast !== 1 || fx.saturation !== 1) f.push(`eq=contrast=${n(fx.contrast)}:saturation=${n(fx.saturation)}`);
      if (fx.blur > 0) f.push(`gblur=sigma=${n(fx.blur * k)}`);
      const hasIn = tin.type !== 'none' && tin.duration > 0;
      const hasOut = tout.type !== 'none' && tout.duration > 0;
      const tIn = hasIn ? tin.type : 'none';
      const tOut = hasOut ? tout.type : 'none';
      const dur = n(clip.duration);
      // Progress 0..1 in the clip's own time. `v` is the time variable of the filter (t, or T in blend / geq).
      const pIn = (v: string) => `min(1,max(0,${v}/${n(tin.duration)}))`;
      const pOut = (v: string) => `min(1,max(0,(${dur}-${v})/${n(tout.duration)}))`;
      // True only while a transition runs, so the slow per-pixel filters skip the rest of the clip.
      const during = (inOn: boolean, outOn: boolean) => [inOn && `lt(t,${n(tin.duration)})`, outOn && `gt(t,${n(clip.duration - tout.duration)})`].filter(Boolean).join('+');

      // Blur transition: mix the sharp picture with a blurred copy.
      if (tIn === 'blur' || tOut === 'blur') {
        const id = label++;
        const on = during(tIn === 'blur', tOut === 'blur');
        const mix = [tIn === 'blur' && pIn('T'), tOut === 'blur' && pOut('T')].filter(Boolean).join('*');
        f.push(`format=yuv420p,split[bs${id}][bt${id}];[bt${id}]gblur=sigma=${n(BLUR_PX * k)}:enable='${on}'[bb${id}];[bs${id}][bb${id}]blend=all_expr='A*(${mix})+B*(1-(${mix}))':enable='${on}'`);
      }
      // Flash (from / to white) and dip (from / to black).
      for (const [type, color] of [
        ['flash', 'white'],
        ['dip', 'black'],
      ]) {
        if (tIn === type || tOut === type) f.push('format=rgb24');
        if (tIn === type) f.push(`fade=t=in:st=0:d=${n(tin.duration)}:color=${color}`);
        if (tOut === type) f.push(`fade=t=out:st=${n(Math.max(0, clip.duration - tout.duration))}:d=${n(tout.duration)}:color=${color}`);
      }
      const fadeIn = tIn === 'fade' || ZOOMING.includes(tIn);
      const fadeOut = tOut === 'fade' || ZOOMING.includes(tOut);
      const wipeIn = tIn.startsWith('wipe');
      const wipeOut = tOut.startsWith('wipe');
      const spin = tIn === 'spin' || tOut === 'spin';
      const rot = ((tf.rotation % 360) * Math.PI) / 180;
      const alpha = clip.type === 'image' || !!asset.alpha || tf.opacity < 1 || moveO || moveR || fadeIn || fadeOut || wipeIn || wipeOut || spin || rot !== 0;
      f.push(alpha ? 'format=rgba' : 'format=yuv420p');
      if (moveO) {
        // animated opacity: the alpha plane is multiplied by the keyframed value, frame by frame
        const id = label++;
        f.push(`format=yuva444p,split[oa${id}][ob${id}];[oa${id}][ob${id}]blend=c3_expr='A*(${keyExpr(kfs!, (q) => q.opacity, 'T')})',format=rgba`);
      } else if (tf.opacity < 1) f.push(`colorchannelmixer=aa=${n(tf.opacity)}`);
      if (fadeIn) f.push(`fade=t=in:st=0:d=${n(tin.type === 'fade' ? tin.duration : tin.duration / 2)}:alpha=1`);
      if (fadeOut) {
        const d = tout.type === 'fade' ? tout.duration : tout.duration / 2;
        f.push(`fade=t=out:st=${n(Math.max(0, clip.duration - d))}:d=${n(d)}:alpha=1`);
      }
      // Wipes: the alpha channel is cut along a moving edge.
      if (wipeIn || wipeOut) {
        const edge = (type: string, p: string) => ({ 'wipe-right': `lte(X,W*${p})`, 'wipe-left': `gte(X,W*(1-${p}))`, 'wipe-down': `lte(Y,H*${p})`, 'wipe-up': `gte(Y,H*(1-${p}))` })[type]!;
        const cond = [wipeIn && edge(tIn, pIn('T')), wipeOut && edge(tOut, pOut('T'))].filter(Boolean).join('*');
        f.push(`format=gbrap,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*${cond}':enable='${during(wipeIn, wipeOut)}',format=rgba`);
      }
      let cw = w0;
      let ch = h0;
      if (spin || moveR) {
        // The clip turns inside a square big enough for any angle.
        const spinRad = (SPIN_DEG * Math.PI) / 180;
        let angle = moveR ? `(${keyExpr(kfs!, (q) => (q.rotation * Math.PI) / 180, local)})` : n(rot);
        if (tIn === 'spin') angle += `-${n(spinRad)}*(1-${easeExpr(pIn('t'))})`;
        if (tOut === 'spin') angle += `+${n(spinRad)}*(1-${easeExpr(pOut('t'))})`;
        cw = ch = Math.ceil(Math.hypot(w0, h0) / 2) * 2;
        f.push(`rotate='${angle}':ow=${cw}:oh=${ch}:c=black@0`);
      } else if (rot !== 0) {
        f.push(`rotate=${n(rot)}:ow=rotw(${n(rot)}):oh=roth(${n(rot)}):c=black@0`);
        cw = Math.abs(w0 * Math.cos(rot)) + Math.abs(h0 * Math.sin(rot));
        ch = Math.abs(w0 * Math.sin(rot)) + Math.abs(h0 * Math.cos(rot));
      }
      // Zooming transitions change the clip's size frame by frame while it fades.
      const zf = (type: string, e: string) => (type === 'zoom-out' ? `(1.5-0.5*${e})` : `(0.6+0.4*${e})`);
      const zoomIn = ZOOMING.includes(tIn);
      const zoomOut = ZOOMING.includes(tOut);
      let zLocal = '1';
      let zMain = '1';
      if (zoomIn) {
        zLocal += `*${zf(tIn, easeExpr(pIn('t')))}`;
        zMain += `*${zf(tIn, easeExpr(progressExpr(clip, tin, true)))}`;
      }
      if (zoomOut) {
        zLocal += `*${zf(tOut, easeExpr(pOut('t')))}`;
        zMain += `*${zf(tOut, easeExpr(progressExpr(clip, tout, false)))}`;
      }
      if (moveS) {
        zLocal += `*(${keyExpr(kfs!, (q) => q.scale / sMax, local)})`;
        zMain += `*(${keyExpr(kfs!, (q) => q.scale / sMax, main)})`;
      }
      if (zoomIn || zoomOut || moveS) f.push(`scale=w='max(2,${n(cw)}*${zLocal})':h='max(2,${n(ch)}*${zLocal})':eval=frame`);
      f.push(place);
      const v = `[v${label++}]`;
      // Blurred background (Clip.backdrop): the same input, scaled to cover the frame, blurred and a little darker,
      // laid under the clip for its whole time. Only when the picture leaves frame showing.
      const covers = r.w >= W - 2 && r.h >= H - 2 && Math.abs(r.cx - W / 2) < 2 && Math.abs(r.cy - H / 2) < 2 && rot === 0 && !kfs;
      let backdrop = '';
      if (clip.backdrop === 'blur' && (clip.type === 'video' || clip.type === 'image') && !covers) {
        const id = label++;
        filters.push(`[${idx}:v]split[bm${id}][bs${id}]`);
        filters.push(
          `[bs${id}]${own},fps=${fps},${hold},scale=${W}:${H}:force_original_aspect_ratio=increase:flags=bilinear,crop=${W}:${H},setsar=1,gblur=sigma=${n(Math.max(W, H) / 24)},eq=brightness=-0.12:saturation=1.1,format=yuv420p,${place}[bd${id}]`,
        );
        filters.push(`[bm${id}]${f.join(',')}${v}`);
        backdrop = `[bd${id}]`;
      } else filters.push(`[${idx}:v]${f.join(',')}${v}`);

      const cx = kfs ? `(${keyExpr(kfs, (q) => q.x * W, main)})` : n(r.cx);
      const cy = kfs ? `(${keyExpr(kfs, (q) => q.y * H, main)})` : n(r.cy);
      let x = `${cx}-${n(cw)}*(${zMain})/2`;
      let y = `${cy}-${n(ch)}*(${zMain})/2`;
      const slide = (tr: Transition, isIn: boolean) => {
        const off = `(1-${easeExpr(progressExpr(clip, tr, isIn))})`;
        const dir = isIn ? 1 : -1;
        if (tr.type === 'slide-left') x += `+${dir * W}*${off}`;
        if (tr.type === 'slide-right') x += `+${-dir * W}*${off}`;
        if (tr.type === 'slide-up') y += `+${dir * H}*${off}`;
        if (tr.type === 'slide-down') y += `+${-dir * H}*${off}`;
      };
      if (hasIn) slide(tin, true);
      if (hasOut) slide(tout, false);
      const out = `[o${label++}]`;
      const on = `between(t,${n((f0 - 0.5) / fps)},${n((f1 - 0.5) / fps)})`;
      if (backdrop) {
        const under = `[bo${label++}]`;
        filters.push(`${last}${backdrop}overlay=0:0:eof_action=pass:format=auto:enable='${on}'${under}`);
        last = under;
      }
      const blend = BLEND_MODES.includes(clip.blend as BlendMode) && clip.blend !== 'normal' ? clip.blend : null;
      if (blend) {
        // A blend mode mixes the clip with everything under it. ffmpeg's blend needs two whole frames of the same
        // size, so the clip is first laid on a frame of the colour that leaves the picture unchanged in that mode
        // (black for screen / lighten, white for multiply, mid grey for overlay), then blended in RGB.
        const pad = blend === 'multiply' ? 'white' : blend === 'overlay' ? '0x808080' : 'black';
        const id = label++;
        const bg = addInput('-f', 'lavfi', '-i', `color=c=${pad}:s=${W}x${H}:r=${fps}:d=${n(still ? 3 / fps : D)}`);
        filters.push(`[${bg}:v]${shift}format=rgba[bk${id}]`);
        filters.push(`[bk${id}]${v}overlay=x='${x}':y='${y}':eval=frame:eof_action=pass:format=auto,format=gbrp[bl${id}]`);
        filters.push(`${last}format=gbrp[bb${id}]`);
        filters.push(`[bb${id}][bl${id}]blend=all_mode=${blend}:shortest=1:enable='${on}',format=yuv420p${out}`);
      } else {
        filters.push(`${last}${v}overlay=x='${x}':y='${y}':eval=frame:eof_action=pass:format=auto:enable='${on}'${out}`);
      }
      last = out;
    }
  }

  if (textList) overlayText(textList, 'top');
  // Output size. Same shape as the project: a plain resize. Another shape (a preset, or width and height): reframe.
  let outW = 0;
  let outH = opts.height && opts.height !== H ? Math.round(opts.height / 2) * 2 : 0;
  if (opts.width && opts.height) {
    outW = Math.round(opts.width / 2) * 2;
    outH = Math.round(opts.height / 2) * 2;
    if (outW === W && outH === H) outW = outH = 0;
  }
  const sameShape = !outW || Math.abs(outW / outH - W / H) < 0.01;
  // The final frame size, so the watermark keeps its corner and size in every preset.
  const finalW = outW || (outH ? Math.round((W * outH) / H / 2) * 2 : W);
  const finalH = outH || H;
  // The logo watermark and the extra marks (text, social handle), stacked where they share a corner.
  const marks = markRects(finalW, finalH, p);
  const sized = marks.length ? '[vsized]' : '[vout]';
  if (outW && !sameShape) {
    if ((opts.reframe || 'fit') === 'fill') filters.push(`${last}scale=${outW}:${outH}:force_original_aspect_ratio=increase:flags=lanczos,crop=${outW}:${outH},setsar=1,format=yuv420p${sized}`);
    else
      filters.push(
        `${last}split[rf1][rf2]`,
        `[rf1]scale=${outW}:${outH}:force_original_aspect_ratio=increase,crop=${outW}:${outH},gblur=sigma=${Math.round(Math.max(outW, outH) / 40)},eq=brightness=-0.12:saturation=1.1[rfb]`,
        `[rf2]scale=${outW}:${outH}:force_original_aspect_ratio=decrease:flags=lanczos,setsar=1[rff]`,
        `[rfb][rff]overlay=(W-w)/2:(H-h)/2,format=yuv420p${sized}`,
      );
  } else filters.push(`${last}${outW ? `scale=${outW}:${outH}:flags=lanczos,` : outH ? `scale=-2:${outH}:flags=lanczos,` : ''}format=yuv420p${sized}`);
  if (marks.length) {
    // not over the brand's intro and outro cards, which show the logo big
    const cards = brandCardRanges(p);
    const enable = cards.length ? `:enable='not(${cards.map(([s, e]) => `between(t,${n(s)},${n(e - 1 / fps)})`).join('+')})'` : '';
    marks.forEach((r, i) => {
      const idx = addInput('-loop', '1', '-framerate', String(fps), '-t', n(still ? 3 / fps : D), '-i', r.asset.path);
      const from = i === 0 ? '[vsized]' : `[vm${i}]`;
      const to = i === marks.length - 1 ? '[vout]' : `[vm${i + 1}]`;
      filters.push(`[${idx}:v]${shift}scale=${r.w}:${r.h}:flags=lanczos,format=rgba,colorchannelmixer=aa=${n(r.wm.opacity)}[wm${i}]`, `${from}[wm${i}]overlay=${r.x}:${r.y}:format=auto:eof_action=repeat${enable},format=yuv420p${to}`);
    });
  }
  if (still) {
    const list = path.join(work, 'graph.txt');
    fs.writeFileSync(list, filters.join(';\n'));
    try {
      const r = await run(FFMPEG, ['-hide_banner', '-v', 'error', ...inputs, ...(await graphArgs(list)), '-map', '[vout]', '-frames:v', '1', '-c:v', 'mjpeg', '-pix_fmt', 'yuvj420p', '-q:v', '4', '-f', 'image2pipe', '-'], { binary: true });
      still.jpeg = r.stdout;
    } finally {
      fs.rmSync(work, { recursive: true, force: true });
    }
    return null as never;
  }
  filters.push(`${audio.join('')}amix=inputs=${audio.length}:normalize=0:duration=first:dropout_transition=0[aout]`);

  const graph = path.join(work, 'graph.txt');
  fs.writeFileSync(graph, filters.join(';\n'));
  const safe = (opts.filename || p.name || 'export').replace(/[^\w\u0590-\u05FF.-]+/g, '_').replace(/\.mp4$/i, '') || 'export';
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 13);
  // The platform goes into the name, and a file never replaces another (several exports can finish in one minute).
  const base0 = `${memberPrefix(currentMember())}${safe}${preset ? `-${preset.id}` : ''}-${stamp}`;
  let outFile = path.join(DIRS.exports, `${base0}.mp4`);
  for (let i = 2; fs.existsSync(outFile); i++) outFile = path.join(DIRS.exports, `${base0}-${i}.mp4`);
  const q = opts.quality || 'high';
  const nv = await hasNvenc();
  const codec = nv
    ? ['-c:v', 'h264_nvenc', '-preset', q === 'draft' ? 'p3' : 'p6', '-rc', 'vbr', '-cq', { high: '18', medium: '23', draft: '29' }[q], '-b:v', '0']
    : ['-c:v', 'libx264', '-preset', q === 'draft' ? 'veryfast' : 'medium', '-crf', { high: '17', medium: '21', draft: '27' }[q]];
  // Sound: AAC that follows the quality. The networks other than YouTube recompress it and ask for less, so 192k there.
  const network = preset && !preset.id.startsWith('youtube');
  const kbps = q === 'draft' ? 128 : q === 'medium' || network ? 192 : 320;
  const sound = opts.audio === 'lossless' && !network ? ['-c:a', 'alac'] : ['-c:a', 'aac', '-b:a', `${kbps}k`];
  const a = Math.max(0, opts.start ?? 0);
  const b = Math.min(D, opts.end ?? D);
  const span = Math.max(1 / fps, b - a);
  // A long video for a network with a file limit gets a lower ceiling, so it goes up without a problem.
  const rate = preset ? Math.min(preset.maxrate, preset.maxMB ? fitRate(preset.maxMB, span, kbps) : preset.maxrate) : 0;
  if (rate) codec.push('-maxrate', `${n(rate)}M`, '-bufsize', `${n(rate * 2)}M`);
  // The picture and the raw mix are written apart: the loudness is known only when the whole mix exists, and this way
  // the sound is still encoded once. Float samples, so a mix that goes over full scale is not clipped before the limiter.
  const picture = path.join(work, 'picture.mp4');
  const mix = path.join(work, 'mix.wav');
  const part = [...(a > 0 ? ['-ss', n(a)] : []), '-t', n(span)];
  const args = ['-hide_banner', '-v', 'error', '-progress', 'pipe:1', ...inputs, ...(await graphArgs(graph)), '-map', '[vout]', ...part, '-r', String(fps), ...codec, '-pix_fmt', 'yuv420p', '-y', picture, '-map', '[aout]', ...part, '-c:a', 'pcm_f32le', '-rf64', 'auto', '-y', mix];
  let loudness: number | null = null;
  const base = textList ? 0.15 : 0;
  update(base, 'Encoding');
  try {
    // ffmpeg can lock itself with many layers on a busy computer (measured: about one export in six, six at once, 24
    // blended cuts; fewer threads made it worse). An encode that stands still is stopped and run again, instead of leaving the export at the same percent
    // for ever. The clock alone is not enough: the sound can reach the end while the picture is stuck, so the frames
    // count too, and the file.
    for (let go = 1; ; go++) {
      const halt = new AbortController();
      let at = -1;
      let sign = '';
      let seen = '';
      let moved = Date.now();
      const watch = setInterval(() => {
        const now = `${sign} ${fs.existsSync(picture) ? fs.statSync(picture).size : 0}`;
        if (now !== seen) moved = Date.now();
        seen = now;
        // A part from later in the video first reads its way there, with nothing to show.
        if ((a === 0 || at > 0) && Date.now() - moved > STALL_MS) halt.abort();
      }, 2000);
      try {
        await run(FFMPEG, args, {
          signal: halt.signal,
          onStdout: (s) => {
            const m = [...s.matchAll(/out_time_ms=(\d+)/g)].pop();
            if (!m) return;
            const t = Number(m[1]) / 1e6;
            at = t;
            sign = `${t} ${[...s.matchAll(/frame=\s*(\d+)/g)].pop()?.[1]}`;
            update(base + (0.97 - base) * Math.min(1, t / span), 'Encoding');
          },
        });
        break;
      } catch (e) {
        if (!halt.signal.aborted) throw e;
        console.warn(`[export] no progress for ${Math.round(STALL_MS / 1000)} s at ${at.toFixed(1)} s, attempt ${go}`);
        if (go >= 3) throw Object.assign(new Error('The export stopped moving three times. Close other heavy programs and try again.'), { status: 500 });
        await new Promise((r) => setTimeout(r, 1000)); // the stopped encoder lets go of the file
      } finally {
        clearInterval(watch);
      }
    }
    update(0.97, 'Encoding');
    const level = opts.loudness === 'keep' ? null : await levelMix(mix);
    loudness = level?.after ?? null;
    try {
      await run(FFMPEG, ['-hide_banner', '-v', 'error', '-i', picture, '-i', mix, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-af', level?.filter ?? levelFilter(0), ...sound, '-movflags', '+faststart', '-y', outFile]);
    } catch (e) {
      fs.rmSync(outFile, { force: true }); // half a file must not look like a finished export
      throw e;
    }
  } finally {
    if (!process.env.STUDIO_KEEP_TMP) fs.rmSync(work, { recursive: true, force: true });
  }
  // Checked, not assumed: if it is still over the limit, the picture is compressed once more.
  if (preset?.maxMB && fs.statSync(outFile).size > preset.maxMB * 1e6) {
    update(0.98, 'Encoding');
    const small = outFile.replace(/\.mp4$/, '.small.mp4');
    const again = fitRate(preset.maxMB, span, kbps) * 0.8;
    await run(FFMPEG, ['-hide_banner', '-v', 'error', '-i', outFile, '-c:v', 'libx264', '-preset', 'medium', '-b:v', `${n(again)}M`, '-maxrate', `${n(again)}M`, '-bufsize', `${n(again * 2)}M`, '-pix_fmt', 'yuv420p', '-c:a', 'copy', '-movflags', '+faststart', '-y', small]);
    fs.renameSync(small, outFile);
  }
  const most = preset && destinationOfPreset(preset.id)?.max;
  return { ...(most && span > most + 0.5 ? { over: most } : {}), file: outFile, url: `/exports/${encodeURIComponent(path.basename(outFile))}`, duration: span, width: finalW, height: finalH, preset: preset?.id, fps, encoder: nv ? 'h264_nvenc' : 'libx264', loudness, size: fs.statSync(outFile).size };
}
