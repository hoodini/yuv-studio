// Ready animations: a title, a number that counts up, so many out of so many, a chart that grows, two things side by
// side, a list that gets ticked, who is speaking, a quote; each in one of five looks. The person fills in the words; a
// pure function of time draws them, used by the panel's live preview (the browser) and by the server, which draws it
// frame by frame into a transparent video. No AI and no cost. The looks are in shared/looks, what they share in
// shared/animKit.ts; why they look as they do is in docs/animations.md.
import { animKit } from './animKit';
import { blocks } from './looks/blocks';
import { giant } from './looks/giant';
import { hand } from './looks/hand';
import { paper } from './looks/paper';
import { sport } from './looks/sport';

export type AnimSpec =
  /** `hot`: which word is the one that matters, counted from 0. */
  | { kind: 'title'; text: string; hot?: number }
  | { kind: 'part'; n: number; of: number; label: string }
  | { kind: 'counter'; value: string; label: string }
  | { kind: 'bars'; title: string; unit: string; items: { label: string; value: number }[] }
  | { kind: 'versus'; title: string; a: { name: string; text: string }; b: { name: string; text: string }; win: '' | 'a' | 'b' }
  | { kind: 'checklist'; title: string; items: string[]; /** When each item comes, seconds from the start. */ times?: number[] }
  | { kind: 'name'; name: string; role: string }
  | { kind: 'quote'; text: string; by: string; hot?: number };
export type AnimKind = AnimSpec['kind'];
export const ANIM_KINDS = ['title', 'counter', 'part', 'bars', 'versus', 'checklist', 'name', 'quote'] as const;
export const ANIM_PLACES = ['auto', 'top', 'middle', 'bottom'] as const;
export type AnimPlace = (typeof ANIM_PLACES)[number];
export const ANIM_LOOKS = ['giant', 'paper', 'blocks', 'sport', 'hand'] as const;
export type AnimLook = (typeof ANIM_LOOKS)[number];

/** Kept on the asset, so an animation can be opened again and changed. */
export interface AnimInfo {
  spec: AnimSpec;
  /** Missing on the ones made before there were looks. */
  look?: AnimLook;
  /** Behind the speaker: between them and what is behind them. */
  behind?: boolean;
  seconds: number;
  /** '' = the brand's colours, as they were when it was made. */
  color: string;
  place: AnimPlace;
  sounds: boolean;
  /** The animation's own sound clips. */
  soundClips: string[];
}

export const ANIM_MIN = 2;
export const ANIM_MAX = 20;
/** What is settled before drawing: the height (the drawing is laid out 1000 wide), the rows of a title and its word. */
export interface AnimLayout {
  h: number;
  rows?: string[];
  hot: number;
}
/** Rows of about the same length, broken only between words. */
function balanced(text: string, per: number) {
  const words = text.split(' ');
  const want = Math.max(1, Math.min(words.length, 7, Math.round(text.length / per)));
  const len = (a: number, b: number) => words.slice(a, b).join(' ').length;
  const goal = text.length / want;
  // The cheapest way to cut the words into `want` rows, each as near to the same length as it can be.
  const best: { cost: number; cut: number }[][] = Array.from({ length: want + 1 }, () => []);
  best[0][0] = { cost: 0, cut: 0 };
  for (let r = 1; r <= want; r++)
    for (let b = r; b <= words.length; b++)
      for (let a = r - 1; a < b; a++) {
        const before = best[r - 1][a];
        if (!before) continue;
        const cost = before.cost + (len(a, b) - goal) ** 2;
        if (!best[r][b] || cost < best[r][b].cost) best[r][b] = { cost, cut: a };
      }
  const rows: string[] = [];
  for (let r = want, b = words.length; r > 0; r--) {
    const a = best[r][b].cut;
    rows.unshift(words.slice(a, b).join(' '));
    b = a;
  }
  return rows;
}
/** The word that gets the colour when nobody chose one: the longest, and of those the last. */
export const hotWord = (text: string) => text.split(' ').reduce((best, w, i, all) => (w.replace(/[^\p{L}\p{N}]/gu, '').length >= all[best].replace(/[^\p{L}\p{N}]/gu, '').length ? i : best), 0);

