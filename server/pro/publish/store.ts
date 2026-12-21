// PRO publishing: the durable store. Everything a post goes through is a row, so nothing is lost when the server
// stops, and several workers (one process today, many later) can share the work safely: a worker CLAIMS a delivery
// with a lease, and a lease that runs out (the worker died) frees it again. SQLite today (node:sqlite, built in);
// the functions below are the whole interface, so a Postgres version is a drop-in replacement for scale.
//
// owner: every row belongs to a user. The local studio has one ("local"); the online studio will have many.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATA } from '../../store';

export type Network = 'youtube' | 'x' | 'instagram' | 'facebook' | 'tiktok' | 'linkedin' | 'test';
export type PostStatus = 'awaiting-approval' | 'needs-targets' | 'approved' | 'done' | 'partly' | 'failed' | 'cancelled';
export type DeliveryStatus = 'pending' | 'running' | 'scheduled' | 'done' | 'failed' | 'cancelled';

export interface Account {
  id: string;
  owner: string;
  network: Network;
  /** The channel / handle as the network shows it. */
  label: string;
  /** Network-specific, not secret (channel id, page id, user id). */
  meta: Record<string, any>;
  createdAt: string;
  /** The connection needs the user again (revoked or expired). */
  broken?: string;
}
export interface Post {
  id: string;
  owner: string;
  /** The clip project that is posted. */
  projectId: string;
  /** Where it came from (the long video), when known. */
  sourceId?: string;
  title: string;
  caption: string;
  hashtags: string[];
  cover?: string;
  status: PostStatus;
  approvedAt?: string;
  /** When it should go out (ISO). Empty = as soon as it is ready. */
  publishAt?: string;
  /** The rendered file, once exported. */
  file?: string;
  createdAt: string;
  updatedAt: string;
}
export interface Delivery {
  id: string;
  postId: string;
  accountId: string;
  network: Network;
  status: DeliveryStatus;
  attempts: number;
  /** Not before this time (ISO): the publish time, or the next retry. */
  dueAt: string;
  leaseUntil?: string;
  worker?: string;
  remoteId?: string;
  url?: string;
  error?: string;
  updatedAt: string;
}
/** Where and when a user's approved posts go by default. Approval itself is never skipped. */
export interface Rules {
  /** Accounts to post to after approval. Empty = ask each time. */
  accounts: string[];
  /** asap: as soon as approved and rendered. slots: the next free weekly slot. ask: ask each time. */
  timing: 'asap' | 'slots' | 'ask';
  /** Weekly slots in the user's time zone: day 0 = Sunday. */
  slots: { day: number; time: string }[];
  tz: string;
}

const now = () => new Date().toISOString();
export const newId = (p: string) => `${p}${crypto.randomBytes(8).toString('hex')}`;

