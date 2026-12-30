// PRO: a house style. A brand kit (server/brands.ts: logo, colours, fonts, caption look, call to action) plus how the
// automatic edits treat videos in that brand: whose name closes them ("follow NAME"), whether a branded end card
// follows, how calm or lively they are and how many effects they get. One per brand kit, chosen when a video is
// uploaded ("in the style of Noga Studio"), so a customer's every upload comes out in their own look without setup.
import fs from 'node:fs';
import path from 'node:path';
import { addMediaClip, addTrack } from '../../shared/ops';
import { uid, type Keyframe, type Transition } from '../../shared/types';
import { getBrand, listBrands } from '../brands';
import { FFMPEG, importAsset, run } from '../media';
import { DATA, DIRS, loadProject, mutate } from '../store';

export interface House {
  /** The name in the closing "follow NAME"; '' = no follow card. Unset = the creator in the taste. */
  follow?: string;
  /** A branded end card (logo, the kit's call to action, its colours) after the last word. */
  endCard: boolean;
  /** Calm and faithful (a class, a lecture), lively, or chosen from the talk itself. */
  style: 'respectful' | 'energetic' | 'auto';
  /** Stickers, swishes and clicks; unset = the taste's level. */
  fx?: 'full' | 'light' | 'off';
  /** Words and names this customer uses, spelled right: the transcript proofreading follows them (server/pro/proofread.ts). */
  words?: string[];
  /** Official footage and logos of what the talk names: auto = on for a lively talk, off for a calm one. */
  broll?: 'auto' | 'on' | 'off';
  /** The rhythm of the edit: fast (Gen Z, the default) or calm. */
  pace?: 'fast' | 'calm';
}

const FILE = path.join(DATA, 'pro-house.json');
const DEFAULT: House = { endCard: false, style: 'auto' };

function all(): Record<string, House> {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {
    return {};
  }
}

export function cleanHouse(b: any): House {
  const pick = <T extends string>(v: any, ok: readonly T[]): T | undefined => (ok.includes(v) ? v : undefined);
  return {
    ...(typeof b?.follow === 'string' ? { follow: b.follow.trim().slice(0, 60) } : {}),
    endCard: b?.endCard === true,
    style: pick(b?.style, ['respectful', 'energetic', 'auto'] as const) || 'auto',
    ...(pick(b?.fx, ['full', 'light', 'off'] as const) ? { fx: b.fx } : {}),
    ...(pick(b?.broll, ['auto', 'on', 'off'] as const) ? { broll: b.broll } : {}),
    ...(pick(b?.pace, ['fast', 'calm'] as const) ? { pace: b.pace } : {}),
    ...(Array.isArray(b?.words) ? { words: b.words.map((w: any) => String(w ?? '').trim().slice(0, 80)).filter(Boolean).slice(0, 80) } : {}),
  };
}

export function getHouse(brandId: string): House {
  return { ...DEFAULT, ...(all()[brandId] || {}) };
}

export function saveHouse(brandId: string, b: any): House {
  getBrand(brandId); // a kit that exists
  const h = cleanHouse(b);
  fs.writeFileSync(FILE, JSON.stringify({ ...all(), [brandId]: h }, null, 1));
  return h;
}

const LAST = path.join(DATA, 'pro-house-last.txt');
/** The style of the last automatic edit: offered first next time, so the same customer never chooses twice. */
export function lastStyle(): string {
  try {
    return fs.readFileSync(LAST, 'utf8').trim();
  } catch {
    return '';
  }
}
export function rememberStyle(brandId: string) {
  try {
    fs.writeFileSync(LAST, brandId);
  } catch {}
}

// ---------- the end slide: the customer's own closing slide (an image or a short video), added to every video ----------

const OUTRO_TYPES: Record<string, string> = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'video/mp4': '.mp4', 'video/quicktime': '.mov', 'video/webm': '.webm' };
const outroDir = (brandId: string) => {
  if (!/^br_[a-z0-9]+$/.test(brandId)) throw Object.assign(new Error('Unknown brand kit'), { status: 404 });
  return path.join(DATA, 'brands', brandId);
};

