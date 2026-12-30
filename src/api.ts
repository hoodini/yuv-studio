import type { Asset, BrandStyle, Job, Project } from '../shared/types';
import { SIG_MIN, SIG_SAMPLE, sigOf, sigOffsets } from '../shared/fileSig';
import { track } from './analytics';

/** A brand kit as the server keeps it (server/brands.ts). */
export interface BrandKit extends BrandStyle {
  id: string;
  logo?: string;
  logoUrl?: string | null;
  logoCorner?: 'tl' | 'tr' | 'bl' | 'br';
  logoSize?: number;
  logoOpacity?: number;
  isDefault?: boolean;
}

/** A file of the media library (server/library.ts). */
export interface LibraryItem {
  id: string;
  kind: 'video' | 'image' | 'audio';
  name: string;
  duration: number;
  size: number;
  addedAt: string;
  wide: boolean;
  thumb: string;
  assetId: string;
}
export interface Uploaded {
  projectId: string;
  assetId: string;
  name: string;
  duration: number;
  size: number;
  addedAt: string;
  thumb: string;
  /** Filmed sideways. */
  wide: boolean;
}
export interface Unfinished {
  id: string;
  name: string;
  createdAt: string;
  size: number;
  received: number;
}

export const clientId = 'ui_' + Math.random().toString(36).slice(2, 10);

async function req<T>(method: string, url: string, body?: any): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: { 'x-client-id': clientId, ...(body && !(body instanceof FormData) ? { 'content-type': 'application/json' } : {}) },
    body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `${res.status}`);
  return data as T;
}

/** One project, as a version of a video. */
export interface ShelfVersion {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  clips: number;
  width: number;
  height: number;
  duration: number;
  owner?: string;
  cost: number | null;
  thumb: string | null;
  kind: 'source' | 'short' | 'edit' | 'empty';
  hidden: boolean;
}
export interface ShelfVideo {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  /** The brand kit it was made for, or ''. */
  client: string;
  hidden: boolean;
  versions: ShelfVersion[];
}
export interface ShelfData {
  videos: ShelfVideo[];
  clients: { id: string; name: string }[];
}