export function animLayout(s: AnimSpec, look: AnimLook): AnimLayout {
  const pick = <T,>(o: Record<AnimLook, T>) => o[look];
  const flat = (h: number) => ({ h: Math.round(h), hot: -1 });
  if (s.kind === 'counter') return flat(s.label ? pick({ giant: 560, paper: 500, blocks: 560, sport: 480, hand: 580 }) : pick({ giant: 430, paper: 370, blocks: 400, sport: 340, hand: 430 }));
  if (s.kind === 'part') {
    if (look === 'giant') return flat(560);
    if (look === 'sport') return flat(s.of > 20 ? 560 : 440);
    const cols = s.of <= 10 ? Math.ceil(s.of / (look !== 'hand' && s.of > (look === 'blocks' ? 5 : 6) ? 2 : 1)) : Math.ceil(Math.sqrt(s.of * (look === 'paper' ? 2.6 : look === 'hand' ? 2.4 : 2)));
    const rows = Math.ceil(s.of / cols);
    return flat(look === 'blocks' ? 230 + rows * Math.min(230, 840 / cols) : (look === 'hand' && s.label.length > 12 ? 250 : 140) + rows * Math.min(360, (910 / cols) * 1.72));
  }
  if (s.kind === 'bars') {
    const n = s.items.length;
    return flat(pick({ giant: (s.title ? 124 : 0) + n * 124, paper: (s.title ? 148 : 30) + n * 118, blocks: s.title ? 820 : 680, sport: (s.title ? 136 : 24) + n * 112, hand: (s.title ? 150 : 10) + n * 156 }));
  }
  if (s.kind === 'versus') return flat(pick({ giant: 660, paper: 480, blocks: 520, sport: 430, hand: s.win && !s.title ? 620 : 540 }) + (s.title ? pick({ giant: 112, paper: 92, blocks: 112, sport: 112, hand: 140 }) : 0));
  if (s.kind === 'checklist') {
    const n = s.items.length;
    return flat(pick({ giant: (s.title ? 122 : 0) + n * 136, paper: 86 + (s.title ? 150 : 58) + n * 110, blocks: (s.title ? 124 : 0) + 60 + n * 138, sport: (s.title ? 136 : 24) + n * 124, hand: (s.title ? 152 : 6) + n * 132 }));
  }
  if (s.kind === 'name') return flat(s.role ? pick({ giant: 370, paper: 330, blocks: 390, sport: 340, hand: 380 }) : pick({ giant: 250, paper: 210, blocks: 270, sport: 210, hand: 270 }));
  const quote = s.kind === 'quote';
  const hot = s.hot ?? hotWord(s.text);
  const by = quote && s.by ? 100 : 0;
  // A cutting from a paper is set as a column, not as rows that shout.
  if (quote && look === 'paper') {
    const rows = balanced(s.text, 16);
    return { h: 130 + by + rows.length * 116, rows, hot };
  }
  const rows = balanced(s.text, quote ? 15 : look === 'giant' || look === 'hand' ? 10 : 12);
  const one = quote ? 150 : pick({ giant: 0, paper: 196, blocks: 214, sport: 196, hand: 190 });
  const h = look === 'giant' ? 76 + rows.reduce((n, r) => n + Math.min(250, 1560 / r.length) + 30, 0) : rows.length * one + (look === 'blocks' ? 70 : 30);
  return { h: Math.round(h + by), rows, hot };
}
/** What the drawing needs around it: paper that swings, blocks that turn, shadows. Without it they are cut at an edge. */
const BLEED: Record<AnimLook, number> = { giant: 34, paper: 90, blocks: 90, sport: 50, hand: 34 };
/** The whole canvas, in the same thousandths: `w` and `h` with the bleed `b` on every side. */
export function animBox(s: AnimSpec, look: AnimLook | undefined) {
  // Made before there were looks: no bleed.
  const b = look ? BLEED[look] : 0;
  return { w: 1000 + b * 2, h: (look ? animLayout(s, look).h : 0) + b * 2, b };
}
/** The height alone. */
export const animHeight = (s: AnimSpec, look: AnimLook) => animLayout(s, look).h;

const LONG: Record<AnimKind, number> = { title: 3.5, counter: 4, part: 4, bars: 5, versus: 5, checklist: 5, name: 4, quote: 5 };
/** How long it stays when nobody said: enough to read it. */
export function animSeconds(s: AnimSpec): number {
  const text = JSON.stringify(Object.values(s)).replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/).length;
  return Math.min(12, Math.max(LONG[s.kind], Math.round(2 + text * 0.3)));
}

const bad = (m: string) => Object.assign(new Error(m), { status: 400 });
/** One line, without control or direction characters. */
const line = (v: unknown, n: number) =>
  String(v ?? '')
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    .replace(/[\u0000-\u001f\u007f\s]+/g, ' ')
    .trim()
    .slice(0, n);

