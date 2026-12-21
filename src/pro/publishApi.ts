// PRO publishing: the calls the app makes (server/pro/publish/routes.ts).
import { track } from '../analytics';
import { clientId } from '../api';

export interface Account {
  id: string;
  network: string;
  label: string;
  broken?: string;
}
export interface Delivery {
  id: string;
  network: string;
  accountId: string;
  status: 'pending' | 'running' | 'scheduled' | 'done' | 'failed' | 'cancelled';
  dueAt: string;
  url?: string;
  error?: string;
  attempts: number;
}
export interface Post {
  id: string;
  projectId: string;
  title: string;
  caption: string;
  hashtags: string[];
  cover?: string;
  status: 'awaiting-approval' | 'needs-targets' | 'approved' | 'done' | 'partly' | 'failed' | 'cancelled';
  publishAt?: string;
  deliveries: Delivery[];
}
export interface Rules {
  accounts: string[];
  timing: 'asap' | 'slots' | 'ask';
  slots: { day: number; time: string }[];
  tz: string;
}
export interface PublishState {
  networks: { network: string; label: { he: string; en: string }; ok: boolean; why?: { he: string; en: string } }[];
  coming: { network: string; he: string; en: string; gate: { he: string; en: string } }[];
  accounts: Account[];
  rules: Rules;
  nextSlot: string | null;
  posts: Post[];
}
export interface BotState {
  configured: boolean;
  running: boolean;
  username: string;
  error: string;
  local: boolean;
  chats: { chatId: number; name: string; at: string }[];
  defaults: { count: number; maxSec: number; aspect: string; style: string };
}
export type ApproveResult = { ok: true; publishAt: string; accounts: { label: string }[]; by: string } | { ok: false; needs: 'accounts' | 'time'; why: string };

export async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, { method, headers: { 'x-client-id': clientId, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `${res.status}`);
  return data as T;
}
export const publishState = () => call<PublishState>('GET', '/api/pro/publish/state');
export const botState = () => call<BotState>('GET', '/api/pro/telegram/state');
/** A clip waiting for approval (created or refreshed), then approved: by choice, or by the saved rules. */
export async function approveClip(o: { projectId: string; sourceId?: string; title: string; caption: string; hashtags: string[]; cover?: string }, choice?: { accounts?: string[]; at?: string }) {
  const post = await call<Post>('POST', '/api/pro/publish/posts', o);
  const result = await call<ApproveResult>('POST', `/api/pro/publish/posts/${post.id}/approve`, choice || {});
  track('publish_done', { accounts: choice?.accounts?.length || 0, scheduled: !!choice?.at });
  return { post, result };
}
export const DAYS_HE = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
export const DAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const when = (iso: string, he: boolean, tz = 'Asia/Jerusalem') => new Date(iso).toLocaleString(he ? 'he-IL' : 'en-GB', { timeZone: tz, weekday: 'long', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