export const api = {
  importCaptions: (id: string, text: string, replace = false) => req<{ captions: number; imported: number }>('POST', `/api/projects/${id}/captions/import`, { text, replace }),
  /** The projects as videos, with what was made from each inside (server/shelf.ts). */
  shelf: () => req<ShelfData>('GET', '/api/shelf'),
  shelve: (what: 'join' | 'split' | 'hide' | 'name' | 'client', ids: string[], more: Record<string, unknown> = {}) => req<{ ok: true }>('POST', `/api/shelf/${what}`, { ids, ...more }),
  projects: () => req<{ id: string; name: string; createdAt?: string; updatedAt: string; clips: number }[]>('GET', '/api/projects'),
  create: (name: string, opts: { width?: number; height?: number; layout?: string; templateId?: string; starterId?: string; brandId?: string; lang?: string } = {}) => req<Project>('POST', '/api/projects', { name, ...opts }),
  templates: () => req<any[]>('GET', '/api/templates'),
  saveTemplate: (projectId: string, name: string) => req<any>('POST', '/api/templates', { projectId, name }),
  removeTemplate: (id: string) => req<any>('DELETE', `/api/templates/${id}`),
  starters: () => req<any[]>('GET', '/api/starters'),
  brands: () => req<BrandKit[]>('GET', '/api/brands'),
  createBrand: (body: Partial<BrandKit>) => req<BrandKit>('POST', '/api/brands', body),
  updateBrand: (id: string, body: Partial<BrandKit>) => req<BrandKit>('PUT', `/api/brands/${id}`, body),
  removeBrand: (id: string) => req('DELETE', `/api/brands/${id}`),
  brandLogo: async (id: string, file: File) => {
    const res = await fetch(`/api/brands/${id}/logo`, { method: 'PUT', headers: { 'content-type': file.type || 'application/octet-stream', 'x-client-id': clientId }, body: file });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `${res.status}`);
    return data as BrandKit;
  },
  removeBrandLogo: (id: string) => req<BrandKit>('DELETE', `/api/brands/${id}/logo`),
  applyBrand: (projectId: string, body: { brandId?: string; remove?: boolean; logo?: boolean }) => req<any>('POST', `/api/projects/${projectId}/brand`, body),
  brandCard: (projectId: string, kind: 'intro' | 'outro') => req<any>('POST', `/api/projects/${projectId}/bumper`, { kind }),
  load: (id: string) => req<Project>('GET', `/api/projects/${id}`),
  snapshot: (id: string, snap: string) => req<Project>('GET', `/api/projects/${id}/snapshots/${snap}`),
  save: (p: Project) => req<{ rev: number }>('PUT', `/api/projects/${p.id}`, p),
  remove: (id: string) => req('DELETE', `/api/projects/${id}`),
  op: (id: string, op: string, args: any) => req<{ result: any }>('POST', `/api/projects/${id}/ops`, { op, args }),
  /** In chunks, so files over Cloudflare's 100 MB request limit upload too (see uploadChunked). */
  upload: async (id: string, files: File[], onProgress?: (sent: number, total: number, file: File, index: number) => void, signal?: AbortSignal, onFile?: (f: File) => void) => {
    const out: Asset[] = [];
    const total = files.reduce((n, f) => n + f.size, 0);
    let done = 0;
    for (const [i, f] of files.entries()) {
      out.push(await uploadChunked(id, f, (sent) => onProgress?.(done + sent, total, f, i), signal));
      done += f.size;
      onFile?.(f);
    }
    return out;
  },
  /** Videos that already came up (each once), and uploads that were cut off. */
  uploaded: () => req<{ videos: Uploaded[]; unfinished: Unfinished[] }>('GET', '/api/uploads'),
  dropUpload: (id: string) => req('DELETE', `/api/uploads/${id}`),
  /** A video that is already here, in another project: no upload. */
  library: () => req<{ items: LibraryItem[] }>('GET', '/api/library').then((r) => r.items),
  forget: (id: string) => req('DELETE', `/api/library/${id}`),
  reuse: (id: string, v: { projectId?: string; assetId: string }) => req<Asset>('POST', `/api/projects/${id}/assets/reuse`, { projectId: v.projectId, assetId: v.assetId }),
  importPath: (id: string, path: string) => req<Asset>('POST', `/api/projects/${id}/assets/import`, { path }),
  /** Download a file from a link; resolves when the import job has finished. */
  importUrl: async (id: string, url: string) => {
    let job = await req<Job>('POST', `/api/projects/${id}/assets/import-url`, { url });
    while (job.status === 'running') job = await req<Job>('GET', `/api/jobs/${job.id}?wait=1`);
    if (job.status === 'error') throw new Error(job.error || 'Import failed');
    return job.result.asset as Asset;
  },
  voices: (o: { q?: string; language?: string; mine?: boolean }) => req<{ voices: any[]; more: boolean }>('GET', `/api/voice/voices?${new URLSearchParams({ ...(o.q ? { q: o.q } : {}), ...(o.language ? { language: o.language } : {}), ...(o.mine ? { mine: '1' } : {}) })}`),
  speak: (id: string, body: any) => req<{ asset: Asset; clip?: { id: string } }>('POST', `/api/projects/${id}/speak`, body),
  cloneVoice: (id: string, body: any) => req<any>('POST', `/api/projects/${id}/clone-voice`, body),
  captions: (id: string, body: any) => req<Job>('POST', `/api/projects/${id}/captions`, body),
  translateCaptions: (id: string, body: { to: string; keepOriginal?: boolean; trackId?: string }) => req<Job>('POST', `/api/projects/${id}/captions/translate`, body),
  silences: (id: string, body: any) => req<any>('POST', `/api/projects/${id}/remove-silences`, body),
  words: (id: string, body: { language?: string; aggressive?: boolean }) => req<Job>('POST', `/api/projects/${id}/words`, body),
  cutWords: (id: string, body: { indices: number[]; language?: string }) => req<Job>('POST', `/api/projects/${id}/cut-words`, body),
  removeFillers: (id: string, body: { language?: string; aggressive?: boolean; dryRun?: boolean }) => req<Job>('POST', `/api/projects/${id}/remove-fillers`, body),
  enhanceVoice: (id: string, assetId: string, strength: 'light' | 'strong') => req<Job>('POST', `/api/projects/${id}/assets/${assetId}/enhance-voice`, { strength }),
  removeBackground: (id: string, clipId: string, body: { background: 'none' | 'blur' | 'original'; text?: string; quality?: 'quality' | 'fast' }) => req<Job>('POST', `/api/projects/${id}/clips/${clipId}/remove-background`, body),
  reframe: (id: string, body: { width: number; height: number }) => req<Job>('POST', `/api/projects/${id}/reframe`, body),
  findShorts: (id: string, body: { count?: number; minSec?: number; maxSec?: number; language?: string }) => req<Job>('POST', `/api/projects/${id}/find-shorts`, body),
  makeShort: (id: string, body: { start: number; end: number; title?: string }) => req<Job>('POST', `/api/projects/${id}/make-short`, body),
  sfx: (id: string, sfx: string, start: number) => req('POST', `/api/projects/${id}/sfx`, { sfx, start }),
  exportVideo: (id: string, body: any) => req<Job>('POST', `/api/projects/${id}/export`, body),
  settings: () => req<any>('GET', '/api/settings'),
  saveSettings: (body: any) => req<any>('PUT', '/api/settings', body),
  peaks: (id: string, assetId: string) => req<{ rate: number; peaks: number[] }>('GET', `/api/projects/${id}/assets/${assetId}/peaks`),
};

