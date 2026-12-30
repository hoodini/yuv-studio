import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Job, Project } from '../shared/types';
import { uid } from '../shared/types';
import { currentMember, type Member } from './who';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Always absolute: a relative STUDIO_DATA (like ./data in .env.example) is read from the studio folder, and paths
// handed to ffmpeg (the export's text concat list) must not be joined onto it twice.
export const DATA = path.resolve(ROOT, process.env.STUDIO_DATA || 'data');
export const DIRS = {
  projects: path.join(DATA, 'projects'),
  media: path.join(DATA, 'media'),
  cache: path.join(DATA, 'cache'),
  exports: path.join(DATA, 'exports'),
  sfx: path.join(DATA, 'sfx'),
  tmp: path.join(DATA, 'tmp'),
};
for (const d of Object.values(DIRS)) fs.mkdirSync(d, { recursive: true });

/** `project` events carry (projectId, origin); `job` events carry the job. */
export const bus = new EventEmitter();
bus.setMaxListeners(200);

const cache = new Map<string, Project>();
const file = (id: string) => path.join(DIRS.projects, `${id.replace(/[^\w-]/g, '')}.json`);

const notFound = (id: string) => Object.assign(new Error(`Project not found: ${id}`), { status: 404 });
function read(id: string): Project {
  const hit = cache.get(id);
  if (hit) return hit;
  if (!fs.existsSync(file(id))) throw notFound(id);
  const p = JSON.parse(fs.readFileSync(file(id), 'utf8')) as Project;
  cache.set(id, p);
  return p;
}
/** The owner sees every project; a customer sees theirs. Another customer's reads as one that does not exist. */
const mayOpen = (p: { owner?: string }, m: Member | null) => !m || p.owner === m.id;

export function loadProject(id: string): Project {
  const p = read(id);
  if (!mayOpen(p, currentMember())) throw notFound(id);
  return p;
}
/** May this customer (null = the owner) follow what happens to this project? Never throws. */
export function mayFollow(id: string, m: Member | null) {
  if (!m) return true;
  try {
    return mayOpen(read(id), m);
  } catch {
    return false;
  }
}
/** Give a project to a customer, or take it back (null). */
export function assignProject(id: string, member: string | null) {
  const p = { ...read(id) };
  if (member) p.owner = member;
  else delete p.owner;
  cache.set(id, p);
  fs.writeFileSync(file(id) + '.tmp', JSON.stringify(p));
  fs.renameSync(file(id) + '.tmp', file(id));
}

/** A frame size or rate as a number in a sane range (a project arrives over REST and MCP as it was sent). */
const sized = (v: unknown, fallback: number, min: number, max: number) => {
  const x = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(x) ? Math.min(max, Math.max(min, x)) : fallback;
};

export function saveProject(p: Project, origin = 'server') {
  // The frame size and rate are never stored as anything but numbers: the exporter puts them in ffmpeg filter
  // strings, where text would be a way to make ffmpeg read files (the exporter checks again, for hand-edited files).
  p.width = Math.round(sized(p.width, 1920, 16, 7680));
  p.height = Math.round(sized(p.height, 1080, 16, 7680));
  p.fps = sized(p.fps, 30, 1, 120);
  // A name is a label, not a document: a 10 MB name made every project list 10 MB.
  p.name = String(p.name ?? '').slice(0, 200) || 'Untitled';
  // Whose it is never comes from the data being saved: a stored project keeps its owner, a new one belongs to whoever
  // is asking (a copy the owner makes of a customer's project stays with that customer).
  const stored = cache.get(p.id) || (fs.existsSync(file(p.id)) ? read(p.id) : undefined);
  const me = currentMember();
  if (stored && !mayOpen(stored, me)) throw notFound(p.id);
  const owner = stored ? stored.owner : me ? me.id : p.owner;
  if (owner) p.owner = owner;
  else delete p.owner;
  p.rev = (p.rev || 0) + 1;
  p.updatedAt = new Date().toISOString();
  cache.set(p.id, p);
  const tmp = file(p.id) + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(p));
  fs.renameSync(tmp, file(p.id));
  bus.emit('project', p.id, origin, p.rev);
  return p;
}

