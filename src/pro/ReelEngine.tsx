// PRO: what the auto reel shows while it works, "under the hood", at 60 fps on one canvas.
// The user's own clips orbit on one side; one at a time they fly into the engine (a neon ring with two wings that beat
// harder as the work gets heavier), and come out the other side as cuts on a phone that fills up shot by shot.
// What the core does follows the real job: it scans the clips, writes the story (letters circle it), records the
// narration (a waveform pulses round it) and assembles the edit (a fast stream into the phone).
// Only transforms on one canvas, no layout work per frame; it slows right down under prefers-reduced-motion.
import { Check } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';

const CYAN = [23, 188, 207];
const VIOLET = [122, 107, 255];
const mix = (k: number, a = 1) => `rgba(${CYAN.map((c, i) => Math.round(c + (VIOLET[i] - c) * k)).join(',')},${a})`;
const ease = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);

/** A soft round glow, drawn once and stamped with 'lighter' (shadowBlur every frame would cost far too much). */
function glowSprite(rgb: number[], size = 128) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  r.addColorStop(0, `rgba(${rgb.join(',')},0.9)`);
  r.addColorStop(0.35, `rgba(${rgb.join(',')},0.32)`);
  r.addColorStop(1, `rgba(${rgb.join(',')},0)`);
  g.fillStyle = r;
  g.fillRect(0, 0, size, size);
  return c;
}

function rrect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}
function cover(g: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const r = img.naturalWidth / img.naturalHeight;
  let sw = img.naturalWidth;
  let sh = img.naturalHeight;
  if (r > w / h) sw = sh * (w / h);
  else sh = sw / (w / h);
  g.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, x, y, w, h);
}

export type EngineStage = 0 | 1 | 2 | 3 | 4;
export const stageOf = (p: number): EngineStage => (p >= 1 ? 4 : p >= 0.86 ? 3 : p >= 0.6 ? 2 : p >= 0.555 ? 1 : 0);

