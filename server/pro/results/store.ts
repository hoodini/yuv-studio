// PRO results: what happened to every published video, kept on this computer (data/pro-results.db). One row per video,
// one row of numbers per video per day (so growth can be seen, and so numbers the networks stop giving are not lost),
// one row per account per day, and the facts of the edit each video came from (edit.ts). Per owner, like the posts.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATA } from '../../store';
import type { Network } from '../publish/store';
import type { EditFacts } from './edit';

/** What a network says about a video. Missing = the network does not give it (never guessed). */
export interface Metrics {
  views?: number;
  reach?: number;
  likes?: number;
  comments?: number;
  saves?: number;
  shares?: number;
  /** Average watch time, seconds. */
  avgWatch?: number;
  /** Total watch time, seconds. */
  totalWatch?: number;
  /** Average part of the video watched, percent (can pass 100: replays). */
  held?: number;
  /** Viewers who left in the first 3 seconds, percent (Instagram). */
  skipped?: number;
  followers?: number;
}
export interface Item {
  account: string;
  network: Network;
  remoteId: string;
  /** Instagram: reel or post. YouTube: short (up to 3 minutes) or video. X: post. */
  kind: 'reel' | 'post' | 'short' | 'video';
  title: string;
  text: string;
  url: string;
  publishedAt: string;
  duration?: number;
  /** A local copy of the cover was saved. */
  thumb?: boolean;
  /** The studio project it was made in, when known. */
  projectId?: string;
  metrics: Metrics;
  /** When the metrics were read. */
  readAt: string;
  edit?: EditFacts;
}
export interface SourceState {
  account: string;
  network: Network;
  label: string;
  /** full: everything. basic: counts only. reconnect: the sign-in ended. error: something else. */
  level: 'full' | 'basic' | 'reconnect' | 'error';
  note?: { he: string; en: string };
  readAt?: string;
  followers?: number;
  /** All videos on the account, as the network counts them. */
  total?: number;
}
export interface Settings {
  /** X charges for every read, so it is off until the user turns it on. */
  x: boolean;
  /** The user accepted YouTube's terms for numbers computed from its data (developer policies, Section 5). */
  youtubeInsights: boolean;
  /** Read again by itself every few hours. */
  auto: boolean;
}

