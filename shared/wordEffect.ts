// "Words that land": the words a speaker builds up to land one by one in sculpted metal, melt into a line, and the
// last one bursts out of it. Pure code: what is planned here is drawn by one function of time, used by the panel's
// live preview (the browser) and by the server, which draws it frame by frame into a transparent video.

export interface FxWord {
  text: string;
  /** Seconds from the start of the effect. */
  t: number;
  /** `bridge`: a small white connector ("and above all") between the words and the last one. */
  role: 'step' | 'bridge' | 'final';
}
/** Dark to light: the colours the metal is made of. */
export interface Ramp {
  ink: string;
  deep: string;
  mid: string;
  bright: string;
  pale: string;
  cream: string;
}
export interface WordSpec {
  words: FxWord[];
  dur: number;
  ramp: Ramp;
  rtl: boolean;
  /** Where words may stand, as fractions of the width: the row of words, and the last word. */
  row: [number, number];
  last: [number, number];
}
export interface SpokenWord {
  text: string;
  t0: number;
  t1: number;
}

/** The band the effect is drawn in: the frame's width, and this part of its shorter side. */
export const BAND = 640 / 1080;
export const FX_MAX_WORDS = 6;
export const FX_MAX_SECONDS = 12;
const LEAD = 0.1;
const HEB = /[\u0590-\u05FF]/;
const GOLD: Ramp = { ink: '#14100A', deep: '#8A5A12', mid: '#C98A1B', bright: '#F0B92D', pale: '#FFE59A', cream: '#FFF8E6' };
const SILVER: Ramp = { ink: '#0E1014', deep: '#4A505C', mid: '#8B93A1', bright: '#C3CAD6', pale: '#F1F4F9', cream: '#FFFFFF' };

const hex = (h: number, s: number, l: number) => {
  const f = (n: number) => {
    const k = (n + h * 12) % 12;
    const v = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(v * 255).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
};

/** The metal of a colour: 'gold', 'silver', or any #rrggbb (a brand's colour). A grey, black or white gives silver. */
export function metal(color: string): Ramp {
  if (color === 'gold') return GOLD;
  const m = /^#?([0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return color === 'silver' ? SILVER : GOLD;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255);
  const hi = Math.max(r, g, b);
  const lo = Math.min(r, g, b);
  const d = hi - lo;
  const l = (hi + lo) / 2;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  if (d < 0.1) return SILVER;
  const h = (hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4) / 6;
  // A brand's flat gold (#C9A04A) means gold: it gets the real one, which a mix of its shades only dulls.
  if (h > 0.095 && h < 0.145 && s > 0.35 && s < 0.85 && l > 0.38 && l < 0.65) return GOLD;
  // The brand's own colour is the lit face; its shades are mixed from it, so a violet stays violet and not blue. A colour
  // too dark or too light to read as metal is first brought to the middle.
  const base = l < 0.38 ? hex(h, s, 0.42) : l > 0.78 ? hex(h, s, 0.7) : `#${m[1].toLowerCase()}`;
  const to = (c: string, x: number) => `#${[1, 3, 5].map((i) => Math.round(parseInt(base.slice(i, i + 2), 16) * (1 - x) + parseInt(c.slice(i, i + 2), 16) * x).toString(16).padStart(2, '0')).join('')}`;
  const ink = hex(h, 0.3, 0.06);
  return { ink, deep: to(ink, 0.55), mid: to(ink, 0.2), bright: to('#ffffff', 0.12), pale: to('#ffffff', 0.72), cream: to('#ffffff', 0.94) };
}

/** Words that only lead to the next one, by themselves: drawn small and white. */
const BRIDGES = new Set(['ובעיקר', 'בעיקר', 'והכי', 'אבל', 'ולכן', 'לכן', 'ובסוף', 'ומעל הכל', 'אלא', 'and', 'but', 'so', 'mostly', 'above all', 'most of all', 'and above all']);
export const cleanWord = (s: string) => s.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff\u0000-\u001f]/g, '').replace(/\s+/g, ' ').replace(/^[\s.,!?;:…"“”׳״'–-]+|[\s.,;:…"“”–-]+$/g, '').trim();
const bad = (m: string) => Object.assign(new Error(m), { status: 400 });