export function ReelEngine({ thumbs, progress, message, aspect, narrate, he }: { thumbs: string[]; progress: number; message: string; aspect: '9:16' | '16:9'; narrate: boolean; he: boolean }) {
  const L = (h: string, e: string) => (he ? h : e);
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const pct = useRef<HTMLSpanElement>(null);
  const fill = useRef<HTMLElement>(null);
  const target = useRef(progress);
  target.current = progress;
  const stage = stageOf(progress);
  const list = useMemo(() => thumbs.filter(Boolean).slice(0, 12), [thumbs.join('|')]);

  useEffect(() => {
    const cv = canvas.current!;
    const g = cv.getContext('2d')!;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const imgs = list.map((src) => Object.assign(new Image(), { src, decoding: 'async' }));
    const ok = (i: HTMLImageElement) => i.complete && i.naturalWidth > 0;
    const spC = glowSprite(CYAN);
    const spV = glowSprite(VIOLET);
    const glyphs = he ? 'אבגדהוזחטיכלמנסעפצקרשת' : 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    let W = 0;
    let H = 0;
    let dpr = 1;
    const size = () => {
      const r = wrap.current!.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = r.width;
      H = r.height;
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(wrap.current!);

    type Flyer = { img: number; t0: number };
    type Dot = { t0: number; life: number; a: number; k: number; from: 0 | 1 };
    const flyers: Flyer[] = [];
    const dots: Dot[] = [];
    let shown = target.current;
    let lastFly = 0;
    let lastDot = 0;
    let scanImg = 0;
    let t0 = performance.now();
    let prev = t0;
    let raf = 0;

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - prev) / 1000);
      prev = now;
      const t = ((now - t0) / 1000) * (calm ? 0.3 : 1);
      shown += (target.current - shown) * Math.min(1, dt * 2.5);
      const st = stageOf(target.current);
      if (pct.current) pct.current.textContent = `${Math.round(shown * 100)}%`;
      if (fill.current) fill.current.style.transform = `scaleX(${Math.max(0.01, shown)})`;

      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);
      const rtl = he;
      // the scene's unit: three columns on a wide dialog, a little tighter on a phone so nothing gets tiny
      const S = Math.min(W / (W < 480 ? 2.45 : 3.1), H * 0.9);
      const src = { x: rtl ? W * 0.82 : W * 0.18, y: H * 0.5 };
      const core = { x: W * 0.5, y: H * 0.5 };
      const dst = { x: rtl ? W * 0.18 : W * 0.82, y: H * 0.5 };
      const R = S * 0.2;
      const effort = [0.9, 0.7, 0.8, 1.25, 0.35][st];

      // the studio: slow violet and cyan light behind everything
      g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 3; i++) {
        const s = S * (1.5 + i * 0.35);
        const x = W * (0.25 + 0.25 * i) + Math.sin(t * 0.21 + i * 2) * W * 0.06;
        const y = H * 0.5 + Math.cos(t * 0.17 + i) * H * 0.18;
        g.globalAlpha = 0.16;
        g.drawImage(i % 2 ? spC : spV, x - s / 2, y - s / 2, s, s);
      }
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';

      // 1. the media: the user's clips orbiting on a tilted ring
      const n = Math.max(1, imgs.length);
      const card = S * 0.27;
      const order = imgs.map((_, i) => {
        const a = t * 0.45 + (i / n) * Math.PI * 2;
        return { i, a, z: Math.sin(a) };
      });
      order.sort((a, b) => a.z - b.z);
      for (const o of order) {
        const img = imgs[o.i];
        const sc = 0.62 + 0.38 * ((o.z + 1) / 2);
        const x = src.x + Math.cos(o.a) * S * 0.3;
        const y = src.y + o.z * S * 0.09 - S * 0.02;
        const w = card * sc;
        const h = card * 1.25 * sc;
        g.save();
        g.globalAlpha = 0.45 + 0.55 * ((o.z + 1) / 2);
        g.translate(x, y);
        g.rotate(Math.cos(o.a) * 0.12);
        rrect(g, -w / 2, -h / 2, w, h, w * 0.16);
        g.fillStyle = '#14141b';
        g.fill();
        if (ok(img)) {
          g.clip();
          cover(g, img, -w / 2, -h / 2, w, h);
        }
        g.restore();
        g.save();
        g.translate(x, y);
        g.rotate(Math.cos(o.a) * 0.12);
        g.globalAlpha = 0.5 * ((o.z + 1) / 2);
        rrect(g, -w / 2, -h / 2, w, h, w * 0.16);
        g.strokeStyle = mix(o.i / n, 0.9);
        g.lineWidth = 1.2;
        g.stroke();
        g.restore();
      }

      // a clip leaves the ring for the engine every so often (more often while the clips are being watched)
      const every = [0.9, 2.2, 1.8, 0.7, 99][st] / (calm ? 0.4 : 1);
      if (imgs.length && t - lastFly > every) {
        lastFly = t;
        flyers.push({ img: Math.floor(Math.random() * imgs.length), t0: t });
      }
      for (let k = flyers.length - 1; k >= 0; k--) {
        const f = flyers[k];
        const u = (t - f.t0) / 0.85;
        if (u >= 1) {
          flyers.splice(k, 1);
          scanImg = f.img;
          for (let j = 0; j < 14; j++) dots.push({ t0: t, life: 0.5 + Math.random() * 0.4, a: Math.random() * Math.PI * 2, k: Math.random(), from: 1 });
          continue;
        }
        const e = ease(u);
        const cx = src.x + (core.x - src.x) * e;
        const cy = src.y + (core.y - src.y) * e - Math.sin(e * Math.PI) * S * 0.22;
        const sc = 1 - e * 0.75;
        const w = card * sc;
        const h = card * 1.25 * sc;
        const img = imgs[f.img];
        g.save();
        g.translate(cx, cy);
        g.rotate((rtl ? 1 : -1) * e * 0.6);
        rrect(g, -w / 2, -h / 2, w, h, w * 0.16);
        g.fillStyle = '#14141b';
        g.fill();
        if (ok(img)) {
          g.clip();
          cover(g, img, -w / 2, -h / 2, w, h);
        }
        g.restore();
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = 0.5 * (1 - e);
        g.drawImage(spC, cx - w, cy - w, w * 2, w * 2);
        g.globalAlpha = 1;
        g.globalCompositeOperation = 'source-over';
      }

      // 2. the engine: two wings that beat, and a ring that spins
      const beat = Math.sin(t * Math.PI * 2 * (0.9 + effort * 0.9));
      g.globalCompositeOperation = 'lighter';
      for (const side of [-1, 1]) {
        // a wing: eight feathers fanned upward and out, the outer ones longest; the whole fan beats as one
        const F = 8;
        const flap = beat * 0.32 * effort;
        for (let i = 0; i < F; i++) {
          const k = i / (F - 1);
          const len = R * (1.05 + 1.25 * Math.sin(0.35 + k * 2.2)) * (st === 4 ? 1.15 : 1);
          const ang = -1.45 + k * 1.35 + flap * (0.55 + 0.45 * k);
          const rx = core.x + side * R * (0.55 + 0.25 * k);
          const ry = core.y - R * (0.35 - 0.45 * k);
          const tx = rx + side * Math.cos(ang) * len;
          const ty = ry + Math.sin(ang) * len;
          // the feather's normal, pointing down and back (the trailing edge carries the width)
          const nx = Math.sin(ang) * side * -1;
          const ny = Math.cos(ang);
          const wdt = R * (0.42 - 0.12 * k);
          const gr = g.createLinearGradient(rx, ry, tx, ty);
          gr.addColorStop(0, mix(k * 0.4, 0.55));
          gr.addColorStop(0.6, mix(0.5 + k * 0.5, 0.32));
          gr.addColorStop(1, mix(1, 0));
          g.fillStyle = gr;
          g.beginPath();
          g.moveTo(rx, ry);
          g.quadraticCurveTo(rx + (tx - rx) * 0.45 - nx * wdt, ry + (ty - ry) * 0.45 - ny * wdt, tx, ty);
          g.quadraticCurveTo(rx + (tx - rx) * 0.5 + nx * wdt * 0.25, ry + (ty - ry) * 0.5 + ny * wdt * 0.25, rx, ry);
          g.fill();
          // the shaft: a thin bright line down the middle
          g.strokeStyle = mix(k, 0.35);
          g.lineWidth = 1;
          g.beginPath();
          g.moveTo(rx, ry);
          g.lineTo(rx + (tx - rx) * 0.85, ry + (ty - ry) * 0.85);
          g.stroke();
        }
      }
      const pulse = 1 + 0.06 * Math.max(0, beat) * effort;
      g.globalAlpha = 0.75;
      g.drawImage(spV, core.x - R * 2.6 * pulse, core.y - R * 2.6 * pulse, R * 5.2 * pulse, R * 5.2 * pulse);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
      // inside the ring: the work itself
      g.save();
      g.beginPath();
      g.arc(core.x, core.y, R * 0.92, 0, Math.PI * 2);
      g.fillStyle = '#0b0b12';
      g.fill();
      g.clip();
      const sImg = imgs[scanImg];
      if (st === 0 && sImg && ok(sImg)) {
        g.globalAlpha = 0.85;
        cover(g, sImg, core.x - R, core.y - R, R * 2, R * 2);
        const sy = core.y - R + ((t * 1.4) % 1) * R * 2;
        const lg = g.createLinearGradient(0, sy - R * 0.3, 0, sy);
        lg.addColorStop(0, 'rgba(23,188,207,0)');
        lg.addColorStop(1, 'rgba(93,225,238,0.55)');
        g.globalAlpha = 1;
        g.fillStyle = lg;
        g.fillRect(core.x - R, sy - R * 0.3, R * 2, R * 0.3);
        g.fillStyle = '#5DE1EE';
        g.fillRect(core.x - R, sy - 1, R * 2, 2);
      } else if (st === 1) {
        g.fillStyle = '#fff';
        g.font = `700 ${Math.round(R * 0.5)}px Assistant, Inter, sans-serif`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(glyphs[Math.floor(t * 9) % glyphs.length], core.x, core.y);
      } else if (st === 2) {
        for (let i = 0; i < 9; i++) {
          const hgt = R * (0.25 + 0.75 * Math.abs(Math.sin(t * 7 + i * 1.7) * Math.sin(t * 3.1 + i)));
          g.fillStyle = mix(i / 8);
          g.fillRect(core.x - R * 0.72 + i * R * 0.17, core.y - hgt / 2, R * 0.1, hgt);
        }
      } else if (st >= 3) {
        const tri = R * 0.36;
        g.fillStyle = '#fff';
        g.beginPath();
        g.moveTo(core.x - tri * 0.4, core.y - tri * 0.55);
        g.lineTo(core.x + tri * 0.6, core.y);
        g.lineTo(core.x - tri * 0.4, core.y + tri * 0.55);
        g.fill();
      }
      g.restore();
      // the ring: arcs in the brand gradient, spinning against each other
      for (let i = 0; i < 3; i++) {
        const rr = R * (1 + i * 0.12);
        const rot = t * (i % 2 ? -1 : 1) * (0.8 + i * 0.4) * effort;
        g.lineWidth = i === 0 ? 3 : 1.5;
        g.lineCap = 'round';
        const segs = 3 + i;
        for (let s = 0; s < segs; s++) {
          const a = rot + (s / segs) * Math.PI * 2;
          g.strokeStyle = mix(s / segs, i === 0 ? 0.95 : 0.55);
          g.beginPath();
          g.arc(core.x, core.y, rr, a, a + (Math.PI * 2) / segs - 0.35);
          g.stroke();
        }
      }
      // the story: letters circling the ring
      if (st === 1) {
        g.font = `700 ${Math.round(R * 0.26)}px Assistant, Inter, sans-serif`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        for (let i = 0; i < 12; i++) {
          const a = t * 0.9 + (i / 12) * Math.PI * 2;
          g.fillStyle = mix(i / 12, 0.4 + 0.6 * ((Math.sin(a * 2 + t) + 1) / 2));
          g.fillText(glyphs[(i * 5 + Math.floor(t * 2)) % glyphs.length], core.x + Math.cos(a) * R * 1.55, core.y + Math.sin(a) * R * 1.55);
        }
      }

      // 3. the stream from the engine into the phone
      const rate = [0.12, 0.09, 0.07, 0.025, 0.5][st] * (calm ? 3 : 1);
      if (t - lastDot > rate) {
        lastDot = t;
        dots.push({ t0: t, life: 0.9 + Math.random() * 0.5, a: (Math.random() - 0.5) * 0.9, k: Math.random(), from: 0 });
      }
      g.globalCompositeOperation = 'lighter';
      for (let k = dots.length - 1; k >= 0; k--) {
        const d = dots[k];
        const u = (t - d.t0) / d.life;
        if (u >= 1) {
          dots.splice(k, 1);
          continue;
        }
        let x: number;
        let y: number;
        if (d.from === 1) {
          // a clip bursting as it enters the engine
          const r2 = R * (0.9 + ease(u) * 1.3);
          x = core.x + Math.cos(d.a) * r2;
          y = core.y + Math.sin(d.a) * r2;
        } else {
          const e = ease(u);
          const sx = core.x + (dst.x > core.x ? R : -R);
          x = sx + (dst.x - sx) * e;
          y = core.y + Math.sin(e * Math.PI) * d.a * S * 0.35;
        }
        const s = R * (0.42 - 0.3 * u);
        g.globalAlpha = (1 - u) * 0.9;
        g.drawImage(d.k > 0.5 ? spC : spV, x - s / 2, y - s / 2, s, s);
      }
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';

      // 4. the phone: the edit, cut by cut, and a timeline that fills with the job
      const tall = aspect === '9:16';
      const ph = tall ? S * 0.78 : S * 0.42;
      const pw = tall ? ph * (9 / 16) : S * 0.62;
      const phh = tall ? ph : pw * (9 / 16);
      const px = dst.x - pw / 2;
      const py = dst.y - phh / 2;
      g.save();
      rrect(g, px - 5, py - 5, pw + 10, phh + 10, pw * 0.14);
      g.fillStyle = '#101016';
      g.fill();
      g.lineWidth = 1.5;
      const pg = g.createLinearGradient(px, py, px + pw, py + phh);
      pg.addColorStop(0, mix(0, 0.9));
      pg.addColorStop(1, mix(1, 0.9));
      g.strokeStyle = pg;
      g.stroke();
      rrect(g, px, py, pw, phh, pw * 0.1);
      g.clip();
      g.fillStyle = '#08080c';
      g.fillRect(px, py, pw, phh);
      const cut = st >= 3 ? 0.32 : 0.9;
      const shot = Math.floor(t / cut);
      const within = (t % cut) / cut;
      const cur = imgs.length ? imgs[shot % imgs.length] : null;
      const before = imgs.length ? imgs[(shot + imgs.length - 1) % imgs.length] : null;
      const fillUp = Math.min(1, shown * 1.05);
      if (before && ok(before) && fillUp > 0.05) cover(g, before, px, py, pw, phh);
      if (cur && ok(cur) && fillUp > 0.05) {
        // a wipe for each cut, from the reading side
        const wx = pw * ease(within * 2.2);
        g.save();
        g.beginPath();
        if (rtl) g.rect(px + pw - wx, py, wx, phh);
        else g.rect(px, py, wx, phh);
        g.clip();
        const zoom = 1 + 0.06 * within;
        cover(g, cur, px - (pw * (zoom - 1)) / 2, py - (phh * (zoom - 1)) / 2, pw * zoom, phh * zoom);
        g.restore();
      }
      // fade the picture in as the edit fills up
      g.fillStyle = `rgba(8,8,12,${0.75 * (1 - fillUp)})`;
      g.fillRect(px, py, pw, phh);
      // captions bar and timeline
      if (st >= 2) {
        g.fillStyle = 'rgba(255,255,255,0.92)';
        const cw = pw * (0.45 + 0.25 * Math.abs(Math.sin(shot)));
        rrect(g, px + (pw - cw) / 2, py + phh * 0.7, cw, phh * 0.055, phh * 0.03);
        g.fill();
      }
      const tlH = Math.max(4, phh * 0.035);
      g.fillStyle = 'rgba(255,255,255,0.14)';
      g.fillRect(px + pw * 0.08, py + phh - tlH * 3, pw * 0.84, tlH);
      const segs = Math.max(1, Math.round(shown * 14));
      for (let s = 0; s < segs; s++) {
        const sw = (pw * 0.84) / 14;
        g.fillStyle = mix(s / 13, 0.95);
        const sx = rtl ? px + pw * 0.92 - (s + 1) * sw : px + pw * 0.08 + s * sw;
        g.fillRect(sx + 1, py + phh - tlH * 3, sw - 2, tlH);
      }
      g.restore();
      // the finished edit glows
      if (st === 4) {
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = 0.35 + 0.15 * Math.sin(t * 4);
        g.drawImage(spC, dst.x - pw * 1.4, dst.y - phh, pw * 2.8, phh * 2);
        g.globalAlpha = 1;
        g.globalCompositeOperation = 'source-over';
      }
    };
    raf = requestAnimationFrame((n) => ((t0 = prev = n), frame(n)));
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [list, aspect, he]);

  const steps: { s: EngineStage; he: string; en: string }[] = [
    { s: 0, he: 'צופה בכל קליף', en: 'Watching every clip' },
    { s: 1, he: 'כותב את הסיפור', en: 'Writing the story' },
    ...(narrate ? [{ s: 2 as EngineStage, he: 'מקליט קריינות', en: 'Recording the narration' }] : []),
    { s: 3, he: 'מרכיב ועורך', en: 'Cutting it together' },
  ];
  // without narration the server jumps from the story to assembling; count that stage as the story
  const live = !narrate && stage === 2 ? 1 : stage;

  return (
    <div className="re">
      <div className="re-stage" ref={wrap}>
        <canvas ref={canvas} aria-hidden />
      </div>
      <div className="re-head" aria-live="polite">
        <strong dir="auto">{message}</strong>
        <span ref={pct} className="re-pct" dir="ltr">
          0%
        </span>
      </div>
      <div className="re-bar">
        <i ref={fill} />
      </div>
      <ol className="re-steps">
        {steps.map((x) => (
          <li key={x.s} className={live > x.s ? 'done' : live === x.s ? 'now' : ''}>
            <span className="dot">{live > x.s ? <Check size={12} strokeWidth={3} /> : null}</span>
            {L(x.he, x.en)}
          </li>
        ))}
      </ol>
    </div>
  );
}