/** What a file really is, from its first bytes: the extension it may have, or '' for anything else. */
export function sniff(b: Buffer): string {
  if (b.length < 12) return '';
  if (b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG') return '.png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return '.jpg';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return '.webp';
  if (b.toString('latin1', 4, 8) === 'ftyp') return b.toString('latin1', 8, 10) === 'qt' ? '.mov' : '.mp4';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return '.webm';
  return '';
}
/** Video containers are interchangeable here (a .mov may be an mp4 brand); images must match exactly. */
const sameKind = (a: string, b: string) => a === b || (['.mp4', '.mov'].includes(a) && ['.mp4', '.mov'].includes(b));

/** The end slide's file, or '' when the style has none. */
export function outroPath(brandId: string) {
  try {
    const f = fs.readdirSync(outroDir(brandId)).find((x) => /^outro\.(png|jpg|webp|mp4|mov|webm)$/.test(x));
    return f ? path.join(outroDir(brandId), f) : '';
  } catch {
    return '';
  }
}

/** Save an end slide (PNG, JPEG, WebP, or MP4/MOV/WebM up to 25 MB). It replaces the one before. */
export function setOutro(brandId: string, body: Buffer, type: string) {
  getBrand(brandId);
  const ext = OUTRO_TYPES[String(type).split(';')[0].trim().toLowerCase()];
  if (!ext) throw Object.assign(new Error('The end slide must be an image (PNG, JPEG, WebP) or a video (MP4, MOV, WebM)'), { status: 400 });
  if (!body?.length) throw Object.assign(new Error('The file is empty'), { status: 400 });
  // The bytes must be the type they claim: ffmpeg reads this file later, and a playlist or a script named .png
  // would make it fetch URLs or read other files.
  if (!sameKind(sniff(body), ext)) throw Object.assign(new Error('The file is not the image or video it says it is'), { status: 400 });
  fs.mkdirSync(outroDir(brandId), { recursive: true });
  for (const f of fs.readdirSync(outroDir(brandId))) if (f.startsWith('outro.')) fs.rmSync(path.join(outroDir(brandId), f), { force: true });
  fs.writeFileSync(path.join(outroDir(brandId), `outro${ext}`), body);
  return { ok: true, file: `outro${ext}` };
}

/** The end slide from an image or video already in a project (e.g. the slide designed for an earlier video). */
export function outroFromAsset(brandId: string, projectId: string, assetId: string) {
  if (!/^p_[a-z0-9]+$/.test(projectId)) throw Object.assign(new Error('Unknown project'), { status: 404 });
  const a = loadProject(projectId).assets.find((x) => x.id === assetId);
  // Only a file in the studio's own media folder (a project's asset could point anywhere on disk).
  let inside = false;
  try {
    inside = !!a && fs.realpathSync(a.path).startsWith(fs.realpathSync(DIRS.media) + path.sep);
  } catch {}
  if (!a || !inside || (a.kind !== 'image' && a.kind !== 'video')) throw Object.assign(new Error('The end slide must be an image or a video in the project'), { status: 400 });
  const ext = path.extname(a.path).toLowerCase();
  const type = Object.entries(OUTRO_TYPES).find(([, e]) => e === (ext === '.jpeg' ? '.jpg' : ext))?.[0];
  if (!type) throw Object.assign(new Error('Unsupported file type for an end slide'), { status: 400 });
  return setOutro(brandId, fs.readFileSync(a.path), type);
}

export function removeOutro(brandId: string) {
  const f = outroPath(brandId);
  if (f) fs.rmSync(f, { force: true });
  return { ok: true };
}

/**
 * Put the style's end slide after the last frame of the picture: whole in the frame, the rest filled with a blurred
 * copy of it (a landscape slide in a vertical video), fading in. The corner logo steps aside while it shows (the slide
 * sits on the layer brandCardRanges knows). Images stay `seconds`; a video plays to its end. False without one.
 */
export async function addOutroSlide(projectId: string, brandId: string, origin: string, motion?: { duration: number; tin?: Transition; tout?: Transition; keyframes?: Keyframe[] }) {
  const seconds = motion?.duration || 4;
  const file = outroPath(brandId);
  if (!file) return false;
  const p = loadProject(projectId);
  // Checked again before ffmpeg touches it (a file put in the folder by hand skipped setOutro).
  const real = sniff(fs.readFileSync(file).subarray(0, 64));
  if (!real || !sameKind(real, path.extname(file))) throw Object.assign(new Error('The end slide file is not a valid image or video'), { status: 400 });
  const image = /\.(png|jpg|webp)$/.test(file);
  // Images are read with their own demuxer only, never by guessing (no playlists, no other protocols).
  const demux = ['-protocol_whitelist', 'file', '-f', { '.png': 'png_pipe', '.jpg': 'jpeg_pipe', '.webp': 'webp_pipe' }[real] || 'image2'];
  let copy = path.join(DIRS.media, `${uid('m_')}${image ? '.png' : path.extname(file)}`);
  if (image) {
    // A slide of another shape fills the frame with its own background colour (read from its corner), so a
    // landscape slide sits in a vertical video as if designed for it, with no blurred copy around it.
    const W = Math.round(Number(p.width));
    const H = Math.round(Number(p.height));
    if (!(W >= 16 && W <= 7680 && H >= 16 && H <= 7680)) throw Object.assign(new Error('The project has an invalid frame size'), { status: 400 });
    const px = await run(FFMPEG, ['-v', 'error', ...demux, '-i', file, '-vf', 'crop=1:1:3:3', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
    const rgb = [...(px.stdout as Buffer).subarray(0, 3)];
    const hex = rgb.length === 3 ? rgb.map((v) => v.toString(16).padStart(2, '0')).join('') : '000000';
    await run(FFMPEG, ['-v', 'error', '-y', ...demux, '-i', file, '-vf', `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=0x${hex}`, '-frames:v', '1', copy]);
  } else fs.copyFileSync(file, copy);
  const a = await importAsset(projectId, copy, 'End slide', origin);
  mutate(
    projectId,
    (d) => {
      const main = [...d.tracks].reverse().find((t) => t.kind === 'video' && t.clips.some((c) => c.type === 'video'));
      const at = Math.max(0, ...(main?.clips || []).map((c) => c.start + c.duration));
      // Above every picture, below titles and captions: a new video layer is born on top of the video layers.
      const track = d.tracks.find((t) => t.kind === 'video' && t.name === 'Brand background') || addTrack(d, 'video', 'Brand background');
      const c = addMediaClip(d, a.id, { trackId: track.id, start: at, ...(a.kind === 'image' ? { duration: seconds } : {}) });
      c.name = 'End slide';
      c.transform = { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1 };
      if (a.kind === 'video') c.backdrop = 'blur';
      else delete c.backdrop;
      c.tin = { type: 'fade', duration: 0.35 };
      // As it moved on the approved video: its way in and out, and its slow push.
      if (motion?.tin) c.tin = { ...motion.tin };
      if (motion?.tout) c.tout = { ...motion.tout };
      if (motion?.keyframes?.length && a.kind === 'image') c.keyframes = structuredClone(motion.keyframes).filter((k) => k.t <= c.duration);
      if (a.kind === 'video') c.muted = false;
    },
    origin,
  );
  return true;
}

/** Every brand kit with its house style, for the style picker. */
export function listStyles() {
  return listBrands().map((k) => {
    const o = outroPath(k.id);
    let lookFrom: string | null = null;
    try {
      lookFrom = JSON.parse(fs.readFileSync(path.join(DATA, 'brands', k.id, 'look.json'), 'utf8')).from || null;
    } catch {}
    return { id: k.id, name: k.name, isDefault: !!k.isDefault, logoUrl: k.logoUrl, colors: k.colors, house: getHouse(k.id), lookFrom, outroUrl: o ? `/api/pro/styles/${k.id}/outro?v=${Math.round(fs.statSync(o).mtimeMs)}` : null, outroKind: o ? (/\.(png|jpg|webp)$/.test(o) ? 'image' : 'video') : null };
  });
}

const norm = (s: string) => s.replace(/["'״׳`]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

/** Free text without the words that only chose the style ("בסגנון של סטודיו נגה", "in my style"). */
export function stripStyle(text: string, brandId: string) {
  const k = listBrands().find((x) => x.id === brandId);
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const name = k ? esc(k.name).replace(/\s+/g, '\\s+') : '';
  return text
    .replace(new RegExp(`(ערו?ך\\s+)?(ב|באותו\\s+)?סגנון(\\s+של)?\\s+(${name ? `["'״]?${name}["'״]?|` : ''}שלי)`, 'giu'), '')
    .replace(new RegExp(`(in\\s+)?(the\\s+style\\s+of\\s+|my\\s+style)${name ? `\\s*(${name})?` : ''}`, 'giu'), '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s,.:;-]+|[\s,:;-]+$/g, '')
    .trim();
}

/**
 * The brand kit a request means: an id, "default", a kit's name ("סטודיו נגה"), or a kit named inside free text
 * ("ערוך בסגנון של סטודיו נגה"). "My style" / "שלי" is the default kit. Undefined when nothing matches.
 */
export function pickStyle(b: { brandId?: unknown; style?: unknown; context?: unknown }): string | undefined {
  const kits = listBrands();
  const byId = (v: unknown) => kits.find((k) => k.id === v)?.id;
  const mine = () => kits.find((k) => k.isDefault)?.id;
  for (const v of [b.brandId, b.style]) {
    if (typeof v !== 'string' || !v.trim()) continue;
    if (v === 'default' || /^(mine|my style|שלי|הסגנון שלי|בסגנון שלי)$/i.test(v.trim())) return mine();
    const id = byId(v.trim()) || kits.find((k) => norm(k.name) === norm(v))?.id || kits.find((k) => norm(v).includes(norm(k.name)))?.id;
    if (id) return id;
  }
  if (typeof b.context === 'string' && b.context.trim()) {
    const text = norm(b.context);
    // The longest name first, so "סטודיו נגה תל אביב" wins over "סטודיו נגה".
    const named = [...kits].sort((x, y) => y.name.length - x.name.length).find((k) => norm(k.name).length >= 3 && text.includes(norm(k.name)));
    if (named) return named.id;
    if (/(בסגנון שלי|הסגנון שלי|in my style|my style)/i.test(b.context)) return mine();
  }
  return undefined;
}
