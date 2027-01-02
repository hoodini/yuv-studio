// "Sport": the graphics of a live broadcast. One slant for everything, plates that cut in on each other at speed,
// a stripe of the colour before every one of them, numbers that slam. Flat plates, no gradients, no glow.
import type { AnimSpec } from '../anim';
import type { AnimKit } from '../animKit';

export function sport(k: AnimKit, s: AnimSpec) {
  const { ctx, t, h, c, rtl, dir, cl, out, both, spring, leave, tint, on, font, wide, cap, fit, word, rowsAt, group, inside, shade, pieces, wheel, commas, unitOf, due } = k;
  const HOT = c.primary;
  const DARK = '#0C0E14';
  const PLATE = '#1A1D27';
  const WHITE = '#FFFFFF';
  const LEAN = 0.21;
  const M = 60;
  const S = rtl ? 1000 - M : M;
  const FULL = 1000 - M * 2;
  const snap = (x: number) => both(x);
  /** A plate that cuts in from the reading side behind a stripe of the colour, then a light runs over it. `x` is where it begins. */
  const plate = (x: number, y: number, w: number, hh: number, from: number, o: { color?: string; stripe?: string; order?: number; lines?: boolean; quiet?: boolean }, f?: (x0: number, q: number) => void) => {
    const gone = leave(o.order || 0, 3, 0.28);
    const lead = snap((t - from) / 0.24) * (1 - gone);
    const q = snap((t - from - 0.06) / 0.3) * (1 - gone);
    if (lead <= 0) return;
    const left = (v: number) => (rtl ? x - w * v : x);
    ctx.save();
    shade(0.5, 24, 0, 10);
    ctx.fillStyle = o.stripe || HOT;
    ctx.fillRect(rtl ? x - w * lead - 14 * (1 - q) : x, y - hh / 2, w * lead + 14 * (1 - q), hh);
    shade(0, 0);
    if (q > 0) {
      ctx.fillStyle = o.color || DARK;
      ctx.fillRect(left(q), y - hh / 2, w * q, hh);
      ctx.save();
      ctx.beginPath();
      ctx.rect(left(q), y - hh / 2, w * q, hh);
      ctx.clip();
      if (o.lines !== false && !o.color) {
        // Fine ribs in the plate: it is a made thing, not a hole in the picture.
        ctx.fillStyle = 'rgba(255,255,255,0.035)';
        for (let i = 0; i < w; i += 14) ctx.fillRect(x - (rtl ? w : 0) + i, y - hh / 2, 5, hh);
      }
      f?.(x, q);
      if (!o.quiet) {
        const g = (t - from - 0.45) / 0.55;
        if (g > 0 && g < 1) {
          ctx.fillStyle = 'rgba(255,255,255,0.2)';
          ctx.fillRect(x + dir * (w + 160) * both(g) - (rtl ? 0 : 130), y - hh / 2, 130, hh);
          ctx.fillRect(x + dir * (w + 160) * both(g) + (rtl ? 150 : -160), y - hh / 2, 14, hh);
        }
      }
      ctx.restore();
    }
    ctx.restore();
  };
  /** Words that slam in: too large for an instant, then exactly right. */
  const slam = (from: number, x: number, y: number, f: () => void) => {
    const q = (t - from) / 0.2;
    if (q <= 0) return;
    const e = out(q);
    group(x, y, { sx: 1.5 - 0.5 * e, a: cl(q * 3) }, () => (ctx.translate(-x, -y), f()));
  };
  const stripes = (y: number, hh: number, from: number, n = 3) => {
    // Streaks that shoot across before the plates arrive.
    for (let i = 0; i < n; i++) {
      const q = (t - from - i * 0.03) / 0.42;
      if (q <= 0 || q >= 1) continue;
      const e = both(q);
      const len = 420 * Math.sin(Math.PI * cl(q)) + 40;
      const x = S + dir * (e * (FULL + 300) - 150);
      ctx.fillStyle = i % 2 ? WHITE : HOT;
      ctx.fillRect(x - (rtl ? 0 : len), y - hh / 2 + ((i + 0.5) * hh) / n, len, 7);
    }
  };
  const title = (y: number, text: string) => {
    const f = fit('P', text, 96, FULL - 70, 1);
    const w = wide(f.rows[0]) + 64;
    plate(S, y, w, 96, 0, { color: HOT, stripe: WHITE, order: 2 }, () => slam(0.14, S + dir * 32, y, () => (font('P', f.size), word(f.rows[0], S + dir * 32, y, on(HOT)))));
  };
  ctx.save();
  ctx.transform(1, 0, -LEAN, 1, (LEAN * h) / 2, 0);

  if (s.kind === 'counter') {
    const top = s.label ? h - 124 : h - 20;
    const y = top / 2 + 6;
    const hh = top - 30;
    const ps = pieces(s.value);
    let size = 560;
    const big = (x: (typeof ps)[number]) => x.digit >= 0 || /^[.,]$/.test(x.text) || x.text.length < 3;
    const lay = () => {
      let x = 0;
      const o = ps.map((p) => {
        font('P', size * (big(p) ? 1 : 0.46));
        const w = wide(p.text);
        const at = x;
        x += w + size * (big(p) ? 0.014 : 0.06);
        return { ...p, x: at, w };
      });
      return { o, w: x };
    };
    let L = lay();
    for (; (L.w > FULL - 100 || (font('P', size), cap('0') > hh - 56)) && size > 40; size *= 0.97) L = lay();
    const w = L.w + 100;
    stripes(y, hh, 0);
    plate(S, y, w, hh, 0.05, { order: 1 }, () => {
      font('P', size);
      const ch = cap('0');
      const x0 = rtl ? S - w + 50 : S + 50;
      L.o.forEach((p, i) => {
        if (p.digit >= 0) {
          const at = wheel(p.digit, i, 0.12, 1.1);
          font('P', size);
          for (const d of [Math.floor(at), Math.floor(at) + 1]) {
            const off = (d - at) * ch * 1.3;
            if (Math.abs(off) < hh) word(String(((d % 10) + 10) % 10), x0 + p.x + p.w / 2, y + off, WHITE, 'center');
          }
        } else {
          font('P', size * (big(p) ? 1 : 0.46));
          ctx.fillStyle = /^[.,]$/.test(p.text) ? WHITE : HOT;
          ctx.textAlign = 'left';
          ctx.fillText(k.own(p.text), x0 + p.x, y + ch / 2);
        }
      });
      // The hit when it stops.
      const hit = (t - 1.22) / 0.3;
      if (hit > 0 && hit < 1) {
        ctx.fillStyle = `rgba(255,255,255,${0.5 * (1 - hit) * (1 - hit)})`;
        ctx.fillRect(0, 0, 1000, h);
      }
    });
    // The edge of the plate: a bar of the colour that stays.
    const e = snap((t - 0.2) / 0.3) * (1 - leave(1, 3, 0.28));
    ctx.fillStyle = HOT;
    ctx.fillRect(rtl ? S - w - 26 : S + w + 10, y + hh / 2 - hh * e, 16, hh * e);
    if (s.label) {
      const f = fit('B', s.label, 68, FULL - 140, 1);
      const lw = wide(f.rows[0]) + 64;
      plate(S - dir * -36, h - 66, lw, 96, 0.34, { color: HOT, stripe: WHITE, order: 0 }, () => slam(0.5, S + dir * 68, h - 66, () => (font('B', f.size), word(f.rows[0], S + dir * 68, h - 66, on(HOT)))));
    }
  } else if (s.kind === 'part') {
    const hh = h - 148;
    const y = hh / 2 + 10;
    const many = s.of > 20;
    const cols = many ? Math.ceil(s.of / 2) : s.of;
    const lines = many ? 2 : 1;
    plate(S, y, FULL, hh, 0, { order: 1 }, () => {
      const a = 300;
      const size = Math.min(fit('P', `${s.n}/${s.of}`, 400, a - 20, 1).size, (font('P', 100), (hh * 0.66) / (cap('0') / 100)));
      slam(0.3, S + dir * (40 + a / 2), y, () => (font('P', size), word(`${Math.round(s.n * cl((t - 0.5) / 0.6))}/${s.of}`, S + dir * (40 + a / 2), y, WHITE, 'center')));
      const x0 = a + 70;
      const g = s.of > 30 ? 5 : 9;
      const cw = (FULL - x0 - 44 - g * (cols - 1)) / cols;
      const ch = (hh - 76 - (lines - 1) * 14) / lines;
      for (let i = 0; i < s.of; i++) {
        const col = i % cols;
        const row = Math.floor(i / cols);
        const in0 = snap((t - 0.22 - (i / s.of) * 0.3) / 0.22);
        const q = i < s.n ? snap((t - 0.5 - (i / Math.max(1, s.n)) * 0.6) / 0.16) : 0;
        const x = S + dir * (x0 + col * (cw + g));
        const yy = y - hh / 2 + 38 + row * (ch + 14);
        ctx.fillStyle = '#3A3E4D';
        ctx.fillRect(rtl ? x - cw : x, yy + (ch * (1 - in0)) / 2, cw, ch * in0);
        ctx.fillStyle = HOT;
        ctx.fillRect(rtl ? x - cw : x, yy + ch * (1 - q), cw, ch * q);
      }
    });
    const f = fit('B', s.label || `${s.n} ${rtl ? 'מתוך' : 'out of'} ${s.of}`, 66, FULL - 110, 1);
    const w = wide(f.rows[0]) + 64;
    plate(S + dir * 36, h - 64, w, 96, 0.3, { color: HOT, stripe: WHITE, order: 0 }, () => slam(0.46, S + dir * 68, h - 64, () => (font('B', f.size), word(f.rows[0], S + dir * 68, h - 64, on(HOT)))));
  } else if (s.kind === 'bars') {
    let top = 12;
    if (s.title) {
      title(60, s.title);
      top = 124;
    }
    const max = Math.max(...s.items.map((x) => x.value)) || 1;
    const row = (h - top - 12) / s.items.length;
    // One after the other, and the longest last, alone: that is the one they came to see.
    const last = 0.14 + (s.items.length - 1) * 0.15 + 0.72;
    s.items.forEach((it, i) => {
      const y = top + row * (i + 0.5);
      const hh = row - 12;
      const win = it.value === max;
      const from = 0.14 + i * 0.15;
      const grow = win ? last : from + 0.18;
      const places = (String(it.value).split('.')[1] || '').length;
      const full = `${commas(it.value, places)}${unitOf(s.unit)}`;
      const v = fit('P', full, hh * 1.06, FULL * 0.36, 1, hh * 1.5);
      const end = Math.max(...s.items.map((x) => wide(`${commas(x.value, (String(x.value).split('.')[1] || '').length)}${unitOf(s.unit)}`))) + 64;
      const bar = (FULL - end) * (it.value / max);
      const n = fit('B', it.label, hh * 0.5, (FULL - end) * 0.8, 1);
      // The plate ends with its own number: a full-width one behind a short bar looked like the longer bar.
      const len = Math.max(bar, wide(n.rows[0]) + 64) + end;
      plate(S, y, len, hh, from, { order: s.items.length - 1 - i, color: undefined, stripe: win ? HOT : WHITE }, () => {
        const q = win ? both((t - grow) / 0.34) : out((t - grow) / 0.42);
        const w = bar * q;
        const fill = win ? HOT : '#E6E9F0';
        ctx.fillStyle = fill;
        ctx.fillRect(rtl ? S - w : S, y - hh / 2, w, hh);
        const draw = (color: string) => {
          font('B', n.size);
          word(n.rows[0], S + dir * 34, y, color);
        };
        draw(WHITE);
        if (on(fill) !== WHITE) inside(rtl ? S - w : S, y - hh / 2, w, hh, () => draw(on(fill)));
        font('P', v.size);
        // No half-way numbers: 5 beside 7 for an instant would be a false ranking.
        const at = grow + (win ? 0.26 : 0.16);
        if (t > at) slam(at, S + dir * (len - 30 - wide(full) / 2), y, () => word(full, S + dir * (len - 30), y, win ? HOT : WHITE, rtl ? 'left' : 'right'));
      });
    });
  } else if (s.kind === 'versus') {
    let top = 14;
    if (s.title) {
      title(60, s.title);
      top = 124;
    }
    const gap = 14;
    const hh = h - top - 20;
    const y = top + hh / 2;
    const win = s.win ? snap((t - 1.05) / 0.3) : 0;
    const share = 0.5 + (s.win === 'a' ? 1 : s.win === 'b' ? -1 : 0) * 0.07 * win;
    const wa = (FULL - gap) * share;
    for (const id of ['a', 'b'] as const) {
      const it = s[id];
      const w = id === 'a' ? wa : FULL - gap - wa;
      const won = s.win === id;
      const from = id === 'a' ? 0.05 : 0.2;
      // They come from both sides and meet in the middle.
      const q = snap((t - from) / 0.34) * (1 - leave(0, 1, 0.28));
      if (q <= 0) continue;
      // The side it comes from: both plates are wiped in toward the middle.
      const left = (id === 'a') === !rtl;
      const x0 = (id === 'a') === !rtl ? M : 1000 - M - w;
      const color = won ? tint(PLATE, HOT, win) : DARK;
      const wq = w * q;
      const xq = left ? x0 : x0 + w - wq;
      const lead = q < 1 ? 26 : 0;
      ctx.save();
      shade(0.5, 24, 0, 10);
      ctx.fillStyle = HOT;
      if (lead) ctx.fillRect(left ? xq : xq - lead, y - hh / 2, wq + lead, hh);
      ctx.fillStyle = color;
      ctx.fillRect(xq, y - hh / 2, wq, hh);
      shade(0, 0);
      ctx.save();
      ctx.beginPath();
      ctx.rect(xq, y - hh / 2, wq, hh);
      ctx.clip();
      ctx.translate((1 - q) * (left ? -160 : 160), 0);
      ctx.fillStyle = 'rgba(255,255,255,0.035)';
      for (let i = 0; i < w; i += 14) ctx.fillRect(x0 + i, y - hh / 2, 5, hh);
      ctx.fillStyle = won || !s.win ? (won && win > 0.5 ? WHITE : HOT) : '#5A5F70';
      ctx.fillRect(x0, y - hh / 2, w, 14);
      const lost = s.win && !won ? win : 0;
      ctx.globalAlpha = 1 - lost * 0.5;
      const ink = won && win > 0.5 ? on(HOT) : WHITE;
      const vs = s.win ? 0 : 1;
      const mid = x0 + w / 2 + (left ? -24 : 24) * vs;
      // The rows are broken for the width it ends at, so no word jumps to another row while the plates move.
      const room = s.win && !won ? (FULL - gap) * 0.43 : Math.min(w, (FULL - gap) * 0.5);
      const f = fit('P', it.name, it.text ? 110 : 200, room - 76 - 76 * vs, it.text ? 1 : 2, hh * (it.text ? 0.32 : 0.6), 0.8);
      const grow = 1 + (won ? 0.14 * win : 0);
      ctx.translate(mid, y);
      ctx.scale(grow, grow);
      ctx.translate(-mid, -y);
      rowsAt(f, mid, it.text ? y - hh * 0.24 : y, ink, 'center');
      if (it.text) rowsAt(fit('B', it.text, 100, room - 76 - 60 * vs, 3, hh * 0.5, 1), mid, y + hh * 0.17, ink, 'center');
      ctx.restore();
      const g = (t - 1.45) / 0.5;
      if (won && g > 0 && g < 1) inside(x0, y - hh / 2, w, hh, () => ((ctx.fillStyle = 'rgba(255,255,255,0.32)'), ctx.fillRect(x0 - 160 + (w + 320) * both(g), y - hh / 2, 120, hh)));
      ctx.restore();
    }
    if (!s.win)
      slam(0.5, 500, y, () => {
        const o = 1 - leave();
        ctx.fillStyle = HOT;
        ctx.fillRect(500 - 74 * o, y - 62 * o, 148 * o, 124 * o);
        font('P', 110 * o + 0.1);
        word('VS', 500, y, on(HOT), 'center');
      });
  } else if (s.kind === 'checklist') {
    let top = 12;
    if (s.title) {
      title(60, s.title);
      top = 124;
    }
    const row = (h - top - 12) / s.items.length;
    s.items.forEach((text, i) => {
      const y = top + row * (i + 0.5);
      const hh = row - 12;
      const from = due(i);
      plate(S, y, FULL, hh, from - 0.06, { order: s.items.length - 1 - i }, () => {
        const nw = hh * 1.05;
        ctx.fillStyle = HOT;
        ctx.fillRect(rtl ? S - nw : S, y - hh / 2, nw, hh);
        font('P', 100);
        const size = (hh * 0.66) / (cap('0') / 100);
        slam(from + 0.1, S + dir * (nw / 2), y, () => (font('P', size), word(String(i + 1), S + dir * (nw / 2), y, on(HOT), 'center')));
        const f = fit('B', text, hh * 0.52, FULL - nw - 90, 2, hh * 0.94, 1.02);
        const q = out((t - from - 0.08) / 0.4);
        rowsAt(f, S + dir * (nw + 34 - (1 - q) * 160), y, WHITE);
      });
    });
  } else if (s.kind === 'name') {
    const hh = s.role ? h - 130 : h - 40;
    const y = hh / 2 + 12;
    const f = fit('P', s.name, 340, FULL - 110, 1);
    font('P', 100);
    const size = Math.min(f.size, (hh * 0.62) / (cap(s.name) / 100));
    font('P', size);
    const w = wide(s.name) + 96;
    stripes(y, hh, 0);
    plate(S, y, w, hh, 0.03, { order: 1 }, () => slam(0.2, S + dir * 48, y, () => (font('P', size), word(s.name, S + dir * 48, y, WHITE))));
    const e = snap((t - 0.16) / 0.3) * (1 - leave(1, 3, 0.28));
    ctx.fillStyle = HOT;
    ctx.fillRect(rtl ? S - w - 26 : S + w + 10, y + hh / 2 - hh * e, 16, hh * e);
    if (s.role) {
      const g = fit('B', s.role, 56, FULL - 120, 1);
      const rw = wide(g.rows[0]) + 64;
      plate(S + dir * 30, h - 62, rw, 84, 0.26, { color: HOT, stripe: WHITE, order: 0 }, () => slam(0.42, S + dir * 62, h - 62, () => (font('B', g.size), word(g.rows[0], S + dir * 62, h - 62, on(HOT)))));
    }
  } else {
    const rows = k.lay.rows!;
    const by = s.kind === 'quote' && s.by ? s.by : '';
    const body = h - (by ? 100 : 12);
    const row = body / rows.length;
    const words = rows.map((r) => r.split(' '));
    const count = words.flat().length;
    const pace = s.kind === 'quote' ? Math.min(0.24, Math.max(0.06, (k.dur - 1.8) / count)) : 0.07;
    let i = 0;
    rows.forEach((r, ri) => {
      const hh = row - 10;
      const y = 6 + row * (ri + 0.5);
      const f = fit('P', r, 420, FULL - 90, 1);
      font('P', 100);
      const size = Math.min(f.size, (hh * 0.66) / (cap(r) / 100));
      font('P', size);
      const w = wide(r) + 84;
      const first = i;
      const hot = k.lay.hot >= first && k.lay.hot < first + words[ri].length;
      i += words[ri].length;
      // A row steps in a little from the one above it: the lean goes on down the page.
      plate(S + dir * Math.min(ri * 18, FULL - w), y, w, hh, first * pace, { order: rows.length - 1 - ri, color: hot ? HOT : undefined, stripe: hot ? WHITE : HOT }, (x0) => {
        let x = x0 + dir * 42;
        font('P', size);
        const space = wide(' ');
        words[ri].forEach((g, j) => {
          font('P', size);
          const gw = wide(g);
          const px = x;
          slam((first + j) * pace + 0.14, px + dir * (gw / 2), y, () => (font('P', size), word(g, px, y, hot ? on(HOT) : WHITE)));
          x += dir * (gw + space);
        });
      });
    });
    if (by) {
      const g = fit('B', by, 52, FULL - 120, 1);
      const w = wide(g.rows[0]) + 60;
      plate(S + dir * 30, h - 48, w, 78, 0.25 + count * pace, { color: WHITE, stripe: HOT, order: 0 }, () => (font('B', g.size), word(g.rows[0], S + dir * 60, h - 48, DARK)));
    }
  }
  ctx.restore();
}
