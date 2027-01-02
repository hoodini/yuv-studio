// "Blocks": real solid things in space. Every face is turned, lit and painted by where it stands; numbers roll like
// dice, bars are towers, the loser of a comparison falls back. Matte colour, one light, one shadow.
import type { AnimSpec } from '../anim';
import type { AnimKit } from '../animKit';

export function blocks(k: AnimKit, s: AnimSpec) {
  const { ctx, t, h, c, rtl, dir, cl, out, both, spring, leave, tint, on, font, wide, cap, fit, word, rowsAt, poly, shade, pieces, wheel, commas, unitOf, due } = k;
  type V = [number, number, number];
  const HOT = c.primary;
  const TWO = c.accent;
  const WHITE = '#F7F5F0';
  const DARK = '#1B1C22';
  const RAD = Math.PI / 180;
  // The camera drifts a little all along: standing still, a solid looks like a picture of one.
  const yaw = (dir * (15 - 5 * out(t / 1.4)) + 2.6 * Math.sin(t * 0.9)) * RAD;
  const pitch = (15 + 1.5 * Math.sin(t * 0.7 + 1)) * RAD;
  const turn = (v: V, rx: number, ry: number): V => {
    const [x, y, z] = v;
    const y1 = y * Math.cos(rx) - z * Math.sin(rx);
    const z1 = y * Math.sin(rx) + z * Math.cos(rx);
    return [x * Math.cos(ry) + z1 * Math.sin(ry), y1, -x * Math.sin(ry) + z1 * Math.cos(ry)];
  };
  // World: x right, y down, z to the viewer; (0,0,0) is the middle of the drawing.
  const view = (v: V): V => {
    const a = turn(v, 0, yaw);
    return turn(a, pitch, 0);
  };
  const LIGHT: V = [-0.34 * dir, -0.68, 0.65];
  type Face = (w: number, hh: number) => void;
  interface Box { at: V; size: V; rx?: number; ry?: number; color: string; front?: Face; top?: Face; flat?: boolean; order?: number }
  const list: Box[] = [];
  const solid = (b: Box) => list.push(b);
  const paint = () => {
    const depth = (b: Box) => view(b.at)[2] + (b.order || 0);
    const boxes = list.sort((a, b) => depth(a) - depth(b));
    for (const b of boxes) {
      const [w, hh, d] = b.size.map((x) => x / 2) as V;
      if (w <= 0.2 || hh <= 0.2 || d <= 0.2) continue;
      const put = (v: V): number[] => {
        const r = turn(v, b.rx || 0, b.ry || 0);
        const q = view([r[0] + b.at[0], r[1] + b.at[1], r[2] + b.at[2]]);
        return [500 + q[0], h / 2 + q[1]];
      };
      const faces: { n: V; o: V; u: V; v: V; fw: number; fh: number; f?: Face }[] = [
        { n: [0, 0, 1], o: [-w, -hh, d], u: [w * 2, 0, 0], v: [0, hh * 2, 0], fw: w * 2, fh: hh * 2, f: b.front },
        { n: [0, 0, -1], o: [w, -hh, -d], u: [-w * 2, 0, 0], v: [0, hh * 2, 0], fw: w * 2, fh: hh * 2 },
        { n: [0, -1, 0], o: [-w, -hh, -d], u: [w * 2, 0, 0], v: [0, 0, d * 2], fw: w * 2, fh: d * 2, f: b.top },
        { n: [0, 1, 0], o: [-w, hh, d], u: [w * 2, 0, 0], v: [0, 0, -d * 2], fw: w * 2, fh: d * 2 },
        { n: [-1, 0, 0], o: [-w, -hh, -d], u: [0, 0, d * 2], v: [0, hh * 2, 0], fw: d * 2, fh: hh * 2 },
        { n: [1, 0, 0], o: [w, -hh, d], u: [0, 0, -d * 2], v: [0, hh * 2, 0], fw: d * 2, fh: hh * 2 },
      ];
      const seen = faces.map((f) => ({ ...f, m: view(turn(f.n, b.rx || 0, b.ry || 0)) })).filter((f) => f.m[2] > 0.002);
      // One soft shadow on the picture behind, from the whole shape.
      if (!b.flat) {
        ctx.save();
        shade(0.42, 34, 10 * dir, 26);
        for (const f of seen) {
          const [o, a, q] = [put(f.o), put([f.o[0] + f.u[0], f.o[1] + f.u[1], f.o[2] + f.u[2]]), put([f.o[0] + f.v[0], f.o[1] + f.v[1], f.o[2] + f.v[2]])];
          poly([o, a, [a[0] + q[0] - o[0], a[1] + q[1] - o[1]], q]);
          ctx.fillStyle = b.color;
          ctx.fill();
        }
        ctx.restore();
      }
      for (const f of seen) {
        const o = put(f.o);
        const a = put([f.o[0] + f.u[0], f.o[1] + f.u[1], f.o[2] + f.u[2]]);
        const q = put([f.o[0] + f.v[0], f.o[1] + f.v[1], f.o[2] + f.v[2]]);
        const lit = Math.max(0, f.m[0] * LIGHT[0] + f.m[1] * LIGHT[1] + f.m[2] * LIGHT[2]);
        const color = lit > 0.62 ? tint(b.color, '#FFFFFF', (lit - 0.62) * 0.55) : tint(b.color, '#0A0A12', (0.62 - lit) * 0.78);
        ctx.save();
        ctx.transform((a[0] - o[0]) / f.fw, (a[1] - o[1]) / f.fw, (q[0] - o[0]) / f.fh, (q[1] - o[1]) / f.fh, o[0], o[1]);
        ctx.beginPath();
        ctx.rect(-0.6, -0.6, f.fw + 1.2, f.fh + 1.2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.clip();
        // The edge toward the light catches it.
        ctx.fillStyle = 'rgba(255,255,255,0.3)';
        ctx.fillRect(0, 0, f.fw, 2.5);
        if (f.f) f.f(f.fw, f.fh);
        ctx.restore();
      }
    }
  };
  const drop = (from: number, i = 0, n = 1) => {
    const q = spring(t - from, 1.7, 0.62);
    return { q, o: leave(i, n) };
  };
  const slab = (x: number, y: number, z: number, w: number, hh: number, d: number, color: string, text: string, face: 'P' | 'B', o: { rx?: number; ry?: number; size?: number; lines?: number; align?: 'start' | 'centre'; order?: number } = {}) =>
    // Still lying edge-on: it has not begun, or it is gone.
    Math.abs(o.rx || 0) < 99.5 * RAD &&
    solid({
      at: [x, y, z],
      size: [w, hh, d],
      rx: o.rx,
      ry: o.ry,
      color,
      order: o.order,
      front: (fw, fh) => {
        const f = fit(face, text, o.size || fh * (face === 'P' ? 1.15 : 0.6), fw - 44, o.lines || 1, fh * (face === 'P' ? 1.5 : 0.94), face === 'P' ? 0.9 : 1.05);
        rowsAt(f, o.align === 'start' ? (rtl ? fw - 26 : 26) : fw / 2, fh / 2, on(color), o.align === 'start' ? k.start : 'center');
      },
    });
  /** How wide a slab has to be for its words. */
  const need = (text: string, face: 'P' | 'B', size: number, max: number) => {
    const f = fit(face, text, size, max - 56, 1);
    return { w: wide(f.rows[0]) + 56, size: f.size };
  };

  if (s.kind === 'counter') {
    const body = s.label ? h - 150 : h;
    const cy = (s.label ? -62 : 0) + 8;
    const ps = pieces(s.value);
    let size = 330;
    const gap = 9;
    const lay = () => {
      let x = 0;
      const o = ps.map((p) => {
        const text = p.digit < 0 && p.text.length > 1;
        font('P', size * (text ? 0.66 : 1));
        const small = /^[.,]$/.test(p.text);
        const w = small ? size * 0.13 : wide(p.digit >= 0 ? '0' : p.text) + size * 0.2;
        const at = x;
        x += w + gap;
        return { ...p, x: at, w, small, text0: text };
      });
      return { o, w: x - gap };
    };
    let L = lay();
    const tall = () => (font('P', size), cap('0') * 1.42);
    for (; (L.w > 830 || tall() > body - 110) && size > 40; size *= 0.97) L = lay();
    const hh = tall();
    L.o.forEach((p, i) => {
      const e = drop(i * 0.05, i, L.o.length);
      const x = -L.w / 2 + p.x + p.w / 2;
      // Each one comes from deep in the picture, growing, and goes back there.
      const z = Math.max(0, e.q) * (1 - e.o);
      const y = cy;
      if (p.small) {
        const r = size * 0.13 * z;
        const foot = cy + hh / 2 - size * 0.065;
        solid({ at: [x, foot, hh / 2 - r / 2], size: [r, r, r], color: TWO });
        // A comma has a tail; a point does not.
        if (p.text === ',') solid({ at: [x - r * 0.2, foot + r * 0.85, hh / 2 - r / 2], size: [r * 0.56, r * 0.8, r * 0.7], color: TWO });
        return;
      }
      if (p.digit < 0) {
        solid({ at: [x, y, 0], size: [p.w * z, hh * (p.text0 ? 0.62 : 1) * z, hh * 0.7 * z], ry: (1 - spring(t - 0.1, 1.8, 0.5)) * 160 * RAD, color: TWO, front: (w, fh) => (font('P', size * z * (p.text0 ? 0.66 : 1)), word(p.text, w / 2, fh / 2, on(TWO), 'center')) });
        return;
      }
      // A die with a new number on every face: it rolls toward the viewer until the right one is up.
      const at = wheel(p.digit, i, 0.05, 1.2);
      const q = Math.floor(at);
      const f = at - q;
      const r = both(f) * 90 * RAD;
      const num = (n: number): Face => (w, fh) => (font('P', size * z), word(String(((n % 10) + 10) % 10), w / 2, fh / 2, on(HOT), 'center'));
      solid({ at: [x, y, 0], size: [p.w * z, hh * z, hh * z], rx: -r, color: HOT, front: num(q), top: num(q + 1) });
    });
    if (s.label) {
      const n = need(s.label, 'B', 70, 860);
      const e = spring(t - 0.45, 1.7, 0.6);
      const o = leave();
      if (o < 0.9) slab(0, h / 2 - 92, 60, n.w, 104, 46, WHITE, s.label, 'B', { rx: (1 - e) * -100 * RAD + o * 100 * RAD, size: n.size });
    }
  } else if (s.kind === 'part') {
    const cols = s.of <= 5 ? s.of : s.of <= 10 ? Math.ceil(s.of / 2) : Math.ceil(Math.sqrt(s.of * 2));
    const lines = Math.ceil(s.of / cols);
    const body = h - 200;
    const step = Math.min(840 / cols, body / lines);
    const z = step * 0.8;
    for (let i = 0; i < s.of; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const inRow = Math.min(cols, s.of - row * cols);
      const x = dir * ((col - (inRow - 1) / 2) * step);
      const y = -h / 2 + 40 + (row + 0.5) * step + (body - lines * step) / 2;
      const a = spring(t - (i / s.of) * 0.4, 2, 0.62) * (1 - leave(i, s.of));
      const flip = i < s.n ? spring(t - 0.65 - (i / Math.max(1, s.n)) * 0.6, 1.5, 0.52) : 0;
      // Turning over, it shows its coloured side and comes forward.
      const q = z * a;
      solid({ at: [x, y, flip * z * 0.5], size: [q, q, q], ry: flip * 180 * RAD, color: flip > 0.5 ? HOT : WHITE });
    }
    const text = `${s.n} ${rtl ? 'מתוך' : 'out of'} ${s.of}${s.label ? ` ${s.label}` : ''}`;
    const n = need(text, 'B', 70, 860);
    const e = spring(t - 0.4, 1.7, 0.6);
    if (leave() < 0.9) slab(0, h / 2 - 84, 60, n.w, 104, 46, DARK, text, 'B', { rx: (1 - e) * -100 * RAD + leave() * 100 * RAD, size: n.size });
  } else if (s.kind === 'bars') {
    const max = Math.max(...s.items.map((x) => x.value)) || 1;
    const n = s.items.length;
    let top = -h / 2 + 34;
    if (s.title) {
      const g = need(s.title, 'B', 66, 860);
      const e = spring(t, 1.7, 0.6);
      if (leave() < 0.9) slab(0, top + 50, 40, g.w, 96, 40, DARK, s.title, 'B', { rx: (1 - e) * -100 * RAD + leave() * 100 * RAD, size: g.size });
      top += 124;
    }
    const floor = h / 2 - 128;
    const pitchX = 860 / n;
    const w = pitchX * 0.78;
    const d = Math.min(w, 170);
    const room = floor - top - 92;
    s.items.forEach((it, i) => {
      const x = dir * ((i - (n - 1) / 2) * pitchX);
      const win = it.value === max;
      const q = spring(t - 0.2 - i * 0.12, 1.25, 0.6);
      const o = 1 - leave(i, n);
      const places = (String(it.value).split('.')[1] || '').length;
      const tall = Math.max(8, room * (it.value / max)) * q * o;
      const color = win ? HOT : WHITE;
      if (tall > 1) solid({ at: [x, floor - tall / 2, 0], size: [w, tall, d], color });
      // The number stands on its tower, the name on the step in front of it.
      const val = `${commas(it.value * cl(q), places)}${unitOf(s.unit)}`;
      const full = `${commas(it.value, places)}${unitOf(s.unit)}`;
      const a = cl((t - 0.25 - i * 0.12) / 0.15) * o;
      if (a > 0.5)
        solid({
          at: [x, floor - tall - 38, d / 2 - 13],
          size: [w * 0.92, 74, 26],
          ry: (1 - spring(t - 0.3 - i * 0.12, 1.5, 0.55)) * 90 * RAD,
          color: win ? TWO : DARK,
          front: (fw, fh) => {
            const f = fit('P', full, 98, fw - 14, 1);
            font('P', f.size);
            word(val, fw / 2, fh / 2, on(win ? TWO : DARK), 'center');
          },
        });
      if (o > 0.1) slab(x, floor + 40, d / 2 + 26, pitchX * 0.96, 76, 30, DARK, it.label, 'B', { lines: 2, size: 46, rx: (1 - spring(t - 0.1 - i * 0.1, 1.8, 0.65)) * -90 * RAD });
    });
  } else if (s.kind === 'versus') {
    let top = -h / 2 + 30;
    if (s.title) {
      const g = need(s.title, 'B', 62, 860);
      const e = spring(t, 1.7, 0.6);
      if (leave() < 0.9) slab(0, top + 46, 50, g.w, 90, 40, WHITE, s.title, 'B', { rx: (1 - e) * -100 * RAD + leave() * 100 * RAD, size: g.size });
      top += 112;
    }
    const hh = h / 2 - 54 - top;
    const y = top + hh / 2;
    const win = s.win ? spring(t - 1.05, 1.3, 0.55) : 0;
    for (const id of ['a', 'b'] as const) {
      const it = s[id];
      const d = (id === 'a' ? -1 : 1) * dir;
      const won = s.win === id;
      const e = spring(t - (id === 'a' ? 0.05 : 0.2), 1.4, 0.62);
      const o = leave(id === 'a' ? 0 : 1, 2);
      const lost = s.win && !won ? win : 0;
      const z = won ? 1 + 0.07 * win : 1 - 0.1 * lost;
      const base = id === 'a' ? WHITE : TWO;
      const color = won ? tint(base, HOT, cl(win)) : lost ? tint(base, '#6E6E78', cl(lost) * 0.55) : base;
      // The winner steps forward; the other tips back where it stands.
      solid({
        at: [d * 224 * (1 + 0.02 * win), y + lost * 26, won ? 90 * win : -60 * lost],
        size: [428 * z, hh * z, 84],
        ry: (1 - e) * d * -115 * RAD + o * d * 110 * RAD,
        rx: lost * 24 * RAD,
        color,
        front: (fw, fh) => {
          const vs = s.win ? 0 : 1;
          ctx.translate(d * 20 * vs, 0);
          const f = fit('P', it.name, it.text ? 120 : 190, fw - 50 - 60 * vs, it.text ? 1 : 2, fh * (it.text ? 0.32 : 0.62), 0.82);
          const ny = it.text ? fh * 0.22 : fh / 2;
          rowsAt(f, fw / 2, ny, on(color), 'center');
          if (it.text) {
            ctx.fillStyle = on(color);
            ctx.fillRect(fw / 2 - 46, fh * 0.41, 92, 7);
            rowsAt(fit('B', it.text, 104, fw - 50 - 50 * vs, 3, fh * 0.5, 1), fw / 2, fh * 0.7, on(color), 'center');
          }
        },
      });
    }
    if (!s.win && leave() < 0.5) solid({ at: [0, y, 110], size: [112, 112, 112], ry: (1 - spring(t - 0.45, 1.3, 0.5)) * 270 * RAD, color: HOT, front: (fw, fh) => (font('P', 104), word('VS', fw / 2, fh / 2, on(HOT), 'center')) });
  } else if (s.kind === 'checklist') {
    let top = -h / 2 + 26;
    if (s.title) {
      const g = need(s.title, 'B', 70, 880);
      const e = spring(t, 1.7, 0.6);
      if (leave() < 0.9) slab(rtl ? 440 - g.w / 2 : -440 + g.w / 2, top + 52, 30, g.w, 100, 44, HOT, s.title, 'B', { rx: (1 - e) * -100 * RAD + leave() * 100 * RAD, size: g.size });
      top += 124;
    }
    const row = (h / 2 - 34 - top) / s.items.length;
    const hh = row * 0.8;
    const box = Math.min(hh, 104);
    s.items.forEach((text, i) => {
      const from = due(i);
      if (t < from) return;
      const y = top + row * (i + 0.5);
      const o = leave(i, s.items.length);
      const e = spring(t - from, 1.6, 0.6);
      if (o > 0.92) return;
      // The board swings up to face the viewer, then its die rolls over to the tick.
      slab(dir * (box / 2 + 8), y, 0, 880 - box - 16, hh, 40, WHITE, text, 'B', { rx: (1 - e) * 105 * RAD - o * 100 * RAD, lines: 2, size: hh * 0.58, align: 'start' });
      const r = both((t - from - 0.16) / 0.34);
      const mark: Face = (w, fh) => {
        ctx.strokeStyle = on(HOT);
        ctx.lineWidth = w * 0.15;
        ctx.lineJoin = 'miter';
        ctx.beginPath();
        ctx.moveTo(w * 0.22, fh * 0.52);
        ctx.lineTo(w * 0.43, fh * 0.72);
        ctx.lineTo(w * 0.79, fh * 0.28);
        ctx.stroke();
      };
      const z = box * Math.min(1, e) * (1 - o);
      solid({ at: [dir * -(440 - box / 2), y, 26], size: [z, z, z], rx: r * -90 * RAD, color: r > 0.02 ? HOT : DARK, top: r < 1 ? mark : undefined, front: r >= 1 ? mark : undefined });
      if (r >= 1) list[list.length - 1].rx = 0;
    });
  } else if (s.kind === 'name') {
    const two = !!s.role;
    const a = need(s.name, 'P', 250, 880);
    const hh = two ? h * 0.46 : h * 0.6;
    const e = spring(t - 0.02, 1.25, 0.58);
    const o = leave();
    const side = (w: number) => dir * (w / 2 - 440);
    const y = two ? -h * 0.13 : 0;
    font('P', 100);
    const size = Math.min(a.size, (hh * 0.64) / (cap(s.name) / 100));
    font('P', size);
    const w = wide(s.name) + 72;
    slab(side(w), y, 0, w, hh, 90, HOT, s.name, 'P', { ry: (1 - e) * dir * 120 * RAD + o * dir * -100 * RAD, size });
    if (s.role) {
      const b = need(s.role, 'B', 54, 860);
      const q = spring(t - 0.26, 1.5, 0.6);
      slab(side(b.w) + dir * 26, h * 0.27, 70, b.w, 80, 40, WHITE, s.role, 'B', { rx: (1 - q) * 110 * RAD - o * 100 * RAD, size: b.size });
    }
  } else {
    const rows = k.lay.rows!;
    const by = s.kind === 'quote' && s.by ? s.by : '';
    const words = rows.map((r) => r.split(' '));
    const body = h - 70 - (by ? 92 : 0);
    const row = body / rows.length;
    const hh = row * 0.86;
    const count = words.flat().length;
    const pace = s.kind === 'quote' ? Math.min(0.24, Math.max(0.07, (k.dur - 1.8) / count)) : 0.1;
    let i = 0;
    rows.forEach((r, ri) => {
      // Every word a block; the row is as wide as it needs to be, up to the frame.
      font('P', 100);
      let size = (hh * 0.66) / (cap(r) / 100);
      const pad = 0.28;
      const width = () => (font('P', size), words[ri].reduce((n, w) => n + wide(w) + size * pad + 8, -8));
      for (; width() > 880; size *= 0.97);
      const all = width();
      let x = dir * (-all / 2);
      const y = -h / 2 + 35 + row * (ri + 0.5);
      for (const w of words[ri]) {
        font('P', size);
        const bw = wide(w) + size * pad;
        const hot = i === k.lay.hot;
        const e = spring(t - i * pace, 1.5, 0.55);
        const o = leave(ri, rows.length);
        const color = hot ? HOT : WHITE;
        const at = x + dir * (bw / 2);
        const grow = hot ? 1 + 0.08 * spring(t - count * pace - 0.15, 1.6, 0.4) : 1;
        if (t >= i * pace && o < 0.95)
          solid({
            at: [at, y + (1 - Math.min(1, e)) * 60, (hot ? 66 : 0) + o * -500],
            size: [bw * grow, hh * grow * (1 - o), 64],
            ry: (1 - e) * (i % 2 ? 1 : -1) * 100 * RAD,
            color,
            order: hot ? 200 : 0,
            front: (fw, fh) => (font('P', size * grow), word(w, fw / 2, fh / 2, on(color), 'center')),
          });
        x += dir * (bw + 8);
        i++;
      }
    });
    if (by) {
      const g = need(by, 'B', 50, 800);
      const e = spring(t - 0.3 - count * pace, 1.6, 0.6);
      if (e > 0.02 && leave() < 0.9) slab(0, h / 2 - 66, 40, g.w, 76, 36, DARK, by, 'B', { rx: (1 - e) * -100 * RAD + leave() * 100 * RAD, size: g.size });
    }
  }
  paint();
}
