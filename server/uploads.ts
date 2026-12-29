// Resumable uploads in chunks (0.5.0). A phone video is often hundreds of megabytes, and Cloudflare (in front of a
// studio reached over the internet) refuses any single request over 100 MB. So the browser sends the file in
// 8 MB pieces, each one a separate request; after a dropped connection it asks which pieces arrived and sends the rest.
// The pieces go up several at a time (2026-12-16): one at a time, every piece waited for the round trip through the
// tunnel, and a phone upload crawled. Each piece is written at its own place in the file, so order does not matter.
//
//   POST /api/projects/:id/uploads   { name, size }  -> { uploadId, chunkSize, received, done }
//   GET  /api/uploads/:uid                           -> { received, size, done }
//   PUT  /api/uploads/:uid?offset=N  (raw bytes)     -> { received, done }   N is a multiple of chunkSize
//   POST /api/uploads/:uid/complete                  -> the imported Asset
// "done" lists the indexes of the pieces that arrived; "received" counts the bytes in them.
//   DELETE /api/uploads/:uid                         -> cancel
// Nothing is sent twice (0.16.0). With `sig` (shared/fileSig.ts) the first call may answer { asset }: the same file is
// already in the studio, so it joins the project with no upload. Or it hands back an upload of the same file that was
// cut off, with the pieces that arrived. `fresh` says the project was made for this upload: if it is left empty when
// the upload moves to a new project, it goes away.
//   GET  /api/uploads                                -> { videos, unfinished }  what already came up, to use again
//   POST /api/projects/:id/assets/reuse { projectId, assetId } -> Asset         the same file in another project
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { Asset } from '../shared/types';
import { uid } from '../shared/types';
import { SIG_MIN, SIG_SAMPLE, sigOf, sigOffsets } from '../shared/fileSig';
import { mediaExt } from './media';
import { DATA, DIRS, deleteProject, listProjects, loadProject, mutate } from './store';
import { currentMember } from './who';

export const CHUNK = 8 * 1024 * 1024;
const MAX_SIZE = 20 * 1024 ** 3; // 20 GB
const STALE = 3 * 24 * 3600 * 1000;
/** An upload that got a piece this lately is still going up somewhere: it is not taken over. */
const BUSY = 12_000;
const DIR = path.join(DATA, 'uploads');

interface Meta {
  projectId: string;
  name: string;
  ext: string;
  size: number;
  createdAt: number;
  /** Indexes of the pieces written so far. */
  done?: number[];
  sig?: string;
  /** The customer who started it ('' = the owner). */
  by?: string;
  /** The project was made for this upload. */
  fresh?: boolean;
}

const metaFile = (id: string) => path.join(DIR, `${id}.json`);
const partFile = (id: string) => path.join(DIR, `${id}.part`);
const pieces = (size: number) => Math.ceil(size / CHUNK);
const pieceLen = (size: number, i: number) => Math.min(CHUNK, size - i * CHUNK);
const status = (m: Meta) => {
  const done = m.done || [];
  return { received: done.reduce((n, i) => n + pieceLen(m.size, i), 0), size: m.size, done };
};

function load(id: string): Meta {
  if (!/^u_[a-f0-9]{32}$/.test(id)) throw Object.assign(new Error('Unknown upload'), { status: 404 });
  let m: Meta;
  try {
    m = JSON.parse(fs.readFileSync(metaFile(id), 'utf8'));
  } catch {
    throw Object.assign(new Error('That upload is gone. Start it again.'), { status: 404 });
  }
  if (m.by !== undefined && m.by !== me()) throw Object.assign(new Error('Unknown upload'), { status: 404 });
  if (m.by === undefined) loadProject(m.projectId); // an upload into someone else's project is not there
  return m;
}
function drop(id: string) {
  fs.rmSync(metaFile(id), { force: true });
  fs.rmSync(partFile(id), { force: true });
}

/** Unfinished uploads older than three days only take disk space. */
function sweep() {
  for (const f of fs.existsSync(DIR) ? fs.readdirSync(DIR) : []) {
    const full = path.join(DIR, f);
    try {
      if (Date.now() - fs.statSync(full).mtimeMs > STALE) fs.rmSync(full, { force: true });
    } catch {}
  }
}

// ---------- what already came up ----------