/** From spoken words (timeline times) to what lands when. `nextAt`: when the next caption comes, to make room for it. */
export function planWords(spoken: SpokenWord[], o: { nextAt?: number; color?: string; row?: [number, number]; last?: [number, number] } = {}): { start: number; spec: WordSpec } {
  const list = spoken
    .map((w) => ({ text: cleanWord(String(w.text ?? '')), t0: Number(w.t0), t1: Number(w.t1) }))
    .filter((w) => w.text && Number.isFinite(w.t0) && w.t0 >= 0)
    .sort((a, b) => a.t0 - b.t0);
  if (!list.length) throw bad('Choose at least one word.');
  if (list.length > FX_MAX_WORDS) throw bad(`Up to ${FX_MAX_WORDS} words.`);
  const long = list.find((w) => w.text.length > 24);
  if (long) throw bad(`"${long.text}" is too long: up to 24 letters.`);
  const end = list[list.length - 1];
  if (end.t0 - list[0].t0 > FX_MAX_SECONDS) throw bad(`The words must be said within ${FX_MAX_SECONDS} seconds.`);
  const start = Math.max(0, list[0].t0 - LEAD);
  const room = (o.nextAt ?? Infinity) - end.t0;
  const hold = Math.max(1.2, Math.min(1.75, room));
  const n = list.length;
  const words = list.map((w, i): FxWord => ({ text: w.text, t: w.t0 - start, role: i === n - 1 ? 'final' : i === n - 2 && BRIDGES.has(w.text.toLowerCase()) ? 'bridge' : 'step' }));
  const rtl = list.some((w) => HEB.test(w.text));
  return { start, spec: { words, dur: end.t0 - start + hold, ramp: metal(o.color || 'gold'), rtl, row: o.row || [0.055, 0.945], last: o.last || [0.055, 0.945] } };
}

/**
 * One frame, at t seconds, on a clear canvas of W x H. A pure function of t. It must stay self-contained (its text is
 * sent to the page that draws the video): nothing from outside the function, and only fonts already loaded.
 */
