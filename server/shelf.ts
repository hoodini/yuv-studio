// The project list as videos (0.21.0). Every upload, automatic edit and short clip makes a project of its own, so one
// film sent up five times filled the list with seventeen cards. Here all that was made from the same footage is one
// video with its versions inside.
//   GET  /api/shelf                -> { videos, clients }     the newest first
//   POST /api/shelf/join           { ids, with }              these projects belong with that one
//   POST /api/shelf/split          { ids }                    these stand alone
//   POST /api/shelf/hide           { ids, hide }              off the list, or back on it; nothing is deleted
//   POST /api/shelf/name           { ids, name }              a name for the video ('' = its own)
//   POST /api/shelf/client         { ids, client }            the brand kit it was made for ('' = none, null = by its look)
//   GET  /api/projects/:id/poster  a picture from the footage itself
// What a person decides is kept in data/shelf.json, beside the projects and never in them: tidying the list does not
// change a project, its date or its look.
import fs from 'node:fs';
import path from 'node:path';
import type express from 'express';
import { isAutoName, niceName } from '../shared/names';
import { type Asset, type Project, projectDuration, uid } from '../shared/types';
import { listBrands } from './brands';
import { fileSig, theirs } from './library';
import { FFMPEG, assetCache, run } from './media';
import { DATA, beforeDelete, listProjects, loadProject } from './store';
import { currentMember, forbidden } from './who';

const FILE = path.join(DATA, 'shelf.json');
interface Mark {
  /** Projects with the same value are one video. */
  join?: string;
  /** Taken away from the others: the same footage does not bring it back to them. */
  solo?: boolean;
  hide?: boolean;
  name?: string;
  client?: string;
}
let kept: Record<string, Mark> | null = null;
function marks() {
  if (kept) return kept;
  kept = {};
  if (fs.existsSync(FILE)) {
    try {
      kept = JSON.parse(fs.readFileSync(FILE, 'utf8')) || {};
    } catch (e: any) {
      // A damaged list is put aside, never written over.
      console.error('[shelf]', e?.message || e);
      fs.renameSync(FILE, `${FILE}.bad-${Date.now()}`);
    }
  }
  return kept!;
}
function save() {
  const m = marks();
  for (const [id, x] of Object.entries(m)) if (!Object.keys(x).length) delete m[id];
  fs.writeFileSync(`${FILE}.tmp`, JSON.stringify(m));
  fs.renameSync(`${FILE}.tmp`, FILE);
}
beforeDelete.push((id) => {
  if (!marks()[id]) return;
  delete marks()[id];
  save();
});

const clipsOf = (p: Project) => p.tracks.flatMap((t) => (Array.isArray(t?.clips) ? t.clips : [])).filter((c) => c && typeof c === 'object');
/** How long each file is on the timeline. */
function used(p: Project) {
  const out = new Map<string, number>();
  for (const c of clipsOf(p)) if (c.assetId) out.set(c.assetId, (out.get(c.assetId) || 0) + c.duration);
  return out;
}
/** The footage a project is about: of the files a person sent, the video that is on the screen the longest. */
function mainOf(p: Project, list: Asset[]): Asset | undefined {
  const on = used(p);
  const best = (kind: string) => list.filter((a) => a.kind === kind).sort((a, b) => (on.get(b.id) || 0) - (on.get(a.id) || 0) || (b.duration || 0) - (a.duration || 0))[0];
  return best('video') || best('image') || best('audio');
}
/** The same file has the same key, also when it was sent up twice. */
const keyOf = (a: Asset) => {
  const sig = fileSig(a.path, a.size);
  return sig ? `${a.size}:${sig}` : `${a.name}|${a.size}|${Math.round(a.duration || 0)}`;
};

/** Which projects are one video: a list of ids for each. */
export function families(projects: Project[], m: Record<string, Mark>): string[][] {
  const up = new Map<string, string>();
  const root = (x: string): string => {
    const p = up.get(x);
    if (p === undefined || p === x) return up.set(x, x), x;
    const r = root(p);
    up.set(x, r);
    return r;
  };
  const tie = (a: string, b: string) => void up.set(root(a), root(b));
  // One card never holds the projects of two people: what is done to the card must not reach somebody else's project.
  const whose = new Map(projects.map((p) => [p.id, p.owner || '']));
  const rows: { main: string; all: Set<string>; id: string; owner: string }[] = [];
  for (const p of projects) {
    root(p.id);
    const x = m[p.id];
    // What a person decided comes first, then where it was made from, and only then what the footage says.
    const owner = p.owner || '';
    const from = p.from && whose.get(p.from) === owner ? p.from : undefined;
    if (x?.join) tie(p.id, `join:${owner}:${x.join}`);
    else if (from) tie(p.id, from);
    if (x?.solo || (!x?.join && from)) continue;
    const list = p.assets.filter(theirs);
    const main = mainOf(p, list);
    if (!main) continue;
    const row = { main: keyOf(main), all: new Set(list.map(keyOf)), id: p.id, owner };
    // Each holds what the other is about. A shared opening or logo film is in both and is what neither is about.
    for (const o of rows) if (o.owner === owner && row.all.has(o.main) && o.all.has(row.main)) tie(row.id, o.id);
    rows.push(row);
  }
  const out = new Map<string, string[]>();
  for (const p of projects) out.set(root(p.id), [...(out.get(root(p.id)) || []), p.id]);
  return [...out.values()];
}

