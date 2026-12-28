// Instagram Reels (Instagram API with Instagram Login), direct. Verified on 2026-12-17 against the docs
// (developers.facebook.com/docs/instagram-platform/content-publishing) and by a live probe on a Creator account:
// - graph.instagram.com takes a container with media_type=REELS and a video_url it downloads itself (resumable
//   upload is refused there for these tokens: "The parameter video_url is required"); the studio serves the file at a
//   one-time link (sharelink.ts). Then poll the container's status_code until FINISHED, and media_publish it.
// - Sign-in: instagram.com/oauth/authorize (instagram_business_basic, instagram_business_content_publish, and
//   instagram_business_manage_insights to read the results), a short
//   token from api.instagram.com, exchanged for a 60-day token; refreshed when it has less than a week left.
// - A Business or Creator account. No scheduling in the API: the studio's queue publishes at the chosen time.
import { type Provider, PublishError } from '../provider';
import { endShare, publicOrigin, shareFile } from '../sharelink';
import { appCreds, call, postText } from './common';

const G = 'https://graph.instagram.com/v23.0';
interface Secret {
  token: string;
  expiresAt: number;
  userId: string;
}

/** A token with more than a week left, refreshed (another 60 days) when it is close to running out. */
export async function instagramToken(s: Secret, save: (s: Secret) => void): Promise<string> {
  if (s.expiresAt - Date.now() > 7 * 86400_000) return s.token;
  const { json } = await call(`https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(s.token)}`, { what: 'Instagram sign-in' }).catch((e) => {
    throw new PublishError(String(e.message), false, true);
  });
  const next = { ...s, token: json.access_token, expiresAt: Date.now() + (json.expires_in || 5184000) * 1000 };
  save(next);
  return next.token;
}

/** Who a token belongs to: the account's id and @name. */
export async function whoAmI(t: string) {
  const { json } = await call(`${G}/me?fields=user_id,username,account_type&access_token=${encodeURIComponent(t)}`, { what: 'Instagram account' });
  if (!json?.user_id) throw new Error('Instagram did not say which account this is.');
  if (json.account_type && !/BUSINESS|CREATOR/.test(json.account_type)) throw new Error('Publishing needs an Instagram Business or Creator account (Instagram app: Settings, Account type and tools).');
  return { userId: String(json.user_id), username: String(json.username || '') };
}

/**
 * The container, made and processed (not published): Instagram downloads the file from a one-time link and checks
 * it. Separate from publishing so it can be tried without posting anything.
 */
export async function prepareReel(t: string, userId: string, file: string, caption: string, coverAt?: number) {
  const url = shareFile(file);
  try {
    const q = new URLSearchParams({ media_type: 'REELS', video_url: url, caption, share_to_feed: 'true', ...(coverAt ? { thumb_offset: String(Math.round(coverAt * 1000)) } : {}) });
    const { json: c } = await call(`${G}/${userId}/media?${q}`, { method: 'POST', what: 'Instagram upload', headers: { authorization: `Bearer ${t}` } });
    if (!c?.id) throw new PublishError('Instagram made no container for the video.', true);
    // Processing: usually under a minute for a short Reel; give it up to 10.
    for (let i = 0; i < 120; i++) {
      await new Promise((r) => setTimeout(r, 5000));
      const { json: st } = await call(`${G}/${c.id}?fields=status_code,status&access_token=${encodeURIComponent(t)}`, { what: 'Instagram processing' });
      if (st?.status_code === 'FINISHED') return String(c.id);
      if (st?.status_code === 'ERROR' || st?.status_code === 'EXPIRED') throw new PublishError(`Instagram could not process the video: ${st?.status || st?.status_code}`, false);
    }
    throw new PublishError('Instagram is still processing the video after 10 minutes; it will be tried again.', true);
  } finally {
    endShare(url);
  }
}

export const instagramProvider: Provider = {
  network: 'instagram',
  label: { he: 'אינסטגרם', en: 'Instagram' },
  // Reels from the API: up to 15 minutes, up to 300 MB is safe.
  limits: { maxBytes: 300 * 1024 ** 2, maxSec: 15 * 60 },
  ready() {
    if (!publicOrigin()) return { ok: false, why: { he: 'אינסטגרם מוריד את הסרטון מכתובת ציבורית: צריך שהסטודיו יהיה זמין מבחוץ (STUDIO_ALLOWED_HOSTS).', en: 'Instagram downloads the video from a public address: the studio must be reachable from outside (STUDIO_ALLOWED_HOSTS).' } };
    if (process.env.INSTAGRAM_ACCESS_TOKEN || appCreds('instagram')) return { ok: true };
    return { ok: false, why: { he: 'צריך אפליקציה של מטא עם "Instagram API with Instagram Login" (App ID ו-Secret), או טוקן גישה של החשבון.', en: 'Add a Meta app with "Instagram API with Instagram Login" (App ID and secret), or the account\'s access token.' } };
  },
  connect(redirectUri, state) {
    // A token already given to this studio (Infisical) connects at once, through the same callback.
    if (process.env.INSTAGRAM_ACCESS_TOKEN) return { url: `${redirectUri}?code=stored-token&state=${encodeURIComponent(state)}` };
    const c = appCreds('instagram')!;
    const q = new URLSearchParams({ client_id: c.clientId, redirect_uri: redirectUri, response_type: 'code', scope: 'instagram_business_basic,instagram_business_content_publish,instagram_business_manage_insights', state });
    return { url: `https://www.instagram.com/oauth/authorize?${q}` };
  },
  async finish(code, redirectUri) {
    let t: string;
    let expiresIn = 5184000;
    if (code === 'stored-token' && process.env.INSTAGRAM_ACCESS_TOKEN) t = process.env.INSTAGRAM_ACCESS_TOKEN;
    else {
      const c = appCreds('instagram')!;
      const { json: s } = await call('https://api.instagram.com/oauth/access_token', { method: 'POST', what: 'Instagram sign-in', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, grant_type: 'authorization_code', redirect_uri: redirectUri, code: code.replace(/#_$/, '') }) });
      const { json: l } = await call(`https://graph.instagram.com/access_token?grant_type=ig_exchange_token&client_secret=${encodeURIComponent(c.clientSecret)}&access_token=${encodeURIComponent(s.access_token)}`, { what: 'Instagram sign-in' });
      t = l.access_token;
      expiresIn = l.expires_in || expiresIn;
    }
    const me = await whoAmI(t);
    return { label: me.username ? `@${me.username}` : 'Instagram', meta: { remoteId: me.userId }, secret: { token: t, expiresAt: Date.now() + expiresIn * 1000, userId: me.userId } as Secret };
  },
  async publish({ secret, saveSecret, post, file }) {
    const t = await instagramToken(secret as Secret, saveSecret);
    const caption = postText(post.caption, post.hashtags, 2200);
    const container = await prepareReel(t, secret.userId, file, caption);
    const { json: m } = await call(`${G}/${secret.userId}/media_publish?creation_id=${container}`, { method: 'POST', what: 'Instagram publish', headers: { authorization: `Bearer ${t}` } });
    if (!m?.id) throw new PublishError('Instagram did not publish the Reel.', true);
    const { json: link } = await call(`${G}/${m.id}?fields=permalink&access_token=${encodeURIComponent(t)}`, { what: 'Instagram link' }).catch(() => ({ json: null }) as any);
    return { remoteId: String(m.id), url: link?.permalink };
  },
};
