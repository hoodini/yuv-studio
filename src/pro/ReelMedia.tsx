// PRO: the auto reel's media tray. Every clip, photo and song shows as a sharp tile the moment it is picked, and starts
// going to the studio right away: local files upload (one at a time, each in parallel pieces), Google Photos picks
// download straight from Google into the project (two at a time). Each tile shows its own state: waiting, a progress
// ring, a check when it is in, or a retry when it failed. A tap opens it big.
import { friendly } from '../../shared/errors';
import { openSetup, useMe } from '../me';
import { AlertTriangle, Check, Copy, Film, Music, RotateCcw, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Job } from '../../shared/types';
import { api, clientId, uploadChunked } from '../api';
import { useStore } from '../store';
import { type GPick, gThumb } from './GooglePhotos';

export type ItemState = 'wait' | 'busy' | 'done' | 'error';
export interface Item {
  key: string;
  src: 'local' | 'google';
  kind: 'video' | 'image' | 'audio';
  name: string;
  size: number;
  /** what the tile shows: an object URL (photo or a video's first frame) or the studio's Google thumbnail */
  thumb: string;
  /** the full photo or video, for the big view */
  full: string;
  file?: File;
  gp?: { sid: string; id: string; ready: boolean };
  state: ItemState;
  progress: number;
  error?: string;
  assetId?: string;
  /** It was already in the project (auto-editing an existing project): removing it here only leaves it out. */
  existing?: boolean;
}

const MEDIA = /^(video|image|audio)\//;
const DRAFT = 'studio.reelDraft';
const kindOf = (f: File): Item['kind'] | null =>
  /^video\//.test(f.type) || /\.(mov|mp4|m4v)$/i.test(f.name) ? 'video' : /^image\//.test(f.type) || /\.(heic|jpe?g|png|webp)$/i.test(f.name) ? 'image' : /^audio\//.test(f.type) || /\.(mp3|m4a|wav)$/i.test(f.name) ? 'audio' : null;
