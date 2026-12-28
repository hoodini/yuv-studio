// PRO: the cards of a review: two products against each other on one line of the table, one number that matters, the
// good and the bad, the whole table at the end. Drawn from fixed templates in the brand's colours (never by a model, so
// a value on screen is always the one that was read from its source), at the size of the frame, with alpha: the
// footage goes on underneath, dimmed. Only the entrance is drawn; the last frame is then held for as long as the line
// is spoken.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { FFMPEG, run } from '../media';
import { DIRS } from '../store';
import { drawFrames, type Palette } from './motion';

export type Card =
  | { type: 'versus'; label: string; names: string[]; values: string[]; win: number }
  | { type: 'stat'; name: string; label: string; value: string }
  | { type: 'points'; title: string; items: { text: string; good: boolean }[] }
  | { type: 'table'; names: string[]; rows: { label: string; values: string[]; win: number }[] };

const ENTER = 1.3;
const CODE = `function draw(ctx, t, dur, W, H, P) {
  const S = Math.min(W, H) / 1080, tall = H > W, he = RTL;
  const cl = (v) => Math.max(0, Math.min(1, v));
  const out = (k) => 1 - Math.pow(1 - cl(k), 3);
  const back = (k) => { k = cl(k) - 1; return k * k * (2.5 * k + 1.5) + 1; };
  const at = (from, len) => out((t - from) / len);
  ctx.direction = he ? 'rtl' : 'ltr'; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(8,8,12,' + 0.66 * at(0, 0.25) + ')'; ctx.fillRect(0, 0, W, H);
  const neon = (x0, y0, x1, y1) => { const g = ctx.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, P.primary); g.addColorStop(1, P.accent); return g; };
  // A name in Latin letters inside a right-to-left card keeps its own order ("1 Pro+", not "+1 Pro").
  const own = (s) => (/[\\u0590-\\u05FF]/.test(s) ? s : '\\u2066' + s + '\\u2069');
  const fit = (s, size, max, w) => { s = own(s); size *= S; for (; size > 20 * S; size -= 2 * S) { ctx.font = w + ' ' + size + 'px Assistant'; if (ctx.measureText(s).width <= max) break; } return size; };
  const text = (s, x, y, size, max, color, w) => { fit(s, size, max, w || 800); ctx.fillStyle = color; ctx.fillText(own(s), x, y); };
  const panel = (x, y, w, h, hot) => {
    ctx.save();
    if (hot) { ctx.shadowColor = P.primary; ctx.shadowBlur = 60 * S; }
    ctx.fillStyle = 'rgba(20,20,29,0.94)'; ctx.beginPath(); ctx.roundRect(x, y, w, h, 40 * S); ctx.fill(); ctx.shadowBlur = 0;
    ctx.lineWidth = (hot ? 5 : 2) * S; ctx.strokeStyle = hot ? neon(x, y, x + w, y + h) : 'rgba(255,255,255,0.16)'; ctx.stroke(); ctx.restore();
  };
  const mark = (x, y, r, good) => {
    ctx.save(); ctx.fillStyle = good ? neon(x - r, y - r, x + r, y + r) : 'rgba(255,255,255,0.16)'; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = r * 0.24; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.beginPath();
    if (good) { ctx.moveTo(x - r * 0.42, y + r * 0.04); ctx.lineTo(x - r * 0.1, y + r * 0.36); ctx.lineTo(x + r * 0.46, y - r * 0.32); }
    else { const q = r * 0.34; ctx.moveTo(x - q, y - q); ctx.lineTo(x + q, y + q); ctx.moveTo(x + q, y - q); ctx.lineTo(x - q, y + q); }
    ctx.stroke(); ctx.restore();
  };
  const moved = (dx, dy, k, f) => { ctx.save(); ctx.globalAlpha = cl(k * 1.6); ctx.translate(dx * (1 - k), dy * (1 - k)); f(); ctx.restore(); };
  // The captions keep the bottom of the frame: everything here stays above them.
  const top = H * (tall ? 0.15 : 0.1), bottom = H * (tall ? 0.63 : 0.74), cx = W / 2, side = (tall ? 70 : 130) * S;
  if (D.type === 'versus') {
    const n = D.names.length, gap = 36 * S;
    if (D.label) moved(0, -50 * S, back((t - 0.05) / 0.4), () => text(D.label, cx, top + 52 * S, 92, W - side * 2, '#FFFFFF'));
    const y0 = top + (D.label ? 130 * S : 0), hh = bottom - y0;
    for (let i = 0; i < n; i++) {
      const w = tall ? W - side * 2 : (W - side * 2 - gap * (n - 1)) / n, h = tall ? (hh - gap * (n - 1)) / n : hh;
      const x = tall ? side : side + (he ? n - 1 - i : i) * (w + gap), y = tall ? y0 + i * (h + gap) : y0;
      const hot = D.win === i && t > 0.75;
      moved((tall ? (i ? 1 : -1) : (x < cx - w / 2 ? -1 : 1)) * 260 * S, 0, back((t - 0.15 - i * 0.12) / 0.5), () => {
        panel(x, y, w, h, hot);
        text(D.names[i], x + w / 2, y + h * (D.values[i] ? 0.24 : 0.5), D.values[i] ? 56 : 110, w - (D.values[i] ? 70 : 200) * S, D.values[i] ? '#C9C9D8' : '#FFFFFF');
        if (D.values[i]) text(D.values[i], x + w / 2, y + h * 0.6, tall ? 150 : 170, w - 80 * S, hot ? neon(x, y, x + w, y) : '#FFFFFF');
        if (D.win === i) { const k = back((t - 0.75) / 0.35); if (k > 0) mark(x + w / 2, y + 2 * S, 38 * S * k, true); }
      });
    }
    if (!D.label && n === 2) { const k = back((t - 0.5) / 0.35), y = tall ? y0 + hh / 2 : y0 + hh / 2; if (k > 0) { ctx.fillStyle = '#FFFFFF'; ctx.beginPath(); ctx.arc(cx, y, 74 * S * k, 0, 7); ctx.fill(); ctx.font = '400 ' + 66 * S * k + 'px Anton'; ctx.fillStyle = '#08080C'; ctx.fillText('VS', cx, y + 4 * S); } }
  } else if (D.type === 'stat') {
    const y = (top + bottom) / 2;
    moved(0, 40 * S, at(0.05, 0.35), () => text(D.name, cx, y - 190 * S, 58, W - side * 2, '#C9C9D8'));
    const k = back((t - 0.15) / 0.5); ctx.save(); ctx.globalAlpha = cl(k * 1.6); ctx.translate(cx, y); ctx.scale(0.6 + 0.4 * k, 0.6 + 0.4 * k);
    ctx.shadowColor = P.accent; ctx.shadowBlur = 50 * S; text(D.value, 0, 0, 300, W - side * 2, neon(-W * 0.3, 0, W * 0.3, 0)); ctx.restore();
    moved(0, 50 * S, at(0.45, 0.4), () => text(D.label, cx, y + 190 * S, 78, W - side * 2, '#FFFFFF'));
  } else if (D.type === 'points') {
    moved(0, -50 * S, back((t - 0.05) / 0.4), () => text(D.title, cx, top + 55 * S, 92, W - side * 2, '#FFFFFF'));
    const y0 = top + 135 * S, gap = 24 * S, n = D.items.length, h = Math.min(170 * S, (bottom - y0 - gap * (n - 1)) / n), w = Math.min(W - side * 2, 1300 * S), x = cx - w / 2;
    D.items.forEach((it, i) => moved((he ? 1 : -1) * 240 * S, 0, back((t - 0.2 - i * 0.16) / 0.45), () => {
      const y = y0 + i * (h + gap); panel(x, y, w, h, false);
      const mx = he ? x + w - 80 * S : x + 80 * S; mark(mx, y + h / 2, 34 * S, it.good);
      fit(it.text, 62, w - 200 * S, 800); ctx.fillStyle = '#FFFFFF'; ctx.textAlign = he ? 'right' : 'left'; ctx.fillText(own(it.text), he ? mx - 64 * S : mx + 64 * S, y + h / 2); ctx.textAlign = 'center';
    }));
  } else {
    const n = D.names.length, rows = D.rows.length, y0 = top, h = Math.min(150 * S, (bottom - y0) / (rows + 1)), w = W - side * 2, lw = w * (tall ? 0.26 : 0.22), cw = (w - lw) / n;
    const col = (i) => (he ? side + w - lw - cw * (i + 0.5) : side + lw + cw * (i + 0.5));
    ctx.save(); ctx.globalAlpha = at(0, 0.3); panel(side, y0, w, h * (rows + 1), false); ctx.restore();
    D.names.forEach((s, i) => moved(0, -30 * S, at(0.1 + i * 0.1, 0.35), () => text(s, col(i), y0 + h / 2, 50, cw - 30 * S, '#FFFFFF')));
    D.rows.forEach((r, k) => moved(0, 40 * S, at(0.3 + k * 0.13, 0.4), () => {
      const y = y0 + h * (k + 1); ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(side + 30 * S, y, w - 60 * S, 2 * S);
      text(r.label, he ? side + w - lw / 2 : side + lw / 2, y + h / 2, 42, lw - 34 * S, '#A9A9BC');
      r.values.forEach((v, i) => text(v || '?', col(i), y + h / 2, 54, cw - 40 * S, r.win === i ? neon(col(i) - cw / 2, 0, col(i) + cw / 2, 0) : '#FFFFFF'));
    }));
  }
}`;