/** What came in, made safe to draw, or a clear reason why not. */
export function cleanAnim(b: any): AnimSpec {
  if (!ANIM_KINDS.includes(b?.kind)) throw bad(`kind is one of: ${ANIM_KINDS.join(', ')}.`);
  const kind = b.kind as AnimKind;
  const hot = (text: string) => (b.hot != null && b.hot !== '' && Number.isInteger(Number(b.hot)) && Number(b.hot) >= -1 && Number(b.hot) < text.split(' ').length ? { hot: Number(b.hot) } : {});
  if (kind === 'title') {
    const text = line(b.text, 90);
    if (!text) throw bad('Write the title.');
    return { kind, text, ...hot(text) };
  }
  if (kind === 'part') {
    const [n, of] = [Number(b.n), Number(b.of)];
    if (b.n === '' || b.n == null || !Number.isInteger(n) || !Number.isInteger(of) || of < 2 || of > 60 || n < 0 || n > of) throw bad('Two whole numbers: how many, out of how many (2 to 60).');
    return { kind, n, of, label: line(b.label, 50) };
  }
  if (kind === 'counter') {
    const value = line(b.value, 16);
    if (!value) throw bad('Write the number.');
    return { kind, value, label: line(b.label, 60) };
  }
  if (kind === 'bars') {
    const items = (Array.isArray(b.items) ? b.items : [])
      .filter((x: any) => line(x?.label, 40) || String(x?.value ?? '').trim())
      .map((x: any) => {
        const raw = String(x?.value ?? '').replace(/,/g, '').trim();
        const value = Number(raw);
        if (!line(x?.label, 40)) throw bad('Every bar needs a name.');
        if (!raw || !Number.isFinite(value) || value < 0) throw bad(`"${line(x?.label, 40)}" needs a number, zero or more.`);
        return { label: line(x.label, 40), value };
      });
    if (items.length < 2 || items.length > 6) throw bad('A chart has 2 to 6 bars.');
    return { kind, title: line(b.title, 60), unit: line(b.unit, 8), items };
  }
  if (kind === 'versus') {
    const side = (x: any) => ({ name: line(x?.name, 30), text: line(x?.text, 90) });
    const [a, c] = [side(b.a), side(b.b)];
    if (!a.name || !c.name) throw bad('Both sides need a name.');
    return { kind, title: line(b.title, 60), a, b: c, win: b.win === 'a' || b.win === 'b' ? b.win : '' };
  }
  if (kind === 'checklist') {
    const items = (Array.isArray(b.items) ? b.items : []).map((x: any) => line(x, 70)).filter(Boolean);
    if (!items.length || items.length > 6) throw bad('A list has 1 to 6 items.');
    const times = Array.isArray(b.times) ? b.times.map(Number) : [];
    const ok = times.length === items.length && times.every((t: number, i: number) => Number.isFinite(t) && t >= 0 && t <= ANIM_MAX && (!i || t > times[i - 1]));
    return { kind, title: line(b.title, 60), items, ...(ok ? { times } : {}) };
  }
  if (kind === 'name') {
    const name = line(b.name, 40);
    if (!name) throw bad('Write the name.');
    return { kind, name, role: line(b.role, 60) };
  }
  const text = line(b.text, 180).replace(/^["“”„״]+|["“”„״]+$/g, '').trim();
  if (!text) throw bad('Write the quote.');
  return { kind: 'quote', text, by: line(b.by, 50), ...hot(text) };
}

/** The words of an animation, for lists and file names. */
export function animTitle(s: AnimSpec): string {
  if (s.kind === 'counter') return [s.value, s.label].filter(Boolean).join(' ');
  if (s.kind === 'versus') return s.title || `${s.a.name} / ${s.b.name}`;
  if (s.kind === 'name') return s.name;
  if (s.kind === 'quote' || s.kind === 'title') return s.text;
  if (s.kind === 'part') return [`${s.n}/${s.of}`, s.label].filter(Boolean).join(' ');
  return s.title || (s.kind === 'bars' ? s.items.map((x) => x.label) : s.items).join(' · ');
}

/** When things happen, for the sounds: [what, seconds]. Mirrors the drawing. */
export function animBeats(s: AnimSpec): ['in' | 'tick' | 'peak', number][] {
  if (s.kind === 'counter') return [['in', 0], ['peak', /\d/.test(s.value) ? 1.2 : 0.35]];
  if (s.kind === 'part') return [['in', 0], ['peak', 1.2]];
  if (s.kind === 'checklist') return [['in', 0], ...s.items.map((_, i): ['tick', number] => ['tick', (s.times?.[i] ?? 0.5 + i * 0.45) + 0.18])];
  if (s.kind === 'versus') return [['in', 0], ...(s.win ? [['peak', 1.05] as ['peak', number]] : [])];
  return [['in', 0]];
}

