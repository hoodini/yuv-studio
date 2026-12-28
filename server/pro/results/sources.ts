// PRO results: reading each network's own numbers, through its official API and the account's own sign-in. Read only.
// Verified on 2026-12-28 against the docs, and Instagram live:
// - Instagram (graph.instagram.com): /me/media, then /{media}/insights. Reels: views, reach, saved, shares, likes,
//   comments, average and total watch time (milliseconds), reels_skip_rate (left in the first 3 seconds). No length
//   and no retention curve in the API: the length is read from the file's header.
// - YouTube: Data API for the list and counts (youtube.readonly), Analytics API for watch time, part watched and the
//   retention curve (yt-analytics.readonly; the API must be enabled in the Google Cloud project).
// - X: /2/tweets with public and non-public metrics. Every read costs credits, so only posts the studio published.
import fs from 'node:fs';
import { fetchPublic } from '../../fetchUrl';
import { FFPROBE, run } from '../../media';
import { call } from '../publish/providers/common';
import { instagramToken } from '../publish/providers/instagram';
import { xToken } from '../publish/providers/x';
import { youtubeToken } from '../publish/providers/youtube';
import { type Item, type Metrics, type SourceState, isGone, saveCurve, saveDaily, thumbDir, thumbFile } from './store';

export interface Source {
  account: string;
  network: 'youtube' | 'instagram' | 'x';
  label: string;
  secret: any;
  saveSecret: (s: unknown) => void;
  /** X: the posts the studio published there. */
  known?: string[];
}
export interface Read {
  state: SourceState;
  save: (i: Omit<Item, 'account' | 'network' | 'readAt'>) => void;
  /** What is stored already, to skip work: numbers of old videos are read once a week, lengths and covers once. */
  have: (remoteId: string) => Item | undefined;
  progress: (done: number, of: number) => void;
}
/** How far back the first read goes. */
const MAX_ITEMS = 400;
const DAY = 86_400_000;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined);
const firstLine = (s: string) => s.trim().split('\n')[0].trim().slice(0, 120);
/** An old video's numbers barely move: read it again after a week instead of every time. */
const fresh = (old: Item | undefined, publishedAt: string) => !!old && Date.now() - Date.parse(publishedAt) > 60 * DAY && Date.now() - Date.parse(old.readAt) < 7 * DAY;

async function each<T>(list: T[], n: number, fn: (x: T, i: number) => Promise<void>) {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, list.length) }, async () => {
      while (i < list.length) {
        const k = i++;
        await fn(list[k], k);
      }
    }),
  );
}
/** A small local copy of the cover: the networks' own links stop working after a while. */
async function cover(account: string, id: string, url?: string): Promise<boolean> {
  const file = thumbFile(account, id);
  if (fs.existsSync(file)) return true;
  if (!url) return false;
  try {
    const { type, body } = await fetchPublic(url, 3_000_000);
    if (!/^image\/(jpeg|webp|png)$/.test(type)) return false;
    if (isGone(account)) return false;
    fs.mkdirSync(thumbDir(account), { recursive: true });
    fs.writeFileSync(file, body);
    return true;
  } catch {
    return false;
  }
}

// ---------- Instagram ----------

