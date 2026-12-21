// Shared pieces of the connectors: the app credentials of each network (env first, then what the user saved in the
// publishing center, encrypted), and a fetch that turns network errors into retry / reconnect decisions.
import { PublishError } from '../provider';
import { kvSecretGet, kvSecretSet, type Network } from '../store';
import fs from 'node:fs';
import path from 'node:path';
import { DATA } from '../../../store';

export interface AppCreds {
  clientId: string;
  clientSecret: string;
}
const ENV: Partial<Record<Network, [string, string][]>> = {
  youtube: [
    ['YOUTUBE_CLIENT_ID', 'YOUTUBE_CLIENT_SECRET'],
    ['GOOGLE_PHOTOS_CLIENT_ID', 'GOOGLE_PHOTOS_CLIENT_SECRET'],
    ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
  ],
  x: [['X_CLIENT_ID', 'X_CLIENT_SECRET']],
  instagram: [['INSTAGRAM_APP_ID', 'INSTAGRAM_APP_SECRET']],
};
/** The app's own credentials for a network: environment variables (Infisical), else saved in the center. */
export function appCreds(network: Network): AppCreds | null {
  for (const [a, b] of ENV[network] || []) if (process.env[a] && process.env[b]) return { clientId: process.env[a]!, clientSecret: process.env[b]! };
  const saved = kvSecretGet<AppCreds>(`app:${network}`);
  if (saved?.clientId && saved.clientSecret) return saved;
  // YouTube can reuse the Google OAuth client saved for Google Photos.
  if (network === 'youtube') {
    try {
      const g = JSON.parse(fs.readFileSync(path.join(DATA, 'pro-gphotos.json'), 'utf8'));
      if (g.clientId && g.clientSecret) return { clientId: g.clientId, clientSecret: g.clientSecret };
    } catch {}
  }
  return null;
}
export function saveAppCreds(network: Network, c: AppCreds) {
  kvSecretSet(`app:${network}`, c);
}

/** fetch with the network's answer read, and its failures sorted: 401/403 reconnect, 429/5xx retry, 4xx stop. */
export async function call(url: string, init: RequestInit & { what: string }): Promise<{ res: Response; json: any; text: string }> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (e: any) {
    throw new PublishError(`${init.what}: could not reach the network (${e?.cause?.code || e?.message || e})`, true);
  }
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {}
  if (!res.ok && res.status !== 308) {
    const detail = String(json?.error?.message || json?.error_description || json?.detail || json?.title || json?.errors?.[0]?.message || json?.error || text).replace(/\s+/g, ' ').slice(0, 300);
    if (res.status === 401) throw new PublishError(`${init.what}: the connection is no longer valid (${detail})`, false, true);
    if (res.status === 429 || res.status >= 500) throw new PublishError(`${init.what}: ${res.status} ${detail}`, true);
    throw new PublishError(`${init.what}: ${res.status} ${detail}`, res.status === 408 || res.status === 409);
  }
  return { res, json, text };
}

/** The text of a post: the caption, then the hashtags, cut to the network's limit without breaking a word. */
export function postText(caption: string, hashtags: string[], max: number, extra: string[] = []) {
  const tags = [...hashtags, ...extra].filter((t, i, a) => a.indexOf(t) === i).join(' ');
  let body = caption.trim();
  const room = max - (tags ? tags.length + 2 : 0);
  if (body.length > room) body = `${body.slice(0, Math.max(0, room - 1)).replace(/\s+\S*$/, '')}…`;
  return tags ? `${body}\n\n${tags}`.trim() : body;
}