let db: DatabaseSync | null = null;
function open() {
  if (db) return db;
  fs.mkdirSync(DATA, { recursive: true });
  db = new DatabaseSync(path.join(DATA, 'pro-publish.db'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, owner TEXT NOT NULL, network TEXT NOT NULL, label TEXT NOT NULL, meta TEXT NOT NULL, secret TEXT NOT NULL, broken TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS accounts_owner ON accounts(owner);
    CREATE TABLE IF NOT EXISTS rules (owner TEXT PRIMARY KEY, json TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS posts (id TEXT PRIMARY KEY, owner TEXT NOT NULL, project_id TEXT NOT NULL, source_id TEXT, title TEXT NOT NULL, caption TEXT NOT NULL, hashtags TEXT NOT NULL, cover TEXT, status TEXT NOT NULL, approved_at TEXT, publish_at TEXT, file TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS posts_owner ON posts(owner, created_at);
    CREATE INDEX IF NOT EXISTS posts_project ON posts(project_id);
    CREATE TABLE IF NOT EXISTS deliveries (id TEXT PRIMARY KEY, post_id TEXT NOT NULL, account_id TEXT NOT NULL, network TEXT NOT NULL, status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, due_at TEXT NOT NULL, lease_until TEXT, worker TEXT, remote_id TEXT, url TEXT, error TEXT, updated_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS deliveries_due ON deliveries(status, due_at);
    CREATE INDEX IF NOT EXISTS deliveries_post ON deliveries(post_id);
    CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);
  `);
  return db;
}

// ---------- secrets: account tokens, encrypted at rest (AES-256-GCM) ----------

/** The key: PUBLISH_KEY (base64, 32 bytes) in production; on a single computer a key file next to the data, owner-only. */
function key(): Buffer {
  const env = process.env.PUBLISH_KEY;
  if (env) {
    const k = Buffer.from(env, 'base64');
    if (k.length === 32) return k;
    throw new Error('PUBLISH_KEY must be 32 bytes, base64');
  }
  const file = path.join(DATA, 'publish.key');
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(32).toString('base64'), { mode: 0o600 });
  return Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'base64');
}
function seal(v: unknown): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const body = Buffer.concat([c.update(JSON.stringify(v), 'utf8'), c.final()]);
  return `v1.${iv.toString('base64')}.${c.getAuthTag().toString('base64')}.${body.toString('base64')}`;
}
function unseal<T>(s: string): T {
  const [v, iv, tag, body] = s.split('.');
  if (v !== 'v1') throw new Error('Unknown secret format');
  const d = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(body, 'base64')), d.final()]).toString('utf8'));
}

// ---------- accounts ----------

const toAccount = (r: any): Account => ({ id: r.id, owner: r.owner, network: r.network, label: r.label, meta: JSON.parse(r.meta), createdAt: r.created_at, ...(r.broken ? { broken: r.broken } : {}) });
export function listAccounts(owner: string): Account[] {
  return open().prepare('SELECT * FROM accounts WHERE owner = ? ORDER BY created_at').all(owner).map(toAccount);
}
export function getAccount(owner: string, id: string): Account | null {
  const r = open().prepare('SELECT * FROM accounts WHERE owner = ? AND id = ?').get(owner, id);
  return r ? toAccount(r) : null;
}
/** Add or refresh a connection: the same network account (meta.remoteId) connected again replaces its secret. */
export function saveAccount(owner: string, network: Network, label: string, meta: Record<string, any>, secret: unknown): Account {
  const d = open();
  const same = d.prepare("SELECT id FROM accounts WHERE owner = ? AND network = ? AND json_extract(meta, '$.remoteId') = ?").get(owner, network, String(meta.remoteId ?? '')) as any;
  const id = same?.id || newId('acc_');
  if (same) d.prepare('UPDATE accounts SET label = ?, meta = ?, secret = ?, broken = NULL, updated_at = ? WHERE id = ?').run(label, JSON.stringify(meta), seal(secret), now(), id);
  else d.prepare('INSERT INTO accounts (id, owner, network, label, meta, secret, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(id, owner, network, label, JSON.stringify(meta), seal(secret), now(), now());
  return getAccount(owner, id)!;
}
export function accountSecret<T>(id: string): T {
  const r = open().prepare('SELECT secret FROM accounts WHERE id = ?').get(id) as any;
  if (!r) throw new Error('Account not found');
  return unseal<T>(r.secret);
}
export function updateSecret(id: string, secret: unknown) {
  open().prepare('UPDATE accounts SET secret = ?, updated_at = ? WHERE id = ?').run(seal(secret), now(), id);
}
export function markBroken(id: string, why: string) {
  open().prepare('UPDATE accounts SET broken = ?, updated_at = ? WHERE id = ?').run(why.slice(0, 300), now(), id);
}
export function removeAccount(owner: string, id: string) {
  open().prepare('DELETE FROM accounts WHERE owner = ? AND id = ?').run(owner, id);
}

// ---------- rules ----------

export const DEFAULT_RULES: Rules = { accounts: [], timing: 'ask', slots: [], tz: 'Asia/Jerusalem' };
export function getRules(owner: string): Rules {
  const r = open().prepare('SELECT json FROM rules WHERE owner = ?').get(owner) as any;
  return r ? { ...DEFAULT_RULES, ...JSON.parse(r.json) } : { ...DEFAULT_RULES };
}
export function setRules(owner: string, rules: Rules) {
  open().prepare('INSERT INTO rules (owner, json) VALUES (?, ?) ON CONFLICT(owner) DO UPDATE SET json = excluded.json').run(owner, JSON.stringify(rules));
}

// ---------- posts and deliveries ----------

const toPost = (r: any): Post => ({
  id: r.id,
  owner: r.owner,
  projectId: r.project_id,
  ...(r.source_id ? { sourceId: r.source_id } : {}),
  title: r.title,
  caption: r.caption,
  hashtags: JSON.parse(r.hashtags),
  ...(r.cover ? { cover: r.cover } : {}),
  status: r.status,
  ...(r.approved_at ? { approvedAt: r.approved_at } : {}),
  ...(r.publish_at ? { publishAt: r.publish_at } : {}),
  ...(r.file ? { file: r.file } : {}),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});
const toDelivery = (r: any): Delivery => ({
  id: r.id,
  postId: r.post_id,
  accountId: r.account_id,
  network: r.network,
  status: r.status,
  attempts: r.attempts,
  dueAt: r.due_at,
  ...(r.lease_until ? { leaseUntil: r.lease_until } : {}),
  ...(r.worker ? { worker: r.worker } : {}),
  ...(r.remote_id ? { remoteId: r.remote_id } : {}),
  ...(r.url ? { url: r.url } : {}),
  ...(r.error ? { error: r.error } : {}),
  updatedAt: r.updated_at,
});

/** A post for a clip, waiting for the user's approval. One post per clip project: asking again returns it. */
export function upsertPost(owner: string, o: { projectId: string; sourceId?: string; title: string; caption: string; hashtags: string[]; cover?: string }): Post {
  const d = open();
  const hit = d.prepare("SELECT * FROM posts WHERE owner = ? AND project_id = ? AND status IN ('awaiting-approval', 'needs-targets')").get(owner, o.projectId) as any;
  if (hit) {
    d.prepare('UPDATE posts SET title = ?, caption = ?, hashtags = ?, cover = ?, updated_at = ? WHERE id = ?').run(o.title, o.caption, JSON.stringify(o.hashtags), o.cover ?? null, now(), hit.id);
    return getPost(owner, hit.id)!;
  }
  const id = newId('post_');
  d.prepare('INSERT INTO posts (id, owner, project_id, source_id, title, caption, hashtags, cover, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, owner, o.projectId, o.sourceId ?? null, o.title, o.caption, JSON.stringify(o.hashtags), o.cover ?? null, 'awaiting-approval', now(), now());
  return getPost(owner, id)!;
}
export function getPost(owner: string, id: string): Post | null {
  const r = open().prepare('SELECT * FROM posts WHERE owner = ? AND id = ?').get(owner, id);
  return r ? toPost(r) : null;
}
export function postById(id: string): Post | null {
  const r = open().prepare('SELECT * FROM posts WHERE id = ?').get(id);
  return r ? toPost(r) : null;
}
export function listPosts(owner: string, limit = 100): (Post & { deliveries: Delivery[] })[] {
  const d = open();
  const posts = d.prepare('SELECT * FROM posts WHERE owner = ? ORDER BY created_at DESC LIMIT ?').all(owner, limit).map(toPost);
  const del = d.prepare('SELECT * FROM deliveries WHERE post_id = ? ORDER BY due_at');
  return posts.map((p) => ({ ...p, deliveries: del.all(p.id).map(toDelivery) }));
}
export function postsForProjects(owner: string, ids: string[]) {
  if (!ids.length) return [];
  return listPosts(owner, 500).filter((p) => ids.includes(p.projectId));
}
export function updatePost(id: string, patch: Partial<Pick<Post, 'status' | 'approvedAt' | 'publishAt' | 'file' | 'title' | 'caption' | 'hashtags'>>) {
  const p = postById(id);
  if (!p) return;
  const n = { ...p, ...patch };
  open()
    .prepare('UPDATE posts SET status = ?, approved_at = ?, publish_at = ?, file = ?, title = ?, caption = ?, hashtags = ?, updated_at = ? WHERE id = ?')
    .run(n.status, n.approvedAt ?? null, n.publishAt ?? null, n.file ?? null, n.title, n.caption, JSON.stringify(n.hashtags), now(), id);
}
/** Approve a post to these accounts at this time: one delivery per account, all in one transaction. */
export function approvePost(owner: string, postId: string, accounts: Account[], publishAt: string) {
  const d = open();
  d.exec('BEGIN IMMEDIATE');
  try {
    d.prepare("UPDATE posts SET status = 'approved', approved_at = ?, publish_at = ?, updated_at = ? WHERE id = ? AND owner = ?").run(now(), publishAt, now(), postId, owner);
    const ins = d.prepare('INSERT INTO deliveries (id, post_id, account_id, network, status, due_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
    for (const a of accounts) ins.run(newId('dlv_'), postId, a.id, a.network, 'pending', publishAt, now());
    d.exec('COMMIT');
  } catch (e) {
    d.exec('ROLLBACK');
    throw e;
  }
}
/** The newest post of a clip project, whatever its status. */
export function latestPostForProject(owner: string, projectId: string): (Post & { deliveries: Delivery[] }) | null {
  const r = open().prepare('SELECT * FROM posts WHERE owner = ? AND project_id = ? ORDER BY created_at DESC LIMIT 1').get(owner, projectId);
  if (!r) return null;
  const p = toPost(r);
  return { ...p, deliveries: open().prepare('SELECT * FROM deliveries WHERE post_id = ?').all(p.id).map(toDelivery) };
}
/** Accounts a clip project is already published to, or queued for (any of its posts): never post it twice there. */
export function accountsTakenForProject(projectId: string): Set<string> {
  const rows = open()
    .prepare("SELECT d.account_id FROM deliveries d JOIN posts p ON p.id = d.post_id WHERE p.project_id = ? AND d.status IN ('pending', 'running', 'scheduled', 'done')")
    .all(projectId) as any[];
  return new Set(rows.map((r) => r.account_id));
}
export function cancelPost(owner: string, postId: string) {
  const d = open();
  d.prepare("UPDATE deliveries SET status = 'cancelled', updated_at = ? WHERE post_id = ? AND status IN ('pending')").run(now(), postId);
  d.prepare("UPDATE posts SET status = 'cancelled', updated_at = ? WHERE id = ? AND owner = ?").run(now(), postId, owner);
}

/**
 * Claim up to `n` deliveries that are due, for `lease` ms. Safe with many workers: the claim is one UPDATE with a
 * lease, and a delivery whose worker died is claimable again when its lease runs out.
 */
export function claimDue(worker: string, n = 2, lease = 15 * 60_000): Delivery[] {
  const t = now();
  return open()
    .prepare(
      `UPDATE deliveries SET status = 'running', worker = ?, lease_until = ?, attempts = attempts + 1, updated_at = ?
       WHERE id IN (SELECT id FROM deliveries WHERE ((status = 'pending' AND due_at <= ?) OR (status = 'running' AND lease_until < ?)) ORDER BY due_at LIMIT ?)
       RETURNING *`,
    )
    .all(worker, new Date(Date.now() + lease).toISOString(), t, t, t, n)
    .map(toDelivery);
}
export function finishDelivery(id: string, r: { status: DeliveryStatus; remoteId?: string; url?: string; error?: string; retryAt?: string }) {
  open()
    .prepare('UPDATE deliveries SET status = ?, remote_id = COALESCE(?, remote_id), url = COALESCE(?, url), error = ?, due_at = COALESCE(?, due_at), lease_until = NULL, worker = NULL, updated_at = ? WHERE id = ?')
    .run(r.status, r.remoteId ?? null, r.url ?? null, r.error ?? null, r.retryAt ?? null, now(), id);
}
/** A post is done when all its deliveries are; partly when some failed. */
export function settlePost(postId: string) {
  const ds = open().prepare('SELECT status FROM deliveries WHERE post_id = ?').all(postId) as any[];
  if (!ds.length || ds.some((x) => x.status === 'pending' || x.status === 'running')) return;
  const ok = ds.filter((x) => x.status === 'done' || x.status === 'scheduled').length;
  updatePost(postId, { status: ok === ds.length ? 'done' : ok ? 'partly' : 'failed' });
}
/** Deliveries already booked for an account around a time (to keep slots one post each). */
export function bookedAround(accountId: string, at: string, windowMs = 30 * 60_000) {
  const t = Date.parse(at);
  return (open().prepare("SELECT due_at FROM deliveries WHERE account_id = ? AND status IN ('pending', 'running', 'scheduled', 'done')").all(accountId) as any[]).some((r) => Math.abs(Date.parse(r.due_at) - t) < windowMs);
}
export function retryDelivery(owner: string, id: string) {
  const r = open().prepare('SELECT d.id FROM deliveries d JOIN posts p ON p.id = d.post_id WHERE d.id = ? AND p.owner = ?').get(id, owner);
  if (!r) throw Object.assign(new Error('Not found'), { status: 404 });
  open().prepare("UPDATE deliveries SET status = 'pending', due_at = ?, error = NULL, updated_at = ? WHERE id = ?").run(now(), now(), id);
}

// ---------- small key-value (bot offsets, pairing) ----------

export function kvGet<T>(k: string): T | null {
  const r = open().prepare('SELECT v FROM kv WHERE k = ?').get(k) as any;
  return r ? JSON.parse(r.v) : null;
}
export function kvSet(k: string, v: unknown) {
  open().prepare('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').run(k, JSON.stringify(v));
}
export function kvSecretGet<T>(k: string): T | null {
  const v = kvGet<string>(k);
  return v ? unseal<T>(v) : null;
}
export function kvSecretSet(k: string, v: unknown) {
  kvSet(k, seal(v));
}