const IG = 'https://graph.instagram.com/v23.0';
const IG_REEL = 'views,reach,saved,shares,likes,comments,ig_reels_avg_watch_time,ig_reels_video_view_total_time';
/** The video's length, from the header of Instagram's own file (the API does not say it). */
async function igLength(url?: string): Promise<number | undefined> {
  try {
    const u = new URL(String(url));
    if (u.protocol !== 'https:' || !/(^|\.)(cdninstagram\.com|fbcdn\.net)$/.test(u.hostname)) return;
    const { stdout } = await run(FFPROBE, ['-v', 'error', '-rw_timeout', '12000000', '-protocol_whitelist', 'https,tls,tcp', '-show_entries', 'format=duration', '-of', 'csv=p=0', u.href]);
    const s = Number(stdout.toString().trim());
    return s > 0 && s < 4 * 3600 ? Math.round(s * 10) / 10 : undefined;
  } catch {
    return;
  }
}
async function igInsights(id: string, metric: string, auth: Record<string, string>): Promise<Record<string, number>> {
  const { json } = await call(`${IG}/${id}/insights?metric=${metric}`, { what: 'Instagram results', headers: auth });
  const out: Record<string, number> = {};
  for (const m of json?.data || []) {
    const v = num(m.values?.[0]?.value ?? m.total_value?.value);
    if (v !== undefined) out[m.name] = v;
  }
  return out;
}
export async function readInstagram(s: Source, r: Read) {
  const auth = { authorization: `Bearer ${await instagramToken(s.secret, s.saveSecret)}` };
  const { json: me } = await call(`${IG}/me?fields=user_id,username,followers_count,media_count`, { what: 'Instagram account', headers: auth });
  r.state.label = me.username ? `@${me.username}` : s.label;
  r.state.followers = num(me.followers_count);
  r.state.total = num(me.media_count);
  const media: any[] = [];
  let next: string | undefined = `${IG}/me/media?fields=id,caption,media_type,media_product_type,permalink,thumbnail_url,media_url,timestamp,like_count,comments_count&limit=50`;
  while (next && media.length < MAX_ITEMS) {
    const { json }: any = await call(next, { what: 'Instagram posts', headers: auth });
    media.push(...(json?.data || []));
    // The next page's address comes from the network with the token in it: only the cursor is used.
    const after: string | undefined = json?.paging?.next ? json?.paging?.cursors?.after : undefined;
    next = after ? `${IG}/me/media?fields=id,caption,media_type,media_product_type,permalink,thumbnail_url,media_url,timestamp,like_count,comments_count&limit=50&after=${encodeURIComponent(after)}` : undefined;
  }
  let done = 0;
  let refused = 0;
  let asked = 0;
  await each(media.slice(0, MAX_ITEMS), 5, async (m) => {
    const id = String(m.id);
    const reel = m.media_product_type === 'REELS';
    const old = r.have(id);
    const at = new Date(m.timestamp).toISOString();
    if (!fresh(old, at)) {
      let x: Record<string, number> = {};
      asked++;
      try {
        x = await igInsights(id, reel ? IG_REEL : 'views,reach,saved,shares,likes,comments', auth);
      } catch (e: any) {
        // 429 or an outage stops the read; a refusal for this one post (too old, a collaboration) is skipped.
        if (e?.retry || e?.broken) throw e;
        refused++;
      }
      // Marked "in development" by Instagram, so on its own: when it is refused, the rest still counts.
      if (reel && Object.keys(x).length) Object.assign(x, await igInsights(id, 'reels_skip_rate', auth).catch((e) => (e?.retry || e?.broken ? Promise.reject(e) : {})));
      const duration = old?.duration ?? (m.media_type === 'VIDEO' ? await igLength(m.media_url) : undefined);
      const avgWatch = x.ig_reels_avg_watch_time !== undefined ? Math.round(x.ig_reels_avg_watch_time / 100) / 10 : undefined;
      const metrics: Metrics = {
        views: x.views,
        reach: x.reach,
        likes: x.likes ?? num(m.like_count),
        comments: x.comments ?? num(m.comments_count),
        saves: x.saved,
        shares: x.shares,
        avgWatch,
        totalWatch: x.ig_reels_video_view_total_time !== undefined ? Math.round(x.ig_reels_video_view_total_time / 1000) : undefined,
        held: avgWatch !== undefined && duration ? Math.round((avgWatch / duration) * 1000) / 10 : undefined,
        skipped: x.reels_skip_rate,
      };
      r.save({ remoteId: id, kind: reel ? 'reel' : 'post', title: firstLine(m.caption || '') || 'Instagram', text: String(m.caption || '').slice(0, 2200), url: String(m.permalink || ''), publishedAt: at, duration, thumb: await cover(s.account, id, m.thumbnail_url || (m.media_type !== 'VIDEO' ? m.media_url : undefined)), metrics });
    }
    r.progress(++done, media.length);
  });
  // Accounts reached a day, 90 days back (30 days a request).
  for (let k = 0; k < 3; k++) {
    const until = Math.floor(Date.now() / 1000) - k * 30 * 86400;
    const { json } = await call(`${IG}/me/insights?metric=reach&period=day&since=${until - 30 * 86400}&until=${until}`, { what: 'Instagram reach', headers: auth }).catch(() => ({ json: null }) as any);
    for (const v of json?.data?.[0]?.values || []) if (v.end_time && num(v.value) !== undefined) saveDaily(s.account, new Date(Date.parse(v.end_time) - DAY / 2).toISOString().slice(0, 10), 'reach', v.value);
  }
  if (r.state.followers !== undefined) saveDaily(s.account, new Date().toISOString().slice(0, 10), 'followers', r.state.followers);
  r.state.level = asked > 5 && refused > asked * 0.9 ? 'basic' : 'full';
  if (r.state.level === 'basic') r.state.note = { he: 'אינסטגרם נותנת כרגע רק לייקים ותגובות. צריך לחבר מחדש ולאשר גישה לנתונים.', en: 'Instagram gives only likes and comments for now. Connect again and allow access to insights.' };
}

