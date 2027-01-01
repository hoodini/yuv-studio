// Ready animations: a number that counts up, a chart that grows, two things side by side, a list that gets ticked, who
// is speaking, a quote. The person fills in the words; one function of time draws them, used by the panel's live
// preview (the browser) and by the server, which draws it frame by frame into a transparent video. No AI and no cost.

export type AnimSpec =
  | { kind: 'counter'; value: string; label: string }
  | { kind: 'bars'; title: string; unit: string; items: { label: string; value: number }[] }
  | { kind: 'versus'; title: string; a: { name: string; text: string }; b: { name: string; text: string }; win: '' | 'a' | 'b' }
  | { kind: 'checklist'; title: string; items: string[]; /** When each item comes, seconds from the start. */ times?: number[] }
  | { kind: 'name'; name: string; role: string }
  | { kind: 'quote'; text: string; by: string };
export type AnimKind = AnimSpec['kind'];
export const ANIM_KINDS = ['counter', 'bars', 'versus', 'checklist', 'name', 'quote'] as const;
export const ANIM_PLACES = ['auto', 'top', 'middle', 'bottom'] as const;
export type AnimPlace = (typeof ANIM_PLACES)[number];

/** Kept on the asset, so an animation can be opened again and changed. */
export interface AnimInfo {
  spec: AnimSpec;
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
/** The drawing is laid out 1000 wide; this is its height. */
export function animHeight(s: AnimSpec): number {
  if (s.kind === 'counter') return s.label ? 500 : 340;
  if (s.kind === 'bars') return 120 + (s.title ? 104 : 0) + s.items.length * 112;
  if (s.kind === 'versus') return 520 + (s.title ? 104 : 0);
  if (s.kind === 'checklist') return 146 + (s.title ? 104 : 0) + s.items.length * 106;
  if (s.kind === 'name') return s.role ? 270 : 210;
  return 250 + Math.min(6, Math.max(1, Math.ceil(s.text.length / 24))) * 88 + (s.by ? 76 : 0);
}

const LONG: Record<AnimKind, number> = { counter: 4, bars: 5, versus: 5, checklist: 5, name: 4, quote: 5 };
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
  return { kind: 'quote', text, by: line(b.by, 50) };
}

/** The words of an animation, for lists and file names. */
export function animTitle(s: AnimSpec): string {
  if (s.kind === 'counter') return [s.value, s.label].filter(Boolean).join(' ');
  if (s.kind === 'versus') return s.title || `${s.a.name} / ${s.b.name}`;
  if (s.kind === 'name') return s.name;
  if (s.kind === 'quote') return s.text;
  return s.title || (s.kind === 'bars' ? s.items.map((x) => x.label) : s.items).join(' · ');
}

/** When things happen, for the sounds: [what, seconds]. Mirrors the drawing. */
export function animBeats(s: AnimSpec): ['in' | 'tick' | 'peak', number][] {
  if (s.kind === 'counter') return [['in', 0], ['peak', /\d/.test(s.value) ? 1.5 : 0.35]];
  if (s.kind === 'checklist') return [['in', 0], ...s.items.map((_, i): ['tick', number] => ['tick', (s.times?.[i] ?? 0.5 + i * 0.45) + 0.18])];
  if (s.kind === 'versus') return [['in', 0], ...(s.win ? [['peak', 1.35] as ['peak', number]] : [])];
  return [['in', 0]];
}

