// The media library (0.17.0): every video, picture and sound a person sent to the studio, kept in one list of its own.
// It used to be read from the projects, so deleting a project took the file out of reach although it was still on the
// disk, and the only way to work on it again was to send it up once more. A file enters the list when it first shows up
// in a project and leaves it only when the person deletes it from the library.
//   GET    /api/library              -> { items }        newest first, each file once
//   GET    /api/library/:id/thumb    -> a picture of it
//   DELETE /api/library/:id          -> { deleted }      off the list; the file too, when no project uses it
import fs from 'node:fs';
import path from 'node:path';
import type express from 'express';
import type { Asset } from '../shared/types';
import { SIG_MIN, SIG_SAMPLE, sigOf, sigOffsets } from '../shared/fileSig';
import { FFMPEG, assetCache, run, thumbTime } from './media';
import { DATA, DIRS, beforeDelete, listProjects, loadProject } from './store';
import { actAs, currentMember } from './who';

const FILE = path.join(DATA, 'library.json');

interface Row {
  asset: Asset;
  addedAt: string;
  /** Whose project each use of it is or was: '' = the owner of the studio. A deleted project keeps its line. */
  in: Record<string, string>;
  /** Who deleted it from their library ('' = the owner). Kept so that a project that still uses it does not bring it back. */
  gone?: string[];
}
export interface LibraryItem {
  id: string;
  kind: Asset['kind'];
  name: string;
  duration: number;
  size: number;
  addedAt: string;
  wide: boolean;
  thumb: string;
  /** Where it was last seen (for the older calls that name a project). */
  projectId: string;
  assetId: string;
}

let rows: Map<string, Row> | null = null;
const table = () => {
  if (rows) return rows;
  rows = new Map();
  if (fs.existsSync(FILE)) {
    try {
      for (const r of JSON.parse(fs.readFileSync(FILE, 'utf8')) as Row[]) if (r?.asset?.path) rows.set(r.asset.path, r);
    } catch (e: any) {
      // A damaged list is put aside, never written over: what is in the projects fills a new one.
      console.error('[library]', e?.message || e);
      fs.renameSync(FILE, `${FILE}.bad-${Date.now()}`);
    }
  }
  return rows;
};
let written = '';
function save() {
  const s = JSON.stringify([...table().values()]);
  if (s === written) return;
  fs.writeFileSync(`${FILE}.tmp`, s);
  fs.renameSync(`${FILE}.tmp`, FILE);
  written = s;
}

/** Sent by a person: not a sound effect, a drawing, fetched footage or anything else the studio made. */
export const theirs = (a: Asset) =>
  !a.broll && !a.source && !a.alpha && !a.words && !a.anim && !a.path.startsWith(DIRS.sfx) && !/^(VO|SFX|FX|Music|Credit|Logo|Card|B-roll|Brand card) · |^broll[-_]|^Voice over |^cover\b|^End slide$/i.test(a.name);

/** Take in what the projects hold now. */
function sync() {
  const t = table();
  actAs(null, () => {
    for (const x of listProjects()) {
      const p = loadProject(x!.id);
      for (const a of p.assets) {
        if (!theirs(a)) continue;
        const at = a.addedAt || p.createdAt;
        const had = t.get(a.path);
        if (!had) {
          if (fs.existsSync(a.path)) t.set(a.path, { asset: structuredClone(a), addedAt: at, in: { [p.id]: p.owner || '' } });
          continue;
        }
        had.in[p.id] = p.owner || '';
        if (at < had.addedAt) had.addedAt = at;
        // The copy for smooth playback is often made a little later.
        if (a.proxy && !had.asset.proxy) had.asset = structuredClone(a);
      }
    }
  });
  save();
}
beforeDelete.push(() => sync());

