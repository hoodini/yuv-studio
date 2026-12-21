// PRO publishing: approval, rules and the worker.
//
// The one hard rule: NOTHING is published without the user's approval. On approval:
//   - the user's choice for this post (accounts, time), if given, wins;
//   - otherwise the saved rules decide (which accounts; asap / the next free weekly slot);
//   - otherwise (no accounts in the rules, or timing "ask") the post waits for the user to choose.
// Then one delivery per account goes into the queue. Workers claim due deliveries with a lease, render the clip
// once per post, hand it to the network's connector, and retry with backoff when the network fails.
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { EXPORT_PRESETS } from '../../../shared/presets';
import { exportProject } from '../../export';
import { loadProject } from '../../store';
import { PublishError } from './provider';
import { PROVIDERS } from './providers';
import { type Account, accountsTakenForProject, approvePost, bookedAround, claimDue, type Delivery, finishDelivery, getAccount, getRules, listAccounts, markBroken, postById, type Rules, settlePost, updatePost, updateSecret, accountSecret, getPost } from './store';

const fail = (m: string, status = 400) => Object.assign(new Error(m), { status });
/** 'delivered' {post, account, ok, url?, note?, error?}: a delivery finished for good (the bot tells the user). */
export const publishEvents = new EventEmitter();

// ---------- time: the next free weekly slot in the user's time zone ----------

/** The UTC time of a wall-clock time (y-m-d h:m) in a time zone. */
function zoned(y: number, m: number, d: number, hh: number, mm: number, tz: string): Date {
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(guess)).map((p) => [p.type, p.value]));
  const asIf = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute));
  return new Date(guess - (asIf - guess));
}
/** Weekday and date of a moment in a time zone. */
function local(t: Date, tz: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(t).map((x) => [x.type, x.value]));
  return { y: Number(p.year), m: Number(p.month), d: Number(p.day), wd: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday) };
}
/** The next slot after `from` that none of the accounts already uses (within half an hour), up to 8 weeks out. */
export function nextSlot(rules: Rules, accounts: Account[], from = new Date()): Date | null {
  if (!rules.slots.length) return null;
  const start = from.getTime() + 5 * 60_000;
  for (let day = 0; day < 56; day++) {
    const base = new Date(start + day * 86_400_000);
    const l = local(base, rules.tz);
    const today = rules.slots.filter((s) => s.day === l.wd).sort((a, b) => a.time.localeCompare(b.time));
    for (const s of today) {
      const [hh, mm] = s.time.split(':').map(Number);
      const at = zoned(l.y, l.m, l.d, hh, mm, rules.tz);
      if (at.getTime() < start) continue;
      if (accounts.some((a) => bookedAround(a.id, at.toISOString()))) continue;
      return at;
    }
  }
  return null;
}

// ---------- approval ----------

export interface Choice {
  accounts?: string[];
  /** ISO time, or 'now'. */
  at?: string;
}
export type ApproveResult = { ok: true; publishAt: string; accounts: { id: string; network: string; label: string }[]; by: 'choice' | 'rules' } | { ok: false; needs: 'accounts' | 'time'; why: string };

/** Approve a post. With no choice, the saved rules are the anchor; without usable rules it asks (ok: false). */
export function approve(owner: string, postId: string, choice: Choice = {}): ApproveResult {
  const post = getPost(owner, postId);
  if (!post) throw fail('Post not found', 404);
  if (post.status !== 'awaiting-approval' && post.status !== 'needs-targets') throw fail('This post was already approved or cancelled', 409);
  const rules = getRules(owner);
  const byChoice = !!choice.accounts?.length;
  const ids = byChoice ? choice.accounts! : rules.accounts;
  // A clip is never posted twice to the same account (also across re-approvals and repeated runs).
  const taken = accountsTakenForProject(post.projectId);
  const all = ids.map((id) => getAccount(owner, id)).filter((a): a is Account => !!a && !a.broken);
  const accounts = all.filter((a) => !taken.has(a.id));
  if (all.length && !accounts.length) throw fail('כבר פורסם (או ממתין בתור) בחשבונות האלה. / Already published or queued to these accounts.', 409);
  if (!accounts.length) {
    updatePost(postId, { status: 'needs-targets' });
    return { ok: false, needs: 'accounts', why: ids.length ? 'The chosen accounts need to be connected again.' : 'No default accounts: choose where to post.' };
  }
  let at: Date | null = null;
  if (choice.at) at = choice.at === 'now' ? new Date() : new Date(choice.at);
  else if (!byChoice || rules.timing !== 'ask') at = rules.timing === 'asap' ? new Date() : rules.timing === 'slots' ? nextSlot(rules, accounts) : null;
  if (!at || isNaN(at.getTime())) {
    updatePost(postId, { status: 'needs-targets' });
    return { ok: false, needs: 'time', why: rules.timing === 'slots' ? 'No weekly slots are set.' : 'Choose when to post.' };
  }
  approvePost(owner, postId, accounts, at.toISOString());
  kick();
  return { ok: true, publishAt: at.toISOString(), accounts: accounts.map((a) => ({ id: a.id, network: a.network, label: a.label })), by: byChoice || choice.at ? 'choice' : 'rules' };
}

