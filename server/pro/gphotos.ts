// PRO: pick clips and photos straight from Google Photos (the Picker API, 2026-12-16).
//
// Since March 2025 Google lets an app read only what the user picks, in Google's own picker:
//   1. The studio signs in once with OAuth (scope photospicker.mediaitems.readonly) and keeps the refresh token here.
//   2. POST /sessions at Google gives a pickerUri; the browser opens it and the user picks in Google's UI.
//   3. The browser polls the session through the studio until Google says the picking is done (mediaItemsSet).
//   4. The studio lists the picked items and downloads each one with the bearer token, straight from Google to this
//      computer: nothing goes through the phone. Videos come as Google's high-quality transcode (=dv), photos as the
//      original with metadata (=d).
//
// The OAuth client (id and secret) comes from data/pro-gphotos.json (saved from the auto reel's setup form) or from
// GOOGLE_PHOTOS_CLIENT_ID / GOOGLE_PHOTOS_CLIENT_SECRET. Tokens never leave the server.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type express from 'express';
import type { Asset } from '../../shared/types';
import { uid } from '../../shared/types';
import { importAsset, mediaExt } from '../media';
import { DATA, DIRS, loadProject, startJob } from '../store';

const FILE = path.join(DATA, 'pro-gphotos.json');
const SCOPE = 'https://www.googleapis.com/auth/photospicker.mediaitems.readonly';
const PICKER = 'https://photospicker.googleapis.com/v1';
const MAX_ITEM = 20 * 1024 ** 3;

interface Stored {
  clientId?: string;
  clientSecret?: string;
  refreshToken?: string;
  accessToken?: string;
  /** ms since epoch */
  expiresAt?: number;
}

const read = (): Stored => {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {
    return {};
  }
};
// The file holds the client secret and the refresh token: owner-only where the OS supports it.
const write = (s: Stored) => fs.writeFileSync(FILE, JSON.stringify(s, null, 2), { mode: 0o600 });
const client = (s = read()) => ({ id: s.clientId || process.env.GOOGLE_PHOTOS_CLIENT_ID || '', secret: s.clientSecret || process.env.GOOGLE_PHOTOS_CLIENT_SECRET || '' });
const err = (message: string, status = 400) => Object.assign(new Error(message), { status });

/** The address Google sends the user back to. It must be one of the redirect URIs registered on the OAuth client. */
function redirectUri(req: express.Request) {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol).split(',')[0].trim() === 'https' ? 'https' : 'http';
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
  if (!/^[\w.-]+(:\d+)?$/.test(host)) throw err('Bad host');
  return `${proto}://${host}/api/pro/gphotos/callback`;
}

/** OAuth state -> the redirect URI it was started with. One use, 10 minutes. */
const states = new Map<string, { redirect: string; at: number }>();

async function tokenCall(body: Record<string, string>) {
  const res = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) throw err(`Google sign-in failed: ${data.error_description || data.error || res.status}`, res.status === 400 || res.status === 401 ? 401 : 502);
  return data as { access_token: string; expires_in: number; refresh_token?: string };
}

/** A valid access token, refreshed when it is about to expire. */
async function accessToken(): Promise<string> {
  const s = read();
  if (s.accessToken && (s.expiresAt || 0) > Date.now() + 60_000) return s.accessToken;
  const c = client(s);
  if (!c.id || !c.secret) throw err('Google Photos is not set up: add the OAuth client first.', 409);
  if (!s.refreshToken) throw err('Connect Google Photos first.', 409);
  try {
    const t = await tokenCall({ client_id: c.id, client_secret: c.secret, refresh_token: s.refreshToken, grant_type: 'refresh_token' });
    write({ ...read(), accessToken: t.access_token, expiresAt: Date.now() + t.expires_in * 1000 });
    return t.access_token;
  } catch (e: any) {
    // Revoked, or expired (an app in Google's "testing" status gets refresh tokens that last 7 days).
    if (e.status === 401) write({ ...read(), refreshToken: undefined, accessToken: undefined, expiresAt: undefined });
    throw err('The Google Photos connection expired. Connect again.', 409);
  }
}

