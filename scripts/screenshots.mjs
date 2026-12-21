// Regenerates the README screenshots from a running studio:
//   node scripts/screenshots.mjs <projectId> [baseUrl]
// The project should have a video clip, a title, a few captions and a sound effect on the timeline.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const [projectId, base = 'http://127.0.0.1:5177'] = process.argv.slice(2);
if (!projectId) throw new Error('usage: node scripts/screenshots.mjs <projectId> [baseUrl]');
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'screenshots');
fs.mkdirSync(out, { recursive: true });
const chrome = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => p && fs.existsSync(p));
/** The timeline opens at 80 px per second. */
const ZOOM = 80;

const browser = await puppeteer.launch({ executablePath: chrome, headless: true });
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 900, deviceScaleFactor: 1.5 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function open(lang) {
  await page.goto(`${base}/?project=${projectId}`, { waitUntil: 'networkidle2' });
  // The language, and the measuring question already answered (no), so its card does not cover the pictures.
  await page.evaluate((l) => (localStorage.setItem('studio.lang', l), localStorage.setItem('studio.consent', 'no')), lang);
  await page.goto(`${base}/?project=${projectId}`, { waitUntil: 'networkidle2' });
  // A fresh browser opens the simple view (video, scenes, assistant): switch to the full editor with its timeline.
  await sleep(800);
  if (!(await page.$('.clip'))) await page.evaluate(() => [...document.querySelectorAll('button.pill[aria-pressed="false"]')].find((b) => b.querySelector('.lucide-layers'))?.click());
  await page.waitForSelector('.clip');
  await sleep(800);
}
/** A pointer press on an element, the way the timeline listens for it. */
const press = (selector, pick = 'first', dx = 20) =>
  page.evaluate(
    (s, which, x) => {
      const all = [...document.querySelectorAll(s)];
      const el = which === 'last' ? all.pop() : all[0];
      const r = el.getBoundingClientRect();
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: r.left + x, clientY: r.top + 8, button: 0 }));
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    },
    selector,
    pick,
    dx,
  );
/** Move the playhead by pressing the ruler, then wait for the video frame to arrive. */
async function seek(t) {
  await press('.tl-ruler', 'first', t * ZOOM);
  await sleep(900);
}
const click = (selector, index = 0) => page.evaluate((s, i) => document.querySelectorAll(s)[i]?.click(), selector, index);
const shot = async (name) => {
  await sleep(500);
  await page.screenshot({ path: path.join(out, name) });
  console.log('wrote', name);
};

// 1. The editor, Hebrew interface.
await open('he');
await seek(1.2);
await shot('editor.png');

/** Wait until a label that starts as "…" while settings load has its real text. */
const settled = (selector) => page.waitForFunction((q) => [...document.querySelectorAll(q)].every((e) => e.textContent.trim() && e.textContent.trim() !== '…'), { timeout: 8000 }, selector).catch(() => {});

// 2. Fixing the transcription.
await click('.tabs button[data-tab="captions"]');
await sleep(300);
await click('.seg.big button', 2);
await sleep(2500);
await seek(2.6);
await settled('.tab-body .engine-chip');
await shot('captions.png');

// 3. Titles, with a text clip selected so the inspector shows its style.
await click('.tabs button[data-tab="text"]');
await seek(1.2);
await press('.clip-text');
await shot('titles.png');

// 4. Sounds, and a video clip's transitions in the inspector.
await click('.tabs button[data-tab="sounds"]');
await seek(3.35);
await press('.clip-video');
await page.evaluate(() => (document.querySelector('.insp-body').scrollTop = 99999));
await shot('sounds-transitions.png');

// 5. Narration with Cartesia: the voice list.
await click('.tabs button[data-tab="voice"]');
await sleep(2500);
// The public pictures do not name the voice provider or its model.
await settled('.tab-body .engine-chip');
await page.evaluate(() => {
  for (const e of document.querySelectorAll('.tab-body:not(.agent-tab) .engine-chip')) e.style.visibility = 'hidden';
});
await shot('voice.png');

// 6. The credit.
await click('.brand-btn');
await page.waitForFunction(() => !document.querySelector('.avatar img') || document.querySelector('.avatar img').complete, { timeout: 8000 }).catch(() => {});
await sleep(1200);
await shot('about.png');
await click('.dialog .icon-btn');