const sigs = new Map<string, string>();
/** The signature of a file on disk, or '' when it is too small or gone. */
export function fileSig(file: string, size: number): string {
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
/** The same file sent up twice. */
const same = (a: Asset, b: Asset) => {
  if (a.size !== b.size || a.kind !== b.kind) return false;
  const s = fileSig(a.path, a.size);
  return s ? s === fileSig(b.path, b.size) : a.size < SIG_MIN && a.name === b.name;
};

const me = () => currentMember()?.id || '';
/** A customer sees what is or was in their own projects; the owner sees everything. */
const mine = (r: Row) => !r.gone?.includes(me()) && (!me() || Object.values(r.in).includes(me()));

/** The files this person may use, each once, the newest first. */
function visible(): Row[] {
  sync();
  const list = [...table().values()].filter((r) => mine(r) && fs.existsSync(r.asset.path)).sort((a, b) => (a.addedAt < b.addedAt ? 1 : -1));
  const out: Row[] = [];
  for (const r of list) if (!out.some((o) => same(o.asset, r.asset))) out.push(r);
  return out;
}

export const library = (): LibraryItem[] =>
  visible().map((r) => {
    const m = currentMember();
    const a = r.asset;
    const uses = Object.entries(r.in).filter(([, who]) => !m || who === m.id);
    return { id: a.id, kind: a.kind, name: a.name, duration: a.duration, size: a.size, addedAt: r.addedAt, wide: (a.width || 0) > (a.height || 0), thumb: a.kind === 'audio' ? '' : `/api/library/${a.id}/thumb`, projectId: uses[uses.length - 1]?.[0] || '', assetId: a.id };
  });

/** One file of the library, for whoever may use it. */
export function libraryAsset(id: string): Asset | undefined {
  sync();
  return [...table().values()].find((r) => r.asset.id === id && mine(r) && fs.existsSync(r.asset.path))?.asset;
}
/** The file with this size and signature, if it is already here. */
export function libraryTwin(size: number, sig: string): Asset | undefined {
  if (!sig) return undefined;
  return visible().find((r) => r.asset.size === size && fileSig(r.asset.path, size) === sig)?.asset;
}

const missing = () => Object.assign(new Error('That file is not in the library any more'), { status: 404 });

/** Off this person's list, with every copy of it. The file goes too when it is the studio's own copy and nobody else has it. */
function remove(id: string) {
  const a = libraryAsset(id);
  if (!a) throw missing();
  const used = new Set<string>();
  actAs(null, () => {
    for (const x of listProjects()) for (const b of loadProject(x!.id).assets) used.add(b.path);
  });
  let deleted = 0;
  for (const [file, r] of [...table()]) {
    if (!mine(r) || !(file === a.path || same(a, r.asset))) continue;
    const others = Object.values(r.in).some((who) => who !== me() && !r.gone?.includes(who));
    if (!used.has(file) && (!others || !me()) && path.dirname(path.resolve(file)) === path.resolve(DIRS.media)) {
      fs.rmSync(file, { force: true });
      table().delete(file);
      deleted++;
    } else r.gone = [...(r.gone || []), me()];
  }
  save();
  return { deleted };
}

type Wrap = (fn: (req: express.Request, res: express.Response) => any) => express.RequestHandler;
export function mountLibrary(app: express.Express, wrap: Wrap) {
  app.get('/api/library', wrap(() => ({ items: library() })));
  app.get('/api/library/:id/thumb', async (req, res) => {
    try {
      const a = libraryAsset(String(req.params.id));
      if (!a || a.kind === 'audio') throw missing();
      if (a.kind === 'image') return void res.sendFile(a.path, { dotfiles: 'allow' });
      const file = path.join(assetCache(a.id), 'library.jpg');
      if (!fs.existsSync(file)) await run(FFMPEG, ['-v', 'error', '-ss', thumbTime(a, Math.min(3, Math.max(0, a.thumbs - 1))).toFixed(3), '-i', a.path, '-frames:v', '1', '-vf', 'scale=-2:400', '-q:v', '5', '-y', file]);
      res.set('cache-control', 'private, max-age=86400').sendFile(file, { dotfiles: 'allow' });
    } catch (e: any) {
      res.status(404).json({ error: e.message });
    }
  });
  app.delete('/api/library/:id', wrap((req) => remove(String(req.params.id))));
}