export interface AnimColors {
  primary: string;
  accent: string;
}
/** Each look has colours of its own, chosen for it; a brand's or the person's take their place. */
const OWN: Record<AnimLook, AnimColors> = {
  giant: { primary: '#FF4A1C', accent: '#FFFFFF' },
  paper: { primary: '#E8462B', accent: '#2F5FA8' },
  blocks: { primary: '#F2542D', accent: '#F5B82E' },
  sport: { primary: '#FFD21F', accent: '#FFFFFF' },
  hand: { primary: '#FFDF3D', accent: '#FFFFFF' },
};
export const lum = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((n, x, i) => n + x * [0.2126, 0.7152, 0.0722][i], 0);
/** A colour that would sink into the dark around it is lifted toward white, as little as it takes. */
export function legible(hex: string, least = 0.11) {
  let c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const out = () => `#${c.map((x) => Math.round(x).toString(16).padStart(2, '0')).join('')}`;
  for (let i = 0; i < 16 && lum(out()) < least; i++) c = c.map((x) => x + (255 - x) * 0.1);
  return out();
}
/** One chosen colour, else the brand's two, else the look's own. */
export function animColors(color: string, brand: AnimColors | null | undefined, look: AnimLook): AnimColors {
  const ok = (x?: string) => (x && /^#[0-9a-f]{6}$/i.test(x) ? x : '');
  const a = ok(color) || ok(brand?.primary);
  if (!a) return OWN[look];
  // On paper a dark ink is ink; everywhere else the colour has to hold against the picture.
  const fix = (x: string) => (look === 'paper' ? x.toLowerCase() : legible(x, look === 'hand' ? 0.2 : 0.09));
  const b = ok(color) ? '' : ok(brand?.accent);
  return { primary: fix(a), accent: b && b.toLowerCase() !== a.toLowerCase() ? fix(b) : OWN[look].accent };
}

const LOOKS = { giant, paper, blocks, sport, hand };
/** One frame, at t seconds of `dur`, on a clear canvas in the shape of `animBox`. A pure function of t. */
export function drawAnim(ctx: CanvasRenderingContext2D, t: number, dur: number, s: AnimSpec, look: AnimLook, c: AnimColors, W: number, lay = animLayout(s, look)) {
  const { w, b } = animBox(s, look);
  ctx.save();
  ctx.scale(W / w, W / w);
  ctx.translate(b, b);
  const k = animKit(ctx, t, dur, s, c, lay, (W * 1000) / w, (W * lay.h) / w);
  ctx.direction = k.rtl ? 'rtl' : 'ltr';
  ctx.textBaseline = 'alphabetic';
  LOOKS[look](k, s);
  ctx.restore();
}
/** Paper and a drawing move in steps, as such things do; the others are fast enough to blur. */
export const animBlurs = (look: AnimLook) => look !== 'paper' && look !== 'hand';

/** The same drawing as text, for the sealed page that makes the video: `draw(ctx, t, dur, W, H)`. */
export function animCode(s: AnimSpec, look: AnimLook, c: AnimColors, fps = 30) {
  const { w, b } = animBox(s, look);
  // tsx's name helper is a no-op there; the words go in as data.
  const json = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, ' ');
  return `const __name = (f) => f;
const SPEC = ${json(s)}, COLORS = ${json(c)}, LAY = ${json(animLayout(s, look))};
const KIT = ${animKit.toString()};
const LOOK = ${LOOKS[look].toString()};
function one(ctx, t, dur, W, H) {
  ctx.save();
  ctx.scale(W / ${w}, W / ${w});
  ctx.translate(${b}, ${b});
  const k = KIT(ctx, t, dur, SPEC, COLORS, LAY, W * 1000 / ${w}, W * LAY.h / ${w});
  ctx.direction = k.rtl ? 'rtl' : 'ltr';
  ctx.textBaseline = 'alphabetic';
  LOOK(k, SPEC);
  ctx.restore();
}
let side = null, sum = null, deep = false;
function draw(ctx, t, dur, W, H) {
  ${
    animBlurs(look)
      ? `// The shutter of a camera: several moments of the same frame, laid on each other.
  if (!side) {
    const make = (o) => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c.getContext('2d', o); };
    side = make();
    sum = make({ colorType: 'float16' });
    deep = (sum.getContextAttributes() || {}).colorType === 'float16';
  }
  const g = side;
  // Shares of 1/16 are exact in a deep canvas. An older Chrome adds in whole steps of 255: fewer shares, 5 x 51.
  const n = deep ? 16 : 5;
  sum.setTransform(1, 0, 0, 1, 0, 0);
  sum.globalCompositeOperation = 'source-over';
  sum.globalAlpha = 1;
  sum.clearRect(0, 0, W, H);
  sum.globalCompositeOperation = 'lighter';
  sum.globalAlpha = 1 / n;
  for (let i = 0; i < n; i++) {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, H);
    one(g, Math.max(0, t + (i / (n - 1) - 0.5) * ${(0.5 / fps).toFixed(6)}), dur, W, H);
    sum.drawImage(side.canvas, 0, 0);
  }
  ctx.drawImage(sum.canvas, 0, 0);`
      : 'one(ctx, t, dur, W, H);'
  }
}`;
}