// 6b. The AI agent tab.
await click('.tabs button[data-tab="agent"]');
await sleep(800);
await shot('agent.png');

// 6c. Export with the social presets.
await click('.topbar .cta');
await sleep(400);
await page.evaluate(() => [...document.querySelectorAll('.preset-chips .chip-btn')][3]?.click());
await shot('export-presets.png');
await click('.dialog .icon-btn');

// 7. Export dialog.
await click('.topbar .cta');
await shot('export.png');
await click('.dialog .icon-btn');

// 7b. "Edit it for me" (the second step), and a new customer's onboarding. The customers of this studio are real
// people, so the answers that carry their names, logos and end slides are replaced with made-up ones BEFORE they
// reach the page, and the picture is not written if any real name is still on screen.
const FAKE = ['YUV.AI', 'סטודיו נגה', 'Dana Levi'];
const real = new Set();
/** Every name a style carries, from the whole list, so the check below knows what must not appear. */
const learn = (s) => {
  for (const n of [s?.name, s?.follow, s?.house?.follow, s?.profile?.credit?.name, s?.profile?.credit?.title, ...(s?.house?.words || []), ...(s?.words || [])]) if (typeof n === 'string' && n.trim()) real.add(n.trim());
};
/** Made-up styles built from an allowlist of fields: nothing else of the real ones reaches the page. */
const fakeStyles = (list) => {
  for (const s of list || []) learn(s);
  return (list || []).slice(0, FAKE.length).map((s, i) => ({ id: s.id, isDefault: !!s.isDefault, name: FAKE[i], colors: s.colors, house: { style: s.house?.style || 'auto', endCard: false, follow: '', words: [] } }));
};
await page.setRequestInterception(true);
page.on('request', async (req) => {
  const u = new URL(req.url());
  const hit = req.method() === 'GET' && (/^\/api\/projects\/[^/]+\/pro\/auto$/.test(u.pathname) || u.pathname === '/api/pro/styles' || u.pathname === '/api/pro/clients');
  if (!hit) return void req.continue();
  const r = await fetch(req.url());
  let j = await r.json();
  if (Array.isArray(j)) j = fakeStyles(j);
  else {
    if (j.taste?.creator) real.add(j.taste.creator);
    j = { ...j, styles: fakeStyles(j.styles), taste: { ...j.taste, creator: 'Dana Levi', notes: [] } };
  }
  let body = JSON.stringify(j);
  for (const n of real) if (!FAKE.includes(n)) body = body.split(n).join(FAKE[2]);
  req.respond({ status: 200, contentType: 'application/json', body });
});
/** Every real name gone from the text and the fields of the page, or no picture. */
const assertNeutral = async () => {
  const seen = await page.evaluate(() => document.body.innerText + ' ' + [...document.querySelectorAll('input, textarea')].map((e) => e.value).join(' '));
  // Short names are matched as whole words, so a two-letter name cannot hide inside another word, nor slip through.
  const left = [...real].filter((n) => !FAKE.includes(n) && (n.length > 3 ? seen.includes(n) : new RegExp(`(^|[\\s,.:;!?()"'])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[\\s,.:;!?()"'])`).test(seen)));
  if (left.length) throw new Error(`A real customer name is still on screen; no picture written (${left.length})`);
};
await click('.steps .step', 1);
await page.waitForSelector('.efm-styles .chip-btn[role="radio"]', { timeout: 15000 });
await sleep(1200);
await assertNeutral();
await shot('edit-for-me.png');
await page.evaluate(() => [...document.querySelectorAll('.efm-styles .chip-btn')].pop()?.click());
await page.waitForSelector('.onboarding', { timeout: 15000 });
await sleep(1000);
await assertNeutral();
await shot('onboarding.png');
await page.keyboard.press('Escape');
await page.evaluate(() => document.querySelectorAll('[role="dialog"] header .icon-btn').forEach((b) => b.click()));
await sleep(500);
page.removeAllListeners('request');
await page.setRequestInterception(false);

// 8. English interface.
await open('en');
await seek(3.4);
await shot('editor-en.png');

await page.evaluate(() => localStorage.setItem('studio.lang', 'he'));
await browser.close();
