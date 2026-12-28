// YouTube (Data API v3), direct. Verified against the official docs on 2026-12-17:
// - OAuth scope youtube.upload (+ youtube.readonly to name the channel and read its videos, yt-analytics.readonly for
//   watch time and the retention curve in server/pro/results.ts); offline access for a refresh token.
// - videos.insert, resumable: POST /upload/youtube/v3/videos?uploadType=resumable&part=snippet,status with the
//   metadata, then PUT the bytes to the Location it returns. Its own quota bucket: 100 uploads a day by default.
// - Since 2026-11-02 uploads from unverified projects are no longer locked to private.
import fs from 'node:fs';
import { Readable } from 'node:stream';
import { type Provider, PublishError } from '../provider';
import { appCreds, call, postText } from './common';

const SCOPES = ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly', 'https://www.googleapis.com/auth/yt-analytics.readonly'];
interface Secret {
  refreshToken: string;
  accessToken?: string;
  expiresAt?: number;
}

export async function youtubeToken(secret: Secret, save: (s: Secret) => void): Promise<string> {
  if (secret.accessToken && (secret.expiresAt || 0) > Date.now() + 60_000) return secret.accessToken;
  const c = appCreds('youtube');
  if (!c) throw new PublishError('YouTube is not set up on this studio (no Google OAuth client).', false);
  const { json } = await call('https://oauth2.googleapis.com/token', { method: 'POST', what: 'YouTube sign-in', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, refresh_token: secret.refreshToken, grant_type: 'refresh_token' }) }).catch((e) => {
    // A refresh token that Google refuses (revoked, or 7 days old in a Testing app) needs the user again.
    throw new PublishError(String(e.message), false, true);
  });
  const next = { ...secret, accessToken: json.access_token, expiresAt: Date.now() + json.expires_in * 1000 };
  save(next);
  return next.accessToken;
}

export const youtubeProvider: Provider = {
  network: 'youtube',
  label: { he: 'יוטיוב', en: 'YouTube' },
  limits: { maxBytes: 256 * 1024 ** 3, maxSec: 12 * 3600 },
  ready: () => (appCreds('youtube') ? { ok: true } : { ok: false, why: { he: 'צריך מפתח OAuth של גוגל (זה של גוגל פוטוס מתאים) ולהדליק "YouTube Data API v3" באותו פרויקט ב-Google Cloud.', en: 'Add a Google OAuth client (the one for Google Photos works) and enable "YouTube Data API v3" in that Google Cloud project.' } }),
  connect(redirectUri, state) {
    const c = appCreds('youtube')!;
    const q = new URLSearchParams({ client_id: c.clientId, redirect_uri: redirectUri, response_type: 'code', scope: SCOPES.join(' '), access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state });
    return { url: `https://accounts.google.com/o/oauth2/v2/auth?${q}` };
  },
  async finish(code, redirectUri) {
    const c = appCreds('youtube')!;
    const { json: t } = await call('https://oauth2.googleapis.com/token', { method: 'POST', what: 'YouTube sign-in', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code, client_id: c.clientId, client_secret: c.clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' }) });
    if (!t.refresh_token) throw new Error('Google sent no refresh token. Remove the studio from your Google account permissions and connect again.');
    const { json: ch } = await call('https://youtube.googleapis.com/youtube/v3/channels?part=snippet&mine=true', { what: 'YouTube channel', headers: { authorization: `Bearer ${t.access_token}` } });
    const channel = ch?.items?.[0];
    if (!channel) throw new Error('This Google account has no YouTube channel yet.');
    return { label: channel.snippet?.title || 'YouTube', meta: { remoteId: channel.id }, secret: { refreshToken: t.refresh_token, accessToken: t.access_token, expiresAt: Date.now() + t.expires_in * 1000 } as Secret };
  },
  async publish({ secret, saveSecret, post, file }) {
    const access = await youtubeToken(secret, saveSecret);
    const size = fs.statSync(file).size;
    const tags = post.hashtags.map((h) => h.replace(/^#/, '')).filter(Boolean).slice(0, 15);
    const meta = {
      snippet: { title: post.title.slice(0, 100) || 'Video', description: postText(post.caption, post.hashtags, 4900, ['#Shorts']), tags, categoryId: '22' },
      status: { privacyStatus: 'public', selfDeclaredMadeForKids: false },
    };
    const { res } = await call('https://youtube.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
      method: 'POST',
      what: 'YouTube upload',
      headers: { authorization: `Bearer ${access}`, 'content-type': 'application/json; charset=UTF-8', 'x-upload-content-length': String(size), 'x-upload-content-type': 'video/mp4' },
      body: JSON.stringify(meta),
    });
    const at = res.headers.get('location');
    if (!at) throw new PublishError('YouTube gave no upload address.', true);
    const { json } = await call(at, {
      method: 'PUT',
      what: 'YouTube upload',
      headers: { authorization: `Bearer ${access}`, 'content-type': 'video/mp4', 'content-length': String(size) },
      body: Readable.toWeb(fs.createReadStream(file)) as any,
      duplex: 'half',
    } as any);
    if (!json?.id) throw new PublishError('YouTube did not confirm the upload.', true);
    return { remoteId: json.id, url: `https://www.youtube.com/shorts/${json.id}`, note: json.status?.privacyStatus && json.status.privacyStatus !== 'public' ? `YouTube set it to ${json.status.privacyStatus}` : undefined };
  },
};
