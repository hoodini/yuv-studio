// Product analytics in the browser: anonymous, to the studio's own server (server/analytics.ts), and only after the
// person agreed in the consent banner. What is measured: screens, clicks (a button's data-track id or its kind, never
// its text - a button can carry a project name), rage clicks, errors, the steps to a finished video, and the thumbs
// after an automatic edit. Never content: no video, transcript, prompt, file or project name.
type Props = Record<string, string | number | boolean>;

const KEY_CONSENT = 'studio.consent';
const KEY_ID = 'studio.aid';
let queue: { n: string; t: number; u: string; s: string; p: Props }[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let variants: Record<string, string> = {};

const store = {
  get(k: string) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string) {
    try {
      localStorage.setItem(k, v);
    } catch {}
  },
};
const rand = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');

/** 'yes' | 'no' | null (not asked yet). */
export const consent = () => store.get(KEY_CONSENT) as 'yes' | 'no' | null;
export function setConsent(v: 'yes' | 'no') {
  store.set(KEY_CONSENT, v);
  if (v === 'yes') {
    track('consent', { value: 'yes' });
    void loadExperiments();
  } else queue = [];
}

function anonId() {
  let id = store.get(KEY_ID);
  if (!id) {
    id = rand(20);
    store.set(KEY_ID, id);
  }
  return id;
}
let session = '';
const sessionId = () => {
  if (session) return session;
  try {
    session = sessionStorage.getItem('studio.sid') || rand(12);
    sessionStorage.setItem('studio.sid', session);
  } catch {
    session = rand(12);
  }
  return session;
};

/** Record an event (dropped silently without consent). */
export function track(n: string, p: Props = {}) {
  if (consent() !== 'yes') return;
  queue.push({ n, t: Date.now(), u: anonId(), s: sessionId(), p });
  if (queue.length >= 40) flush();
  else if (!timer) timer = setTimeout(flush, 5000);
}

export function flush(beacon = false) {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!queue.length) return;
  const body = JSON.stringify({ events: queue.splice(0, 200), lang: document.documentElement.lang || '' });
  if (beacon && navigator.sendBeacon) navigator.sendBeacon('/api/a/e', new Blob([body], { type: 'application/json' }));
  else void fetch('/api/a/e', { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => {});
}

/** The variant of an A/B experiment for this person ('' when not in it or before consent). */
export const variant = (id: string) => variants[id] || '';
async function loadExperiments() {
  if (consent() !== 'yes') return;
  try {
    const r = await fetch(`/api/a/config?u=${encodeURIComponent(anonId())}`);
    variants = (await r.json()).experiments || {};
    for (const [id, v] of Object.entries(variants)) track('exposure', { experiment: id, variant: v });
  } catch {}
}

/** Forget everything recorded about this browser, here and on the server. */
export async function forgetMe() {
  // Stop first, so nothing new is recorded while the old is deleted.
  setConsent('no');
  if (timer) clearTimeout(timer);
  timer = null;
  const u = store.get(KEY_ID);
  if (!u) return;
  const r = await fetch('/api/a/forget', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ u }) });
  // The id is kept until the server confirms, so a failed attempt can be tried again.
  if (!r.ok) throw new Error(String(r.status));
  try {
    localStorage.removeItem(KEY_ID);
  } catch {}
}

/** What a click hit, without its text: data-track, else the element's role and first class. */
function target(el: Element | null): { id: string; el: string } | null {
  const hit = el?.closest('[data-track], button, a, [role="tab"], [role="radio"], [role="menuitem"], input[type="checkbox"], select, summary, label');
  if (!hit) return null;
  const tracked = hit.closest('[data-track]')?.getAttribute('data-track');
  // Without an id, the button's icon tells most buttons apart (lucide names it in a class: "lucide-scissors").
  const icon = [...(hit.querySelector('svg')?.classList || [])].find((c) => c.startsWith('lucide-'))?.slice(7);
  const kind = `${hit.tagName.toLowerCase()}${hit.classList[0] ? `.${hit.classList[0]}` : ''}${icon ? `:${icon}` : ''}`;
  // Where it is: the closest dialog's or region's stable class, so "button.pill" in the export window is told apart.
  const area = hit.closest('[role="dialog"], .side, .topbar, .home, .timeline, .inspector, .left-panel, .stage-panel, .scenes')?.classList[0] || '';
  return { id: tracked || `${area ? `${area} ` : ''}${kind}`, el: kind };
}

/** The screen a press belongs to: one heat map each. */
export function screenNow() {
  const d = document.querySelector('[role="dialog"][aria-modal="true"]');
  if (d) return `window:${[...d.classList].find((c) => !['dialog', 'wide'].includes(c)) || 'other'}`.slice(0, 40);
  if (document.querySelector('.m-app')) return document.querySelector('.m-project') ? 'phone-video' : 'phone-home';
  if (document.querySelector('.home')) return 'home';
  return document.querySelector('.app.simple') ? 'simple' : 'full';
}

/** Clicks, rage clicks, screens, errors and leaving: wired once at start. */
export function startAnalytics() {
  if (consent() === 'yes') void loadExperiments();
  let last = { id: '', t: 0, n: 0 };
  document.addEventListener(
    'click',
    (e) => {
      const tg = target(e.target as Element);
      // Where on the screen, in percent, and on which screen: the heat map (docs/PRIVACY.md). Never what is there.
      const at = { x: Math.round((e.clientX / innerWidth) * 100), y: Math.round((e.clientY / innerHeight) * 100), on: screenNow() };
      if (!tg) {
        // A press on something that does nothing: the person thought it was a button.
        const el = e.target as Element;
        if (e.detail > 0 && !el.closest('input, textarea, [contenteditable], .stage-area, .timeline, .scrim > :not(.dialog)')) track('dead_click', { ...at, el: `${el.tagName.toLowerCase()}${el.classList[0] ? `.${el.classList[0]}` : ''}` });
        return;
      }
      track('click', { ...tg, ...at });
      // Three clicks on the same thing within a second: something is not answering.
      const now = Date.now();
      last = tg.id === last.id && now - last.t < 1000 ? { id: tg.id, t: now, n: last.n + 1 } : { id: tg.id, t: now, n: 1 };
      if (last.n === 3) track('rage_click', tg);
    },
    { capture: true },
  );
  // A window opening is a screen, named by its data-screen or its own class (never its label, which can hold a name).
  const seen = new WeakSet<Element>();
  new MutationObserver(() => {
    for (const d of document.querySelectorAll('[role="dialog"]')) {
      if (seen.has(d)) continue;
      seen.add(d);
      const id = d.getAttribute('data-screen') || [...d.classList].find((c) => !['dialog', 'wide', 'scrim'].includes(c));
      if (id) track('view', { screen: `dialog:${id.slice(0, 40)}` });
    }
  }).observe(document.body, { childList: true, subtree: true });
  window.addEventListener('error', (e) => track('error', { kind: 'js', where: `${String(e.filename || '').split('/').pop()}:${e.lineno || 0}` }));
  window.addEventListener('unhandledrejection', () => track('error', { kind: 'promise' }));
  window.addEventListener('pagehide', () => flush(true));
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flush(true));
}