const SUFFIX = / · (עריכה אוטומטית|auto edit)$/;
const GIVEN = /^(סרטון אוטומטי|הסרטון שלי|הפרויקט שלי|המותג שלי|פרויקט חדש|מגוגל פוטוס|עריכה אוטומטית|From Google Photos|From an AI agent|My (video|project)|New project|Untitled|Auto (reel|video|edit))/i;
/** A name somebody (or the edit, from what is said) gave it, or ''. */
const saying = (name: string) => {
  const s = niceName(name.replace(SUFFIX, ''), new Date(), true);
  return isAutoName(name.replace(SUFFIX, '')) || isAutoName(s) || GIVEN.test(s) ? '' : s;
};

/** What the paid edition knows of the cost of each project, when it is there (server/pro/usage.ts). */
export const costs: { of?: () => Map<string, number | null> } = {};
const HOUR = 3600e3;

/** A damaged project is left out of the list; it must not take the list down for everybody. */
function sound(p: Project) {
  try {
    clipsOf(p);
    projectDuration(p);
    posterOf(p);
    return Array.isArray(p.assets);
  } catch (e: any) {
    console.error('[shelf]', p.id, e?.message || e);
    return false;
  }
}

export function shelf() {
  const m = marks();
  const projects = listProjects().map((x) => loadProject(x!.id)).filter(sound);
  const byId = new Map(projects.map((p) => [p.id, p]));
  const brands = listBrands();
  // What it cost is the owner's business, not the customer's.
  const spent = currentMember() ? undefined : costs.of?.();
  const videos = families(projects, m).map((ids) => {
    const list = ids.map((id) => byId.get(id)!).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
    const longest = Math.max(...list.map((p) => mainOf(p, p.assets.filter(theirs))?.duration || 0));
    const versions = list.map((p) => {
      const n = clipsOf(p).length;
      const duration = projectDuration(p);
      const empty = !n && !p.assets.length;
      const pic = posterOf(p);
      return {
        id: p.id,
        name: p.name,
        createdAt: p.createdAt || p.updatedAt,
        updatedAt: p.updatedAt,
        clips: n,
        width: p.width,
        height: p.height,
        duration,
        owner: p.owner,
        cost: spent?.get(p.id) ?? null,
        thumb: pic ? `/api/projects/${p.id}/poster?v=${pic.asset.id}-${Math.round(pic.at)}` : null,
        kind: empty ? 'empty' : n <= 1 && !p.from ? 'source' : duration <= 90 && duration < longest * 0.7 ? 'short' : 'edit',
        // An empty project is left over from an upload that did not happen. A new one is given time.
        hidden: !!m[p.id]?.hide || (m[p.id]?.hide === undefined && empty && Date.now() - Date.parse(p.updatedAt) > HOUR),
      };
    });
    const said = list.map((p) => m[p.id]?.client).find((c) => c !== undefined);
    const look = list.map((p) => p.brand?.id).find((id) => id && brands.some((b) => b.id === id));
    const client = said !== undefined ? said : look || '';
    const named = list.map((p) => m[p.id]?.name).find(Boolean);
    const seen = versions.filter((v) => !v.hidden);
    const front = list.filter((p) => seen.some((v) => v.id === p.id));
    return {
      id: list[list.length - 1].id,
      name: named || (front.length ? front : list).map((p) => saying(p.name)).find(Boolean) || (front[0] || list[0]).name.replace(SUFFIX, ''),
      createdAt: list.reduce((a, p) => (p.createdAt && p.createdAt < a ? p.createdAt : a), list[0].updatedAt),
      updatedAt: (seen[0] || versions[0]).updatedAt,
      client: brands.some((b) => b.id === client) ? client : '',
      hidden: !seen.length,
      versions,
    };
  });
  videos.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  return { videos, clients: brands.map((b) => ({ id: b.id, name: b.name })) };
}

// ---------- the picture ----------