export const fmtSize = (n: number) => (n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`);

/**
 * An error the user can read and copy: a plain sentence, plus the technical detail for support. An answer that is a
 * web page instead of data (Cloudflare's "the studio is not answering" page while it restarts) is said in words.
 */
export class StudioError extends Error {
  constructor(
    message: string,
    public detail = '',
    public kind: 'offline' | 'restarted' | 'server' = 'server',
  ) {
    super(message);
  }
}
const isHe = () => useStore.getState().lang === 'he';
const OFFLINE = () => (isHe() ? 'הסטודיו לא עונה כרגע (אולי הוא מופעל מחדש, או שהחיבור נפל).' : 'The studio is not answering right now (it may be restarting, or the connection dropped).');

async function readJson(res: Response, what: string) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    const page = /^\s*</.test(text);
    throw new StudioError(page ? OFFLINE() : `${what}: ${res.status}`, `${what} → HTTP ${res.status} ${res.statusText}; ${page ? 'got an HTML page' : 'not JSON'}: ${text.replace(/\s+/g, ' ').slice(0, 160)}`, page ? 'offline' : 'server');
  }
}

/** POST JSON. A dropped connection or a restarting studio is retried a few times before it counts as an error. */
export async function post<T>(url: string, body: any, tries = 4): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'x-client-id': clientId, 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const data = await readJson(res, `POST ${url}`);
      if (!res.ok) throw new StudioError(data.error || `${res.status}`, `POST ${url} → HTTP ${res.status}: ${data.error || ''}`);
      return data as T;
    } catch (e: any) {
      const transient = e instanceof TypeError || (e instanceof StudioError && e.kind === 'offline');
      if (!transient || i >= tries) throw e instanceof StudioError ? e : new StudioError(OFFLINE(), `POST ${url}: ${e?.message || e}`, 'offline');
      await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
    }
  }
}

/**
 * Follow a job to its end. Rides out a studio restart or a dropped connection for up to ~2 minutes (onWait says
 * so meanwhile); a job the server no longer knows (it restarted) ends with a clear 'restarted' error.
 */
export async function waitJob(id: string, onUpdate: (j: Job) => void, signal: AbortSignal, onWait?: (waiting: boolean) => void): Promise<Job> {
  let fails = 0;
  for (;;) {
    if (signal.aborted) throw new Error('aborted');
    let job: Job;
    try {
      const res = await fetch(`/api/jobs/${id}?wait=1`, { headers: { 'x-client-id': clientId }, signal });
      if (res.status === 404) throw new StudioError(isHe() ? 'השרת הופעל מחדש באמצע העבודה, אז היא נעצרה. מה שכבר עלה שמור: אפשר פשוט ללחוץ שוב.' : 'The studio restarted in the middle, so the work stopped. What was uploaded is kept: just press again.', `job ${id} → 404 (unknown after a restart)`, 'restarted');
      job = await readJson(res, `GET /api/jobs/${id}`);
      if (fails) onWait?.(false);
      fails = 0;
    } catch (e: any) {
      if (signal.aborted) throw e;
      if (e instanceof StudioError && e.kind !== 'offline') throw e;
      if (++fails > 40) throw e instanceof StudioError ? e : new StudioError(OFFLINE(), `GET /api/jobs/${id}: ${e?.message || e}`, 'offline');
      onWait?.(true);
      await new Promise((r) => setTimeout(r, 3000));
      continue;
    }
    onUpdate(job);
    if (job.status === 'done' || job.status === 'error') return job;
  }
}

/** A failure the user can read, copy and act on. */
export function ErrorBox({ error, he, onRetry }: { error: { message: string; detail?: string }; he: boolean; onRetry?: () => void }) {
  const [copied, setCopied] = useState(false);
  const member = !useMe((s) => s.owner);
  const f = friendly(error.message, he, member);
  const detail = [f.details, error.detail].filter(Boolean).join('\n\n');
  const text = `${error.message}${error.detail ? `\n\n${error.detail}` : ''}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = Object.assign(document.createElement('textarea'), { value: text });
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };
  return (
    <div className="err-box" role="alert">
      <AlertTriangle size={18} />
      <div className="err-body">
        <strong dir="auto">{f.text}</strong>
        {(f.fix === 'ai' || f.fix === 'transcription' || f.fix === 'voice') && (
          <button className="pill strong" onClick={() => openSetup(f.fix as 'ai')}>
            {f.fix === 'ai' ? (he ? 'לחבר AI' : 'Connect an AI') : f.fix === 'transcription' ? (he ? 'לחבר תמלול' : 'Connect transcription') : he ? 'לבחור קול' : 'Choose a voice'}
          </button>
        )}
        {detail && !member && (
          <details>
            <summary>{he ? 'פרטים' : 'Details'}</summary>
            <pre dir="ltr">{detail}</pre>
          </details>
        )}
        <div className="err-actions">
          {onRetry && (
            <button className="pill-white" onClick={onRetry}>
              <RotateCcw size={14} /> {he ? 'לנסות שוב' : 'Try again'}
            </button>
          )}
          <button className="pill-ghost" onClick={() => void copy()}>
            {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? (he ? 'הועתק' : 'Copied') : he ? 'להעתיק את השגיאה' : 'Copy the error'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** The first frame of a local video, as a sharp still (one <video> per tile would be heavy, and iOS shows none). */
function poster(file: File | undefined, url: string): Promise<string> {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    let done = false;
    const end = (out: string) => {
      if (done) return;
      done = true;
      v.removeAttribute('src');
      v.load();
      resolve(out);
    };
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.onloadeddata = () => {
      v.currentTime = Math.min(0.6, (v.duration || 1) / 3);
    };
    v.onseeked = () => {
      const long = 720;
      const r = v.videoWidth / Math.max(1, v.videoHeight);
      const c = document.createElement('canvas');
      c.width = r >= 1 ? long : Math.round(long * r);
      c.height = r >= 1 ? Math.round(long / r) : long;
      try {
        c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
        c.toBlob((b) => end(b ? URL.createObjectURL(b) : ''), 'image/jpeg', 0.86);
      } catch {
        end('');
      }
    };
    v.onerror = () => end('');
    setTimeout(() => end(''), 8000);
    v.src = url;
    void file;
  });
}