/** The card as a WebM with alpha that stays up for `seconds`, or null when it could not be drawn. Cached. */
export async function makeCard(card: Card, P: Palette, o: { width: number; height: number; seconds: number; lang: 'he' | 'en' }): Promise<string | null> {
  const seconds = Math.ceil(o.seconds * 2) / 2;
  const key = crypto.createHash('sha1').update(JSON.stringify([2, CODE.length, card, P, o.width, o.height, seconds, o.lang])).digest('hex').slice(0, 16);
  const dir = path.join(DIRS.cache, 'motion');
  fs.mkdirSync(dir, { recursive: true });
  const out = path.join(dir, `card-${key}.webm`);
  if (fs.existsSync(out)) return out;
  try {
    // The texts go in as JSON: the template's code never changes.
    const { frames } = await drawFrames(`const D = ${JSON.stringify(card).replace(/</g, '\\u003c')};\nconst RTL = ${o.lang === 'he'};\n${CODE}`, P, ENTER, o.width, o.height);
    try {
      const tmp = out.replace(/\.webm$/, `.${process.pid}.tmp.webm`);
      await run(FFMPEG, ['-v', 'error', '-framerate', '30', '-i', path.join(frames, '%04d.png'), '-vf', `tpad=stop_mode=clone:stop_duration=${Math.max(0.1, seconds - ENTER).toFixed(2)}`, '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', '24', '-deadline', 'realtime', '-cpu-used', '5', '-row-mt', '1', '-auto-alt-ref', '0', '-y', tmp]);
      fs.renameSync(tmp, out);
      return out;
    } finally {
      fs.rmSync(frames, { recursive: true, force: true });
    }
  } catch (e: any) {
    console.error('[card]', card.type, e?.message || e);
    return null;
  }
}
