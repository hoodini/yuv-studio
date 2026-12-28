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
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { Asset } from '../shared/types';
import { uid } from '../shared/types';
import { mediaExt } from './media';
import { DATA, DIRS, loadProject } from './store';

export const CHUNK = 8 * 1024 * 1024;
const MAX_SIZE = 20 * 1024 ** 3; // 20 GB
const STALE = 24 * 3600 * 1000;
const DIR = path.join(DATA, 'uploads');

interface Meta {
  projectId: string;
  name: string;
  ext: string;
  size: number;
  createdAt: number;
  /** Indexes of the pieces written so far. */
  done?: number[];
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
  loadProject(m.projectId); // an upload into someone else's project is not there
  return m;
}
function drop(id: string) {
  fs.rmSync(metaFile(id), { force: true });
  fs.rmSync(partFile(id), { force: true });
}

/** Unfinished uploads older than a day only take disk space. */
function sweep() {
  for (const f of fs.existsSync(DIR) ? fs.readdirSync(DIR) : []) {
    const full = path.join(DIR, f);
    try {
      if (Date.now() - fs.statSync(full).mtimeMs > STALE) fs.rmSync(full, { force: true });
    } catch {}
  }
}

type Wrap = (fn: (req: express.Request, res: express.Response) => any) => express.RequestHandler;
type Import = (projectId: string, file: string, name: string, origin?: string) => Promise<Asset>;

export function mountUploads(app: express.Express, wrap: Wrap, importAsset: Import, origin: (req: express.Request) => string) {
  fs.mkdirSync(DIR, { recursive: true });

  app.post(
    '/api/projects/:id/uploads',
    wrap((req) => {
      const p = loadProject(String(req.params.id));
      const size = Number(req.body?.size);
      if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_SIZE) throw Object.assign(new Error('The file size is missing or over 20 GB.'), { status: 400 });
      const name = String(req.body?.name || 'video').replace(/[\u0000-\u001f\u007f/\\]/g, '').slice(0, 200) || 'video';
      // Only the extension is kept from the name for the file on disk; it tells ffmpeg the container.
      const ext = mediaExt(name);
      sweep();
      const id = `u_${crypto.randomBytes(16).toString('hex')}`;
      const meta: Meta = { projectId: p.id, name, ext, size, createdAt: Date.now(), done: [] };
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