/** Holds the tray and sends each item to the project as soon as it is picked. The project is made on the first item. */
/** Files the studio itself added (narration, sound effects, the auto edit's beat): never the user's media. */
const studioMade = (name: string) => /^(VO|SFX|FX) · /.test(name) || name.startsWith('Music · beat') || name.startsWith('Music · composed');

export function useReelMedia(o: { name: string; aspect: () => '9:16' | '16:9'; he: boolean; existing?: string }) {
  const [items, setState] = useState<Item[]>([]);
  const ref = useRef<Item[]>([]);
  const set = (fn: (cur: Item[]) => Item[]) => {
    ref.current = fn(ref.current);
    setState(ref.current);
  };
  const patch = (key: string, p: Partial<Item>) => set((cur) => cur.map((i) => (i.key === key ? { ...i, ...p } : i)));
  const project = useRef<Promise<string> | null>(null);
  const pid = useRef('');
  const ctrl = useRef(new AbortController());
  const ctrls = useRef(new Map<string, AbortController>());
  const removed = useRef(new Set<string>());
  const sessions = useRef(new Set<string>());
  const urls = useRef<string[]>([]);
  const L = (he: string, en: string) => (o.he ? he : en);

  useEffect(() => {
    // made here, not in useRef's initial value, so a StrictMode re-mount doesn't start with an aborted controller
    if (ctrl.current.signal.aborted) ctrl.current = new AbortController();
    return () => {
      ctrl.current.abort();
      for (const u of urls.current) URL.revokeObjectURL(u);
      urls.current = [];
    };
  }, []);

  const ensureProject = () =>
    (project.current ||= (async () => {
      const dims = o.aspect() === '16:9' ? { width: 1920, height: 1080 } : { width: 1080, height: 1920 };
      const p = await api.create(o.name, dims);
      pid.current = p.id;
      saveDraft();
      return p.id;
    })().catch((e) => {
      project.current = null;
      throw e;
    }));

  // ----- the draft: what was already uploaded survives a closed tab, a reload or a studio restart -----
  const saveDraft = () => {
    if (o.existing) return;
    try {
      if (pid.current) localStorage.setItem(DRAFT, JSON.stringify({ pid: pid.current, at: Date.now(), sessions: [...sessions.current] }));
    } catch {}
  };
  const [draft, setDraft] = useState<{ pid: string; count: number } | null>(null);
  /** An existing project's media, loaded as done tiles (auto-editing what is already in a project). */
  const [existing, setExisting] = useState<{ count: number; name: string; hasEdit: boolean } | null>(null);
  useEffect(() => {
    if (!o.existing) return;
    void api.load(o.existing).then((p) => {
      pid.current = p.id;
      project.current = Promise.resolve(p.id);
      const media = p.assets.filter((a) => !studioMade(a.name));
      // Server thumbnails (a few KB each): a project can hold dozens of videos, too many to open in the browser.
      set(() =>
        media.map((a) => {
          const file = `/api/projects/${p.id}/assets/${a.id}/file`;
          return { key: `a${a.id}`, src: 'local', kind: a.kind, name: a.name, size: 0, thumb: a.kind === 'image' ? file : a.kind === 'video' ? `/api/projects/${p.id}/assets/${a.id}/thumb/0` : '', full: file, state: 'done', progress: 1, assetId: a.id, existing: true } as Item;
        }),
      );
      setExisting({ count: media.length, name: p.name, hasEdit: p.tracks.some((t) => t.clips.length) });
    });
  }, [o.existing]);
  useEffect(() => {
    if (o.existing) return;
    let d: { pid: string; at: number } | null = null;
    try {
      d = JSON.parse(localStorage.getItem(DRAFT) || 'null');
    } catch {}
    if (!d?.pid || Date.now() - d.at > 3 * 86_400_000) return;
    void api
      .load(d.pid)
      .then((p) => {
        const n = p.assets.filter((a) => !studioMade(a.name)).length;
        // Only an unfinished draft: a project that already has an edit is a made reel.
        if (n && !p.tracks.some((t) => t.clips.length)) setDraft({ pid: p.id, count: n });
        else forgetDraft();
      })
      .catch(() => forgetDraft());
  }, []);
  const forgetDraft = () => {
    try {
      localStorage.removeItem(DRAFT);
    } catch {}
    setDraft(null);
  };
  /** Carry on with the draft: its uploaded media come back as done tiles. */
  const resume = async () => {
    if (!draft) return;
    const p = await api.load(draft.pid);
    pid.current = p.id;
    project.current = Promise.resolve(p.id);
    const fresh: Item[] = p.assets
      .filter((a) => !studioMade(a.name))
      .map((a) => {
        const file = `/api/projects/${p.id}/assets/${a.id}/file`;
        return { key: `a${a.id}`, src: 'local', kind: a.kind, name: a.name, size: 0, thumb: a.kind === 'image' ? file : '', full: file, state: 'done', progress: 1, assetId: a.id };
      });
    set(() => fresh);
    setDraft(null);
    for (const it of fresh)
      if (it.kind === 'video')
        void poster(undefined, it.full).then((t) => {
          if (t) (urls.current.push(t), patch(it.key, { thumb: t }));
        });
  };
  /** Start over: the draft project is deleted. */
  const dropDraft = async () => {
    if (draft) await api.remove(draft.pid).catch(() => {});
    forgetDraft();
  };

  const dropAsset = (id: string, assetId?: string) => {
    if (assetId && pid.current) void fetch(`/api/projects/${pid.current}/pro/reel/assets/${assetId}`, { method: 'DELETE', headers: { 'x-client-id': clientId } }).catch(() => {});
    void id;
  };

  const start = async (it: Item) => {
    const c = new AbortController();
    ctrls.current.set(it.key, c);
    const onAbort = () => c.abort();
    ctrl.current.signal.addEventListener('abort', onAbort);
    patch(it.key, { state: 'busy', progress: 0, error: undefined });
    try {
      const id = await ensureProject();
      let assetId = '';
      if (it.src === 'local' && it.file) {
        const a = await uploadChunked(id, it.file, (sent, total) => patch(it.key, { progress: sent / Math.max(1, total) }), c.signal);
        assetId = a.id;
      } else if (it.gp) {
        if (!it.gp.ready) throw new Error(L('גוגל עוד מעבדים את הסרטון הזה. נסו שוב בעוד כמה דקות.', 'Google is still processing this video. Try again in a few minutes.'));
        const job = await post<Job>(`/api/projects/${id}/pro/gphotos/import-item`, { sessionId: it.gp.sid, itemId: it.gp.id });
        const end = await waitJob(job.id, (j) => patch(it.key, { progress: j.progress }), c.signal);
        if (end.status === 'error') throw new Error(end.error || 'failed');
        assetId = end.result?.asset || '';
      }
      if (removed.current.has(it.key)) return dropAsset(it.key, assetId);
      patch(it.key, { state: 'done', progress: 1, assetId });
    } catch (e: any) {
      if (c.signal.aborted || removed.current.has(it.key)) return;
      patch(it.key, { state: 'error', error: String(e.message || e) });
    } finally {
      ctrls.current.delete(it.key);
      ctrl.current.signal.removeEventListener('abort', onAbort);
      pump();
    }
  };

  /** One local upload at a time (it already sends 4 pieces at once) and two Google downloads. */
  const pump = () => {
    const cur = ref.current;
    let local = cur.filter((i) => i.src === 'local' && i.state === 'busy').length;
    let goog = cur.filter((i) => i.src === 'google' && i.state === 'busy').length;
    for (const i of cur) {
      if (i.state !== 'wait') continue;
      if (i.src === 'local' && local < 1) (local++, void start(i));
      else if (i.src === 'google' && goog < 2) (goog++, void start(i));
    }
  };

  const addFiles = async (list: FileList | File[] | null) => {
    const picked = Array.from(list || []).filter((f) => (MEDIA.test(f.type) || kindOf(f)) && !ref.current.some((c) => c.file && c.file.name === f.name && c.file.size === f.size));
    const fresh: Item[] = picked.map((f) => {
      const full = URL.createObjectURL(f);
      urls.current.push(full);
      const kind = kindOf(f) || 'image';
      return { key: `l${Math.random().toString(36).slice(2)}`, src: 'local', kind, name: f.name, size: f.size, thumb: kind === 'image' ? full : '', full, file: f, state: 'wait', progress: 0 };
    });
    set((cur) => [...cur, ...fresh]);
    pump();
    for (const it of fresh)
      if (it.kind === 'video')
        void poster(it.file!, it.full).then((t) => {
          if (t) (urls.current.push(t), patch(it.key, { thumb: t }));
        });
  };

  const addGoogle = (g: GPick) => {
    sessions.current.add(g.sessionId);
    saveDraft();
    const fresh: Item[] = g.items
      .filter((x) => !ref.current.some((c) => c.gp?.id === x.id))
      .map((x) => ({
        key: `g${x.id}`,
        src: 'google',
        kind: x.video ? 'video' : 'image',
        name: x.name || (x.video ? 'video' : 'photo'),
        size: 0,
        thumb: gThumb(g.sessionId, x.id, 140),
        full: gThumb(g.sessionId, x.id, 900),
        gp: { sid: g.sessionId, id: x.id, ready: x.ready },
        state: 'wait',
        progress: 0,
      }));
    set((cur) => [...cur, ...fresh]);
    pump();
  };

  const remove = (key: string) => {
    const it = ref.current.find((i) => i.key === key);
    if (!it) return;
    removed.current.add(key);
    if (it.src === 'local') ctrls.current.get(key)?.abort();
    // A file that was already in the user's project stays there: it only leaves this edit.
    if (it.state === 'done' && !it.existing) dropAsset(key, it.assetId);
    set((cur) => cur.filter((i) => i.key !== key));
    pump();
  };
  const retry = (key: string) => (patch(key, { state: 'wait', progress: 0, error: undefined }), pump());
  const clear = () => {
    for (const i of ref.current) remove(i.key);
  };
  /** Forget the Google picks at Google (they were downloaded, or the reel was abandoned). */
  const closeSessions = () => {
    for (const s of sessions.current) void fetch(`/api/pro/gphotos/sessions/${encodeURIComponent(s)}`, { method: 'DELETE', headers: { 'x-client-id': clientId } }).catch(() => {});
    sessions.current.clear();
  };
  /** The dialog closed without making the reel: stop everything and delete the draft project. */
  const discard = async () => {
    ctrl.current.abort();
    closeSessions();
    const id = pid.current || (project.current ? await project.current.catch(() => '') : '');
    if (id) await api.remove(id).catch(() => {});
    forgetDraft();
  };
  /** The reel was made: the draft is a finished project now. */
  const finished = () => (closeSessions(), forgetDraft());

  /** When the current run of uploads started (for the time left), reset when the queue empties. */
  const busyNow = items.some((i) => i.state === 'busy' || i.state === 'wait');
  const since = useRef(0);
  if (busyNow && !since.current) since.current = performance.now();
  if (!busyNow) since.current = 0;

  return { items, addFiles, addGoogle, remove, retry, clear, closeSessions, discard, finished, draft, existing, resume, dropDraft, since: () => since.current, projectId: () => pid.current, hasProject: () => !!project.current };
}

