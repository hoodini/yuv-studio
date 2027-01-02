// "Giant": no box at all. Type as large as the frame allows, one hot colour, hard edges, words that rise out of a
// line as if it were a slot. Flat colour only; the soft shade under the letters is there so they read on any picture.
import type { AnimSpec } from '../anim';
import type { AnimKit } from '../animKit';

export function giant(k: AnimKit, s: AnimSpec) {
  const { ctx, t, h, c, rtl, dir, cl, out, both, spring, leave, on, font, wide, cap, fit, word, rowsAt, group, inside, shade, pieces, wheel, commas, unitOf, due } = k;
  const M = 24;
  const S = rtl ? 1000 - M : M;
  const E = rtl ? M : 1000 - M;
  const FULL = 1000 - M * 2;
  const WHITE = '#FFFFFF';
  const HOT = c.primary;
  const soft = () => shade(0.55, 22, 0, 3);
  const bare = () => shade(0, 0);
  /** Comes up out of a slot and goes down into it at the end. */
  const rise = (from: number, y: number, hh: number, i: number, n: number, f: () => void) => {
    const q = spring(t - from, 1.9, 0.72);
    const o = leave(n - 1 - i, n);
    ctx.save();
    ctx.beginPath();
    ctx.rect(-60, y - hh * 0.62, 1120, hh * 1.24);
    ctx.clip();
    ctx.translate(0, (1 - q) * hh * 1.25 - o * hh * 1.3);
    f();
    ctx.restore();
  };
  /** A solid bar that wipes in from the reading side, with words on it. */
  const strip = (from: number, y: number, text: string, size: number, color = HOT, max = FULL) => {
    const f = fit('B', text, size, max - 48, 1);
    const w = wide(f.rows[0]) + 48;
    const hh = f.size * 1.42;
    const q = out((t - from) / 0.55) * (1 - leave());
    if (q <= 0) return w;
    bare();
    ctx.fillStyle = color;
    ctx.fillRect(rtl ? S - w * q : S, y - hh / 2, w * q, hh);
    inside(rtl ? S - w * q : S, y - hh / 2, w * q, hh, () => {
      font('B', f.size);
      word(f.rows[0], S + dir * (24 - (1 - out((t - from - 0.06) / 0.6)) * 90), y, on(color));
    });
    return w;
  };

  if (s.kind === 'counter') {
    const top = s.label ? h - 128 : h;
    const ps = pieces(s.value);
    const big = (x: (typeof ps)[number]) => x.digit >= 0 || /^[.,]$/.test(x.text) || x.text.length < 3;
    let size = 640;
    const lay = () => {
      let x = 0;
      const o = ps.map((p) => {
        font('P', size * (big(p) ? 1 : 0.5));
        const w = wide(p.text);
        const at = x;
        x += w + size * (big(p) ? 0.012 : 0.05);
        return { ...p, x: at, w };
      });
      return { o, w: x };
    };
    let L = lay();
    for (; (L.w > FULL || (font('P', size), cap('0') > top - 50)) && size > 40; size *= 0.97) L = lay();
    L = lay();
    font('P', size);
    const hh = cap('0');
    const y = top / 2 + 4;
    const x0 = rtl ? 1000 - M - L.w : M;
    // It lands, and keeps coming toward the viewer a little.
    const push = 1 + 0.018 * cl((t - 1.2) / Math.max(1, k.dur - 1.2));
    group(rtl ? 1000 - M : M, y, { sx: push }, () => {
      ctx.translate(rtl ? -(1000 - M) : -M, -y);
      let n = 0;
      for (const p of L.o) {
        const i = n++;
        const o = leave(i, L.o.length);
        ctx.save();
        ctx.beginPath();
        ctx.rect(x0 + p.x - 30, y - hh * 0.56, p.w + 60, hh * 1.12);
        ctx.clip();
        ctx.translate(0, -o * hh * 1.2);
        soft();
        if (p.digit >= 0) {
          font('P', size);
          const at = wheel(p.digit, i);
          const in0 = (1 - out((t - i * 0.04) / 0.3)) * hh;
          for (const d of [Math.floor(at), Math.floor(at) + 1]) {
            const off = (d - at) * hh * 1.18 + in0;
            if (Math.abs(off) < hh * 1.15) word(String(((d % 10) + 10) % 10), x0 + p.x + p.w / 2, y + off, WHITE, 'center');
          }
        } else {
          font('P', size * (big(p) ? 1 : 0.5));
          const q = spring(t - 0.3 - i * 0.05, 2, 0.6);
          ctx.textAlign = 'left';
          ctx.fillStyle = big(p) && !/^[.,]$/.test(p.text) ? HOT : WHITE;
          ctx.fillText(k.own(p.text), x0 + p.x, y + hh / 2 + (1 - q) * hh * 1.2);
        }
        ctx.restore();
      }
    });
    if (s.label) strip(0.5, h - 66, s.label, 74);
  } else if (s.kind === 'part') {
    const hh = h - 130;
    const gap = s.of > 24 ? 6 : 12;
    const w = (FULL - gap * (s.of - 1)) / s.of;
    // Tall posts across the whole frame; the ones that count shoot up in the hot colour.
    for (let i = 0; i < s.of; i++) {
      const hot = i < s.n;
      const a = spring(t - 0.02 - (i / s.of) * 0.35, 2.4, 0.75);
      const b = hot ? spring(t - 0.55 - (i / Math.max(1, s.n)) * 0.55, 2.1, 0.5) : 0;
      const tall = (hh * 0.34 * a + hh * 0.52 * b) * (1 - leave(i, s.of));
      const x = rtl ? 1000 - M - (i + 1) * w - i * gap : M + i * (w + gap);
      bare();
      shade(0.4, 18, 0, 3);
      ctx.fillStyle = b > 0.02 ? HOT : 'rgba(255,255,255,0.94)';
      ctx.fillRect(x, hh - tall, w, Math.max(0, tall));
    }
    // The count rides on the last post that counts, over a line that carries the words.
    const f = fit('B', `${s.n} ${rtl ? 'מתוך' : 'out of'} ${s.of}${s.label ? ` ${s.label}` : ''}`, 70, FULL - 48, 1);
    strip(0.7, h - 62, f.rows.join(' '), 70);
  } else if (s.kind === 'bars') {
    let top = 0;
    if (s.title) {
      rise(0.02, 52, 96, 0, 2, () => {
        const f = fit('P', s.title, 118, FULL, 1, 96);
        font('P', f.size);
        soft();
        word(f.rows[0], S, 52, WHITE);
      });
      top = 124;
    }
    const max = Math.max(...s.items.map((x) => x.value)) || 1;
    const row = (h - top) / s.items.length;
    const hh = row - 14;
    s.items.forEach((it, i) => {
      const y = top + i * row + hh / 2;
      const places = (String(it.value).split('.')[1] || '').length;
      const q = Math.min(1.04, spring(t - 0.18 - i * 0.11, 1.15, 0.78));
      const o = 1 - leave(i, s.items.length);
      const win = it.value === max;
      const w = Math.max(10, FULL * (it.value / max)) * q * o;
      const color = win ? HOT : WHITE;
      bare();
      shade(0.35, 16, 0, 3);
      ctx.fillStyle = color;
      if (w > 0) ctx.fillRect(rtl ? S - w : S, y - hh / 2, w, hh);
      const val = `${commas(it.value * cl(q), places)}${unitOf(s.unit)}`;
      const end = `${commas(it.value, places)}${unitOf(s.unit)}`;
      const v = fit('P', end, hh * 1.15, FULL * 0.42, 1, hh * 1.5);
      const vw = wide(end);
      const n = fit('B', it.label, hh * 0.5, FULL - vw - 84, 1);
      // The words are ink where the bar is under them and white past its end: one line, cut by the bar.
      const draw = (ink: boolean) => {
        const col = ink ? on(color) : WHITE;
        font('B', n.size);
        word(n.rows[0], S + dir * 24, y, col);
        font('P', v.size);
        word(val, E - dir * 24, y, col, rtl ? 'left' : 'right');
      };
      const a = cl((t - 0.2 - i * 0.11) / 0.12) * o;
      ctx.globalAlpha = a;
      const edge = rtl ? S - w : S + w;
      inside(rtl ? -50 : edge, y - hh, rtl ? edge + 50 : 1100 - edge, hh * 2, () => (soft(), draw(false)));
      inside(rtl ? edge : S, y - hh / 2, w, hh, () => (bare(), draw(true)));
      ctx.globalAlpha = 1;
    });
  } else if (s.kind === 'versus') {
    let top = 0;
    if (s.title) {
      strip(0, 46, s.title, 58, WHITE);
      top = 112;
    }
    const body = h - top;
    // The two share the height; the one that wins takes most of it, pushing the other down to size.
    const win = s.win ? both((t - 1.05) / 0.55) : 0;
    const share = 0.5 + (s.win === 'a' ? 1 : s.win === 'b' ? -1 : 0) * 0.17 * win;
    const line = top + body * share;
    for (const id of ['a', 'b'] as const) {
      const it = s[id];
      const won = s.win === id;
      const y0 = id === 'a' ? top : line + 8;
      const y1 = id === 'a' ? line - 8 : h;
      const hh = y1 - y0;
      const from = id === 'a' ? 0.08 : 0.3;
      const nameH = it.text ? hh * 0.5 : hh;
      // Both come out of the line between them, one up and one down, and go back into it.
      const q = spring(t - from, 1.7, 0.72);
      const o = leave(id === 'a' ? 0 : 1, 2);
      ctx.save();
      ctx.beginPath();
      ctx.rect(-20, id === 'a' ? y0 - 20 : line, 1040, hh + 28);
      ctx.clip();
      ctx.translate(0, ((1 - q) * 1.1 + o * 1.1) * hh * (id === 'a' ? 1 : -1));
      const lost = s.win && !won ? win : 0;
      const f = fit('P', it.name, 420, FULL, 1);
      const size = Math.min(f.size, (font('P', 100), (nameH * 0.9) / (cap(it.name) / 100)));
      font('P', size);
      const w = wide(it.name);
      soft();
      ctx.globalAlpha = 1 - 0.3 * lost;
      word(it.name, S, y0 + nameH / 2, won && win > 0.5 && !it.text ? HOT : WHITE);
      if (it.text) {
        // What is different is the point: as large as the name. Broken into rows for the height it ends at, so no word jumps.
        const end = body * (s.win ? (won ? 0.67 : 0.33) : 0.5) - 8;
        const g = fit('B', it.text, end * 0.4, FULL, 2, end * 0.46, 1.04);
        const z = Math.min(1, hh / end);
        const g2 = { ...g, size: g.size * z, lead: g.lead * z };
        font('B', g2.size);
        rowsAt(g2, S, y0 + nameH + (hh - nameH) * 0.46, won && win > 0.5 ? HOT : WHITE);
      }
      ctx.globalAlpha = 1;
      if (lost) {
        bare();
        ctx.fillStyle = HOT;
        const l = (w + 40) * out(lost);
        ctx.fillRect(rtl ? S + 20 - l : S - 20, y0 + nameH / 2 - size * 0.035, l, Math.max(8, size * 0.07));
      }
      ctx.restore();
    }
    const q = out((t - 0.25) / 0.5) * (1 - leave());
    bare();
    ctx.fillStyle = HOT;
    ctx.fillRect(rtl ? 1000 - M - FULL * q : M, line - 4, FULL * q, 8);
  } else if (s.kind === 'checklist') {
    let top = 0;
    if (s.title) {
      strip(0, 50, s.title, 66);
      top = 122;
    }
    const row = (h - top) / s.items.length;
    s.items.forEach((text, i) => {
      const from = due(i);
      const y = top + row * (i + 0.5);
      rise(from, y, row * 0.94, i, s.items.length, () => {
        font('P', row * 1.1);
        const nh = cap('0');
        const size = (row * 1.1 * row * 0.78) / nh;
        font('P', size);
        const nw = Math.max(wide(String(i + 1)), size * 0.3);
        soft();
        word(String(i + 1), S + dir * (nw / 2), y, HOT, 'center');
        const f = fit('B', text, row * 0.5, FULL - nw - 34, 2, row * 0.94, 1.02);
        rowsAt(f, S + dir * (nw + 30), y, WHITE);
      });
    });
  } else if (s.kind === 'name') {
    const y = s.role ? (h - 96) / 2 : h / 2;
    const hh = s.role ? h - 104 : h;
    const f = fit('P', s.name, 340, FULL, 1);
    font('P', 100);
    const size = Math.min(f.size, (hh * 0.86) / (cap(s.name) / 100));
    rise(0.04, y, hh, 0, 1, () => {
      font('P', size);
      soft();
      word(s.name, S, y, WHITE);
    });
    if (s.role) strip(0.28, h - 50, s.role, 60);
  } else {
    // A title or a quote: every row as wide as the frame, so short rows shout and long ones speak.
    const words = (k.lay.rows || []).map((r) => r.split(' '));
    const by = s.kind === 'quote' && s.by ? 96 : 0;
    const body = h - by;
    const sized = words.map((r) => {
      const text = r.join(' ');
      const f = fit('P', text, 460, FULL, 1);
      return { r, text, size: f.size, tall: (font('P', f.size), cap(text)) };
    });
    const gap = 34;
    const all = sized.reduce((n, r) => n + r.tall, 0) + gap * (sized.length - 1);
    const z = Math.min(1, (body - 64) / all);
    const count = words.flat().length;
    const pace = s.kind === 'quote' ? Math.min(0.24, Math.max(0.07, (k.dur - 1.8) / count)) : 0.09;
    let y = (body - all * z) / 2 - 6;
    let i = 0;
    sized.forEach((r, ri) => {
      const size = r.size * z;
      const tall = r.tall * z;
      font('P', size);
      const space = wide(' ') || size * 0.2;
      let x = S;
      for (const w of r.r) {
        font('P', size);
        const ww = wide(w);
        const hot = i === k.lay.hot;
        const from = 0.04 + i * pace;
        const px = x;
        if (hot) {
          // The word that matters stands on a block of the colour.
          const q = out((t - from) / 0.4) * (1 - leave(ri, sized.length));
          bare();
          ctx.fillStyle = HOT;
          ctx.fillRect(rtl ? px + 12 - (ww + 24) * q : px - 12, y - 12 * z, (ww + 24) * q, tall + 24 * z);
        }
        rise(from + (hot ? 0.06 : 0), y + tall / 2 + tall * 0.06, tall * 1.18, ri, sized.length, () => {
          font('P', size);
          hot ? bare() : soft();
          word(w, px, y + tall / 2, hot ? on(HOT) : WHITE);
        });
        x += dir * (ww + space);
        i++;
      }
      y += tall + gap * z;
    });
    if (by) strip(0.2 + count * pace, h - 46, (s as any).by, 52, WHITE);
  }
}
