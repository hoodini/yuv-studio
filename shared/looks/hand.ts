// "By hand": somebody drew on the video with a marker. Handwriting that is written, lines with a beginning and an
// end, people and arrows with a wobble that never holds quite still. White, one colour, and a dark edge so it reads.
import type { AnimSpec } from '../anim';
import type { AnimKit } from '../animKit';

export function hand(k: AnimKit, s: AnimSpec) {
  const { ctx, t, h, c, rtl, dir, cl, out, spring, rnd, font, wide, cap, fit, pieces, wheel, commas, unitOf, due } = k;
  const HOT = c.primary;
  const WHITE = '#FFFFFF';
  const EDGE = 'rgba(12,12,18,0.88)';
  const M = 44;
  const S = rtl ? 1000 - M : M;
  const E = rtl ? M : 1000 - M;
  const FULL = 1000 - M * 2;
  // The drawing is redrawn a few times a second, never exactly the same.
  const boil = Math.floor(t * 7);
  const gone = cl((t - (k.dur - 0.5)) / 0.42);
  type P = number[][];
  const wob = (n: number) => rnd(n + boil * 57.3) - 0.5;
  const strokes: { pts: P; w: number; color: string; q: number; seed: number }[] = [];
  /** A line of the marker: thin where the hand is fast, thick where it slows, drawn to `q` of its length. */
  const line = (pts: P, w: number, color: string, q: number, seed = 1) => {
    if (q > 0) strokes.push({ pts, w, color, q: cl(q), seed });
  };
  const ink = (o: (typeof strokes)[number], edge: boolean) => {
    const n = o.pts.length - 1;
    const upto = n * o.q;
    // Rubbed out from where it began.
    const from = n * gone;
    ctx.strokeStyle = edge ? EDGE : o.color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = Math.floor(from); i < upto; i++) {
      const [a, b] = [o.pts[i], o.pts[i + 1]];
      const z = Math.min(1, upto - i);
      const j = (m: number, ax: number) => wob(o.seed * 13 + m * 1.7 + ax * 91) * 3.4;
      const w = o.w * (0.78 + 0.34 * Math.sin((i / n) * Math.PI) + rnd(o.seed * 3 + i) * 0.16);
      ctx.lineWidth = edge ? w + 11 : w;
      ctx.beginPath();
      ctx.moveTo(a[0] + j(i, 0), a[1] + j(i, 1));
      ctx.lineTo(a[0] + (b[0] - a[0]) * z + j(i + 1, 0), a[1] + (b[1] - a[1]) * z + j(i + 1, 1));
      ctx.stroke();
    }
  };
  const flush = () => {
    for (const o of strokes) ink(o, true);
    for (const o of strokes) ink(o, false);
    strokes.length = 0;
  };
  /** A straight line the way a hand draws one: nearly. */
  const near = (x0: number, y0: number, x1: number, y1: number, seed = 1, bow = 0): P => {
    const n = Math.max(3, Math.round(Math.hypot(x1 - x0, y1 - y0) / 42));
    return Array.from({ length: n + 1 }, (_, i) => {
      const q = i / n;
      const d = (rnd(seed * 11 + i) - 0.5) * 7 + Math.sin(q * Math.PI) * bow;
      const len = Math.hypot(x1 - x0, y1 - y0) || 1;
      return [x0 + (x1 - x0) * q - ((y1 - y0) / len) * d, y0 + (y1 - y0) * q + ((x1 - x0) / len) * d];
    });
  };
  const ring = (x: number, y: number, rx: number, ry: number, seed: number, turns = 1.12): P =>
    Array.from({ length: Math.round(34 * turns) }, (_, i) => {
      const a = -2.3 * dir * -1 + (i / 33) * Math.PI * 2 * dir;
      const g = 1 + i * 0.003 + (rnd(seed + Math.floor(i / 3)) - 0.5) * 0.045;
      return [x + Math.cos(a) * rx * g, y + Math.sin(a) * ry * g];
    });
  const scribble = (x: number, y: number, w: number, hh: number, seed: number, step = 15): P => {
    const n = Math.max(3, Math.round(w / step));
    return Array.from({ length: n * 2 + 1 }, (_, i) => [x - w / 2 + (i / (n * 2)) * w + (rnd(seed + i) - 0.5) * 7, y + (i % 2 ? -1 : 1) * hh * (0.44 + rnd(seed * 2 + i) * 0.07)]);
  };
  /** Words in handwriting, written from their first letter to their last; each word sits a little its own way. */
  const write = (text: string, x: number, y: number, size: number, color: string, q: number, o: { align?: 'start' | 'centre' | 'end'; seed?: number } = {}) => {
    if (q <= 0) return 0;
    font('H', size);
    const words = rtl ? text.split(' ').reduce<string[]>((a, w) => (a.length && !k.HEB.test(w) && !k.HEB.test(a[a.length - 1]) ? [...a.slice(0, -1), `${a[a.length - 1]} ${w}`] : [...a, w]), []) : text.split(' ');
    const space = wide(' ');
    const ws = words.map(wide);
    const all = ws.reduce((a, b) => a + b, 0) + space * (ws.length - 1);
    const begin = o.align === 'centre' ? x - dir * (all / 2) : o.align === 'end' ? x - dir * all : x;
    const tall = cap(text);
    for (const edge of [true, false]) {
      let at = begin;
      let done = 0;
      words.forEach((w, i) => {
        const part = cl((q * all - done) / ws[i]);
        const a = at;
        at += dir * (ws[i] + space);
        done += ws[i] + space;
        if (part <= 0) return;
        ctx.save();
        // The pen's front is slanted, like the writing.
        const [f0, f1] = [-30 + (ws[i] + 60) * gone * 1.02, -30 + (ws[i] + 60) * part];
        ctx.beginPath();
        ctx.moveTo(a + dir * f0, y - size * 1.2);
        ctx.lineTo(a + dir * (f1 + (part < 1 ? 18 : 30)), y - size * 1.2);
        ctx.lineTo(a + dir * (f1 - (part < 1 ? 18 : -30)), y + size * 1.2);
        ctx.lineTo(a + dir * f0, y + size * 1.2);
        ctx.clip();
        ctx.translate(a + dir * (ws[i] / 2) + wob(i * 7 + (o.seed || 0)) * 2.4, y + (rnd(i * 3 + (o.seed || 0)) - 0.5) * size * 0.05 + wob(i * 5 + 9) * 2);
        ctx.rotate(((rnd(i * 5 + (o.seed || 0)) - 0.5) * 2.4 + wob(i * 11) * 0.5) * (Math.PI / 180));
        ctx.textAlign = 'center';
        font('H', size);
        ctx.lineJoin = 'round';
        // A little weight of the same colour: a marker, not a ball pen.
        ctx.lineWidth = size * 0.042 + (edge ? 13 : 0);
        ctx.strokeStyle = edge ? EDGE : color;
        ctx.strokeText(k.own(w), 0, tall / 2);
        if (!edge) {
          ctx.fillStyle = color;
          ctx.fillText(k.own(w), 0, tall / 2);
        }
        ctx.restore();
      });
    }
    return all;
  };
  const lines = (text: string, x: number, y: number, size: number, max: number, rows: number, tall: number, color: string, from: number, per: number, align: 'start' | 'centre' = 'start') => {
    const f = fit('H', text, size, max, rows, tall, 1.02);
    font('H', f.size);
    const ws = f.rows.map(wide);
    let at = from;
    f.rows.forEach((r, i) => {
      const len = Math.max(0.12, (ws[i] / 1000) * per);
      write(r, x, y + (i - (f.rows.length - 1) / 2) * f.lead, f.size, color, (t - at) / len, { align, seed: i * 17 + 3 });
      at += len * 0.92;
    });
    return { end: at, wide: Math.max(...ws), size: f.size, tall: f.rows.length * f.lead };
  };

  if (s.kind === 'counter') {
    const top = s.label ? h - 150 : h;
    const ps = pieces(s.value);
    let size = 420;
    const lay = () => {
      let x = 0;
      const o = ps.map((p) => {
        const small = p.digit < 0 && p.text.length > 2;
        font('H', size * (small ? 0.6 : 1));
        const w = wide(p.text);
        const at = x;
        x += w + size * (small ? 0.1 : 0.02);
        return { ...p, x: at, w, z: small ? 0.6 : 1 };
      });
      return { o, w: x };
    };
    let L = lay();
    for (; (L.w > 740 || (font('H', size), cap('0') > top * 0.52)) && size > 40; size *= 0.97) L = lay();
    const y = top / 2 + 6;
    L.o.forEach((p, i) => {
      const d = p.digit >= 0 ? String(((Math.round(wheel(p.digit, i, 0.05, 1.05)) % 10) + 10) % 10) : p.text;
      const pop = 1 + 0.16 * (1 - spring(t - 1.15 - i * 0.02, 2.4, 0.4)) * (t > 1.15 ? 1 : 0);
      write(d, 500 - L.w / 2 + p.x + p.w / 2, y + (rnd(i + 2) - 0.5) * size * 0.06, size * p.z * pop, p.digit >= 0 || /[.,]/.test(p.text) ? WHITE : HOT, (t - i * 0.07) / 0.16, { align: 'centre', seed: i });
    });
    font('H', size);
    const rx = Math.min(470, L.w / 2 + 70);
    line(ring(500, y, rx, Math.min(top * 0.44, cap('0') * 0.95), 5, 1.16), 13, HOT, (t - 1.15) / 0.42, 3);
    if (s.label) lines(s.label, 500, h - 74, 104, FULL - 40, 1, 200, WHITE, 0.45, 0.8, 'centre');
  } else if (s.kind === 'part') {
    const cols = s.of <= 10 ? s.of : Math.ceil(Math.sqrt(s.of * 2.4));
    const rows = Math.ceil(s.of / cols);
    const two = s.label.length > 12;
    const body = h - (two ? 250 : 140);
    const cw = FULL / cols;
    const rh = body / rows;
    const z = Math.min(cw / 1.0, rh / 1.75);
    const w = Math.max(3.5, Math.min(12, z * 0.065));
    for (let i = 0; i < s.of; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const inRow = Math.min(cols, s.of - row * cols);
      const x = S + dir * ((col + 0.5) * cw + ((cols - inRow) * cw) / 2);
      const y = rh * (row + 0.5) + 6;
      const from = (i / s.of) * 0.6;
      const at = 0.8 + (i / Math.max(1, s.n)) * 0.65;
      const hot = i < s.n && t > at;
      const color = hot ? HOT : WHITE;
      const q = (t - from) / 0.18;
      const up = hot ? out((t - at) / 0.25) : 0;
      // The ones that count throw their hands up.
      const arm = 0.16 - 0.5 * up;
      const jump = hot ? -Math.sin(cl((t - at) / 0.3) * Math.PI) * z * 0.16 : 0;
      const p = (a: number, b: number) => [x + a * z, y + b * z + jump];
      const head = Array.from({ length: 13 }, (_, n) => p(Math.cos((n / 12) * 6.5 - 1.5) * 0.19, -0.5 + Math.sin((n / 12) * 6.5 - 1.5) * 0.2));
      line(head, w, color, q * 2, i);
      line([p(0, -0.29), p(0.01, 0), p(0, 0.3)], w, color, q * 2 - 0.5, i + 1);
      line([p(-0.3, arm), p(0, -0.14), p(0.3, arm)], w, color, q * 2 - 0.8, i + 2);
      line([p(-0.2, 0.74), p(0, 0.3), p(0.21, 0.73)], w, color, q * 2 - 1, i + 3);
    }
    lines(`${s.n} ${rtl ? 'מתוך' : 'out of'} ${s.of}${s.label ? ` ${s.label}` : ''}`, 500, h - (two ? 124 : 72), two ? 124 : 110, FULL - 20, two ? 2 : 1, two ? 236 : 200, WHITE, 0.7, 0.8, 'centre');
  } else if (s.kind === 'bars') {
    let top = 10;
    if (s.title) {
      const r = lines(s.title, S, 62, 108, FULL - 20, 1, 130, WHITE, 0, 0.7);
      line(near(S, 118, S + dir * r.wide, 114, 2, 5), 9, HOT, (t - r.end) / 0.25, 2);
      top = 150;
    }
    const max = Math.max(...s.items.map((x) => x.value)) || 1;
    const row = (h - top) / s.items.length;
    s.items.forEach((it, i) => {
      const y = top + row * i;
      const from = 0.2 + i * 0.2;
      const win = it.value === max;
      const places = (String(it.value).split('.')[1] || '').length;
      const full = `${commas(it.value, places)}${unitOf(s.unit)}`;
      const size = Math.min(76, row * 0.5);
      const v = fit('H', full, size * 1.08, 300, 1);
      const vw = wide(full);
      const q = out((t - from) / 0.7);
      const color = win ? HOT : WHITE;
      const n = fit('H', it.label, size, FULL - vw - 50, 1);
      write(it.label, S, y + row * 0.27, n.size, WHITE, (t - from) / 0.3, { seed: i * 9 });
      const w = Math.max(30, (FULL - 20) * (it.value / max));
      const hh = row * 0.3;
      const yy = y + row * 0.7;
      // A box, and the hatching of a hand in a hurry inside it.
      const x0 = S;
      const x1 = S + dir * w;
      line([...near(x0, yy - hh / 2, x1, yy - hh / 2, i + 1), ...near(x1, yy - hh / 2, x1, yy + hh / 2, i + 2), ...near(x1, yy + hh / 2, x0, yy + hh / 2, i + 3), ...near(x0, yy + hh / 2, x0, yy - hh / 2, i + 4)], 7, color, q * 1.1, i);
      const zig = scribble((x0 + x1) / 2, yy, w - 22, hh - 12, i + 5, win ? 13 : 24);
      line(rtl ? zig.slice().reverse() : zig, win ? 8 : 5, color, (t - from - 0.35) / 0.6, i + 6);
      write(`${commas(it.value * cl((t - from) / 0.9), places)}${unitOf(s.unit)}`, E, y + row * 0.27, v.size, color, (t - from - 0.1) / 0.2, { align: 'end', seed: i * 5 });
    });
  } else if (s.kind === 'versus') {
    let top = 0;
    if (s.title) {
      const r = lines(s.title, 500, 62, 104, FULL - 20, 1, 130, WHITE, 0, 0.7, 'centre');
      line(near(500 + dir * (-r.wide / 2), 118, 500 + dir * (r.wide / 2), 114, 2, 5), 9, HOT, (t - r.end) / 0.25, 2);
      top = 140;
    }
    // Room above for the crown.
    const crown = s.win && !s[s.win].text;
    if (!s.title && crown) top = 80;
    const hh = h - top;
    line(near(500, top + 24, 497, h - 20, 8, 8), 9, 'rgba(255,255,255,0.9)', (t - 0.1) / 0.3, 8);
    for (const id of ['a', 'b'] as const) {
      const it = s[id];
      const d = (id === 'a' ? -1 : 1) * dir;
      const x = 500 + d * 246;
      const from = id === 'a' ? 0.12 : 0.5;
      // The ring and the cross go on what is different, when there is such a line.
      const ny = top + hh * (it.text ? 0.6 : 0.5);
      const won = s.win === id;
      const color = won && t > 1.05 ? HOT : WHITE;
      if (it.text) lines(it.name, x, top + hh * 0.16, 104, 400, 1, hh * 0.3, WHITE, from, 0.4, 'centre');
      const r = it.text ? lines(it.text, x, ny, 128, 380, 3, hh * 0.5, color, from + 0.2, 0.5, 'centre') : lines(it.name, x, ny, 150, 400, 2, hh * 0.46, color, from, 0.6, 'centre');
      const [rx, ry] = [Math.min(226, r.wide / 2 + 44), Math.min(hh * (it.text ? 0.34 : 0.27), r.tall * 0.5 + 26)];
      if (won) {
        line(ring(x, ny, rx, ry, 6), 12, HOT, (t - 1.05) / 0.4, 6);
        // And a crown, a little off.
        const cy = ny - ry - 16;
        if (crown) line([[x - 54, cy], [x - 66, cy - 58], [x - 28, cy - 28], [x, cy - 74], [x + 30, cy - 28], [x + 66, cy - 60], [x + 54, cy], [x - 56, cy + 3]], 9, HOT, (t - 1.7) / 0.35, 9);
      } else if (s.win) {
        line(near(x - rx * 0.86, ny - ry * 0.7, x + rx * 0.86, ny + ry * 0.7, 3, 6), 13, HOT, (t - 1.05) / 0.16, 11);
        if (!it.text) line(near(x + rx * 0.84, ny - ry * 0.72, x - rx * 0.84, ny + ry * 0.68, 4, -6), 13, HOT, (t - 1.52) / 0.16, 12);
      }
    }
  } else if (s.kind === 'checklist') {
    let top = 6;
    if (s.title) {
      const r = lines(s.title, S, 64, 112, FULL - 20, 1, 130, WHITE, 0, 0.7);
      line(near(S, 122, S + dir * r.wide, 118, 2, 5), 9, HOT, (t - r.end) / 0.25, 2);
      top = 146;
    }
    const row = (h - top) / s.items.length;
    s.items.forEach((text, i) => {
      const from = due(i);
      const y = top + row * (i + 0.5);
      const r = Math.min(36, row * 0.3);
      // The last tick closes the list, so it is the big one.
      const b = i === s.items.length - 1 ? 1.45 : 1;
      const x = S + dir * (r + 12);
      line([[x - r, y - r + 3], [x + r, y - r], [x + r + 2, y + r - 2], [x - r + 2, y + r], [x - r - 2, y - r - 2]], 7, WHITE, (t - from + 0.22) / 0.2, i + 1);
      lines(text, S + dir * (r * 2 + 62), y, row * 0.74, FULL - r * 2 - 76, 2, row, WHITE, from - 0.05, 0.55);
      line([[x - r * 0.75 * b, y - r * 0.15], [x - r * 0.35, y + r * 0.3], [x - r * 0.05, y + r * 0.7], [x + r * 0.6, y - r * 0.5 * b], [x + r * 1.4 * b, y - r * 1.5 * b]], 14 * b, HOT, (t - from - 0.14) / 0.2, i + 20);
    });
  } else if (s.kind === 'name') {
    const f = fit('H', s.name, 230, FULL - 120, 1);
    font('H', f.size);
    const y = s.role ? h * 0.33 : h * 0.46;
    const r = lines(s.name, S, y, f.size, FULL - 100, 1, h, WHITE, 0.05, 0.6);
    font('H', r.size);
    const u = y + cap(s.name) / 2 + 30;
    line(near(S - dir * 6, u, S + dir * (r.wide + 20), u - 8, 3, 7), 13, HOT, (t - r.end) / 0.25, 3);
    line(near(S + dir * (r.wide + 4), u + 16, S + dir * (r.wide * 0.3), u + 20, 5, -5), 9, HOT, (t - r.end - 0.2) / 0.2, 5);
    if (s.role) lines(s.role, S, h * 0.8, 92, FULL - 20, 1, 200, WHITE, 0.4, 0.5);
  } else {
    const q = s as Extract<AnimSpec, { kind: 'title' | 'quote' }>;
    const by = q.kind === 'quote' && q.by ? q.by : '';
    const rows = k.lay.rows!;
    const words = rows.map((r) => r.split(' '));
    const count = words.flat().length;
    const body = h - (by ? 110 : 30);
    const row = body / rows.length;
    const pace = q.kind === 'quote' ? Math.min(0.26, Math.max(0.09, (k.dur - 1.9) / count)) : 0.15;
    let size = row * 1.0;
    for (const r of rows) size = Math.min(size, fit('H', r, size, FULL - 30, 1).size);
    let i = 0;
    let after: (() => void) | null = null;
    rows.forEach((r, ri) => {
      font('H', size);
      const space = wide(' ');
      const all = words[ri].reduce((n, w) => n + wide(w), 0) + space * (words[ri].length - 1);
      let x = 500 - dir * (all / 2);
      const y = 12 + row * (ri + 0.5);
      for (const w of words[ri]) {
        font('H', size);
        const ww = wide(w);
        const hot = i === k.lay.hot;
        write(w, x, y, size, hot ? HOT : WHITE, (t - i * pace) / Math.max(0.12, pace * 1.1), { seed: i * 3 });
        if (hot) {
          const px = x + dir * (ww / 2);
          const tall = cap(w);
          const at = 0.1 + count * pace;
          after = () => {
            if (q.kind === 'quote') {
              line(near(px - dir * (ww / 2 + 10), y + tall / 2 + 20, px + dir * (ww / 2 + 10), y + tall / 2 + 14, 4, 6), 12, HOT, (t - at) / 0.22, 4);
              line(near(px + dir * (ww / 2), y + tall / 2 + 34, px - dir * (ww / 2 - 20), y + tall / 2 + 36, 6, -4), 8, HOT, (t - at - 0.2) / 0.2, 6);
            } else line(ring(px, y, ww / 2 + 44, tall / 2 + 40, 5), 13, HOT, (t - at) / 0.4, 5);
          };
        }
        x += dir * (ww + space);
        i++;
      }
    });
    (after as (() => void) | null)?.();
    if (by) lines(by, 500, h - 46, 72, FULL - 60, 1, 120, WHITE, 0.3 + count * pace, 0.5, 'centre');
  }
  flush();
}