function Ring({ p }: { p: number }) {
  const r = 17;
  const c = 2 * Math.PI * r;
  return (
    <svg className="rm-ring" viewBox="0 0 44 44" aria-hidden>
      <defs>
        <linearGradient id="rmg" x1="0" x2="1">
          <stop offset="0" stopColor="#17BCCF" />
          <stop offset="1" stopColor="#7A6BFF" />
        </linearGradient>
      </defs>
      <circle cx="22" cy="22" r={r} className="track" />
      <circle cx="22" cy="22" r={r} className="bar" strokeDasharray={c} strokeDashoffset={c * (1 - Math.max(0.03, Math.min(1, p)))} />
    </svg>
  );
}

/** "About 3 minutes left", from how long the run took so far and how far it got. */
export function fmtLeft(sec: number, he: boolean) {
  if (!isFinite(sec) || sec <= 0) return '';
  if (sec < 45) return he ? 'עוד כמה שניות' : 'a few seconds left';
  if (sec < 90) return he ? 'עוד כדקה' : 'about a minute left';
  const m = Math.round(sec / 60);
  return he ? `עוד כ-${m} דקות` : `about ${m} minutes left`;
}
export const fmtDur = (sec: number, he: boolean) => (sec < 90 ? (he ? 'כדקה' : 'about a minute') : he ? `כ-${Math.round(sec / 60)} דקות` : `about ${Math.round(sec / 60)} minutes`);