/** Run an edit on the stored project and save it. */
export function mutate<T>(id: string, fn: (p: Project) => T, origin = 'server'): T {
  const p = loadProject(id);
  const draft: Project = JSON.parse(JSON.stringify(p));
  const result = fn(draft);
  saveProject(draft, origin);
  return result;
}

export function listProjects() {
  return fs
    .readdirSync(DIRS.projects)
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      try {
        const p = loadProject(f.slice(0, -5));
        return { id: p.id, owner: p.owner, name: p.name, width: p.width, height: p.height, fps: p.fps, createdAt: p.createdAt, updatedAt: p.updatedAt, clips: p.tracks.reduce((n, t) => n + t.clips.length, 0) };
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => (a!.updatedAt < b!.updatedAt ? 1 : -1));
}

/** Run before a project goes away: the media library takes in its files first (server/library.ts). */
export const beforeDelete: ((id: string) => void)[] = [];
export function deleteProject(id: string) {
  if (currentMember()) loadProject(id);
  for (const f of beforeDelete) {
    try {
      f(id);
    } catch (e: any) {
      console.error('[before delete]', e?.message || e);
    }
  }
  cache.delete(id);
  fs.rmSync(file(id), { force: true });
}

// ---------- jobs ----------

export const jobs = new Map<string, Job>();

// What finished is remembered over a restart. A phone that slept through the end of an edit asked about it after the
// studio had restarted, was told there is no such job, called it a failure, and the edit was made all over again
// (29.12.2026). Only the studio itself keeps the list (restoreJobs); a script that imports this file does not.
const JOBS_FILE = path.join(DATA, 'jobs.json');
const KEEP_JOBS = 100;
let keeping = false;
let pendingSave: NodeJS.Timeout | undefined;
function saveJobs() {
  if (!keeping || pendingSave) return;
  // A moment later: whoever started the job may still be adding to it.
  pendingSave = setTimeout(() => {
    pendingSave = undefined;
    try {
      fs.writeFileSync(JOBS_FILE + '.tmp', JSON.stringify([...jobs.values()].slice(-KEEP_JOBS)));
      fs.renameSync(JOBS_FILE + '.tmp', JOBS_FILE);
    } catch (e: any) {
      console.error('[jobs]', e?.message || e);
    }
  }, 150);
}
export function restoreJobs() {
  keeping = true;
  try {
    for (const j of JSON.parse(fs.readFileSync(JOBS_FILE, 'utf8')) as Job[]) {
      if (!j?.id || jobs.has(j.id)) continue;
      // It was in the middle: nobody is working on it now.
      if (j.status === 'running' || j.status === 'queued') Object.assign(j, { status: 'error', error: 'The studio restarted in the middle of this. Start it again.' });
      jobs.set(j.id, j);
    }
  } catch {
    // the first run
  }
  saveJobs();
}
/** Optional modules wrap every job's run here (the private edition's usage meter puts it in its own scope, so each model call knows its job). */
export const jobScope: { run: <T>(job: Job, fn: () => T) => T } = { run: (_job, fn) => fn() };

export function startJob(kind: Job['kind'], projectId: string, run: (update: (progress: number, message?: string) => void, job: Job) => Promise<any>): Job {
  const job: Job = { id: uid('j_'), kind, projectId, status: 'running', progress: 0, message: '', createdAt: new Date().toISOString() };
  const me = currentMember();
  if (me) job.owner = me.id;
  jobs.set(job.id, job);
  saveJobs();
  let lastEmit = 0;
  const update = (progress: number, message?: string) => {
    job.progress = Math.max(0, Math.min(1, progress));
    if (message != null) job.message = message;
    if (Date.now() - lastEmit > 200) {
      lastEmit = Date.now();
      bus.emit('job', job);
    }
  };
  bus.emit('job', job);
  jobScope
    .run(job, () => run(update, job))
    .then((result) => {
      job.status = 'done';
      job.progress = 1;
      job.result = result;
    })
    .catch((e) => {
      job.status = 'error';
      job.error = String(e?.message || e);
      console.error(`[job ${job.kind}]`, e);
    })
    .finally(() => (saveJobs(), bus.emit('job', job)));
  return job;
}
