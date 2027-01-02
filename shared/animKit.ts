// What every look of the ready animations draws with: time, springs, type that is measured by its ink, numbers that
// roll, seeded chance. One function, self-contained: its text is sent to the sealed page that draws the video, so
// nothing from outside it may be named here. Every value is a pure function of t.
import type { AnimColors, AnimLayout, AnimSpec } from './anim';

export type AnimKit = ReturnType<typeof animKit>;

export function animKit(ctx: CanvasRenderingContext2D, t: number, dur: number, s: AnimSpec, c: AnimColors, lay: AnimLayout, W: number, H: number) {
  const U = W / 1000;
  const h = H / U;
  const HEB = /[\u0590-\u05FF\u0600-\u06FF]/;
  const rtl = HEB.test(JSON.stringify(s));
  const dir = rtl ? -1 : 1;
  const start: CanvasTextAlign = rtl ? 'right' : 'left';
  const finish: CanvasTextAlign = rtl ? 'left' : 'right';
  const cl = (v: number) => Math.max(0, Math.min(1, v));
  const mix = (a: number, b: number, k: number) => a + (b - a) * k;
  /** Fast off the mark, long settle. */
  const out = (k: number) => (k <= 0 ? 0 : k >= 1 ? 1 : 1 - Math.pow(2, -10 * k));
  const into = (k: number) => Math.pow(cl(k), 3);
  const both = (k: number) => ((k = cl(k)) < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
  /** A real spring, in closed form: `f` swings a second, `z` how much it is held back. */
  const spring = (x: number, f = 2.4, z = 0.55) => {
    if (x <= 0) return 0;
    const w = f * Math.PI * 2;
    const q = Math.sqrt(1 - z * z);
    return 1 - Math.exp(-z * w * x) * (Math.cos(w * q * x) + (z / q) * Math.sin(w * q * x));
  };
  /** Chance that is the same on every frame and every computer. */
  const rnd = (n: number) => {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  };
  /** The way out: 0 until the last moments, then to 1, each part a little after the one before. */
  const leave = (i = 0, n = 1, len = 0.36) => into((t - (dur - len - 0.16) - (n > 1 ? (i / (n - 1)) * 0.14 : 0)) / len);

  const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const hex = (v: number[]) => `#${v.map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, '0')).join('')}`;
  const tint = (a: string, b: string, k: number) => hex(rgb(a).map((x, i) => mix(x, rgb(b)[i], k)));
  const lum = (x: string) => rgb(x).map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0);
  const INK = '#101014';
  /** Ink or white, whichever reads better on this colour. */
  const on = (x: string) => ((lum(x) + 0.05) / 0.055 > 1.05 / (lum(x) + 0.05) * 0.82 ? INK : '#FFFFFF');
  const alpha = (x: string, a: number) => `rgba(${rgb(x).join(',')},${a})`;

  // Latin letters and numbers keep their own order inside a right-to-left drawing.
  const own = (x: string) => (HEB.test(x) ? x : `\u2066${x}\u2069`);
  /** P: the poster face. B: the plain one. S: the newspaper serif. H: handwriting. */
  const font = (f: 'P' | 'B' | 'S' | 'H', size: number) => {
    ctx.font = { P: `700 ${size}px "Anim Poster"`, B: `800 ${size}px "Anim Plain"`, S: `900 ${size}px "Anim Serif"`, H: `400 ${size}px "Anim Hand"` }[f] + ', "Assistant", sans-serif';
    return f;
  };
  const wide = (x: string) => ctx.measureText(own(x)).width;
  /** The height of a letter in this face and size, without what hangs below. */
  const cap = (x: string) => ctx.measureText(HEB.test(x) ? 'ה' : 'H').actualBoundingBoxAscent;
  const wrap = (x: string, max: number) => {
    const rows: string[] = [];
    let cur = '';
    for (const word of x.split(' ')) {
      const next = cur ? `${cur} ${word}` : word;
      if (cur && wide(next) > max) {
        rows.push(cur);
        cur = word;
      } else cur = next;
    }
    if (cur) rows.push(cur);
    return rows;
  };
  /** The largest size at which the text takes at most `lines` rows of `max`, and at most `tall` high in all. */
  const fit = (f: 'P' | 'B' | 'S' | 'H', x: string, size: number, max: number, lines = 1, tall = 1e9, lead = 1.14) => {
    for (; ; size *= 0.965) {
      font(f, size);
      const rows = wrap(x, max);
      if ((rows.length <= lines && rows.every((r) => wide(r) <= max) && rows.length * size * lead <= tall) || size < 14) return { size, rows, lead: size * lead };
    }
  };
  /** One row, its letters centred on y by their ink, not by the font's box. */
  const word = (x: string, px: number, y: number, color: string, align: CanvasTextAlign = start) => {
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(own(x), px, y + cap(x) / 2);
  };
  const rowsAt = (f: { rows: string[]; lead: number }, px: number, y: number, color: string, align: CanvasTextAlign = start) => f.rows.forEach((r, i) => word(r, px, y + (i - (f.rows.length - 1) / 2) * f.lead, color, align));

  /** A group with its own place, turn and size. */
  const group = (x: number, y: number, o: { rot?: number; sx?: number; sy?: number; a?: number }, f: () => void) => {
    ctx.save();
    ctx.translate(x, y);
    if (o.rot) ctx.rotate((o.rot * Math.PI) / 180);
    if (o.sx != null || o.sy != null) ctx.scale(Math.max(0.0001, o.sx ?? 1), Math.max(0.0001, o.sy ?? o.sx ?? 1));
    if (o.a != null) ctx.globalAlpha *= cl(o.a);
    f();
    ctx.restore();
  };
  const inside = (x: number, y: number, w: number, hh: number, f: () => void) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, Math.max(0, w), Math.max(0, hh));
    ctx.clip();
    f();
    ctx.restore();
  };
  const poly = (pts: number[][]) => {
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  };
  const shade = (a: number, blur: number, x = 0, y = 0) => {
    ctx.shadowColor = `rgba(0,0,0,${a})`;
    ctx.shadowBlur = blur * U;
    ctx.shadowOffsetX = x * U;
    ctx.shadowOffsetY = y * U;
  };

  /** A number as pieces from left to right: each digit by itself, the signs and words around it whole. */
  const pieces = (value: string) => {
    const m = /^(.*?)(\d[\d,.]*\d|\d)(.*)$/.exec(value);
    if (!m) return [{ text: value, digit: -1, n: 0 }];
    const sides = [m[1].trim(), m[3].trim()];
    const num = m[2].split('').map((ch, n) => ({ text: ch, digit: /\d/.test(ch) ? Number(ch) : -1, n }));
    const side = (x: string) => (x ? [{ text: x, digit: -1, n: 0 }] : []);
    // "3 מיליון" is read from the right: the word stands to the left of the number.
    return sides.some((x) => HEB.test(x)) ? [...side(sides[1]), ...num, ...side(sides[0])] : [...side(sides[0]), ...num, ...side(sides[1])];
  };
  /** How far a digit's wheel has turned at t: whole numbers are digits, the last one is the real one. */
  const wheel = (digit: number, i: number, from = 0.1, len = 1.15) => {
    const turns = 8 + i * 4;
    const k = cl((t - from - i * 0.05) / len);
    const e = 1 - Math.pow(1 - k, 4);
    return digit - turns * (1 - e);
  };
  const commas = (n: number, places: number) => {
    const [a, b] = n.toFixed(places).split('.');
    return a.replace(/\B(?=(\d{3})+$)/g, ',') + (b ? `.${b}` : '');
  };
  const unitOf = (x: string) => (x ? (/^[%‰°]/.test(x) ? x : ` ${x}`) : '');
  /** When item i of a list comes. */
  const due = (i: number) => (s.kind === 'checklist' && s.times?.[i]) || 0.5 + i * 0.45;
  return { ctx, t, dur, c, lay, U, h, rtl, dir, start, finish, HEB, INK, cl, mix, out, into, both, spring, rnd, leave, tint, lum, on, alpha, own, font, wide, cap, wrap, fit, word, rowsAt, group, inside, poly, shade, pieces, wheel, commas, unitOf, due };
}