export function drawWordEffect(ctx: CanvasRenderingContext2D, t: number, spec: WordSpec, W: number, H: number) {
  const { ramp, rtl } = spec;
  const U = H / 640;
  const VW = W / U;
  const steps = spec.words.filter((w) => w.role === 'step');
  const bridge = spec.words.find((w) => w.role === 'bridge');
  const final = spec.words[spec.words.length - 1];
  const cv: any = ctx.canvas;
  if (!cv.__face || cv.__face.width !== W || cv.__face.height !== H) {
    cv.__face = document.createElement('canvas');
    cv.__face.width = W;
    cv.__face.height = H;
  }
  const face: HTMLCanvasElement = cv.__face;
  const fctx = face.getContext('2d')!;

  const clamp = (n: number, a = 0, b = 1) => Math.max(a, Math.min(b, n));
  const range = (x: number, a: number, b: number) => clamp((x - a) / (b - a));
  const lerp = (a: number, b: number, x: number) => a + (b - a) * x;
  const smooth = (x: number) => x * x * (3 - 2 * x);
  const hash = (n: number) => {
    const v = Math.sin(n * 127.1 + 31.7) * 43758.5453123;
    return v - Math.floor(v);
  };
  const damp = (at: number, speed: number, freq: number) => (t < at ? 0 : Math.exp(-(t - at) * speed) * Math.sin((t - at) * freq));
  const rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const rgba = (c: string, a: number) => `rgba(${rgb(c).join(',')},${a})`;
  const mix = (a: string, b: string, x: number) => {
    const p = rgb(a);
    const q = rgb(b);
    return `rgb(${p.map((v, i) => Math.round(lerp(v, q[i], x))).join(',')})`;
  };

  const heb = (s: string) => /[\u0590-\u05FF]/.test(s);
  const setFont = (c: CanvasRenderingContext2D, word: string, size: number) => {
    c.direction = heb(word) ? 'rtl' : 'ltr';
    c.textAlign = 'left';
    c.textBaseline = 'alphabetic';
    c.lineJoin = 'round';
    c.font = heb(word) ? `700 ${size}px Karantina` : `400 ${size}px Anton`;
  };
  const shown = (s: string) => (heb(s) ? s : s.toUpperCase());
  /** A word whose letters are h tall; the reference letters keep words with a long tail (ק, ך) the size of the others. */
  const glyph = (raw: string, h: number) => {
    const word = shown(raw);
    setFont(ctx, word, 200);
    const ref = ctx.measureText(heb(word) ? 'אבה' : 'HEN');
    const size = (200 * h) / Math.max(1, ref.actualBoundingBoxAscent + ref.actualBoundingBoxDescent);
    setFont(ctx, word, size);
    const m = ctx.measureText(word);
    return { word, size, h, x: -(m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2, y: h / 2, w: m.actualBoundingBoxRight + m.actualBoundingBoxLeft };
  };
  type Glyph = ReturnType<typeof glyph>;

  interface Look {
    sx?: number;
    sy?: number;
    rot?: number;
    depth?: number;
    calm?: boolean;
    sweep?: number;
    shine?: boolean;
  }
  /** A word as a shallow stack (its thickness), then its lit face with a highlight clipped to the letters. */
  const metalWord = (g: Glyph, cx: number, cy: number, o: Look) => {
    const { sx = 1, sy = 1, rot = 0, depth = 11, calm = false } = o;
    const dx = -0.45;
    const dy = 0.92;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.scale(sx, sy);
    setFont(ctx, g.word, g.size);
    ctx.fillStyle = rgba(ramp.ink, 0.68);
    ctx.shadowColor = rgba(ramp.ink, 0.72);
    ctx.shadowBlur = 16 * U;
    ctx.shadowOffsetX = -2 * U;
    ctx.shadowOffsetY = 12 * U;
    ctx.fillText(g.word, g.x + dx * depth, g.y + dy * depth);
    ctx.shadowColor = 'transparent';
    for (let i = depth; i >= 1; i--) {
      ctx.fillStyle = mix(ramp.ink, ramp.deep, i / depth);
      ctx.fillText(g.word, g.x + dx * i, g.y + dy * i);
    }
    ctx.restore();

    fctx.setTransform(1, 0, 0, 1, 0, 0);
    fctx.clearRect(0, 0, W, H);
    fctx.save();
    fctx.scale(U, U);
    fctx.translate(cx, cy);
    fctx.rotate(rot);
    fctx.scale(sx, sy);
    setFont(fctx, g.word, g.size);
    fctx.lineWidth = 2.2;
    fctx.strokeStyle = ramp.pale;
    fctx.strokeText(g.word, g.x, g.y);
    const gr = fctx.createLinearGradient(0, -g.h * 0.58, 0, g.h * 0.56);
    gr.addColorStop(0, calm ? ramp.mid : ramp.pale);
    gr.addColorStop(0.12, ramp.pale);
    gr.addColorStop(0.43, calm ? ramp.deep : ramp.bright);
    gr.addColorStop(0.72, ramp.mid);
    gr.addColorStop(1, ramp.deep);
    fctx.fillStyle = gr;
    fctx.fillText(g.word, g.x, g.y);
    if (o.shine !== false) {
      const at = lerp(-g.w * 0.75, g.w * 0.8, o.sweep ?? 0.42);
      const band = fctx.createLinearGradient(at - g.w * 0.21, 0, at + g.w * 0.2, 0);
      band.addColorStop(0, 'rgba(255,255,255,0)');
      band.addColorStop(0.38, 'rgba(255,255,255,.07)');
      band.addColorStop(0.5, 'rgba(255,255,255,.76)');
      band.addColorStop(0.63, 'rgba(255,255,255,.12)');
      band.addColorStop(1, 'rgba(255,255,255,0)');
      fctx.globalCompositeOperation = 'source-atop';
      fctx.fillStyle = band;
      fctx.fillRect(-g.w, -g.h, g.w * 2, g.h * 2);
      fctx.globalCompositeOperation = 'source-over';
    }
    fctx.restore();
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(face, 0, 0);
    ctx.restore();
  };

  // ---- where everything stands ----
  const GAP = 60;
  const rowL = spec.row[0] * VW;
  const rowW = (spec.row[1] - spec.row[0]) * VW;
  const lastW = (spec.last[1] - spec.last[0]) * VW;
  const cx = ((spec.last[0] + spec.last[1]) / 2) * VW;
  const CY = 320;
  const lineY = 334;
  const wide = (gs: Glyph[]) => gs.reduce((n, g) => n + g.w + GAP, -GAP);
  /** One row at full size; when that is too long, two rows; whatever is still too long gets smaller. */
  const layRows = () => {
    const full = steps.map((s) => glyph(s.text, 118));
    const over = wide(full) / rowW;
    const two = over > 1.25 && full.length > 1;
    let cut = full.length;
    if (two) {
      let best = Infinity;
      for (let i = 1; i < full.length; i++) {
        const m = Math.max(wide(full.slice(0, i)), wide(full.slice(i)));
        if (m < best) (best = m), (cut = i);
      }
    }
    const rows = two ? [full.slice(0, cut), full.slice(cut)] : [full];
    const k = Math.min(1, ...rows.map((r) => rowW / wide(r)));
    const out: { g: Glyph; x: number; y: number; low: boolean }[] = [];
    rows.forEach((r, ri) => {
      const gs = r.map((g) => (k < 1 ? glyph(g.word, 118 * k) : g));
      const total = wide(gs);
      let x = rtl ? rowL + rowW / 2 + total / 2 : rowL + rowW / 2 - total / 2;
      for (const g of gs) {
        out.push({ g, x: rtl ? x - g.w / 2 : x + g.w / 2, y: two ? CY - 24 + (ri ? 84 : -84) * Math.max(0.75, k) : CY - 24, low: ri > 0 });
        x += (rtl ? -1 : 1) * (g.w + GAP);
      }
    });
    return out;
  };

  // ---- when ----
  const tf = final.t;
  const lastStep = steps[steps.length - 1];
  const fuse0 = bridge ? Math.max(bridge.t - 0.1, (lastStep?.t ?? -9) + 0.3) : lastStep ? Math.min(tf - 0.16, Math.max(tf - 0.85, lastStep.t + 0.42)) : Infinity;
  const fuse1 = Math.min(fuse0 + 0.25, tf - 0.02);
  const close0 = Math.min(tf - 0.12, Math.max(tf - 0.36, bridge ? bridge.t + 0.35 : fuse0));

  ctx.save();
  ctx.scale(U, U);

  if (steps.length && t < fuse1) {
    const f = smooth(range(t, fuse0, fuse1));
    layRows().forEach(({ g, x: x0, y: y0, low }, i) => {
      const at = steps[i].t;
      if (t < at) return;
      const u = t - at;
      const kind = i % 3;
      const calm = i < steps.length - 1 && t >= steps[i + 1].t;
      let hit = 0;
      for (let k = i + 1; k < steps.length; k++) hit += damp(steps[k].t, 14, 29);
      let x = x0 + hit * 6 * (rtl ? 1 : -1);
      let y = y0 + hit * 3;
      let sx = 1 + hit * 0.02;
      let sy = 1;
      let rot = hit * 0.02;
      let sweep = 0.34 + 0.12 * Math.sin(t * 1.8 + i);
      if (kind === 0) {
        // drops onto its place and squashes (in the second row it comes up from below: not through the first)
        const wob = Math.exp(-u * 7) * Math.sin(u * 14);
        y += (low ? 106 : -106) * Math.exp(-7.7 * u) * Math.cos(14.5 * u);
        sx += 0.09 * wob;
        sy -= 0.13 * wob;
      } else if (kind === 2) {
        // rushes in from the far side, leaning, and brakes
        const from = rtl ? -g.w : VW + g.w;
        const go = (q: number) => lerp(from, x0, 1 - Math.exp(-9 * q) * Math.cos(12.8 * q));
        const q = range(u, 0, 0.29);
        if (q < 1 && f === 0)
          for (let j = 5; j >= 1; j--) {
            ctx.save();
            ctx.globalAlpha = 0.055 + j * 0.018;
            setFont(ctx, g.word, g.size);
            ctx.translate(go(clamp(q - j * 0.045)), y0);
            ctx.fillStyle = ramp.bright;
            ctx.fillText(g.word, g.x, g.y);
            ctx.restore();
          }
        if (q < 1) x = go(q);
        rot += (rtl ? 1 : -1) * ((1 - clamp(q * 2.4)) * 0.16 + (q < 1 ? 0 : Math.exp(-(u - 0.29) * 7) * 0.055 * Math.sin((u - 0.29) * 13)));
      } else {
        sweep = u < 0.36 ? range(u, 0.05, 0.36) : sweep;
      }
      const o: Look = { sx: sx * lerp(1, 1.25, f), sy: sy * lerp(1, 0.046, f), rot: rot * (1 - f), calm, sweep };
      if (kind === 1 && u < 0.13 && f === 0) {
        // uncovered letter by letter, in the reading direction: every letter is already in its place
        const letters = Array.from(g.word);
        setFont(ctx, g.word, g.size);
        const k = Math.min(letters.length, Math.floor((u / 0.13) * letters.length) + 1);
        const part = k >= letters.length ? g.w + 60 : ctx.measureText(letters.slice(0, k).join('')).width;
        ctx.save();
        ctx.beginPath();
        if (heb(g.word)) ctx.rect(x + g.w / 2 - part, 0, part + 60, 640);
        else ctx.rect(x - g.w / 2 - 60, 0, part + 60, 640);
        ctx.clip();
        metalWord(g, x, y, o);
        ctx.restore();
      } else metalWord(g, lerp(x, cx, f), lerp(y, lineY, f), o);
    });
  }

  // the molten line everything melts into
  const line = (width: number, y: number, h: number, wave: number) => {
    if (width < 1) return;
    const l = cx - width / 2;
    ctx.save();
    ctx.shadowColor = rgba(ramp.bright, 0.88);
    ctx.shadowBlur = 24 * U;
    const gr = ctx.createLinearGradient(l, y - h, l + width, y + h);
    gr.addColorStop(0, ramp.deep);
    gr.addColorStop(0.14, ramp.mid);
    gr.addColorStop(0.47, ramp.pale);
    gr.addColorStop(0.58, ramp.bright);
    gr.addColorStop(1, ramp.deep);
    ctx.fillStyle = gr;
    ctx.beginPath();
    for (let i = 0; i <= 16; i++) ctx.lineTo(l + (width * i) / 16, y - h / 2 + Math.sin(i * 1.9 + t * 22) * h * wave);
    for (let i = 16; i >= 0; i--) ctx.lineTo(l + (width * i) / 16, y + h / 2 + Math.sin(i * 1.7 + t * 22 + 1) * h * wave);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };
  // It appears as the words reach it, not across them while they are still tall.
  const line0 = steps.length ? lerp(fuse0, fuse1, 0.6) : bridge ? bridge.t - 0.1 : Infinity;
  if (t >= line0 && t < tf) {
    const build = smooth(range(t, line0, Math.min(line0 + 0.55, close0)));
    const shut = smooth(range(t, close0, tf - 0.02));
    line(lerp(120, Math.min(610, lastW * 0.9), build) * (1 - shut), lineY + Math.sin((t - line0) * 29) * (1 + 2 * build * (1 - shut)), lerp(16, 6, build), 0.18);
  }
  if (bridge && t >= bridge.t && t < tf) {
    const q = range(t, bridge.t, bridge.t + 0.29);
    const land = 1 - Math.exp(-8 * q) * Math.cos(12 * q);
    const leave = smooth(range(t, close0, tf - 0.05));
    let g = glyph(bridge.text, 82);
    if (g.w > lastW) g = glyph(bridge.text, (82 * lastW) / g.w);
    ctx.save();
    ctx.translate(cx, lerp(lineY - 76, lineY - 6, leave));
    ctx.scale(lerp(0.72, 1, land), lerp(1, 0.065, leave));
    setFont(ctx, g.word, g.size);
    ctx.fillStyle = ramp.cream;
    ctx.shadowColor = rgba(ramp.ink, 0.9);
    ctx.shadowBlur = 14 * U;
    ctx.shadowOffsetY = 6 * U;
    ctx.fillText(g.word, g.x, g.y);
    ctx.fillText(g.word, g.x, g.y);
    ctx.restore();
  }

  // the payoff: bursts out of the line with a ring and sparks, holds, and closes back into light
  const end = spec.dur - 0.04;
  if (t >= tf && t < end) {
    const u = t - tf;
    let g = glyph(final.text, 204);
    const fit = lastW / (g.w * 1.06);
    if (fit < 1) g = glyph(final.text, 204 * fit);
    const ring = range(u, 0, 0.41);
    if (ring < 1) {
      ctx.save();
      ctx.translate(cx, CY);
      ctx.scale(1, 0.52);
      ctx.strokeStyle = rgba(ramp.pale, 0.78 * (1 - ring));
      ctx.lineWidth = lerp(8, 1, ring);
      ctx.shadowColor = rgba(ramp.bright, 0.84);
      ctx.shadowBlur = 22 * U;
      ctx.beginPath();
      ctx.arc(0, 0, lerp(24, Math.max(330, g.w * 0.62), ring), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    if (u < 0.78)
      for (let i = 0; i < 52; i++) {
        const age = u - hash(i + 30) * 0.075;
        if (age < 0) continue;
        const a = hash(i + 90) * Math.PI * 2;
        const v = 220 + hash(i + 190) * 330;
        const x = cx + Math.cos(a) * (g.w * 0.34 + v * age);
        const y = CY + Math.sin(a) * (70 + v * age * 0.7) + 430 * age * age;
        const len = 7 + hash(i + 290) * 22;
        ctx.save();
        ctx.globalAlpha = 1 - range(u, 0.5, 0.78);
        ctx.translate(x, y);
        ctx.rotate(a + (i % 2 ? 0.7 : 0));
        ctx.fillStyle = i % 3 ? ramp.bright : ramp.pale;
        ctx.beginPath();
        ctx.moveTo(-len / 2, 0);
        ctx.lineTo(0, -2.4);
        ctx.lineTo(len / 2, 0);
        ctx.lineTo(0, 2.4);
        ctx.fill();
        ctx.restore();
      }
    const q = range(u, 0, 0.21);
    const land = 1 - Math.exp(-7.5 * q) * Math.cos(14.5 * q);
    const shut = smooth(range(t, end - 0.28, end));
    const s = 1.5 - 0.5 * land + 0.03 * range(t, tf + 0.28, end - 0.3);
    metalWord(g, cx, CY, { sx: s * lerp(1, 1.4, shut), sy: s * lerp(1, 0.03, shut), depth: 18, sweep: range(u, 0.42, 1.1) });
    if (shut > 0.8) line(g.w * s * (1 - smooth(range(t, end - 0.12, end))), CY, 6, 0);
  }
  ctx.restore();
}