// ---------- YouTube ----------

const YT = 'https://youtube.googleapis.com/youtube/v3';
const YTA = 'https://youtubeanalytics.googleapis.com/v2/reports?ids=channel%3D%3DMINE';
const iso = (d: string) => {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(d || '');
  return m ? Number(m[1] || 0) * 86400 + Number(m[2] || 0) * 3600 + Number(m[3] || 0) * 60 + Number(m[4] || 0) : undefined;
};
export async function readYouTube(s: Source, r: Read) {
  const auth = { authorization: `Bearer ${await youtubeToken(s.secret, s.saveSecret)}` };
  const { json: ch } = await call(`${YT}/channels?part=snippet,contentDetails,statistics&mine=true`, { what: 'YouTube channel', headers: auth });
  const c = ch?.items?.[0];
  if (!c) throw new Error('This Google account has no YouTube channel.');
  r.state.label = c.snippet?.title || s.label;
  r.state.followers = c.statistics?.hiddenSubscriberCount ? undefined : num(c.statistics?.subscriberCount);
  r.state.total = num(c.statistics?.videoCount);
  const list = c.contentDetails?.relatedPlaylists?.uploads;
  const ids: string[] = [];
  let page = '';
  while (list && ids.length < MAX_ITEMS) {
    const { json } = await call(`${YT}/playlistItems?part=contentDetails&playlistId=${encodeURIComponent(list)}&maxResults=50${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`, { what: 'YouTube videos', headers: auth });
    ids.push(...(json?.items || []).map((x: any) => String(x.contentDetails?.videoId)).filter((x: string) => /^[\w-]{5,20}$/.test(x)));
    page = json?.nextPageToken || '';
    if (!page) break;
  }
  // Watch time and part watched, for the videos of the last year (200 a request, the most watched first).
  const watch = new Map<string, { avg?: number; held?: number; total?: number; subs?: number }>();
  const today = new Date().toISOString().slice(0, 10);
  let analytics = true;
  try {
    for (let i = 0; i < ids.length; i += 200) {
      const { json } = await call(`${YTA}&startDate=2005-02-14&endDate=${today}&dimensions=video&metrics=views,averageViewDuration,averageViewPercentage,estimatedMinutesWatched,subscribersGained&filters=${encodeURIComponent(`video==${ids.slice(i, i + 200).join(',')}`)}&maxResults=200&sort=-views`, { what: 'YouTube Analytics', headers: auth });
      for (const row of json?.rows || []) watch.set(row[0], { avg: num(row[2]), held: num(row[3]), total: (num(row[4]) || 0) * 60, subs: num(row[5]) });
    }
    const from = new Date(Date.now() - 90 * DAY).toISOString().slice(0, 10);
    const { json: days } = await call(`${YTA}&startDate=${from}&endDate=${today}&dimensions=day&metrics=views&sort=day`, { what: 'YouTube Analytics', headers: auth });
    for (const row of days?.rows || []) saveDaily(s.account, row[0], 'views', Number(row[1]) || 0);
  } catch (e: any) {
    if (e?.retry) throw e;
    analytics = false;
    const off = /not been used|disabled|accessNotConfigured/i.test(String(e?.message));
    r.state.note = off
      ? { he: 'זמן צפייה וגרף נטישה חסרים: צריך להדליק "YouTube Analytics API" בפרויקט ב-Google Cloud.', en: 'Watch time and the retention curve are missing: enable "YouTube Analytics API" in the Google Cloud project.' }
      : { he: 'זמן צפייה וגרף נטישה חסרים: צריך לחבר את יוטיוב מחדש ולאשר גישה לנתונים.', en: 'Watch time and the retention curve are missing: connect YouTube again and allow access to its reports.' };
  }
  let done = 0;
  for (let i = 0; i < ids.length; i += 50) {
    const { json } = await call(`${YT}/videos?part=snippet,contentDetails,statistics,status&id=${ids.slice(i, i + 50).join(',')}`, { what: 'YouTube videos', headers: auth });
    await each(json?.items || [], 6, async (v: any) => {
      r.progress(++done, ids.length);
      if (v.status?.privacyStatus !== 'public') return;
      const duration = iso(v.contentDetails?.duration);
      const w = watch.get(v.id);
      const th = v.snippet?.thumbnails || {};
      const short = (duration || 0) <= 180;
      r.save({
        remoteId: v.id,
        kind: short ? 'short' : 'video',
        title: String(v.snippet?.title || '').slice(0, 200),
        text: String(v.snippet?.description || '').slice(0, 1000),
        url: short ? `https://www.youtube.com/shorts/${v.id}` : `https://www.youtube.com/watch?v=${v.id}`,
        publishedAt: v.snippet?.publishedAt,
        duration,
        thumb: await cover(s.account, v.id, (th.medium || th.high || th.default)?.url),
        metrics: { views: num(v.statistics?.viewCount), likes: num(v.statistics?.likeCount), comments: num(v.statistics?.commentCount), avgWatch: w?.avg, held: w?.held !== undefined ? Math.round(w.held * 10) / 10 : undefined, totalWatch: w?.total, followers: w?.subs },
      });
    });
  }
  if (r.state.followers !== undefined) saveDaily(s.account, today, 'followers', r.state.followers);
  r.state.level = analytics ? 'full' : 'basic';
}
/** How many are still watching at each hundredth of the video (YouTube only). */
export async function readCurve(s: Source, remoteId: string): Promise<[number, number][]> {
  const auth = { authorization: `Bearer ${await youtubeToken(s.secret, s.saveSecret)}` };
  const { json } = await call(`${YTA}&startDate=2005-02-14&endDate=${new Date().toISOString().slice(0, 10)}&dimensions=elapsedVideoTimeRatio&metrics=audienceWatchRatio&filters=${encodeURIComponent(`video==${remoteId}`)}`, { what: 'YouTube retention', headers: auth });
  const points = (json?.rows || []).map((x: any) => [Number(x[0]), Number(x[1])] as [number, number]).filter((x: number[]) => x.every(Number.isFinite));
  if (points.length) saveCurve(s.account, remoteId, points);
  return points;
}