export interface AnimColors {
  primary: string;
  accent: string;
}
/** The card is dark: a colour that would vanish on it is brought up toward white. */
export function legible(hex: string) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return '#7a6bff';
  let c = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  const lum = (v: number[]) => v.map((x) => ((x /= 255) <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((n, x, i) => n + x * [0.2126, 0.7152, 0.0722][i], 0);
  for (let i = 0; i < 12 && (lum(c) + 0.05) / 0.054 < 4; i++) c = c.map((x) => x + (255 - x) * 0.12);
  return `#${c.map((x) => Math.round(x).toString(16).padStart(2, '0')).join('')}`;
}
/** One chosen colour, else the brand's two, else the studio's. */
export const animColors = (color: string, brand?: AnimColors | null): AnimColors => ({ primary: legible(color || brand?.primary || '#7A6BFF'), accent: legible(color || brand?.accent || '#17BCCF') });

/**
 * One frame, at t seconds of `dur`, on a clear canvas of W x H (1000 : animHeight). A pure function of t. It must stay
 * self-contained (its text is sent to the page that draws the video): nothing from outside the function.
 */
export function drawAnim(ctx: CanvasRenderingContext2D, t: number, dur: number, s: AnimSpec, c: AnimColors, W: number, H: number) {
  const U = W / 1000;
  const h = H / U;
  const M = 40;
  const HEB = /[\u0590-\u05FF\u0600-\u06FF]/;
  const all = JSON.stringify(s);
  const rtl = HEB.test(all);
  const INK = '#FFFFFF';
  const SOFT = '#C9C9D8';
  const cl = (v: number) => Math.max(0, Math.min(1, v));
  const out = (k: number) => 1 - Math.pow(1 - cl(k), 3);
  const back = (k: number) => {
    const q = cl(k) - 1;
    return q * q * (2.4 * q + 1.4) + 1;
  };
  const at = (from: number, len: number) => out((t - from) / len);
  const neon = (x0: number, y0: number, x1: number, y1: number) => {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, c.accent);
    g.addColorStop(1, c.primary);
    return g;
  };
  // Latin letters and numbers keep their own order inside a right-to-left drawing.
  const own = (x: string) => (HEB.test(x) ? x : `\u2066${x}\u2069`);
  const font = (size: number, w = 800) => (ctx.font = `${w} ${size}px Assistant, "Noto Sans Hebrew", sans-serif`);
  const wide = (x: string) => ctx.measureText(own(x)).width;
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
  /** The largest size (down to `min`) at which the text takes at most `lines` rows of `max`. */
  const fit = (x: string, size: number, max: number, lines: number, w = 800, min = 18) => {
    for (; ; size -= 2) {
      font(size, w);
      const rows = wrap(x, max);
      if ((rows.length <= lines && rows.every((r) => wide(r) <= max)) || size <= min) return { size, rows };
    }
  };
  /** Rows of text centred on y. */
  const put = (x: string, px: number, py: number, size: number, max: number, lines: number, color: string | CanvasGradient, align: CanvasTextAlign, w = 800) => {
    const f = fit(x, size, max, lines, w);
    ctx.fillStyle = color;
    ctx.textAlign = align;
    f.rows.forEach((r, i) => ctx.fillText(own(r), px, py + (i - (f.rows.length - 1) / 2) * f.size * 1.14 + f.size * 0.04));
    return f;
  };
  const moved = (dx: number, dy: number, k: number, f: () => void) => {
    ctx.save();
    ctx.globalAlpha *= cl(k * 1.5);
    ctx.translate(dx * (1 - k), dy * (1 - k));
    f();
    ctx.restore();
  };
  const box = (x: number, y: number, w: number, hh: number, r: number) => {
    ctx.beginPath();
    ctx.roundRect(x, y, Math.max(0, w), Math.max(0, hh), Math.min(r, Math.max(0, w / 2), Math.max(0, hh / 2)));
  };
  const panel = (x: number, y: number, w: number, hh: number, hot = false) => {
    ctx.save();
    ctx.shadowColor = hot ? c.primary : 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = (hot ? 34 : 26) * U;
    ctx.shadowOffsetY = (hot ? 0 : 8) * U;
    ctx.fillStyle = 'rgba(12,12,18,0.92)';
    box(x, y, w, hh, 40);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.lineWidth = hot ? 5 : 2.5;
    ctx.strokeStyle = hot ? neon(x, y, x + w, y + hh) : 'rgba(255,255,255,0.18)';
    ctx.stroke();
    ctx.restore();
  };
  const tick = (x: number, y: number, r: number, k: number) => {
    ctx.save();
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(255,255,255,0.32)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 7);
    ctx.stroke();
    if (k > 0) {
      const p = back(k / 0.5);
      ctx.fillStyle = neon(x - r, y - r, x + r, y + r);
      ctx.beginPath();
      ctx.arc(x, y, Math.max(0, r * 1.04 * p), 0, 7);
      ctx.fill();
      const pts = [[-0.44, 0.04], [-0.1, 0.38], [0.48, -0.32]].map(([a, b]) => [x + a * r, y + b * r]);
      const q = cl((k - 0.3) / 0.6) * 2;
      if (q > 0) {
        ctx.strokeStyle = INK;
        ctx.lineWidth = r * 0.24;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        const a = Math.min(1, q);
        ctx.lineTo(pts[0][0] + (pts[1][0] - pts[0][0]) * a, pts[0][1] + (pts[1][1] - pts[0][1]) * a);
        if (q > 1) ctx.lineTo(pts[1][0] + (pts[2][0] - pts[1][0]) * (q - 1), pts[1][1] + (pts[2][1] - pts[1][1]) * (q - 1));
        ctx.stroke();
      }
    }
    ctx.restore();
  };
  // Where a line begins and ends, in reading order.
  const L = M + 50;
  const R = 1000 - M - 50;
  const S = rtl ? R : L;
  const E = rtl ? L : R;
  const dir = rtl ? -1 : 1;
  const start: CanvasTextAlign = rtl ? 'right' : 'left';
  const finish: CanvasTextAlign = rtl ? 'left' : 'right';

  ctx.save();
  ctx.scale(U, U);
  ctx.direction = rtl ? 'rtl' : 'ltr';
  ctx.textBaseline = 'middle';
  // In with a small spring, out a little faster.
  const kin = back(t / 0.42);
  const kout = out((dur - t) / 0.3);
  ctx.globalAlpha = Math.min(cl(t / 0.18 + 0.12), kout);
  const zoom = (0.88 + 0.12 * kin) * (0.95 + 0.05 * kout);
  ctx.translate(500, h / 2);
  ctx.scale(zoom, zoom);
  ctx.translate(-500, -h / 2);

  let top = M + 36;
  const head = (title: string) => {
    if (!title) return;
    moved(0, 24, at(0.12, 0.35), () => put(title, S, top + 44, 62, R - L, 1, INK, start));
    top += 104;
  };

  if (s.kind === 'counter') {
    panel(M, M, 1000 - M * 2, h - M * 2);
    const y = s.label ? h * 0.4 : h * 0.5;
    const m = /^(\D*?)(\d[\d,]*(?:\.\d+)?)(\D*)$/.exec(s.value);
    let shown = s.value;
    const k = cl((t - 0.2) / 1.3);
    if (m && k < 1) {
      const to = Number(m[2].replace(/,/g, ''));
      const places = (m[2].split('.')[1] || '').length;
      const n = (to * (1 - Math.pow(1 - k, 4))).toFixed(places);
      const [i, d] = n.split('.');
      shown = `${m[1]}${m[2].includes(',') ? i.replace(/\B(?=(\d{3})+$)/g, ',') : i}${d ? `.${d}` : ''}${m[3]}`;
    }
    // The size is that of the last value, so the number does not breathe while it runs.
    const { size } = fit(s.value, 220, R - L, 1);
    const hit = m ? cl((t - 1.5) / 0.35) : 0;
    const pulse = 1 + 0.07 * Math.sin(hit * Math.PI);
    ctx.save();
    ctx.translate(500, y);
    ctx.scale(pulse, pulse);
    font(size);
    ctx.textAlign = 'center';
    ctx.shadowColor = c.primary;
    ctx.shadowBlur = (16 + 26 * Math.sin(hit * Math.PI)) * U;
    ctx.fillStyle = neon(-300, -60, 300, 60);
    ctx.fillText(own(shown), 0, size * 0.04);
    ctx.restore();
    if (s.label) moved(0, 26, at(0.35, 0.4), () => put(s.label, 500, h - M - 92, 58, R - L, 2, INK, 'center', 700));
  } else if (s.kind === 'bars') {
    panel(M, M, 1000 - M * 2, h - M * 2);
    head(s.title);
    const max = Math.max(...s.items.map((x) => x.value)) || 1;
    s.items.forEach((it, i) => {
      const y = top + i * 112;
      const k = out((t - 0.3 - i * 0.14) / 0.85);
      moved(0, 18, at(0.25 + i * 0.14, 0.3), () => {
        const places = (String(it.value).split('.')[1] || '').length;
        const sep = (n: number) => {
          const [a, b] = n.toFixed(places).split('.');
          return a.replace(/\B(?=(\d{3})+$)/g, ',') + (b ? `.${b}` : '');
        };
        const unit = s.unit ? (/^[%‰°]/.test(s.unit) ? s.unit : ` ${s.unit}`) : '';
        const val = put(`${sep(it.value * k)}${unit}`, E, y + 28, 46, 300, 1, INK, finish);
        font(val.size);
        put(it.label, S, y + 28, 42, R - L - wide(`${sep(it.value)}${unit}`) - 30, 1, SOFT, start, 700);
        ctx.fillStyle = 'rgba(255,255,255,0.1)';
        box(L, y + 62, R - L, 24, 12);
        ctx.fill();
        const w = (R - L) * (it.value / max) * k;
        if (w > 1) {
          // One colour for all; the longest one carries the brand's gradient.
          ctx.fillStyle = it.value === max ? neon(S, 0, E, 0) : c.primary;
          ctx.globalAlpha *= it.value === max ? 1 : 0.72;
          box(rtl ? R - w : L, y + 62, w, 24, 12);
          ctx.fill();
        }
      });
    });
  } else if (s.kind === 'versus') {
    top = M;
    if (s.title) {
      moved(0, -24, at(0.05, 0.35), () => {
        const f = fit(s.title, 60, 820, 1);
        const w = Math.min(920, wide(s.title) + 90);
        ctx.fillStyle = 'rgba(12,12,18,0.92)';
        box(500 - w / 2, M, w, 88, 44);
        ctx.fill();
        put(s.title, 500, M + 44, f.size, 820, 1, INK, 'center');
      });
      top += 104;
    }
    const gap = 26;
    const w = (1000 - M * 2 - gap) / 2;
    const hh = h - top - M;
    const sides: ['a' | 'b', number][] = [['a', rtl ? 1 : 0], ['b', rtl ? 0 : 1]];
    for (const [id, col] of sides) {
      const x = M + col * (w + gap);
      const won = s.win === id && t > 1.35;
      const lost = s.win && s.win !== id ? 1 - 0.45 * at(1.35, 0.3) : 1;
      const k = back((t - 0.1 - (id === 'b' ? 0.14 : 0)) / 0.5);
      moved(0, 90, k, () => {
        // The losing side goes quiet: its words, not its card, which still covers what is behind it.
        panel(x, top, w, hh, won);
        ctx.globalAlpha *= lost;
        const it = s[id];
        put(it.name, x + w / 2, top + (it.text ? 100 : hh / 2), it.text ? 62 : 84, w - 60, 2, won ? neon(x + 40, 0, x + w - 40, 0) : INK, 'center');
        if (it.text) {
          ctx.fillStyle = 'rgba(255,255,255,0.18)';
          ctx.fillRect(x + w / 2 - 50, top + 178, 100, 3);
          put(it.text, x + w / 2, top + 178 + (hh - 178) / 2, 48, w - 64, 4, SOFT, 'center', 700);
        }
      });
    }
    if (s.win) {
      const col = (s.win === 'a') === rtl ? 1 : 0;
      const k = cl((t - 1.35) / 0.45);
      if (k > 0) tick(M + col * (w + gap) + w / 2, top + hh - 4, 34, k);
    } else {
      const k = back((t - 0.55) / 0.35);
      if (t > 0.55) {
        ctx.fillStyle = INK;
        ctx.beginPath();
        ctx.arc(500, top + hh / 2, Math.max(0, 46 * k), 0, 7);
        ctx.fill();
        ctx.fillStyle = '#08080C';
        ctx.textAlign = 'center';
        font(Math.max(1, 42 * k));
        ctx.fillText('\u2066VS\u2069', 500, top + hh / 2 + 2);
      }
    }
  } else if (s.kind === 'checklist') {
    panel(M, M, 1000 - M * 2, h - M * 2);
    head(s.title);
    s.items.forEach((it, i) => {
      const from = s.times?.[i] ?? 0.5 + i * 0.45;
      const y = top + 5 + i * 106 + 53;
      moved(dir * -50, 0, out((t - from) / 0.35), () => {
        tick(S + dir * 34, y, 32, cl((t - from - 0.1) / 0.45));
        put(it, S + dir * 92, y, 50, R - L - 96, 2, INK, start, 700);
      });
    });
  } else if (s.kind === 'name') {
    const hh = h - M * 2;
    const f = fit(s.name, 84, R - L - 20, 1);
    const nw = wide(s.name);
    font(f.size);
    const r = s.role ? fit(s.role, 46, R - L - 20, 1, 700) : null;
    const rw = r ? Math.max(...r.rows.map(wide)) : 0;
    const w = Math.min(1000 - M * 2, Math.max(nw, rw) + 120);
    const open = out((t - 0.05) / 0.5);
    const edge = rtl ? 1000 - M : M;
    ctx.save();
    // It opens from the side the line begins on.
    if (open < 1) {
      box(rtl ? edge - w * open : 0, 0, w * open + M, h, 0);
      ctx.clip();
    }
    panel(rtl ? edge - w : edge, M, w, hh);
    moved(dir * -70, 0, at(0.22, 0.45), () => put(s.name, edge + dir * 64, r ? M + hh * 0.36 : h / 2, f.size, R - L - 10, 1, INK, start));
    if (r) moved(dir * -70, 0, at(0.34, 0.45), () => put(s.role, edge + dir * 64, M + hh * 0.74, r.size, R - L - 10, 1, SOFT, start, 700));
    ctx.restore();
    const bar = (hh - 56) * at(0, 0.35);
    ctx.fillStyle = neon(0, M, 0, h - M);
    box(rtl ? edge - 36 : edge + 24, h / 2 - bar / 2, 12, bar, 6);
    ctx.fill();
  } else {
    panel(M, M, 1000 - M * 2, h - M * 2);
    moved(0, -20, back((t - 0.1) / 0.4), () => {
      // The mark is drawn, not typed: two drops, turned to the side the text begins on.
      ctx.fillStyle = neon(S, M, S + dir * 110, M + 90);
      for (const i of [0, 1]) {
        const x = S + dir * (26 + i * 58);
        const y = M + 84;
        ctx.beginPath();
        ctx.arc(x, y, 22, 0, 7);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(x - dir * 22, y);
        ctx.quadraticCurveTo(x - dir * 22, y - 38, x + dir * 12, y - 46);
        ctx.quadraticCurveTo(x - dir * 2, y - 30, x, y - 18);
        ctx.closePath();
        ctx.fill();
      }
    });
    const y0 = M + 128;
    const y1 = h - M - 34 - (s.by ? 76 : 0);
    let f = fit(s.text, 74, R - L, 99);
    for (let size = 74; f.rows.length * f.size * 1.18 > y1 - y0 && size > 26; size -= 2) f = fit(s.text, size, R - L, 99);
    // Word after word; Latin words in a row stay one piece, so their order holds inside Hebrew.
    const rows = f.rows.map((r) => r.split(' ').reduce<string[]>((o, w) => (rtl && o.length && !HEB.test(w) && !HEB.test(o[o.length - 1]) ? [...o.slice(0, -1), `${o[o.length - 1]} ${w}`] : [...o, w]), []));
    const n = rows.reduce((q, r) => q + r.length, 0);
    const step = Math.min(0.2, Math.max(0.06, (dur - 1.9) / Math.max(1, n)));
    let i = 0;
    font(f.size);
    const space = ctx.measureText(' ').width;
    rows.forEach((r, k) => {
      let x = S;
      for (const w of r) {
        const px = x;
        moved(0, 22, at(0.35 + i++ * step, 0.28), () => {
          font(f.size);
          ctx.fillStyle = INK;
          ctx.textAlign = start;
          ctx.fillText(own(w), px, (y0 + y1) / 2 + (k - (rows.length - 1) / 2) * f.size * 1.18);
        });
        font(f.size);
        x += dir * (wide(w) + space);
      }
    });
    if (s.by) moved(0, 18, at(0.45 + n * step, 0.35), () => put(s.by, S, h - M - 62, 44, R - L, 1, SOFT, start, 700));
  }
  ctx.restore();
}