/** A moment of the footage itself: the middle of the longest piece of it, never a logo, a card or fetched footage. */
function posterOf(p: Project): { asset: Asset; at: number } | null {
  const main = mainOf(p, p.assets.filter((a) => theirs(a) && a.kind !== 'audio')) || mainOf(p, p.assets.filter((a) => a.kind !== 'audio' && !a.alpha));
  if (!main) return null;
  const clip = clipsOf(p).filter((c) => c.assetId === main.id).sort((a, b) => b.duration - a.duration)[0];
  const at = clip ? (clip.in || 0) + Math.min(20, (clip.duration * (clip.speed || 1)) / 2) : Math.min(5, (main.duration || 0) / 2);
  return { asset: main, at: Math.max(0, Math.min(at, Math.max(0, (main.duration || 0) - 0.2))) };
}
/** Two at a time: the first look at a long list must not take the computer. */
let running = 0;
const waiting: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= 2) await new Promise<void>((r) => waiting.push(r));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    waiting.shift()?.();
  }
}
const making = new Map<string, Promise<void>>();
async function poster(p: Project) {
  const x = posterOf(p);
  if (!x || !fs.existsSync(x.asset.path)) throw Object.assign(new Error('No picture'), { status: 404 });
  const file = path.join(assetCache(x.asset.id), `poster_${Math.round(x.at)}.jpg`);
  if (!fs.existsSync(file)) {
    const half = `${file}.${uid('')}.jpg`;
    const make = () => slot(async () => void (await run(FFMPEG, ['-v', 'error', ...(x.asset.kind === 'video' ? ['-ss', x.at.toFixed(2)] : []), '-i', x.asset.path, '-frames:v', '1', '-vf', "scale='min(560,iw)':-2", '-q:v', '4', '-y', half]), fs.renameSync(half, file)));
    if (!making.has(file)) making.set(file, make().finally(() => making.delete(file)));
    await making.get(file);
  }
  return file;
}

// ---------- the routes ----------

type Wrap = (fn: (req: express.Request, res: express.Response) => any) => express.RequestHandler;
export function mountShelf(app: express.Express, wrap: Wrap) {
  /** The projects named in the request, each one of this person's own. */
  const ids = (req: express.Request) => {
    const list = Array.isArray(req.body?.ids) ? [...new Set(req.body.ids.map(String))].slice(0, 1000) : [];
    if (!list.length) throw Object.assign(new Error('ids: which projects?'), { status: 400 });
    for (const id of list as string[]) loadProject(id);
    return list as string[];
  };
  const set = (list: string[], fn: (x: Mark) => void) => {
    const m = marks();
    for (const id of list) fn((m[id] ??= {}));
    save();
    return { ok: true };
  };
  app.get('/api/shelf', wrap(() => shelf()));
  /** Take these out of the videos they are in. Those that stay keep together, whatever they were made from. */
  const leave = (list: string[], but?: string) => {
    for (const v of shelf().videos) {
      const stay = v.versions.map((x) => x.id).filter((id) => !list.includes(id));
      if (v.id === but || !stay.length || stay.length === v.versions.length) continue;
      const key = uid('');
      set(stay, (x) => void (x.join = key));
      set(list.filter((id) => v.versions.some((x) => x.id === id)), (x) => void (x.solo = true));
    }
  };
  app.post('/api/shelf/join', wrap((req) => {
    const list = ids(req);
    const to = shelf().videos.find((v) => v.versions.some((x) => x.id === String(req.body?.with)));
    if (!to) throw Object.assign(new Error('with: which video?'), { status: 404 });
    if (list.some((id) => (loadProject(id).owner || '') !== (to.versions[0].owner || ''))) throw Object.assign(new Error('These projects belong to different people, so they cannot be one video.'), { status: 409 });
    set(list, (x) => void delete x.solo);
    leave(list, to.id);
    // The video keeps the customer and the name it had: those that come in do not bring theirs.
    const come = list.filter((id) => !to.versions.some((x) => x.id === id));
    if (come.length) set(come, (x) => (delete x.client, delete x.name));
    if (come.length && to.client) set(to.versions.map((x) => x.id), (x) => void (x.client = to.client));
    if (come.length) set(to.versions.map((x) => x.id), (x) => void (x.name ??= to.name));
    const key = uid('');
    return set([...to.versions.map((x) => x.id), ...come], (x) => void (x.join = key));
  }));
  app.post('/api/shelf/split', wrap((req) => {
    const list = ids(req);
    leave(list);
    const key = uid('');
    return set(list, (x) => ((x.join = key), (x.solo = true), delete x.name));
  }));
  app.post('/api/shelf/hide', wrap((req) => set(ids(req), (x) => void (x.hide = req.body?.hide !== false))));
  app.post('/api/shelf/name', wrap((req) => {
    const name = String(req.body?.name ?? '').trim().slice(0, 120);
    return set(ids(req), (x) => (name ? (x.name = name) : delete x.name));
  }));
  app.post('/api/shelf/client', wrap((req) => {
    if (currentMember()) forbidden();
    const c = req.body?.client;
    if (c && !listBrands().some((b) => b.id === c)) throw Object.assign(new Error('Unknown client'), { status: 404 });
    return set(ids(req), (x) => (c == null ? delete x.client : (x.client = String(c))));
  }));
  app.get('/api/projects/:id/poster', async (req, res) => {
    try {
      res.set('cache-control', 'private, max-age=604800').sendFile(await poster(loadProject(String(req.params.id))), { dotfiles: 'allow' });
    } catch (e: any) {
      res.set('cache-control', 'no-store').status(404).json({ error: 'No picture' });
    }
  });
}
