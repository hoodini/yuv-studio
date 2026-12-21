// PRO: animated overlays for the auto edit, made entirely in code (the job a Lottie animation does): an emoji that
// pops in with a bounce and a wiggle inside a burst of neon sparks, and a spark burst on its own for big moments.
// Each is drawn frame by frame on a transparent canvas in headless Chrome, and encoded as a VP9 WebM with alpha,
// which the editor and the export lay over the video like any clip. Made once per look and cached.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { FFMPEG, run } from '../media';
import { DIRS } from '../store';
import { uid } from '../../shared/types';

const SIZE = 420;
const FPS = 30;
const VERSION = 1;

function findBrowser() {
  const c = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
  const hit = c.find((x) => x && fs.existsSync(x));
  if (!hit) throw new Error('Chrome or Edge is needed to draw the overlays. Set CHROME_PATH.');
  return hit;
}

export type StickerKind = 'emoji' | 'burst';

/** The drawing, a pure function of time (seconds), run in the page. Neon Studio colours: cyan and violet, no pink. */
const DRAW = `
window.draw = (kind, emoji, t, dur) => {
  const c = document.getElementById('c'), x = c.getContext('2d'), S = c.width, m = S / 2;
  x.clearRect(0, 0, S, S);
  const ease = (k) => 1 - Math.pow(1 - k, 3);
  const back = (k) => { const s = 1.9; k -= 1; return k * k * ((s + 1) * k + s) + 1; };
  const out = Math.max(0, Math.min(1, (dur - t) / 0.22));           // fade/shrink in the last 0.22 s
  // the spark burst: rays and dots flying out from the centre, and a ring that opens
  const burst = (t0, power) => {
    const k = (t - t0) / 0.55;
    if (k <= 0 || k >= 1) return;
    const e = ease(k), fade = 1 - k;
    const cols = ['#5DE1EE', '#7A6BFF', '#FFFFFF', '#17BCCF'];
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + 0.3;
      const r0 = S * (0.16 + 0.22 * e) * power, r1 = r0 + S * 0.09 * (1 - k) * power;
      x.strokeStyle = cols[i % 4]; x.globalAlpha = fade; x.lineWidth = S * 0.018 * (1 - k * 0.6); x.lineCap = 'round';
      x.beginPath(); x.moveTo(m + Math.cos(a) * r0, m + Math.sin(a) * r0); x.lineTo(m + Math.cos(a) * r1, m + Math.sin(a) * r1); x.stroke();
      const rd = S * (0.2 + 0.26 * e) * power;
      x.fillStyle = cols[(i + 1) % 4];
      x.beginPath(); x.arc(m + Math.cos(a + 0.22) * rd, m + Math.sin(a + 0.22) * rd, S * 0.012 * (1 - k), 0, Math.PI * 2); x.fill();
    }
    x.globalAlpha = fade * 0.9; x.lineWidth = S * 0.012; x.strokeStyle = '#5DE1EE';
    x.beginPath(); x.arc(m, m, S * (0.12 + 0.3 * e) * power, 0, Math.PI * 2); x.stroke();
    x.globalAlpha = 1;
  };
  if (kind === 'burst') { burst(0, 1); return; }
  burst(0.02, 0.95);
  // the emoji: pops in with an overshoot, wiggles, breathes, and shrinks away at the end
  const k = Math.min(1, t / 0.32);
  const pop = back(k);
  const wig = Math.sin(t * 13) * 0.13 * Math.exp(-t * 2.2) + Math.sin(t * 4) * 0.03;
  const breathe = 1 + Math.sin(t * 6) * 0.03 * (t > 0.32 ? 1 : 0);
  const s = Math.max(0, pop * breathe * out);
  x.save(); x.translate(m, m + (1 - out) * S * 0.05); x.rotate(wig); x.scale(s, s);
  x.shadowColor = 'rgba(122,107,255,0.55)'; x.shadowBlur = S * 0.06;
  x.font = Math.round(S * 0.46) + 'px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif';
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(emoji, 0, S * 0.02);
  x.restore();
};`;

/** Render one overlay (cached). Returns the WebM path. */
export async function makeSticker(kind: StickerKind, emoji = '', duration = kind === 'burst' ? 0.6 : 1.4): Promise<string> {
  const key = crypto.createHash('sha1').update(`${VERSION}|${kind}|${emoji}|${duration}`).digest('hex').slice(0, 14);
  const dir = path.join(DIRS.cache, 'stickers');
  fs.mkdirSync(dir, { recursive: true });
  const out = path.join(dir, `${kind}-${key}.webm`);
  if (fs.existsSync(out)) return out;
  const frames = path.join(DIRS.tmp, uid('stk_'));
  fs.mkdirSync(frames, { recursive: true });
  const browser = await puppeteer.launch({ executablePath: findBrowser(), headless: true, args: ['--no-sandbox', '--disable-gpu', '--force-color-profile=srgb'] });
  try {
    const page = await browser.newPage();
    await page.setContent(`<html><body style="margin:0;background:transparent"><canvas id="c" width="${SIZE}" height="${SIZE}"></canvas><script>${DRAW}</script></body></html>`);
    const n = Math.round(duration * FPS);
    for (let i = 0; i < n; i++) {
      const data: string = await page.evaluate((k: string, e: string, t: number, d: number) => {
        (window as any).draw(k, e, t, d);
        return (document.getElementById('c') as HTMLCanvasElement).toDataURL('image/png');
      }, kind, emoji, i / FPS, duration);
      fs.writeFileSync(path.join(frames, `${String(i).padStart(4, '0')}.png`), Buffer.from(data.split(',')[1], 'base64'));
    }
  } finally {
    await browser.close();
  }
  try {
    const tmp = out.replace(/\.webm$/, `.${process.pid}.tmp.webm`);
    await run(FFMPEG, ['-v', 'error', '-framerate', String(FPS), '-i', path.join(frames, '%04d.png'), '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', '28', '-auto-alt-ref', '0', '-y', tmp]);
    fs.renameSync(tmp, out);
  } finally {
    fs.rmSync(frames, { recursive: true, force: true });
  }
  return out;
}