async function google(method: string, url: string, body?: any) {
  const res = await fetch(url, { method, headers: { authorization: `Bearer ${await accessToken()}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) throw err(`Google Photos: ${data.error?.message || res.status}`, res.status === 404 ? 404 : 502);
  return data;
}

const sessionId = (v: unknown) => {
  const id = String(v || '');
  if (!/^[\w-]{1,200}$/.test(id)) throw err('Bad session');
  return id;
};
/** "5s" or "3.5s" -> ms */
const dur = (v: unknown, fallback: number) => {
  const m = /^(\d+(?:\.\d+)?)s$/.exec(String(v || ''));
  return m ? Math.round(Number(m[1]) * 1000) : fallback;
};

interface Picked {
  id: string;
  type?: 'PHOTO' | 'VIDEO' | string;
  mediaFile?: { baseUrl?: string; mimeType?: string; filename?: string; mediaFileMetadata?: { width?: number; height?: number; videoMetadata?: { processingStatus?: string } } };
}

async function fetchPicked(sid: string): Promise<Picked[]> {
  const out: Picked[] = [];
  let page = '';
  do {
    const q = new URLSearchParams({ sessionId: sid, pageSize: '100', ...(page ? { pageToken: page } : {}) });
    const data = await google('GET', `${PICKER}/mediaItems?${q}`);
    out.push(...(data.mediaItems || []));
    page = data.nextPageToken || '';
  } while (page && out.length < 5000);
  return out;
}

/** The picked list of a session, kept for 40 minutes: Google's base URLs live 60, and thumbnails ask for it often. */
const pickedCache = new Map<string, { items: Picked[]; at: number }>();
async function listPicked(sid: string): Promise<Picked[]> {
  for (const [k, v] of pickedCache) if (Date.now() - v.at > 2_400_000) pickedCache.delete(k);
  const hit = pickedCache.get(sid);
  if (hit) return hit.items;
  const items = await fetchPicked(sid);
  pickedCache.set(sid, { items, at: Date.now() });
  return items;
}

const isVideo = (i: Picked) => i.type === 'VIDEO' || /^video\//.test(i.mediaFile?.mimeType || '');
/** Only Google's own content host ever gets the bearer token. */
function contentUrl(i: Picked) {
  const base = new URL(String(i.mediaFile?.baseUrl || ''));
  if (base.protocol !== 'https:' || !/(^|\.)googleusercontent\.com$/.test(base.hostname)) throw err('Unexpected media address from Google', 502);
  return String(i.mediaFile?.baseUrl);
}

/** Download one picked item to the media folder, reporting the bytes as they arrive. */
async function download(item: Picked, token: string, onBytes?: (got: number, total: number) => void): Promise<{ file: string; name: string }> {
  const f = item.mediaFile || {};
  contentUrl(item);
  const video = isVideo(item);
  const name = String(f.filename || `${video ? 'video' : 'photo'}-${item.id.slice(0, 8)}${video ? '.mp4' : '.jpg'}`).replace(/[\u0000-\u001f\u007f/\\]/g, '').slice(0, 200);
  // =dv is a transcoded MP4 whatever the original container was; keep the photo's own extension.
  const ext = video ? '.mp4' : mediaExt(name) || '.jpg';
  const res = await fetch(`${f.baseUrl}${video ? '=dv' : '=d'}`, { headers: { authorization: `Bearer ${token}` }, redirect: 'follow' });
  if (!res.ok || !res.body) throw err(`Download failed (${res.status})`, 502);
  const total = Number(res.headers.get('content-length')) || 0;
  if (total > MAX_ITEM) throw err('Over 20 GB');
  const file = path.join(DIRS.media, `${uid('m_')}${ext}`);
  let got = 0;
  let last = 0;
  const count = new Transform({
    transform(chunk, _enc, done) {
      got += chunk.length;
      if (got > MAX_ITEM) return done(err('Over 20 GB'));
      if (onBytes && Date.now() - last > 250) (last = Date.now()), onBytes(got, total);
      done(null, chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(res.body as any), count, fs.createWriteStream(file));
  } catch (e) {
    fs.rmSync(file, { force: true });
    throw e;
  }
  return { file, name };
}

type Wrap = (fn: (req: express.Request, res: express.Response) => any) => express.RequestHandler;

export function mountGooglePhotos(app: express.Express, h: { wrap: Wrap; pid: (req: express.Request) => string }) {
  app.get(
    '/api/pro/gphotos/status',
    h.wrap(() => {
      const s = read();
      const c = client(s);
      return { configured: !!(c.id && c.secret), connected: !!s.refreshToken, clientHint: c.id ? `${c.id.slice(0, 12)}…` : '' };
    }),
  );

  /** Save the OAuth client typed into the setup form. An empty secret keeps the saved one. */
  app.post(
    '/api/pro/gphotos/config',
    h.wrap((req) => {
      const id = String(req.body?.clientId || '').trim();
      const secret = String(req.body?.clientSecret || '').trim();
      if (!/^[\w.-]{10,200}\.apps\.googleusercontent\.com$/.test(id)) throw err('That client ID does not look like Google\'s (it ends in .apps.googleusercontent.com).');
      if (secret && !/^[\w-]{10,200}$/.test(secret)) throw err('That client secret does not look right.');
      const s = read();
      const changed = id !== s.clientId;
      // A new client invalidates the old tokens.
      write({ ...s, clientId: id, clientSecret: secret || s.clientSecret, ...(changed ? { refreshToken: undefined, accessToken: undefined, expiresAt: undefined } : {}) });
      return { ok: true, redirectUri: redirectUri(req) };
    }),
  );

  /** The redirect URI to register on the OAuth client, for this address. */
  app.get('/api/pro/gphotos/redirect-uri', h.wrap((req) => ({ redirectUri: redirectUri(req) })));

  /** Opens in a popup: on to Google's consent screen. */
  app.get(
    '/api/pro/gphotos/connect',
    h.wrap((req, res) => {
      const c = client();
      if (!c.id || !c.secret) throw err('Google Photos is not set up: add the OAuth client first.', 409);
      for (const [k, v] of states) if (Date.now() - v.at > 600_000) states.delete(k);
      const state = crypto.randomBytes(24).toString('base64url');
      const redirect = redirectUri(req);
      states.set(state, { redirect, at: Date.now() });
      const q = new URLSearchParams({ client_id: c.id, redirect_uri: redirect, response_type: 'code', scope: SCOPE, access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state });
      res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${q}`);
    }),
  );

  /** Google sends the user back here. Shows a small page that tells the studio window and closes itself. */
  app.get('/api/pro/gphotos/callback', async (req, res) => {
    const page = (ok: boolean, text: string) =>
      res
        .status(ok ? 200 : 400)
        .type('html')
        .send(
          `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Google Photos</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#08080c;color:#fff;font:600 18px Assistant,system-ui,sans-serif;text-align:center;padding:24px"><p dir="auto">${text}</p><script>try{window.opener&&window.opener.postMessage({gphotos:${ok ? "'connected'" : "'failed'"}},location.origin)}catch(e){}setTimeout(function(){window.close()},${ok ? 900 : 6000})</script>`,
        );
    const state = String(req.query.state || '');
    const s = states.get(state);
    states.delete(state);
    if (!s || Date.now() - s.at > 600_000) return void page(false, 'The sign-in link expired. Close this window and try again. / פג תוקף. סוגרים את החלון ומנסים שוב.');
    if (req.query.error) return void page(false, 'Google Photos was not connected. / גוגל פוטוס לא חובר.');
    try {
      const c = client();
      const t = await tokenCall({ code: String(req.query.code || ''), client_id: c.id, client_secret: c.secret, redirect_uri: s.redirect, grant_type: 'authorization_code' });
      write({ ...read(), accessToken: t.access_token, expiresAt: Date.now() + t.expires_in * 1000, ...(t.refresh_token ? { refreshToken: t.refresh_token } : {}) });
      page(true, 'Google Photos is connected. You can close this window. / גוגל פוטוס חובר. אפשר לסגור את החלון.');
    } catch {
      page(false, 'Google sign-in failed. Close this window and try again. / ההתחברות לגוגל נכשלה. סוגרים את החלון ומנסים שוב.');
    }
  });

  /** Forget the connection, and tell Google to revoke the token. */
  app.post(
    '/api/pro/gphotos/disconnect',
    h.wrap(async () => {
      const s = read();
      const t = s.refreshToken || s.accessToken;
      if (t) await fetch(`https://oauth2.googleapis.com/revoke?${new URLSearchParams({ token: t })}`, { method: 'POST' }).catch(() => {});
      write({ clientId: s.clientId, clientSecret: s.clientSecret });
      return { ok: true };
    }),
  );

  /** A new picking session: the browser opens pickerUri (with /autoclose) and polls GET .../sessions/:sid. */
  app.post(
    '/api/pro/gphotos/sessions',
    h.wrap(async () => {
      const s = await google('POST', `${PICKER}/sessions`, {});
      const uri = new URL(String(s.pickerUri || ''));
      if (uri.protocol !== 'https:' || !/(^|\.)google\.com$/.test(uri.hostname)) throw err('Unexpected picker address from Google', 502);
      return { id: sessionId(s.id), pickerUri: String(s.pickerUri), pollMs: Math.max(2000, dur(s.pollingConfig?.pollInterval, 5000)), timeoutMs: dur(s.pollingConfig?.timeoutIn, 1_800_000) };
    }),
  );

  app.get(
    '/api/pro/gphotos/sessions/:sid',
    h.wrap(async (req) => {
      const s = await google('GET', `${PICKER}/sessions/${sessionId(req.params.sid)}`);
      return { done: !!s.mediaItemsSet, pollMs: Math.max(2000, dur(s.pollingConfig?.pollInterval, 5000)), timeoutMs: dur(s.pollingConfig?.timeoutIn, 0) };
    }),
  );

  /** What a finished session holds, to show each pick (with its thumbnail) before anything downloads. */
  app.get(
    '/api/pro/gphotos/sessions/:sid/items',
    h.wrap(async (req) => {
      const items = await listPicked(sessionId(req.params.sid));
      const list = items.map((i) => {
        const m = i.mediaFile?.mediaFileMetadata;
        const status = m?.videoMetadata?.processingStatus;
        return { id: i.id, video: isVideo(i), name: String(i.mediaFile?.filename || '').slice(0, 200), width: m?.width || 0, height: m?.height || 0, ready: !status || status === 'READY' };
      });
      const videos = list.filter((i) => i.video).length;
      return { count: list.length, videos, photos: list.length - videos, items: list };
    }),
  );

  /** A sharp thumbnail of one pick, through the studio (Google's address needs the bearer token). s = long side in px. */
  app.get('/api/pro/gphotos/sessions/:sid/items/:iid/thumb', async (req, res) => {
    try {
      const items = await listPicked(sessionId(req.params.sid));
      const item = items.find((i) => i.id === String(req.params.iid));
      if (!item) return void res.status(404).end();
      const s = Math.min(1600, Math.max(64, Math.round(Number(req.query.s) || 480)));
      const r = await fetch(`${contentUrl(item)}=w${s}-h${s}-c`, { headers: { authorization: `Bearer ${await accessToken()}` } });
      if (!r.ok || !r.body) return void res.status(502).end();
      res.setHeader('content-type', r.headers.get('content-type') || 'image/jpeg');
      res.setHeader('cache-control', 'private, max-age=2400');
      await pipeline(Readable.fromWeb(r.body as any), res);
    } catch (e: any) {
      if (!res.headersSent) res.status(e.status || 502).end();
    }
  });

  app.delete(
    '/api/pro/gphotos/sessions/:sid',
    h.wrap(async (req) => {
      const sid = sessionId(req.params.sid);
      pickedCache.delete(sid);
      await google('DELETE', `${PICKER}/sessions/${sid}`).catch(() => {});
      return { ok: true };
    }),
  );

  /** Download one pick into a project (itemId), the way the reel shows each one arriving. A job; its result has the asset. */
  app.post(
    '/api/projects/:id/pro/gphotos/import-item',
    h.wrap(async (req) => {
      const p = loadProject(h.pid(req));
      const sid = sessionId(req.body?.sessionId);
      const item = (await listPicked(sid)).find((i) => i.id === String(req.body?.itemId || ''));
      if (!item) throw err('That item is not in this pick', 404);
      const status = item.mediaFile?.mediaFileMetadata?.videoMetadata?.processingStatus;
      if (status && status !== 'READY') throw err('Google is still processing this video. Try again in a few minutes.', 409);
      await accessToken();
      const from = String(req.headers['x-client-id'] || 'api');
      return startJob('import', p.id, async (update) => {
        update(0.01, item.mediaFile?.filename || 'Google Photos');
        const d = await download(item, await accessToken(), (got, total) => update(0.01 + 0.9 * (total ? got / total : 0), item.mediaFile?.filename || 'Google Photos'));
        try {
          const a = await importAsset(p.id, d.file, d.name, from);
          update(1, 'done');
          return { asset: a.id };
        } catch (e) {
          fs.rmSync(d.file, { force: true });
          throw e;
        }
      });
    }),
  );

  /** Download everything picked in a session into a project. A job; the result lists the assets and what failed. */
  app.post(
    '/api/projects/:id/pro/gphotos/import',
    h.wrap(async (req) => {
      const p = loadProject(h.pid(req));
      const sid = sessionId(req.body?.sessionId);
      await accessToken(); // fail now, not inside the job, when the connection is gone
      const from = String(req.headers['x-client-id'] || 'api');
      return startJob('import', p.id, async (update) => {
        update(0.01, 'Google Photos: reading the list');
        const items = await listPicked(sid);
        const assets: Asset[] = [];
        const failed: string[] = [];
        for (const [i, item] of items.entries()) {
          const label = item.mediaFile?.filename || `${i + 1}`;
          update(0.02 + 0.96 * (i / Math.max(1, items.length)), `Google Photos ${i + 1}/${items.length}: ${label}`);
          const status = item.mediaFile?.mediaFileMetadata?.videoMetadata?.processingStatus;
          if (status && status !== 'READY') {
            failed.push(`${label}: Google is still processing this video`);
            continue;
          }
          let file = '';
          try {
            const d = await download(item, await accessToken());
            file = d.file;
            assets.push(await importAsset(p.id, d.file, d.name, from));
          } catch (e: any) {
            if (file) fs.rmSync(file, { force: true });
            failed.push(`${label}: ${String(e.message || e).slice(0, 120)}`);
          }
        }
        // The picked list is no longer needed at Google.
        await google('DELETE', `${PICKER}/sessions/${sid}`).catch(() => {});
        update(1, 'Google Photos: done');
        return { assets: assets.map((a) => a.id), count: assets.length, failed };
      });
    }),
  );
}