let db: DatabaseSync | null = null;
function open() {
  if (db) return db;
  fs.mkdirSync(DATA, { recursive: true });
  db = new DatabaseSync(path.join(DATA, 'pro-results.db'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS items (owner TEXT NOT NULL, account TEXT NOT NULL, remote_id TEXT NOT NULL, network TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL, text TEXT NOT NULL, url TEXT NOT NULL, published_at TEXT NOT NULL, duration REAL, thumb INTEGER NOT NULL DEFAULT 0, project_id TEXT, metrics TEXT NOT NULL, read_at TEXT NOT NULL, edit TEXT, PRIMARY KEY (account, remote_id));
    CREATE INDEX IF NOT EXISTS items_owner ON items(owner, published_at);
    CREATE TABLE IF NOT EXISTS snaps (account TEXT NOT NULL, remote_id TEXT NOT NULL, day TEXT NOT NULL, metrics TEXT NOT NULL, PRIMARY KEY (account, remote_id, day));
    CREATE TABLE IF NOT EXISTS daily (account TEXT NOT NULL, day TEXT NOT NULL, metric TEXT NOT NULL, value REAL NOT NULL, PRIMARY KEY (account, day, metric));
    CREATE TABLE IF NOT EXISTS sources (owner TEXT NOT NULL, account TEXT PRIMARY KEY, json TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS curves (account TEXT NOT NULL, remote_id TEXT NOT NULL, read_at TEXT NOT NULL, json TEXT NOT NULL, PRIMARY KEY (account, remote_id));
    CREATE TABLE IF NOT EXISTS docs (owner TEXT NOT NULL, name TEXT NOT NULL, json TEXT NOT NULL, PRIMARY KEY (owner, name));
    CREATE TABLE IF NOT EXISTS settings (owner TEXT PRIMARY KEY, json TEXT NOT NULL);
  `);
  return db;
}

const toItem = (r: any): Item => ({
  account: r.account,
  network: r.network,
  remoteId: r.remote_id,
  kind: r.kind,
  title: r.title,
  text: r.text,
  url: r.url,
  publishedAt: r.published_at,
  ...(r.duration ? { duration: r.duration } : {}),
  ...(r.thumb ? { thumb: true } : {}),
  ...(r.project_id ? { projectId: r.project_id } : {}),
  metrics: JSON.parse(r.metrics),
  readAt: r.read_at,
  ...(r.edit ? { edit: JSON.parse(r.edit) } : {}),
});
export function listItems(owner: string): Item[] {
  return open().prepare('SELECT * FROM items WHERE owner = ? ORDER BY published_at DESC').all(owner).map(toItem);
}
export function getItem(owner: string, account: string, remoteId: string): Item | null {
  const r = open().prepare('SELECT * FROM items WHERE owner = ? AND account = ? AND remote_id = ?').get(owner, account, remoteId);
  return r ? toItem(r) : null;
}
/** A video as the network has it now: its facts and numbers are replaced, what only the studio knows is kept. */
export function saveItem(owner: string, i: Item) {
  if (gone.has(i.account)) throw new Gone();
  const day = i.readAt.slice(0, 10);
  const d = open();
  d.prepare(
    `INSERT INTO items (owner, account, remote_id, network, kind, title, text, url, published_at, duration, thumb, project_id, metrics, read_at, edit) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(account, remote_id) DO UPDATE SET kind = excluded.kind, title = excluded.title, text = excluded.text, url = excluded.url, published_at = excluded.published_at, duration = COALESCE(excluded.duration, duration), thumb = MAX(thumb, excluded.thumb), project_id = COALESCE(project_id, excluded.project_id), metrics = excluded.metrics, read_at = excluded.read_at, edit = COALESCE(edit, excluded.edit)`,
  ).run(owner, i.account, i.remoteId, i.network, i.kind, i.title, i.text, i.url, i.publishedAt, i.duration ?? null, i.thumb ? 1 : 0, i.projectId ?? null, JSON.stringify(i.metrics), i.readAt, i.edit ? JSON.stringify(i.edit) : null);
  d.prepare('INSERT INTO snaps (account, remote_id, day, metrics) VALUES (?, ?, ?, ?) ON CONFLICT(account, remote_id, day) DO UPDATE SET metrics = excluded.metrics').run(i.account, i.remoteId, day, JSON.stringify(i.metrics));
}
export function linkItem(owner: string, account: string, remoteId: string, projectId: string | null, edit: EditFacts | null) {
  open()
    .prepare('UPDATE items SET project_id = ?, edit = ? WHERE owner = ? AND account = ? AND remote_id = ?')
    .run(projectId, edit ? JSON.stringify(edit) : null, owner, account, remoteId);
}
export function snapsOf(account: string, remoteId: string): { day: string; metrics: Metrics }[] {
  return (open().prepare('SELECT day, metrics FROM snaps WHERE account = ? AND remote_id = ? ORDER BY day').all(account, remoteId) as any[]).map((r) => ({ day: r.day, metrics: JSON.parse(r.metrics) }));
}

export function saveDaily(account: string, day: string, metric: string, value: number) {
  if (gone.has(account)) throw new Gone();
  open().prepare('INSERT INTO daily (account, day, metric, value) VALUES (?, ?, ?, ?) ON CONFLICT(account, day, metric) DO UPDATE SET value = excluded.value').run(account, day, metric, value);
}
export function dailyOf(account: string, from: string): { day: string; metric: string; value: number }[] {
  return open().prepare('SELECT day, metric, value FROM daily WHERE account = ? AND day >= ? ORDER BY day').all(account, from) as any[];
}

export function listSources(owner: string): SourceState[] {
  return (open().prepare('SELECT json FROM sources WHERE owner = ?').all(owner) as any[]).map((r) => JSON.parse(r.json));
}
export function saveSource(owner: string, s: SourceState) {
  if (gone.has(s.account)) throw new Gone();
  open().prepare('INSERT INTO sources (owner, account, json) VALUES (?, ?, ?) ON CONFLICT(account) DO UPDATE SET json = excluded.json').run(owner, s.account, JSON.stringify(s));
}
/**
 * Accounts whose numbers were deleted. A read takes minutes, so one can still be running when its account is
 * disconnected: every write checks here first, so nothing of the account comes back after it was deleted.
 */
const gone = new Set<string>();
export class Gone extends Error {
  constructor() {
    super('The account was disconnected');
  }
}
/** Grows each time an account is forgotten, so long work can tell that what it read is no longer allowed (also after a reconnect). */
let forgets = 0;
export const forgotten = () => forgets;
export const isGone = (account: string) => gone.has(account);
/** A new read of an account that is connected (again). */
export const welcome = (account: string) => void gone.delete(account);
/** Everything the studio kept about an account: when it is disconnected, its numbers go too. */
export function forgetAccount(account: string) {
  gone.add(account);
  forgets++;
  const d = open();
  for (const t of ['items', 'snaps', 'daily', 'sources', 'curves']) d.prepare(`DELETE FROM ${t} WHERE account = ?`).run(account);
  // Ideas and labels made from its posts go too (what the creator said about ideas is theirs, and stays).
  d.prepare("DELETE FROM docs WHERE name IN ('next-plan', 'next-labels') AND instr(json, ?) > 0").run(`"${account}:`);
  fs.rmSync(thumbDir(account), { recursive: true, force: true });
}

export function getCurve(account: string, remoteId: string): { readAt: string; points: [number, number][] } | null {
  const r = open().prepare('SELECT * FROM curves WHERE account = ? AND remote_id = ?').get(account, remoteId) as any;
  return r ? { readAt: r.read_at, points: JSON.parse(r.json) } : null;
}
export function saveCurve(account: string, remoteId: string, points: [number, number][]) {
  if (gone.has(account)) throw new Gone();
  open().prepare('INSERT INTO curves (account, remote_id, read_at, json) VALUES (?, ?, ?, ?) ON CONFLICT(account, remote_id) DO UPDATE SET read_at = excluded.read_at, json = excluded.json').run(account, remoteId, new Date().toISOString(), JSON.stringify(points));
}

/** What was worked out from the results and is kept (next.ts): labels, ideas, and what was said about them. */
export function readDoc(owner: string, name: string): any {
  const r = open().prepare('SELECT json FROM docs WHERE owner = ? AND name = ?').get(owner, name) as any;
  return r ? JSON.parse(r.json) : null;
}
export function writeDoc(owner: string, name: string, v: unknown) {
  open().prepare('INSERT INTO docs (owner, name, json) VALUES (?, ?, ?) ON CONFLICT(owner, name) DO UPDATE SET json = excluded.json').run(owner, name, JSON.stringify(v));
}

const DEFAULTS: Settings = { x: false, youtubeInsights: false, auto: true };
export function getSettings(owner: string): Settings {
  const r = open().prepare('SELECT json FROM settings WHERE owner = ?').get(owner) as any;
  return r ? { ...DEFAULTS, ...JSON.parse(r.json) } : { ...DEFAULTS };
}
export function saveSettings(owner: string, b: any): Settings {
  const cur = getSettings(owner);
  const next = { ...cur };
  for (const k of ['x', 'youtubeInsights', 'auto'] as const) if (typeof b?.[k] === 'boolean') next[k] = b[k];
  open().prepare('INSERT INTO settings (owner, json) VALUES (?, ?) ON CONFLICT(owner) DO UPDATE SET json = excluded.json').run(owner, JSON.stringify(next));
  return next;
}

const safe = (s: string) => s.replace(/[^\w-]/g, '_').slice(0, 80);
export const thumbDir = (account: string) => path.join(DATA, 'results', safe(account));
export const thumbFile = (account: string, remoteId: string) => path.join(thumbDir(account), `${safe(remoteId)}.jpg`);
