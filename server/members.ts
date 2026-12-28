// Customers with their own login. The owner makes one per customer: a personal link with a code, or an email that
// Cloudflare Access already signs in. Only a hash of the code is kept, so it is shown once.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { uid } from '../shared/types';
import { assignProject, DATA, listProjects } from './store';
import type { Member } from './who';

interface Stored extends Member {
  email?: string;
  codeHash: string;
  createdAt: string;
  lastSeen?: string;
}
const FILE = path.join(DATA, 'members.json');
const hash = (v: string) => crypto.createHash('sha256').update(`yuv-member:${v}`).digest('hex');
let list: Stored[] = [];
if (fs.existsSync(FILE)) {
  // A file that cannot be read must stop the studio, not turn every customer into the owner.
  list = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  if (!Array.isArray(list)) throw new Error(`${FILE} is damaged`);
}
const write = () => {
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(list, null, 1), { mode: 0o600 });
  fs.renameSync(tmp, FILE);
};
const slim = (m: Stored): Member => ({ id: m.id, name: m.name, ...(m.brandId ? { brandId: m.brandId } : {}) });

export const memberById = (id: string): Member | null => {
  const m = list.find((x) => x.id === id);
  return m ? slim(m) : null;
};
export const memberByEmail = (email: string): Member | null => {
  const m = email && list.find((x) => x.email === email.toLowerCase());
  return m ? slim(m) : null;
};
export function memberByCode(code: string): Member | null {
  if (!/^[\w-]{24,64}$/.test(code)) return null;
  const h = Buffer.from(hash(code));
  let hit: Stored | undefined;
  for (const m of list) if (crypto.timingSafeEqual(Buffer.from(m.codeHash), h)) hit = m;
  return hit ? slim(hit) : null;
}
export function seen(id: string) {
  const m = list.find((x) => x.id === id);
  if (!m || (m.lastSeen && Date.now() - Date.parse(m.lastSeen) < 3600_000)) return;
  m.lastSeen = new Date().toISOString();
  write();
}

export function listMembers() {
  const projects = listProjects() as any[];
  return list.map((m) => ({ ...slim(m), email: m.email || '', createdAt: m.createdAt, lastSeen: m.lastSeen || null, projects: projects.filter((p) => p.owner === m.id).length }));
}
const cleanEmail = (v: unknown) => {
  const e = String(v ?? '').trim().toLowerCase().slice(0, 200);
  if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw Object.assign(new Error('That is not an email address'), { status: 400 });
  return e;
};
export function createMember(b: any) {
  const name = String(b?.name || '').trim().slice(0, 60);
  if (!name) throw Object.assign(new Error('The customer needs a name'), { status: 400 });
  const email = cleanEmail(b?.email);
  if (email && list.some((x) => x.email === email)) throw Object.assign(new Error('Another customer already signs in with this email'), { status: 409 });
  const code = crypto.randomBytes(24).toString('base64url');
  const m: Stored = { id: uid('mb_'), name, ...(email ? { email } : {}), ...(/^br_[a-z0-9]+$/.test(String(b?.brandId || '')) ? { brandId: b.brandId } : {}), codeHash: hash(code), createdAt: new Date().toISOString() };
  list.push(m);
  write();
  return { ...slim(m), email, code };
}
/** A new code; the old link stops working. */
export function renewMember(id: string) {
  const m = list.find((x) => x.id === id) || missing();
  const code = crypto.randomBytes(24).toString('base64url');
  m.codeHash = hash(code);
  write();
  return { ...slim(m), code };
}
/** The login goes away; the projects stay, and come back to the owner alone. */
export function removeMember(id: string) {
  if (!list.some((x) => x.id === id)) missing();
  for (const p of listProjects() as any[]) if (p.owner === id) assignProject(p.id, null);
  list = list.filter((x) => x.id !== id);
  write();
  return { ok: true };
}
const missing = (): never => {
  throw Object.assign(new Error('Unknown client'), { status: 404 });
};
