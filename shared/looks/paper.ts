// "Paper": everything is cut by hand out of paper and laid on the picture, moved twelve times a second as stop motion
// is. Newspaper serif, scissor edges, hard shadows, a felt marker. No gradients, no glow, nothing glides.
import type { AnimSpec } from '../anim';
import type { AnimKit } from '../animKit';

export function paper(k: AnimKit, s: AnimSpec) {
  const { ctx, h, c, lay, rtl, dir, cl, both, rnd, tint, on, font, wide, fit, word, rowsAt, group, poly, pieces, wheel, commas, unitOf, due } = k;
  // On twos: the whole scene holds still between steps.
  const t = Math.floor(k.t * 12 + 1e-6) / 12;
  const beat = Math.floor(k.t * 5 + 1e-6);
  const BONE = '#F4ECDC';
  const INK = '#17130F';
  const HOT = c.primary;
  const TWO = c.accent;
  const M = 46;
  const S = rtl ? 1000 - M : M;
  const FULL = 1000 - M * 2;

  /** The fibre of the paper: one small tile of grain, made once. */
  const grain = (() => {
    const g = globalThis as any;
    if (!g.__animGrain) {
      const q = document.createElement('canvas');
      q.width = q.height = 220;
      const x = q.getContext('2d')!;
      const d = x.createImageData(220, 220);
      for (let i = 0; i < 220 * 220; i++) {
        const v = rnd(i * 1.37) * 0.6 + rnd((i % 220) * 3.1 + Math.floor(i / 660) * 71) * 0.4;
        d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = v > 0.5 ? 255 : 0;
        d.data[i * 4 + 3] = Math.abs(v - 0.5) * 62;
      }
      x.putImageData(d, 0, 0);
      g.__animGrain = q;
    }
    return ctx.createPattern(g.__animGrain, 'repeat')!;
  })();

  /** The outline of a piece: scissors leave long straight cuts, tearing leaves a ragged line. */
  const edge = (w: number, hh: number, seed: number, torn: string, rough: number) => {
    const pts: number[][] = [];
    const side = (x0: number, y0: number, x1: number, y1: number, name: string, n: number) => {
      const tear = torn.includes(name);
      const len = Math.hypot(x1 - x0, y1 - y0);
      const m = tear ? Math.max(6, Math.round(len / 11)) : Math.max(1, Math.round(len / 260));
      const [nx, ny] = [(y1 - y0) / len, -(x1 - x0) / len];
      for (let i = 0; i < m; i++) {
        const q = i / m;
        const d = tear ? (rnd(seed * 31 + n * 97 + i) - 0.5) * 15 + Math.sin(i * 0.45 + seed) * 5 : (rnd(seed * 17 + n * 53 + i) - 0.5) * rough;
        pts.push([x0 + (x1 - x0) * q + nx * d, y0 + (y1 - y0) * q + ny * d]);
      }
    };
    const [a, b] = [w / 2, hh / 2];
    side(-a, -b, a, -b, 't', 1);
    side(a, -b, a, b, 'r', 2);
    side(a, b, -a, b, 'b', 3);
    side(-a, b, -a, -b, 'l', 4);
    return pts;
  };
  /** One piece of paper: it is slapped down in three steps, lies there, and is pulled off. */
  const scrap = (x: number, y: number, w: number, hh: number, o: { color?: string; seed: number; rot?: number; torn?: string; from?: number; rough?: number; order?: number; lift?: number }, f?: () => void) => {
    const from = o.from ?? 0;
    const age = t - from;
    if (age < -0.001) return;
    const step = Math.floor(age * 12 + 0.01);
    const up = [1.5, 0.75, 0.22][step] || 0;
    const off = Math.floor(cl((k.t - (k.dur - 0.42 - (o.order || 0) * 0.03)) / 0.34) * 4) / 4;
    if (off >= 1) return;
    const rot = (o.rot ?? (rnd(o.seed * 7) - 0.5) * 3) + up * (rnd(o.seed) > 0.5 ? 9 : -9) + off * (rnd(o.seed + 3) > 0.5 ? 34 : -34) + (rnd(beat + o.seed * 13) - 0.5) * 0.35;
    group(x, y + up * -34 - off * 20, { rot, sx: (1 + Math.min(0.2, up * 0.16)) * (1 - off * off * 0.96) }, () => {
      const pts = edge(w, hh, o.seed, o.torn || '', o.rough ?? 9);
      const far = 5 + up * 30 + (o.lift || 0);
      poly(pts.map(([a, b]) => [a + far * 0.8, b + far]));
      ctx.fillStyle = `rgba(10,8,6,${0.36 - up * 0.14})`;
      ctx.fill();
      const color = o.color || BONE;
      if (o.torn) {
        // Torn paper shows its white inside along the tear.
        poly(pts);
        ctx.fillStyle = tint(color, '#FFFFFF', 0.72);
        ctx.fill();
        poly(edge(w - 9, hh - 9, o.seed + 0.5, o.torn, o.rough ?? 9));
      } else poly(pts);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.fillStyle = grain;
      ctx.fill();
      f?.();
    });
  };
  /** A line of a fat felt marker, drawn up to `q` of its length. */
  const marker = (pts: number[][], width: number, color: string, q: number, seed = 1) => {
    if (q <= 0) return;
    const lens = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
    let left = lens.reduce((a, b) => a + b, 0) * cl(q);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = color;
    for (let i = 0; i < lens.length && left > 0; i++) {
      const z = Math.min(1, left / lens[i]);
      left -= lens[i];
      ctx.lineWidth = width * (0.86 + rnd(seed * 9 + i) * 0.28);
      ctx.beginPath();
      ctx.moveTo(pts[i][0], pts[i][1]);
      ctx.lineTo(pts[i][0] + (pts[i + 1][0] - pts[i][0]) * z, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * z);
      ctx.stroke();
    }
    ctx.restore();
  };
  const ring = (x: number, y: number, rx: number, ry: number, seed: number) =>
    Array.from({ length: 34 }, (_, i) => {
      const a = -2.1 + (i / 33) * Math.PI * 2.16;
      const g = 1 + i * 0.0035 + (rnd(seed + Math.floor(i / 4)) - 0.5) * 0.05;
      return [x + Math.cos(a) * rx * g, y + Math.sin(a) * ry * g];
    });
  /** A highlighter under some words: a fat flat line with rough ends, in strokes of the hand. */
  const glow = (x: number, y: number, w: number, hh: number, color: string, q: number, seed: number) => {
    if (q <= 0) return;
    const ww = w * cl(q);
    const x0 = rtl ? x - ww : x;
    ctx.fillStyle = color;
    poly([[x0 - 7, y - hh * 0.44 + rnd(seed) * 6], [x0 + ww + 5, y - hh * 0.5], [x0 + ww + 10 * rnd(seed + 2), y + hh * 0.46], [x0 - 4, y + hh * 0.5 - rnd(seed + 1) * 6]]);
    ctx.fill();
  };
  const tape = (x: number, y: number, rot: number, w = 128) =>
    group(x, y, { rot }, () => {
      const pts: number[][] = [[-w / 2, -19], [w / 2, -19]];
      for (let i = 0; i < 6; i++) pts.push([w / 2 + (i % 2 ? 0 : 7), -19 + (i + 1) * 6.3]);
      for (let i = 0; i < 6; i++) pts.push([-w / 2 - (i % 2 ? 0 : 7), 19 - (i + 1) * 6.3]);
      poly(pts);
      ctx.fillStyle = 'rgba(236,214,150,0.82)';
      ctx.fill();
      ctx.fillStyle = grain;
      ctx.fill();
    });
  /** A strip with one line of words on it; returns its width. */
  const strip = (x: number, y: number, text: string, size: number, o: { seed: number; from: number; color?: string; max?: number; face?: 'S' | 'B'; rot?: number; anchor?: 'start' | 'centre'; hot?: boolean; order?: number }) => {
    const face = o.face || 'S';
    const f = fit(face, text, size, (o.max || FULL) - 56, 1);
    const w = wide(f.rows[0]) + 56;
    const hh = f.size * 1.34;
    const cx = o.anchor === 'centre' ? x : x + dir * (w / 2);
    const color = o.color || BONE;
    scrap(cx, y, w, hh, { seed: o.seed, from: o.from, color, rot: o.rot, order: o.order }, () => {
      font(face, f.size);
      if (o.hot) glow(dir * -(w / 2 - 20), 2, w - 40, hh * 0.66, HOT, (t - o.from - 0.25) / 0.34, o.seed);
      word(f.rows[0], 0, 0, o.hot && t - o.from > 0.4 ? on(HOT) : on(color), 'center');
    });
    return w;
  };

  if (s.kind === 'counter') {
    const top = s.label ? h - 122 : h;
    const ps = pieces(s.value);
    let size = 330;
    const gap = 12;
    const set = () => {
      let x = 0;
      const o = ps.map((p) => {
        const word0 = p.digit < 0 && p.text.length > 1;
        font('S', size * (word0 ? 0.56 : 1));
        const small = /^[.,]$/.test(p.text);
        const w = wide(p.digit >= 0 ? '0' : p.text) + size * (small ? 0.08 : 0.24);
        const at = x;
        x += w + gap;
        return { ...p, x: at, w, small, word0 };
      });
      return { o, w: x - gap };
    };
    let L = set();
    for (; (L.w > FULL || size * 0.98 > top - 50) && size > 40; size *= 0.97) L = set();
    const colors = [BONE, HOT, INK, BONE, TWO, BONE, HOT];
    let card = 0;
    for (const i of L.o.keys()) {
      const p = L.o[i];
      const x = 500 - L.w / 2 + p.x + p.w / 2;
      const y = top / 2 + (rnd(i * 5 + 2) - 0.5) * 26;
      const color = p.digit < 0 ? HOT : colors[card++ % colors.length];
      if (p.small) {
        // A point is a square bit; a comma has a tail.
        const z = size * 0.17;
        if (p.text === ',') scrap(x - z * 0.25, top / 2 + size * 0.5, z * 0.62, z * 1.25, { seed: 44 + i, from: 0.1 + i * 0.07, color: INK, rough: 4, rot: 24, order: i });
        scrap(x, top / 2 + size * 0.36, z, z, { seed: 40 + i, from: 0.1 + i * 0.07, color: INK, rough: 4, rot: 3, order: i });
        continue;
      }
      scrap(x, y, p.w, size * (p.word0 ? 0.72 : 1.02), { seed: 11 + i * 3, from: i * 0.08, color, rot: (rnd(i * 3 + 1) - 0.5) * 9, rough: 14, order: i }, () => {
        font('S', size * (p.word0 ? 0.56 : 1));
        // A new card in the same hand at every step, until the right one.
        const d = p.digit >= 0 ? ((Math.round(wheel(p.digit, i, 0.1 + i * 0.03, 1.1)) % 10) + 10) % 10 : 0;
        word(p.digit >= 0 ? String(d) : p.text, 0, 0, on(color), 'center');
      });
    }
    if (s.label) {
      strip(500, h - 70, s.label, 72, { seed: 5, from: 0.5, anchor: 'centre', rot: -1.2 });
      font('S', 72);
      const w = Math.min(FULL - 60, wide(s.label));
      marker([[500 + dir * (-w / 2), h - 20], [500 - dir * w * 0.1, h - 27], [500 + dir * (w / 2), h - 18]], 11, HOT, k.t > k.dur - 0.45 ? 0 : (t - 1.3) / 0.3);
    }
  } else if (s.kind === 'part') {
    const cols = s.of <= 10 ? Math.ceil(s.of / (s.of > 6 ? 2 : 1)) : Math.ceil(Math.sqrt(s.of * 2.6));
    const lines = Math.ceil(s.of / cols);
    const body = h - 126;
    const cw = FULL / cols;
    const rh = body / lines;
    const z = Math.min(cw / 1.05, rh / 1.72);
    // Paper people, all cut from the same sheet; the ones that count get the colour.
    for (let i = 0; i < s.of; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const inRow = Math.min(cols, s.of - row * cols);
      const x = S + dir * ((col + 0.5) * cw + ((cols - inRow) * cw) / 2);
      const y = rh * (row + 0.5);
      const from = 0.02 + (i / s.of) * 0.5;
      const turn = 0.75 + (i / Math.max(1, s.n)) * 0.6;
      const hot = i < s.n && t >= turn;
      const age = t - (hot ? turn : from);
      if (age < 0 || k.t > k.dur - 0.38 + (i / s.of) * 0.16) continue;
      const pop = age < 0.08 ? 1.28 : age < 0.16 ? 0.94 : 1;
      group(x, y, { rot: (rnd(i * 3.3) - 0.5) * 9 + (rnd(beat + i) - 0.5) * 0.8, sx: pop * (hot ? 1.06 : 0.94) }, () => {
        const r = z * 0.25;
        const body0 = [[-0.13, -0.2], [-0.36, -0.13], [-0.52, 0.36], [-0.39, 0.41], [-0.25, 0.1], [-0.27, 0.8], [-0.05, 0.8], [0, 0.38], [0.05, 0.8], [0.27, 0.8], [0.25, 0.1], [0.39, 0.41], [0.52, 0.36], [0.36, -0.13], [0.13, -0.2]].map(([a, b], n) => [a * z + (rnd(i * 9 + n) - 0.5) * z * 0.06, b * z]);
        const head = Array.from({ length: 9 }, (_, n) => [Math.cos((n / 9) * 6.283) * r * (0.93 + rnd(i * 5 + n) * 0.16), -0.46 * z + Math.sin((n / 9) * 6.283) * r * (0.95 + rnd(i * 7 + n) * 0.14)]);
        const put = (d: number, color: string | CanvasPattern) => {
          ctx.fillStyle = color;
          for (const q of [body0, head]) {
            poly(q.map(([a, b]) => [a + d * 0.8, b + d]));
            ctx.fill();
          }
        };
        put(z * 0.055, 'rgba(10,8,6,0.36)');
        put(0, hot ? HOT : BONE);
        put(0, grain);
      });
    }
    strip(500, h - 62, `${s.n} ${rtl ? 'מתוך' : 'out of'} ${s.of}${s.label ? ` ${s.label}` : ''}`, 76, { seed: 8, from: 0.55, anchor: 'centre', rot: 0.9 });
  } else if (s.kind === 'bars') {
    let top = 20;
    if (s.title) {
      strip(S, 62, s.title, 76, { seed: 3, from: 0, rot: dir * 1.4 });
      top = 138;
    }
    const max = Math.max(...s.items.map((x) => x.value)) || 1;
    const row = (h - top - 10) / s.items.length;
    s.items.forEach((it, i) => {
      const y = top + row * (i + 0.5);
      const from = 0.2 + i * 0.16;
      const q = cl(Math.ceil(cl((t - from) / 0.5) * 6) / 6);
      if (t < from) return;
      const hh = row * 0.8;
      const win = it.value === max;
      const color = win ? HOT : i % 2 ? BONE : tint(BONE, TWO, 0.32);
      const places = (String(it.value).split('.')[1] || '').length;
      const val = `${commas(it.value, places)}${unitOf(s.unit)}`;
      const vf = fit('S', val, hh * 0.66, 300, 1);
      const vw = wide(val) + 44;
      const w = Math.max(70, (FULL - vw - 8) * (it.value / max)) * q;
      const x = S + dir * (w / 2);
      const lf = fit('B', it.label, hh * 0.42, FULL - vw - 50, 1);
      font('B', lf.size);
      const lw = wide(it.label);
      const fits = lw + 44 < w || q < 1;
      scrap(x, y, w, hh, { seed: 20 + i, from, color, rot: 0, torn: rtl ? 'l' : 'r', rough: 12, order: i }, () => {
        if (fits && q >= 0.99) {
          font('B', lf.size);
          word(it.label, dir * -(w / 2 - 22), 0, on(color));
        }
      });
      if (q < 0.99) return;
      // What does not fit on its own strip sits on a small tag beside it.
      let at = w + 12;
      if (!fits) {
        scrap(S + dir * (at + lw / 2 + 18), y, lw + 36, hh * 0.62, { seed: 60 + i, from: from + 0.5, rot: 0, order: i }, () => (font('B', lf.size), word(it.label, 0, 0, INK, 'center')));
        at += lw + 48;
      }
      scrap(S + dir * (at + vw / 2), y, vw, hh * 0.86, { seed: 80 + i, from: from + 0.5, color: INK, rot: (rnd(i + 4) - 0.5) * 5, order: i }, () => (font('S', vf.size), word(val, 0, 0, BONE, 'center')));
    });
  } else if (s.kind === 'versus') {
    let top = 8;
    if (s.title) top = 100;
    const w = 486;
    // The one that loses slips down a little: that stays inside the box too, or it would touch what is under it.
    const hh = h - top - (s.win ? 66 : 30);
    const y = top + hh / 2 + 6;
    const done = s.win ? cl((t - 1.05) / 0.3) : 0;
    const gone = k.t > k.dur - 0.45;
    for (const id of (s.win === 'a' ? ['b', 'a'] : ['a', 'b']) as ('a' | 'b')[]) {
      const it = s[id];
      const won = s.win === id;
      // First the old one is struck out, both, then the new one is marked.
      const lost = s.win && !won ? cl((t - 0.72) / 0.24) : 0;
      const d = (id === 'a' ? -1 : 1) * dir;
      const x = 500 + d * 246;
      const color = id === 'a' ? BONE : tint(BONE, TWO, 0.28);
      scrap(x, y + lost * 12, w, hh, { seed: id === 'a' ? 31 : 37, from: id === 'a' ? 0 : 0.17, color, torn: d < 0 ? 'rb' : 'lb', rot: d * -1.1 + lost * d * 2.5, order: id === 'a' ? 0 : 1, lift: won ? 8 * done : 0 }, () => {
        // Room for the badge between them.
        const vs = s.win ? 0 : 1;
        ctx.translate(d * 26 * vs, 0);
        const f = fit('S', it.name, it.text ? 104 : 128, w - 76 - 70 * vs, it.text ? 1 : 2, hh * 0.5, 0.96);
        const ny = it.text ? -hh * 0.27 : 0;
        font('S', f.size);
        if (it.text) rowsAt(f, 0, ny, INK, 'center');
        // The mark goes on what is different, not on the word "after".
        const [face, m, my] = it.text ? (['B', fit('B', it.text, 92, w - 70 - 60 * vs, 3, hh * 0.52, 1.02), hh * 0.18] as const) : (['S', f, 0] as const);
        font(face, m.size);
        const nw = Math.max(...m.rows.map(wide));
        if (won) m.rows.forEach((r, i) => (font(face, m.size), glow(dir * -(wide(r) / 2 + 12), my + 3 + (i - (m.rows.length - 1) / 2) * m.lead, wide(r) + 24, m.lead * 0.96, HOT, done * m.rows.length - i, 7 + i)));
        font(face, m.size);
        rowsAt(m, 0, my, won && done > 0.5 ? on(HOT) : INK, 'center');
        if (lost) {
          const [a, b] = [nw / 2 + 24, m.lead * 0.42];
          m.rows.forEach((_, i) => {
            const ly = my + (i - (m.rows.length - 1) / 2) * m.lead;
          // One stroke: the word under it is still read.
          marker([[-a, ly + b * 0.4], [-a * 0.2, ly + b * 0.05], [a, ly - b * 0.4]], 11, HOT, lost * m.rows.length - i, 3 + i);
          });
        }
      });
    }
    if (s.title) strip(500, 58, s.title, 70, { seed: 9, from: 0.3, anchor: 'centre', color: INK, rot: -1 });
    if (!s.win && t > 0.5 && !gone) scrap(500, y, 138, 128, { seed: 55, from: 0.5, color: HOT, rot: -8, rough: 20 }, () => (font('S', 82), word('VS', 0, 0, on(HOT), 'center')));
  } else if (s.kind === 'checklist') {
    const pad = s.title ? 150 : 58;
    // A page torn out of a notebook, held by two bits of tape.
    scrap(500, h / 2 + 6, 930, h - 66, { seed: 2, from: 0, torn: 't', rot: -0.7, rough: 7 }, () => {
      const H2 = (h - 66) / 2;
      const row = (h - 66 - pad - 20) / s.items.length;
      ctx.lineWidth = 2.5;
      for (let i = 0; i <= s.items.length; i++) {
        ctx.strokeStyle = 'rgba(60,110,170,0.3)';
        ctx.beginPath();
        const y = -H2 + pad + i * row;
        ctx.moveTo(-462, y);
        ctx.lineTo(462, y + 1);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(214,60,60,0.42)';
      ctx.beginPath();
      ctx.moveTo(dir * -338, -H2 + 22);
      ctx.lineTo(dir * -338, H2 - 6);
      ctx.stroke();
      if (s.title) {
        const f = fit('S', s.title, 84, 720, 1);
        font('S', f.size);
        const w = wide(s.title);
        glow(dir * -312, -H2 + pad / 2 + 14, w + 20, f.size * 0.86, HOT, (t - 0.2) / 0.34, 4);
        word(s.title, dir * -304, -H2 + pad / 2 + 10, t > 0.4 ? on(HOT) : INK);
      }
      s.items.forEach((text, i) => {
        const from = due(i);
        const y = -H2 + pad + row * (i + 0.52);
        const r = Math.min(34, row * 0.3);
        const x = dir * -400;
        ctx.strokeStyle = INK;
        ctx.lineWidth = 5;
        poly([[x - r, y - r + 2], [x + r - 1, y - r], [x + r + 1, y + r - 2], [x - r + 2, y + r]]);
        ctx.stroke();
        if (t < from) return;
        const f = fit('S', text, row * 0.56, 740, 2, row * 0.92, 1.02);
        rowsAt(f, dir * -304, y + (t - from < 0.08 ? 7 : 0), INK);
        marker([[x - r * 0.7, y - r * 0.1], [x - r * 0.1, y + r * 0.75], [x + r * 1.5, y - r * 1.35]], 15, HOT, (t - from - 0.14) / 0.2, i + 2);
      });
    });
    if (t > 0.14 && k.t < k.dur - 0.45) {
      tape(190, 42, -24);
      tape(810, 36, 19);
    }
  } else if (s.kind === 'name') {
    const y = s.role ? h * 0.37 : h / 2;
    const w = strip(S, y, s.name, 138, { seed: 4, from: 0, rot: dir * -1.3 });
    if (s.role) strip(S + dir * 44, h * 0.77, s.role, 62, { seed: 6, from: 0.22, color: HOT, face: 'B', rot: dir * 0.9, order: 1 });
    if (t > 0.3 && k.t < k.dur - 0.45) tape(S + dir * (w - 26), y - 62, dir * 32, 112);
  } else if (s.kind === 'title') {
    const rows = k.lay.rows!;
    const row = h / rows.length;
    const words = rows.map((r) => r.split(' '));
    let n = 0;
    // Each row a cutting of its own, laid one over the edge of the other.
    rows.forEach((r, i) => {
      const first = n;
      n += words[i].length;
      const hot = k.lay.hot >= first && k.lay.hot < n;
      const color = [BONE, INK, BONE][i % 3];
      const f = fit('S', r, row * 0.86, FULL - 60, 1);
      font('S', f.size);
      const w = wide(r) + 70;
      const from = i * 0.2;
      const slack = (FULL - w) / 2;
      scrap(500 + (i % 2 ? 1 : -1) * slack * 0.5 * (rnd(i + 1) * 0.6 + 0.4), row * (i + 0.5), w, f.size * 1.24, { seed: 14 + i * 5, from, color, rot: (i % 2 ? 1 : -1) * (1 + rnd(i) * 1.4), torn: i === rows.length - 1 ? 'b' : '', order: i }, () => {
        font('S', f.size);
        const space = wide(' ');
        let x = dir * -(w / 2 - 35);
        words[i].forEach((g, j) => {
          const gw = wide(g);
          const mine = hot && first + j === k.lay.hot;
          const q = mine ? (t - rows.length * 0.2 - 0.25) / 0.34 : 0;
          if (mine) glow(x - dir * 8, 3, gw + 16, f.size * 0.92, HOT, q, 3);
          word(g, x, 0, mine && q > 0.5 ? on(HOT) : on(color));
          x += dir * (gw + space);
        });
      });
    });
  } else {
    // A cutting from the paper: the line is read along with a highlighter.
    const q = s as Extract<AnimSpec, { kind: 'quote' }>;
    const ph = h - (q.by ? 96 : 26);
    scrap(500, ph / 2 + 10, 936, ph - 16, { seed: 21, from: 0, torn: 'tb', rot: 0.8, rough: 6 }, () => {
      const H2 = (ph - 16) / 2;
      // The rest of the page, as far as one sees it.
      ctx.fillStyle = 'rgba(23,19,15,0.75)';
      ctx.fillRect(-420, -H2 + 34, 840, 5);
      ctx.fillRect(-420, -H2 + 45, 840, 2);
      let f = fit('S', lay.rows![0], 96, 836, 1);
      for (const r of lay.rows!) f = fit('S', r, f.size, 836, 1);
      f = { ...f, rows: lay.rows!, lead: f.size * 1.2 };
      const rows = f.rows.map((r) => r.split(' '));
      const all = rows.flat().length;
      const span = Math.max(0.8, Math.min(k.dur - 1.9, all * 0.26));
      let n = 0;
      rows.forEach((r, i) => {
        font('S', f.size);
        const y = 20 + (i - (rows.length - 1) / 2) * f.lead;
        const line = r.join(' ');
        const a = n / all;
        // Only the line that matters: when all of it is marked, nothing is.
        const marked = rows.length === 1 || (lay.hot >= n && lay.hot < n + r.length);
        n += r.length;
        const b = n / all;
        const lit = marked ? both((t - 0.4 - a * Math.min(span, 1)) / 0.4) : 0;
        glow(dir * -424, y + 3, wide(line) + 14, f.size * 0.94, tint(HOT, '#FFFFFF', 0.18), lit, i + 2);
        word(line, dir * -418, y, lit > 0.5 ? on(tint(HOT, '#FFFFFF', 0.18)) : INK);
      });
    });
    if (q.by) strip(rtl ? 90 + 400 : 910 - 400, h - 52, q.by, 56, { seed: 13, from: 0.45, color: INK, face: 'B', anchor: 'centre', rot: -1.6, order: 1 });
  }
}