/** How far the whole tray is: done items count 1, a busy one its progress; failed ones are left out. */
export function trayProgress(items: Item[], since: number) {
  const live = items.filter((i) => i.state !== 'error');
  const done = live.filter((i) => i.state === 'done').length;
  const p = live.length ? live.reduce((s, i) => s + (i.state === 'done' ? 1 : i.state === 'busy' ? i.progress : 0), 0) / live.length : 0;
  const elapsed = since ? (performance.now() - since) / 1000 : 0;
  const left = p > 0.03 && elapsed > 4 ? (elapsed * (1 - p)) / p : NaN;
  return { p, done, count: live.length, left };
}

/** What is coming in right now, big: the picture with a neon ring of its progress, and the whole tray's progress. */
function NowPanel({ items, since, he }: { items: Item[]; since: number; he: boolean }) {
  const L = (h: string, e: string) => (he ? h : e);
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(id);
  }, []);
  const now = items.filter((i) => i.state === 'busy').slice(0, 2);
  if (!now.length) return null;
  const { p, done, count, left } = trayProgress(items, since);
  const google = now.some((i) => i.src === 'google');
  return (
    <div className="rm-now neon-progress" style={{ ['--p' as any]: `${Math.round(p * 1000) / 10}%` }} aria-live="polite">
      <div className="rm-now-pics">
        {now.map((i) => (
          <div key={i.key} className="rm-now-pic neon-progress" style={{ ['--p' as any]: `${Math.round(i.progress * 1000) / 10}%` }}>
            {i.thumb ? <img src={i.src === 'google' && i.gp ? gThumb(i.gp.sid, i.gp.id, 220) : i.thumb} alt="" /> : <span className="rm-ph">{i.kind === 'video' ? <Film size={26} /> : <Music size={26} />}</span>}
            <b dir="ltr">{Math.round(i.progress * 100)}%</b>
          </div>
        ))}
      </div>
      <div className="rm-now-text">
        <strong dir="auto">{google ? L('מוריד מגוגל פוטוס', 'Downloading from Google Photos') : L('מעלה לסטודיו', 'Uploading to the studio')}</strong>
        <span dir="auto" className="rm-now-name">
          {now[0].name}
        </span>
        <span className="rm-now-meta">
          {L(`${done} מתוך ${count} עלו`, `${done} of ${count} in`)}
          {fmtLeft(left, he) ? ` · ${fmtLeft(left, he)}` : ''}
        </span>
      </div>
    </div>
  );
}