const me = () => currentMember()?.id || '';
const sigs = new Map<string, string>();
/** The signature of a file on disk, or '' when it is too small or gone. */
function fileSig(file: string, size: number): string {
  if (size < SIG_MIN) return '';
  const hit = sigs.get(file);
  if (hit) return hit;
  let fd: number | undefined;
  try {
    fd = fs.openSync(file, 'r');
    const parts = sigOffsets(size).map((at) => {
      const b = Buffer.alloc(Math.min(SIG_SAMPLE, size - at));
      fs.readSync(fd!, b, 0, b.length, at);
      return b;
    });
    const s = sigOf(parts);
    sigs.set(file, s);
    return s;
  } catch {
    return '';
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

/** Filmed and sent by a person: not a sound, a drawing, fetched footage or a cut-out the studio made. */
const theirs = (a: Asset) => a.kind === 'video' && !a.broll && !a.source && !a.alpha && !a.words && !/^(VO|SFX|FX|Music|Credit|Logo|Card|B-roll) · |^broll[-_]/.test(a.name);

export interface Uploaded {
  projectId: string;
  assetId: string;
  name: string;
  duration: number;
  size: number;
  addedAt: string;
  thumb: string;
  wide: boolean;
}
/** Every video this person may open, each file once, the newest first. */
export function uploadedVideos(): Uploaded[] {
  const rows: { u: Uploaded; path: string }[] = [];
  const byPath = new Map<string, Uploaded>();
  for (const x of listProjects()) {
    const p = loadProject(x!.id);
    for (const a of p.assets) {
      if (!theirs(a)) continue;
      // In several projects: one line, with the day it came up and not the day it was used again.
      const at = a.addedAt || p.createdAt;
      const had = byPath.get(a.path);
      if (had) {
        if (at < had.addedAt) had.addedAt = at;
        continue;
      }
      if (!fs.existsSync(a.path)) continue;
      const u: Uploaded = { projectId: p.id, assetId: a.id, name: a.name, duration: a.duration, size: a.size, addedAt: at, thumb: `/api/projects/${p.id}/assets/${a.id}/thumb/${Math.min(3, Math.max(0, a.thumbs - 1))}`, wide: (a.width || 0) > (a.height || 0) };
      byPath.set(a.path, u);
      rows.push({ path: a.path, u });
    }
  }
  rows.sort((a, b) => (a.u.addedAt < b.u.addedAt ? 1 : -1));
  const out: typeof rows = [];
  for (const r of rows) {
    // The same video sent up more than once is one line in the list.
    const twin = out.find((o) => o.u.size === r.u.size && fileSig(o.path, o.u.size) !== '' && fileSig(o.path, o.u.size) === fileSig(r.path, r.u.size));
    if (!twin) out.push(r);
  }
  return out.map((r) => r.u);
}
function sameFile(size: number, sig: string): Uploaded | undefined {
  if (!sig) return undefined;
  return uploadedVideos().find((u) => u.size === size && fileSig(loadProject(u.projectId).assets.find((a) => a.id === u.assetId)!.path, size) === sig);
}

/** Cut-off uploads of this person, the newest first. */
function unfinished() {
  const out: { id: string; m: Meta; idle: number }[] = [];
  for (const f of fs.existsSync(DIR) ? fs.readdirSync(DIR) : []) {
    if (!f.endsWith('.json')) continue;
    try {
      const full = path.join(DIR, f);
      const m = JSON.parse(fs.readFileSync(full, 'utf8')) as Meta;
      if (m.by === undefined) loadProject(m.projectId); // from before it was kept: whoever may open the project
      else if (m.by !== me()) continue;
      const idle = Date.now() - fs.statSync(full).mtimeMs;
      if (idle < STALE && m.done?.length) out.push({ id: f.slice(0, -5), m, idle });
    } catch {}
  }
  return out.sort((a, b) => a.idle - b.idle);
}

type Wrap = (fn: (req: express.Request, res: express.Response) => any) => express.RequestHandler;
type Import = (projectId: string, file: string, name: string, origin?: string) => Promise<Asset>;

export function mountUploads(app: express.Express, wrap: Wrap, importAsset: Import, origin: (req: express.Request) => string) {
  fs.mkdirSync(DIR, { recursive: true });

  /** The same file in another project, with no upload: what was prepared for it (preview copy, pictures) comes along. */
  const reuse = async (to: string, from: string, assetId: string, by?: string): Promise<Asset> => {
    const a = loadProject(from).assets.find((x) => x.id === assetId);
    if (!a || !fs.existsSync(a.path)) throw Object.assign(new Error('That video is not here any more'), { status: 404 });
    const have = loadProject(to).assets.find((x) => x.path === a.path);
    if (have) return have;
    if (!a.proxy) return importAsset(to, a.path, a.name, by);
    const copy: Asset = { ...structuredClone(a), addedAt: new Date().toISOString() };
    mutate(to, (p) => void p.assets.push(copy), by);
    return copy;
  };
  app.get(
    '/api/uploads',
    wrap(() => ({
      videos: uploadedVideos().slice(0, 100),
      unfinished: unfinished()
        // Only one that picking the file again really continues: it has a signature, and the video did not come up since.
        .filter((x) => x.idle > BUSY && x.m.sig && !sameFile(x.m.size, x.m.sig))
        .map((x) => ({ id: x.id, name: x.m.name, createdAt: new Date(x.m.createdAt).toISOString(), size: x.m.size, received: status(x.m).received })),
    })),
  );
  app.post(
    '/api/projects/:id/assets/reuse',
    wrap((req) => reuse(String(req.params.id), String(req.body?.projectId || ''), String(req.body?.assetId || ''), origin(req))),
  );

  app.post(
    '/api/projects/:id/uploads',
    wrap(async (req) => {
      const p = loadProject(String(req.params.id));
      const size = Number(req.body?.size);
      if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_SIZE) throw Object.assign(new Error('The file size is missing or over 20 GB.'), { status: 400 });
      const name = String(req.body?.name || 'video').replace(/[\u0000-\u001f\u007f/\\]/g, '').slice(0, 200) || 'video';
      // Only the extension is kept from the name for the file on disk; it tells ffmpeg the container.
      const ext = mediaExt(name);
      sweep();
      const sig = /^[0-9a-f]{16}$/.test(String(req.body?.sig || '')) && size >= SIG_MIN ? String(req.body.sig) : '';
      const twin = sameFile(size, sig);
      if (twin) return { asset: await reuse(p.id, twin.projectId, twin.assetId, origin(req)) };
      const fresh = req.body?.fresh === true;
      const cut = sig ? unfinished().find((x) => x.m.size === size && x.m.sig === sig && x.idle > BUSY) : undefined;
      if (cut) {
        const old = cut.m.projectId;
        const meta: Meta = { ...cut.m, projectId: p.id, fresh };
        fs.writeFileSync(metaFile(cut.id), JSON.stringify(meta));
        // The project the cut-off upload left behind, with nothing in it.
        if (cut.m.fresh && old !== p.id) {
          try {
            const o = loadProject(old);
            if (!o.assets.length && !o.tracks.some((t) => t.clips.length)) deleteProject(old);
          } catch {}
        }
        return { uploadId: cut.id, chunkSize: CHUNK, ...status(meta) };
      }
      const id = `u_${crypto.randomBytes(16).toString('hex')}`;
      const meta: Meta = { projectId: p.id, name, ext, size, createdAt: Date.now(), done: [], by: me(), ...(sig ? { sig } : {}), ...(fresh ? { fresh } : {}) };
      fs.writeFileSync(metaFile(id), JSON.stringify(meta));
      fs.writeFileSync(partFile(id), '');
      return { uploadId: id, chunkSize: CHUNK, ...status(meta) };
    }),
  );

  app.get(
    '/api/uploads/:uid',
    wrap((req) => status(load(String(req.params.uid)))),
  );

  // Synchronous from load to save, so two pieces arriving together never overwrite each other's "done" list.
  app.put(
    '/api/uploads/:uid',
    express.raw({ type: () => true, limit: CHUNK + 1024 }),
    wrap((req) => {
      const id = String(req.params.uid);
      const m = load(id);
      const offset = Number(req.query.offset);
      const body = req.body as Buffer;
      if (!Buffer.isBuffer(body) || !body.length) throw Object.assign(new Error('Empty chunk'), { status: 400 });
      const i = offset / CHUNK;
      if (!Number.isSafeInteger(i) || i < 0 || i >= pieces(m.size)) throw Object.assign(new Error('Bad offset'), { status: 400 });
      if (body.length !== pieceLen(m.size, i)) throw Object.assign(new Error(`Piece ${i} must be ${pieceLen(m.size, i)} bytes`), { status: 400 });
      const done = new Set(m.done || []);
      if (!done.has(i)) {
        // A piece sent twice (a retry after a lost answer) is written once.
        const fd = fs.openSync(partFile(id), 'r+');
        try {
          fs.writeSync(fd, body, 0, body.length, offset);
        } finally {
          fs.closeSync(fd);
        }
        done.add(i);
        m.done = [...done].sort((a, b) => a - b);
        fs.writeFileSync(metaFile(id), JSON.stringify(m));
      }
      return status(m);
    }),
  );

  app.post(
    '/api/uploads/:uid/complete',
    wrap(async (req) => {
      const id = String(req.params.uid);
      const m = load(id);
      const s = status(m);
      if (s.done.length !== pieces(m.size) || fs.statSync(partFile(id)).size !== m.size)
        throw Object.assign(new Error(`The upload is not complete (${s.received} of ${m.size} bytes)`), { status: 409, received: s.received });
      loadProject(m.projectId);
      const file = path.join(DIRS.media, `${uid('m_')}${m.ext}`);
      fs.renameSync(partFile(id), file);
      fs.rmSync(metaFile(id), { force: true });
      try {
        return await importAsset(m.projectId, file, m.name, origin(req));
      } catch (e) {
        fs.rmSync(file, { force: true });
        throw e;
      }
    }),
  );

  app.delete(
    '/api/uploads/:uid',
    wrap((req) => {
      const id = String(req.params.uid);
      load(id);
      drop(id);
    }),
  );
}
