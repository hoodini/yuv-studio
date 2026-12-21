// PRO publishing: a one-time public link to one file, for networks that fetch the video themselves (Instagram takes
// a video_url, not the bytes). The studio stays locked behind its token; only GET /share/<code> is open, the code is
// 32 random bytes, it serves exactly the one file it was made for, and it dies after an hour (or when used up).
import crypto from 'node:crypto';
import fs from 'node:fs';
import type express from 'express';

const links = new Map<string, { file: string; until: number }>();

/** The public address of this studio (its first remote host), or '' when it is not reachable from the internet. */
export function publicOrigin() {
  // A host kept only for share links wins: the main host may sit behind a login wall the networks cannot pass.
  const host =
    String(process.env.STUDIO_SHARE_HOST || '').trim() ||
    String(process.env.STUDIO_ALLOWED_HOSTS || '')
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean)[0];
  return host ? `https://${host.replace(/^https?:\/\//, '').replace(/\/+$/, '')}` : '';
}

/** A link Instagram (or another network) can download the file from, for `ttlMs`. */
export function shareFile(file: string, ttlMs = 3600_000): string {
  const origin = publicOrigin();
  if (!origin) throw new Error('This studio has no public address (STUDIO_ALLOWED_HOSTS), so the network cannot fetch the video.');
  for (const [k, v] of links) if (v.until < Date.now()) links.delete(k);
  const code = crypto.randomBytes(32).toString('base64url');
  links.set(code, { file, until: Date.now() + ttlMs });
  return `${origin}/share/${code}.mp4`;
}

/** End a link as soon as the network has the file. */
export function endShare(url: string) {
  const code = /\/share\/([\w-]+)\.mp4$/.exec(url)?.[1];
  if (code) links.delete(code);
}

export function mountShare(app: express.Express) {
  app.get('/share/:code.mp4', (req, res) => {
    const l = links.get(String(req.params.code));
    if (!l || l.until < Date.now() || !fs.existsSync(l.file)) return void res.status(404).end();
    res.setHeader('cache-control', 'no-store');
    res.sendFile(l.file, { headers: { 'content-type': 'video/mp4' } });
  });
}
