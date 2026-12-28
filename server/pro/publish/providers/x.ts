// X (API v2), direct. Verified against the official docs on 2026-12-17:
// - OAuth 2.0 with PKCE: authorize at x.com/i/oauth2/authorize, token at api.x.com/2/oauth2/token (the code lives
//   30 seconds; access tokens 2 hours; offline.access gives a refresh token). Scopes: tweet.read tweet.write
//   users.read media offline.access.
// - Video: POST /2/media/upload/initialize {media_type, total_bytes, media_category: tweet_video}, then
//   /2/media/upload/{id}/append (multipart segment_index + media, up to 8 MB each), /finalize, and poll
//   GET /2/media/upload?command=STATUS&media_id= until succeeded. Then POST /2/tweets {text, media: {media_ids}}.
// - 512 MB / 20 minutes; text 280 characters. No scheduling in the API: our queue does it. Pay per use credits.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { type Provider, PublishError } from '../provider';
import { appCreds, call, postText } from './common';

const API = 'https://api.x.com';
const SCOPES = 'tweet.read tweet.write users.read media offline.access';
const CHUNK = 4 * 1024 * 1024;
interface Secret {
  refreshToken: string;
  accessToken?: string;
  expiresAt?: number;
}

/** PKCE verifiers waiting for their callback, by OAuth state (10 minutes). */
const verifiers = new Map<string, { v: string; at: number }>();
const basic = () => {
  const c = appCreds('x')!;
  return `Basic ${Buffer.from(`${encodeURIComponent(c.clientId)}:${encodeURIComponent(c.clientSecret)}`).toString('base64')}`;
};

export async function xToken(secret: Secret, save: (s: Secret) => void): Promise<string> {
  if (secret.accessToken && (secret.expiresAt || 0) > Date.now() + 60_000) return secret.accessToken;
  const { json } = await call(`${API}/2/oauth2/token`, { method: 'POST', what: 'X sign-in', headers: { authorization: basic(), 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: secret.refreshToken }) }).catch((e) => {
    throw new PublishError(String(e.message), false, true);
  });
  // X rotates the refresh token: keep the new one.
  const next = { refreshToken: json.refresh_token || secret.refreshToken, accessToken: json.access_token, expiresAt: Date.now() + json.expires_in * 1000 };
  save(next);
  return next.accessToken;
}

export const xProvider: Provider = {
  network: 'x',
  label: { he: 'X (טוויטר)', en: 'X (Twitter)' },
  limits: { maxBytes: 512 * 1024 ** 2, maxSec: 20 * 60 },
  ready: () => (appCreds('x') ? { ok: true } : { ok: false, why: { he: 'צריך אפליקציה ב-X Developer Console (OAuth 2.0), את ה-Client ID וה-Secret שלה, וקרדיטים ל-API (תשלום לפי שימוש, בערך 1.5 סנט לפוסט).', en: 'Add the X app Client ID and Secret (OAuth 2.0, confidential client) from the X Developer Console, and buy API credits (pay per use, about .015 a post).' } }),
  connect(redirectUri, state) {
    for (const [k, x] of verifiers) if (Date.now() - x.at > 600_000) verifiers.delete(k);
    const v = crypto.randomBytes(48).toString('base64url');
    verifiers.set(state, { v, at: Date.now() });
    const challenge = crypto.createHash('sha256').update(v).digest('base64url');
    const q = new URLSearchParams({ response_type: 'code', client_id: appCreds('x')!.clientId, redirect_uri: redirectUri, scope: SCOPES, state, code_challenge: challenge, code_challenge_method: 'S256' });
    return { url: `https://x.com/i/oauth2/authorize?${q}` };
  },
  async finish(code, redirectUri, extra) {
    const pv = verifiers.get(extra.state || '');
    verifiers.delete(extra.state || '');
    if (!pv) throw new Error('The X sign-in expired. Try again.');
    const { json: t } = await call(`${API}/2/oauth2/token`, { method: 'POST', what: 'X sign-in', headers: { authorization: basic(), 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: pv.v }) });
    if (!t.refresh_token) throw new Error('X sent no refresh token (offline.access).');
    const { json: me } = await call(`${API}/2/users/me`, { what: 'X account', headers: { authorization: `Bearer ${t.access_token}` } });
    return { label: `@${me?.data?.username || 'x'}`, meta: { remoteId: me?.data?.id }, secret: { refreshToken: t.refresh_token, accessToken: t.access_token, expiresAt: Date.now() + t.expires_in * 1000 } as Secret };
  },
  async publish({ secret, saveSecret, post, file }) {
    const access = await xToken(secret, saveSecret);
    const auth = { authorization: `Bearer ${access}` };
    const size = fs.statSync(file).size;
    const { json: init } = await call(`${API}/2/media/upload/initialize`, { method: 'POST', what: 'X upload', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ media_type: 'video/mp4', total_bytes: size, media_category: 'tweet_video' }) });
    const id = init?.data?.id;
    if (!id) throw new PublishError('X gave no media id.', true);
    const fd = fs.openSync(file, 'r');
    try {
      for (let i = 0, off = 0; off < size; i++, off += CHUNK) {
        const buf = Buffer.alloc(Math.min(CHUNK, size - off));
        fs.readSync(fd, buf, 0, buf.length, off);
        const form = new FormData();
        form.append('segment_index', String(i));
        form.append('media', new Blob([buf], { type: 'application/octet-stream' }), 'chunk');
        await call(`${API}/2/media/upload/${id}/append`, { method: 'POST', what: 'X upload', headers: auth, body: form });
      }
    } finally {
      fs.closeSync(fd);
    }
    const { json: fin } = await call(`${API}/2/media/upload/${id}/finalize`, { method: 'POST', what: 'X upload', headers: auth });
    let info = fin?.data?.processing_info;
    for (let n = 0; info && info.state !== 'succeeded' && n < 60; n++) {
      if (info.state === 'failed') throw new PublishError(`X could not process the video: ${info.error?.message || 'failed'}`, false);
      await new Promise((r) => setTimeout(r, Math.max(1, Number(info.check_after_secs) || 3) * 1000));
      const { json: st } = await call(`${API}/2/media/upload?command=STATUS&media_id=${encodeURIComponent(id)}`, { what: 'X upload', headers: auth });
      info = st?.data?.processing_info;
    }
    const text = postText(post.caption || post.title, post.hashtags, 280);
    const { json: tw } = await call(`${API}/2/tweets`, { method: 'POST', what: 'X post', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ text, media: { media_ids: [id] } }) });
    const tid = tw?.data?.id;
    if (!tid) throw new PublishError('X did not confirm the post.', true);
    return { remoteId: tid, url: `https://x.com/i/web/status/${tid}` };
  },
};