// ---------- the worker ----------

const WORKER = `w_${process.pid}_${crypto.randomBytes(3).toString('hex')}`;
const BACKOFF_MIN = [1, 5, 30, 120];
const MAX_ATTEMPTS = 5;
let base = '';
let timer: NodeJS.Timeout | null = null;
let busy = false;
/** Renders go one at a time (they are heavy); publishes to different networks may overlap. */
let renderLock: Promise<unknown> = Promise.resolve();

/** The clip rendered once for all its networks: 9:16 as Shorts/Reels quality, 16:9 and 1:1 as their presets. */
export async function rendered(postId: string): Promise<string> {
  const post = postById(postId)!;
  if (post.file && fs.existsSync(post.file)) return post.file;
  const job = renderLock.then(async () => {
    const fresh = postById(postId)!;
    if (fresh.file && fs.existsSync(fresh.file)) return fresh.file;
    const p = loadProject(post.projectId);
    const preset = p.height > p.width ? 'shorts' : Math.abs(p.width - p.height) < 4 ? 'square' : 'youtube';
    if (!EXPORT_PRESETS.some((x) => x.id === preset)) throw new Error(`Unknown preset ${preset}`);
    const r = await exportProject(p, { preset, quality: 'high', filename: `post-${post.id}` }, base, () => {});
    updatePost(postId, { file: r.file });
    return r.file as string;
  });
  renderLock = job.catch(() => {});
  return job;
}

async function deliver(d: Delivery) {
  const post = postById(d.postId);
  const account = post ? getAccount(post.owner, d.accountId) : null;
  const provider = PROVIDERS[d.network];
  try {
    if (!post || post.status === 'cancelled') return finishDelivery(d.id, { status: 'cancelled' });
    if (!account) throw new PublishError('The account was removed.', false);
    if (account.broken) throw new PublishError(`The ${account.label} connection needs you again: ${account.broken}`, false, true);
    if (!provider) throw new PublishError(`No connector for ${d.network}.`, false);
    const file = await rendered(post.id);
    const size = fs.statSync(file).size;
    if (size > provider.limits.maxBytes) throw new PublishError(`The video is ${Math.round(size / 1e6)} MB; ${provider.label.en} takes up to ${Math.round(provider.limits.maxBytes / 1e6)} MB.`, false);
    const r = await provider.publish({ account, secret: accountSecret(account.id), saveSecret: (s) => updateSecret(account.id, s), post, file, publishAt: new Date(d.dueAt) });
    finishDelivery(d.id, { status: r.scheduled ? 'scheduled' : 'done', remoteId: r.remoteId, url: r.url, error: r.note });
    publishEvents.emit('delivered', { post, account, ok: true, url: r.url, note: r.note });
  } catch (e: any) {
    const pe = e instanceof PublishError ? e : new PublishError(String(e?.message || e), true);
    if (pe.broken && account) markBroken(account.id, pe.message);
    const again = pe.retry && d.attempts < MAX_ATTEMPTS;
    finishDelivery(d.id, again ? { status: 'pending', error: pe.message, retryAt: new Date(Date.now() + BACKOFF_MIN[Math.min(d.attempts - 1, BACKOFF_MIN.length - 1)] * 60_000).toISOString() } : { status: 'failed', error: pe.message });
    if (!again && post) publishEvents.emit('delivered', { post, account, ok: false, error: pe.message });
  } finally {
    if (post) settlePost(post.id);
  }
}

async function tick() {
  if (busy) return;
  busy = true;
  try {
    for (;;) {
      const due = claimDue(WORKER, 2);
      if (!due.length) break;
      await Promise.all(due.map(deliver));
    }
  } catch (e) {
    console.error('[publish]', e);
  } finally {
    busy = false;
  }
}
/** Look at the queue now (after an approval), not at the next tick. */
export function kick() {
  setTimeout(() => void tick(), 50);
}
export function startWorker(serverBase: string) {
  base = serverBase;
  if (timer) return;
  timer = setInterval(() => void tick(), 15_000);
  kick();
}
export { listAccounts };