/** How many pieces travel at once. One at a time, each piece waited a full round trip through the tunnel. */
const PARALLEL = 4;

/**
 * Upload one file in 8 MB pieces (server/uploads.ts), PARALLEL at a time, in any order. Survives a dropped
 * connection: a piece that fails waits a little longer each time and is sent again; the server ignores a piece
 * it already has. Works through Cloudflare's 100 MB request limit.
 */
export async function uploadChunked(projectId: string, file: File, onProgress: (sent: number, total: number) => void, signal?: AbortSignal, fresh = false): Promise<Asset> {
  const sig = await fileSig(file).catch(() => '');
  const init = await req<{ asset?: Asset; uploadId: string; chunkSize: number; done: number[] }>('POST', `/api/projects/${projectId}/uploads`, { name: file.name || 'video.mp4', size: file.size, sig, fresh });
  // The same video already came up: nothing to send.
  if (init.asset) return onProgress(file.size, file.size), track('upload_reused', { mb: Math.round(file.size / 1e6) }), init.asset;
  const awake = await stayAwake();
  try {
    return await sendPieces(init, file, onProgress, signal);
  } finally {
    awake();
  }
}

/** A few samples of the file, to know it when it comes again. */
async function fileSig(file: File) {
  if (file.size < SIG_MIN) return '';
  return sigOf(await Promise.all(sigOffsets(file.size).map(async (at) => new Uint8Array(await file.slice(at, at + SIG_SAMPLE).arrayBuffer()))));
}

/** A phone that locks its screen stops the upload, so the screen stays on while a file goes up (where it can). */
async function stayAwake(): Promise<() => void> {
  let lock: { release: () => Promise<void> } | null = null;
  let over = false;
  const take = async () => {
    lock = over || document.hidden ? null : await ((navigator as any).wakeLock?.request('screen') ?? null)?.catch(() => null);
  };
  const back = () => !document.hidden && void take();
  document.addEventListener('visibilitychange', back);
  await take();
  return () => {
    over = true;
    document.removeEventListener('visibilitychange', back);
    void lock?.release().catch(() => {});
  };
}