export function MediaTray({ items, he, onRemove, onRetry, since = 0 }: { items: Item[]; he: boolean; onRemove: (k: string) => void; onRetry: (k: string) => void; since?: number }) {
  const L = (h: string, e: string) => (he ? h : e);
  const [big, setBig] = useState<Item | null>(null);
  useEffect(() => {
    if (!big) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopPropagation(), setBig(null));
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [big]);
  if (!items.length) return null;
  return (
    <>
      <NowPanel items={items} since={since} he={he} />
      <ul className="rm-grid" aria-label={L('המדיה שנבחרה', 'Picked media')}>
        {items.map((i) => (
          <li key={i.key} className={`rm-tile ${i.state}${i.kind === 'audio' ? ' audio' : ''}${i.state === 'busy' ? ' neon-progress' : ''}`} style={i.state === 'busy' ? { ['--p' as any]: `${Math.round(i.progress * 1000) / 10}%` } : undefined}>
            <button className="rm-open" onClick={() => (i.state === 'error' ? onRetry(i.key) : i.kind !== 'audio' && setBig(i))} title={i.error || i.name} aria-label={i.state === 'error' ? L(`לנסות שוב: ${i.name}`, `Retry: ${i.name}`) : i.name}>
              {i.kind === 'audio' ? (
                <span className="rm-audio">
                  <Music size={22} />
                  <span dir="auto">{i.name}</span>
                </span>
              ) : i.thumb ? (
                <img src={i.thumb} alt="" loading="lazy" decoding="async" draggable={false} onError={(e) => ((e.currentTarget.style.visibility = 'hidden'))} />
              ) : (
                <span className="rm-ph">{i.kind === 'video' ? <Film size={22} /> : null}</span>
              )}
              {i.kind === 'video' && (
                <span className="rm-kind">
                  <Film size={12} />
                </span>
              )}
              {i.src === 'google' && <span className="rm-src">G</span>}
              {i.state === 'busy' && (
                <span className="rm-state">
                  <Ring p={i.progress} />
                  <b>{Math.round(i.progress * 100)}%</b>
                </span>
              )}
              {i.state === 'wait' && <span className="rm-state wait">{L('בתור', 'Queued')}</span>}
              {i.state === 'done' && (
                <span className="rm-ok" aria-label={L('הועלה', 'Uploaded')}>
                  <Check size={13} strokeWidth={3} />
                </span>
              )}
              {i.state === 'error' && (
                <span className="rm-state err">
                  <AlertTriangle size={18} />
                  <small>
                    <RotateCcw size={11} /> {L('שוב', 'Retry')}
                  </small>
                </span>
              )}
            </button>
            <button className="rm-x" onClick={() => onRemove(i.key)} aria-label={L(`להסיר: ${i.name}`, `Remove: ${i.name}`)}>
              <X size={13} strokeWidth={2.6} />
            </button>
          </li>
        ))}
      </ul>
      {big && (
        <div className="rm-big" role="dialog" aria-modal="true" aria-label={big.name} onPointerDown={(e) => e.target === e.currentTarget && setBig(null)}>
          {big.src === 'local' && big.kind === 'video' ? <video src={big.full} controls autoPlay playsInline /> : <img src={big.full} alt={big.name} />}
          <p dir="auto">
            {big.name}
            {big.src === 'google' && big.kind === 'video' ? ` · ${L('תצוגה מקדימה מגוגל', 'Preview from Google')}` : ''}
          </p>
          <button className="icon-btn sm" onClick={() => setBig(null)} aria-label={L('סגירה', 'Close')}>
            <X size={18} />
          </button>
        </div>
      )}
    </>
  );
}
