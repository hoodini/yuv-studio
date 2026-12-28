// The interface as this person likes it: the two accent colours, the page behind everything, and the interface font.
// Applied to <html> before the app renders, kept in this browser. It touches the interface only: the video, its
// titles and the brand kits are never affected. Text size, contrast and motion are in src/a11y.ts.

export interface Look {
  /** The two lights of the design: cyan and violet unless the person chose others. */
  a: string;
  b: string;
  bg: 'black' | 'graphite' | 'night' | 'light';
  font: 'default' | 'Assistant' | 'Heebo' | 'Noto Sans Hebrew' | 'system';
}
export const DEFAULT_LOOK: Look = { a: '#17bccf', b: '#7a6bff', bg: 'black', font: 'default' };
export const ACCENTS: { id: string; he: string; en: string; a: string; b: string }[] = [
  { id: 'neon', he: 'ניאון', en: 'Neon', a: '#17bccf', b: '#7a6bff' },
  { id: 'sky', he: 'שמיים', en: 'Sky', a: '#38a3ff', b: '#3b5bff' },
  { id: 'mint', he: 'מנטה', en: 'Mint', a: '#2fd6a3', b: '#1b9aaa' },
  { id: 'gold', he: 'זהב', en: 'Gold', a: '#f2b632', b: '#e0762f' },
  { id: 'coral', he: 'אלמוג', en: 'Coral', a: '#ff7a59', b: '#d6455d' },
  { id: 'silver', he: 'כסף', en: 'Silver', a: '#c9cfda', b: '#7d879c' },
];
const PAGE: Record<Look['bg'], string> = { black: '#08080c', graphite: '#17171c', night: '#0b1026', light: '#ffffff' };
// Version 2 of the key: the studio is dark unless light is chosen again. A light page saved before it is not carried over.
const KEY = 'studio.look.2';
const OLD = 'studio.look';

type RGB = [number, number, number];
const hex = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
const out = (c: RGB) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
const mix = (c: RGB, to: RGB, k: number) => c.map((v, i) => v + (to[i] - v) * k) as RGB;
const lum = (c: RGB) => {
  const [r, g, b] = c.map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (x: string, y: string) => {
  const [a, b] = [lum(hex(x)), lum(hex(y))].sort((p, q) => q - p);
  return (a + 0.05) / (b + 0.05);
};
/** The colour moved toward white or black until it reads on the page at `min`: any choice stays legible. */
export function legible(color: string, page: string, min: number) {
  const to: RGB = lum(hex(page)) > 0.4 ? [0, 0, 0] : [255, 255, 255];
  for (let k = 0; k <= 1; k += 0.04) {
    const c = out(mix(hex(color), to, k));
    if (contrast(c, page) >= min) return c;
  }
  return out(to);
}

export function loadLook(): Look {
  try {
    const now = localStorage.getItem(KEY);
    const v = JSON.parse(now || localStorage.getItem(OLD) || '{}');
    if (!now) v.bg = v.bg === 'light' ? 'black' : v.bg;
    const ok = (c: unknown) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
    return {
      a: ok(v.a) ? v.a : DEFAULT_LOOK.a,
      b: ok(v.b) ? v.b : DEFAULT_LOOK.b,
      bg: v.bg in PAGE ? v.bg : 'black',
      font: ['Assistant', 'Heebo', 'Noto Sans Hebrew', 'system'].includes(v.font) ? v.font : 'default',
    };
  } catch {
    return { ...DEFAULT_LOOK };
  }
}

const VARS = ['--cyan', '--cyan-2', '--violet', '--violet-2', '--violet-t', '--c1', '--c1b', '--c2', '--c2b', '--on-accent'];
export function applyLook(l: Look) {
  const el = document.documentElement;
  el.dataset.bg = l.bg;
  const own = l.a.toLowerCase() !== DEFAULT_LOOK.a || l.b.toLowerCase() !== DEFAULT_LOOK.b;
  el.classList.toggle('own-accent', own);
  // The design's own values stay as they are written in styles.css; only a choice overrides them.
  for (const v of VARS) el.style.removeProperty(v);
  if (own || l.bg === 'light') {
    const page = PAGE[l.bg];
    // Lines, fills and the focus ring need 3:1, text in the accent colour 4.5:1 (WCAG AA) also on a raised panel, hence 6 here.
    const a = legible(l.a, page, 3);
    const b = legible(l.b, page, 3);
    const at = legible(l.a, page, 6);
    const bt = legible(l.b, page, 6);
    const deep = out(mix(hex(b), [0, 0, 0], l.bg === 'light' ? 0.1 : 0.35));
    const n = (c: string) => hex(c).map(Math.round).join(', ');
    const set: Record<string, string> = { '--cyan': a, '--cyan-2': at, '--violet': deep, '--violet-2': b, '--violet-t': bt, '--c1': n(a), '--c1b': n(at), '--c2': n(deep), '--c2b': n(b), '--on-accent': contrast(a, '#08080c') >= contrast(a, '#ffffff') ? '#08080c' : '#ffffff' };
    for (const [k, v] of Object.entries(set)) el.style.setProperty(k, v);
  }
  if (l.font === 'default') el.style.removeProperty('--ui-pick');
  else el.style.setProperty('--ui-pick', l.font === 'system' ? 'system-ui' : `'${l.font}'`);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', l.bg === 'light' ? '#f3f3f7' : PAGE[l.bg]);
}

export function saveLook(l: Look) {
  applyLook(l);
  try {
    localStorage.setItem(KEY, JSON.stringify(l));
  } catch {
    // private window: it still applies for this visit
  }
}