async function sendPieces(init: { uploadId: string; chunkSize: number; done: number[] }, file: File, onProgress: (sent: number, total: number) => void, signal?: AbortSignal): Promise<Asset> {
  const { uploadId, chunkSize } = init;
  const count = Math.ceil(file.size / chunkSize);
  const done = new Set(init.done || []);
  const len = (i: number) => Math.min(chunkSize, file.size - i * chunkSize);
  const inFlight = new Map<number, number>(); // piece -> bytes sent so far, for a smooth progress bar
  const report = () => {
    let sent = 0;
    for (const i of done) sent += len(i);
    for (const b of inFlight.values()) sent += b;
    onProgress(Math.min(sent, file.size), file.size);
  };
  report();
  const queue = Array.from({ length: count }, (_, i) => i).filter((i) => !done.has(i));
  let fatal: any = null;

  const send = async (i: number) => {
    for (let failures = 0; ; ) {
      if (signal?.aborted) throw new Error('Cancelled');
      try {
        inFlight.set(i, 0);
        const data = await putPiece(`/api/uploads/${uploadId}?offset=${i * chunkSize}`, file.slice(i * chunkSize, i * chunkSize + len(i)), (b) => (inFlight.set(i, b), report()), signal);
        inFlight.delete(i);
        done.add(i);
        for (const d of data.done || []) done.add(d);
        report();
        return;
      } catch (e: any) {
        inFlight.delete(i);
        report();
        if (e.fatal || signal?.aborted || ++failures > 8) throw e;
        // Phone networks drop: wait a little longer each time, then send the piece again.
        await new Promise((r) => setTimeout(r, Math.min(15000, 1000 * 2 ** failures)));
      }
    }
  };
  const worker = async () => {
    while (queue.length && !fatal) {
      const i = queue.shift()!;
      try {
        await send(i);
      } catch (e) {
        fatal ??= e;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, queue.length) }, worker));
  if (fatal || signal?.aborted) {
    if (signal?.aborted) {
      await fetch(`/api/uploads/${uploadId}`, { method: 'DELETE' }).catch(() => {});
      throw new Error('Cancelled');
    }
    throw fatal;
  }
  const asset = await req<Asset>('POST', `/api/uploads/${uploadId}/complete`);
  // The kind and rough size only, never the file's name.
  track('upload', { kind: (file.type || 'file').split('/')[0], mb: Math.round(file.size / 1e6) });
  return asset;
}

/** One piece over XHR, which (unlike fetch) reports how many bytes went up, so the bar moves during a slow piece. */
function putPiece(url: string, body: Blob, onSent: (bytes: number) => void, signal?: AbortSignal): Promise<{ done?: number[] }> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('PUT', url);
    x.setRequestHeader('content-type', 'application/octet-stream');
    x.setRequestHeader('x-client-id', clientId);
    x.upload.onprogress = (e) => onSent(e.loaded);
    x.onload = () => {
      let data: any = {};
      try {
        data = JSON.parse(x.responseText);
      } catch {}
      if (x.status >= 200 && x.status < 300) resolve(data);
      else reject(Object.assign(new Error(data.error || `${x.status}`), { fatal: x.status === 404 || x.status === 400 || x.status === 401 }));
    };
    x.onerror = () => reject(new Error('Network error'));
    x.ontimeout = () => reject(new Error('Timed out'));
    x.timeout = 120000;
    const stop = () => x.abort();
    signal?.addEventListener('abort', () => (stop(), reject(new Error('Cancelled'))), { once: true });
    x.send(body);
  });
}

export const assetUrl =(projectId: string, a: Asset) => `/api/projects/${projectId}/assets/${a.id}/file${a.proxy ? '?p=1' : ''}`;
export const thumbUrl = (projectId: string, assetId: string, i: number) => `/api/projects/${projectId}/assets/${assetId}/thumb/${i}`;