// ---------- X ----------

export async function readX(s: Source, r: Read) {
  const ids = (s.known || []).filter((x) => /^\d{5,25}$/.test(x)).slice(0, 100);
  r.state.level = 'full';
  if (!ids.length) return;
  const auth = { authorization: `Bearer ${await xToken(s.secret, s.saveSecret)}` };
  // The private numbers exist for 30 days; asking for them on an older post refuses the whole request.
  const recent = ids.filter((id) => Date.now() - Number((BigInt(id) >> 22n) + 1288834974657n) < 29 * DAY);
  for (const [group, fields] of [
    [recent, 'created_at,text,public_metrics,non_public_metrics'],
    [ids.filter((x) => !recent.includes(x)), 'created_at,text,public_metrics'],
  ] as const) {
    if (!group.length) continue;
    const { json } = await call(`https://api.x.com/2/tweets?ids=${group.join(',')}&tweet.fields=${fields}`, { what: 'X results', headers: auth });
    for (const t of json?.data || []) {
      const p = t.public_metrics || {};
      r.save({ remoteId: String(t.id), kind: 'post', title: firstLine(t.text || ''), text: String(t.text || '').slice(0, 1000), url: `https://x.com/i/web/status/${t.id}`, publishedAt: new Date(t.created_at).toISOString(), metrics: { views: num(p.impression_count), likes: num(p.like_count), comments: num(p.reply_count), shares: (num(p.retweet_count) || 0) + (num(p.quote_count) || 0), saves: num(p.bookmark_count) } });
    }
  }
}
