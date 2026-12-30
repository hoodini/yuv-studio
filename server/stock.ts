// Free stock media: B-roll, overlays, photos, music and sound effects from sources that allow use in videos.
//   Wikimedia Commons - real footage and photos of real things (a plane, a place, an event), no key; public domain,
//               CC BY and CC BY-SA, always with the credit
//   NASA      - space, flight and science footage and photos, no key, not under copyright
//   Openverse - CC-licensed images and audio, no key (credit the author where the licence asks for it)
//   Pexels    - videos and photos, free key (pexels.com/api), free to use, no credit required
//   Pixabay   - videos and images, free key (pixabay.com/api/docs), free to use, no credit required
// Searches go out from the studio (the keys never reach the browser) through fetchPublic, which sends each key only
// to its own host. Results are normalised to one shape; importing reuses the import-by-link job.
// Mixkit has no public API (its licence allows use, but not automated downloading), so it is offered as a link.
import { fetchPublic } from './fetchUrl';
import { loadSettings } from './settings';

export type StockSource = 'commons' | 'nasa' | 'inaturalist' | 'openverse' | 'pexels' | 'pixabay';
export type StockKind = 'video' | 'image' | 'audio';

export interface StockItem {
  id: string;
  source: StockSource;
  kind: StockKind;
  title: string;
  /** Small picture for the grid (for audio: the source's waveform or nothing). */
  thumb: string;
  /** A small video / audio to play on hover, when the source has one. */
  preview: string;
  /** The file to import: the best version up to 1080p. */
  url: string;
  width?: number;
  height?: number;
  duration?: number;
  creator: string;
  license: string;
  licenseUrl: string;
  pageUrl: string;
  /** One line to put in the video's description or credits; empty when the source needs none. */
  credit: string;
}

export const STOCK_SOURCES: Record<StockSource, { label: string; kinds: StockKind[]; needsKey: boolean; keyUrl: string; terms: string }> = {
  commons: { label: 'Wikimedia', kinds: ['video', 'image'], needsKey: false, keyUrl: '', terms: 'https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia' },
  nasa: { label: 'NASA', kinds: ['video', 'image'], needsKey: false, keyUrl: '', terms: 'https://www.nasa.gov/nasa-brand-center/images-and-media/' },
  inaturalist: { label: 'iNaturalist', kinds: ['image'], needsKey: false, keyUrl: '', terms: 'https://www.inaturalist.org/pages/terms' },
  openverse: { label: 'Openverse', kinds: ['image', 'audio'], needsKey: false, keyUrl: '', terms: 'https://openverse.org/terms' },
  pexels: { label: 'Pexels', kinds: ['video', 'image'], needsKey: true, keyUrl: 'https://www.pexels.com/api/new/', terms: 'https://www.pexels.com/license/' },
  pixabay: { label: 'Pixabay', kinds: ['video', 'image'], needsKey: true, keyUrl: 'https://pixabay.com/api/docs/#api_key', terms: 'https://pixabay.com/service/license-summary/' },
};

export function stockKey(source: StockSource) {
  const s = loadSettings().stock;
  if (source === 'pexels') return s.pexelsKey || process.env.PEXELS_API_KEY || '';
  if (source === 'pixabay') return s.pixabayKey || process.env.PIXABAY_API_KEY || '';
  return '';
}

async function getJson(url: string, headers: Record<string, string> = {}): Promise<any> {
  const host = new URL(url).host;
  // the key travels only to the host it belongs to, never along a redirect
  // A plain client name: Openverse answers 401 to requests without one. No user details go out.
  const ua = { 'user-agent': 'YUV-AI-Studio/1.0 (video editor)', accept: 'application/json' };
  const once = () => fetchPublic(url, 4_000_000, (u) => (u.host === host ? { ...ua, ...headers } : ua));
  let body: Buffer;
  try {
    ({ body } = await once());
  } catch (e: any) {
    // Openverse's image search times out now and then (502 / 503 / 504): one more try before giving up.
    if (!/answered 5\d\d|timed out/.test(String(e?.message))) throw e;
    try {
      ({ body } = await once());
    } catch (e2: any) {
      throw Object.assign(new Error(`${host} is slow or down right now (${String(e2?.message || e2).replace('The address answered ', '')}). Try again in a moment, or another source.`), { status: 502 });
    }
  }
  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    throw new Error('The stock service answered with something that is not JSON');
  }
}

// Openverse answers 401 to anonymous requests for more than 20 results per page.
const PER_PAGE = 20;

const plain = (html: unknown, n: number) =>
  String(html ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(amp|quot|#0?39|nbsp|lt|gt);/g, (_, x) => ({ amp: '&', quot: '"', nbsp: ' ', lt: '<', gt: '>' })[x as string] ?? "'")
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, n);

// Wikimedia answers about ten requests a minute from one computer, one at a time, and then says how long to wait. A
// person who searches is told so at once; a job that works on its own waits as long as it was asked to, but not past its own end (`until`, a time).
// Answers are kept for a day, so the same request does not go out twice.
const turns = new Map<string, Promise<unknown>>();
const kept = new Map<string, { at: number; data: any }>();
const DAY = 86_400_000;
function commonsJson(url: string, until: number): Promise<any> {
  const hit = kept.get(url);
  if (hit && Date.now() - hit.at < DAY) return Promise.resolve(hit.data);
  const host = new URL(url).host;
  const mine = (turns.get(host) || Promise.resolve()).then(async () => {
    const again = kept.get(url);
    if (again && Date.now() - again.at < DAY) return again.data;
    for (let k = 0; ; k++) {
      if (until && Date.now() > until) throw Object.assign(new Error('Out of time'), { status: 504 });
      try {
        const data = await getJson(url);
        if (!data?.error) kept.set(url, { at: Date.now(), data });
        if (kept.size > 400) kept.delete(kept.keys().next().value!);
        return data;
      } catch (e: any) {
        const wait = Math.min(65, (e?.retryAfter || 20) + 1) * 1000;
        if (e?.code !== 429 || k >= 2 || Date.now() + wait > until) throw e;
        await new Promise((ok) => setTimeout(ok, wait));
      }
    }
  });
  turns.set(host, mine.catch(() => {}).then(() => new Promise((ok) => setTimeout(ok, 250))));
  return mine;
}

/** The plain text of an encyclopedia article, by its title. */
export async function wikiText(title: string): Promise<{ title: string; url: string; text: string } | null> {
  const d = await commonsJson(`https://en.wikipedia.org/w/api.php?${new URLSearchParams({ format: 'json', formatversion: '2', action: 'query', prop: 'extracts', explaintext: '1', redirects: '1', titles: title.slice(0, 120) })}`, Date.now() + 60_000);
  const p = d?.query?.pages?.[0];
  return p?.extract ? { title: String(p.title), url: `https://en.wikipedia.org/wiki/${encodeURIComponent(String(p.title).replace(/ /g, '_'))}`, text: String(p.extract).slice(0, 200_000) } : null;
}

/** Real footage and photos of real things. Only licences that allow a video that is sold and edited. */
async function commons(kind: StockKind, q: string, page: number, until: number): Promise<StockItem[]> {
  const media = kind === 'video' ? 'filetype:video' : 'filetype:bitmap';
  const about = { action: 'query', format: 'json', prop: 'videoinfo', viprop: 'url|size|mime|extmetadata|derivatives', viurlwidth: '640' };
  const api = (host: 'commons.wikimedia' | 'en.wikipedia', p: Record<string, string>): Promise<any> => commonsJson(`https://${host}.org/w/api.php?${new URLSearchParams({ format: 'json', ...p })}`, until).catch((e: any) => ({ error: e?.message || 'failed' }));
  const pages = new Map<string, any>();
  const take = (d: any) => {
    for (const p of (Object.values(d?.query?.pages || {}) as any[]).sort((x, y) => (x.index || 0) - (y.index || 0))) if (p.videoinfo?.[0] && !pages.has(p.title)) pages.set(p.title, p);
  };
  const first = await api('commons.wikimedia', { ...about, generator: 'search', gsrsearch: `${q} ${media}`, gsrnamespace: '6', gsrlimit: String(PER_PAGE), gsroffset: String((page - 1) * PER_PAGE) });
  take(first);
  // Its open search is shared by the whole world and is often "too busy", and exact words find little. The second way is
  // steadier: Wikipedia knows what the words mean, and each subject has its own shelf of films ("Videos of cheetahs").
  if ((pages.size < 5 || kind === 'video') && page === 1) {
    const found = await api('en.wikipedia', { action: 'query', list: 'search', srsearch: q, srlimit: '2', srprop: '' });
    let subjects: string[] = (found?.query?.search || []).map((x: any) => String(x.title));
    // The title list answers even when the search does not: the longest beginning of the words that is a subject.
    for (const w of [q, q.split(/\s+/).slice(0, -1).join(' ')]) if (!subjects.length && w) subjects = ((await api('en.wikipedia', { action: 'opensearch', search: w, limit: '2', redirects: 'resolve' }))?.[1] || []).map(String);
    for (const name of subjects.slice(0, 2)) {
      const before = pages.size;
      const shelves = await api('commons.wikimedia', { action: 'opensearch', search: kind === 'video' ? `Videos of ${name}` : name, namespace: '14', limit: '1' });
      const shelf = shelves?.[1]?.[0];
      const open = (title: string) => api('commons.wikimedia', { ...about, generator: 'categorymembers', gcmtitle: title, gcmtype: 'file', gcmlimit: '50' }).then(take);
      if (shelf) await open(shelf);
      if (shelf && pages.size - before < 4) {
        const inner = await api('commons.wikimedia', { action: 'query', list: 'categorymembers', cmtitle: shelf, cmtype: 'subcat', cmlimit: '3' });
        for (const c of (inner?.query?.categorymembers || []).slice(0, 2)) await open(String(c.title));
      }
      if (pages.size - before < 4) take(await api('en.wikipedia', { ...about, generator: 'images', titles: name, gimlimit: '60' }));
      // The first subject is what was asked for. The second is a guess, for when the first has little.
      if (pages.size - before >= 6) break;
    }
    if (!pages.size && first?.error && found?.error) throw Object.assign(new Error('Wikimedia is busy right now. Try again in a moment, or another source.'), { status: 502 });
  }
  // What names the thing in its title comes first; the rest keep their order.
  const words = q.toLowerCase().split(/[^\p{L}\p{N}-]+/u).filter((w) => w.length > 2);
  const fits = (p: any) => words.filter((w) => String(p.title).toLowerCase().includes(w)).length;
  return [...pages.values()]
    .sort((a, b) => fits(b) - fits(a))
    .flatMap((p): StockItem[] => {
      const v = p.videoinfo?.[0];
      const m = v?.extmetadata || {};
      const bare = (u: string) => u.replace(/\?utm_.*$/, '');
      const license = plain(m.LicenseShortName?.value, 60);
      if (!v?.url || !/^(public domain|cc0|cc by(-sa)?( |$)|pdm|no restrictions)/i.test(license)) return [];
      // A copy up to 1080 lines, made by Wikimedia: the originals are often 4K, or in a format few programs open.
      const copies = (v.derivatives || []).filter((d: any) => /webm/.test(String(d.type || '')) && d.src && d.height && Math.min(d.width, d.height) <= 1080 && d.transcodekey);
      const best = copies.sort((a: any, b: any) => b.height * b.width - a.height * a.width)[0];
      const small = copies[copies.length - 1];
      if (kind === 'video' ? !/^(video|application\/ogg)/.test(String(v.mime)) : !/^image/.test(String(v.mime))) return [];
      if (kind === 'video' && !best && !/webm|mp4/.test(String(v.mime))) return [];
      if (kind === 'image' && !/jpe?g|png|webp/.test(String(v.mime))) return [];
      const title = String(p.title || '').replace(/^File:/, '').replace(/\.\w{3,4}$/, '').replace(/_/g, ' ').slice(0, 140);
      const creator = plain(m.Artist?.value, 80);
      return [
        {
          id: `commons:${p.pageid > 0 ? p.pageid : p.title}`,
          source: 'commons',
          kind,
          title,
          thumb: bare(v.thumburl || ''),
          preview: kind === 'video' ? bare(small?.src || '') : '',
          url: bare(kind === 'video' ? best?.src || v.url : v.width > 2600 && v.thumburl ? v.thumburl.replace(/\/(\d+)px-/, '/1920px-') : v.url),
          width: (kind === 'video' && best?.width) || v.width || undefined,
          height: (kind === 'video' && best?.height) || v.height || undefined,
          duration: v.duration || undefined,
          creator,
          license,
          licenseUrl: m.LicenseUrl?.value || '',
          pageUrl: v.descriptionurl || '',
          credit: `"${title}"${creator ? ` by ${creator}` : ''} (${license}) ${v.descriptionurl || ''}`.trim(),
        },
      ];
    });
}

async function nasa(kind: StockKind, q: string, page: number): Promise<StockItem[]> {
  const data = await getJson(`https://images-api.nasa.gov/search?${new URLSearchParams({ q, media_type: kind, page: String(page), page_size: '12' })}`);
  const rows: any[] = data?.collection?.items || [];
  const out = await Promise.all(
    rows.map(async (r): Promise<StockItem | null> => {
      const d = r.data?.[0] || {};
      try {
        // The files of an item are a list of their own.
        const files: string[] = ((await getJson(`https://images-api.nasa.gov/asset/${encodeURIComponent(d.nasa_id)}`))?.collection?.items || []).map((x: any) => encodeURI(decodeURI(String(x.href || ''))).replace(/^http:/, 'https:'));
        const pick = (...ends: string[]) => ends.map((e) => files.find((f) => f.toLowerCase().endsWith(e))).find(Boolean) || '';
        const url = kind === 'video' ? pick('~large.mp4', '~medium.mp4', '~orig.mp4', '~small.mp4') : pick('~large.jpg', '~medium.jpg', '~orig.jpg');
        if (!url) return null;
        const title = plain(d.title, 140);
        const pageUrl = `https://images.nasa.gov/details/${encodeURIComponent(d.nasa_id)}`;
        return { id: `nasa:${d.nasa_id}`, source: 'nasa', kind, title, thumb: pick('~medium.jpg', '~thumb.jpg', '~small.jpg', '.jpg') || String(r.links?.[0]?.href || '').replace(/^http:/, 'https:'), preview: kind === 'video' ? pick('~preview.mp4', '~mobile.mp4', '~small.mp4') : '', url, creator: 'NASA', license: 'Public domain (NASA)', licenseUrl: STOCK_SOURCES.nasa.terms, pageUrl, credit: `"${title}", NASA ${pageUrl}` };
      } catch {
        return null;
      }
    }),
  );
  return out.filter((x): x is StockItem => !!x);
}

/** Without this list the answer carries every comment and identification, megabytes of them. */
const INAT_FIELDS = '(id:!t,photos:(id:!t,url:!t,license_code:!t,attribution:!t,original_dimensions:(width:!t,height:!t)),taxon:(name:!t,preferred_common_name:!t),user:(name:!t,login:!t))';
/** Animals, plants and mushrooms, photographed by people in nature. Only photos that ask for nothing, or for a credit. */
async function inaturalist(q: string, page: number): Promise<StockItem[]> {
  const find = async (by: Record<string, string>): Promise<any[]> =>
    (await getJson(`https://api.inaturalist.org/v2/observations?${new URLSearchParams({ ...by, photo_license: 'cc0,cc-by', quality_grade: 'research', order_by: 'votes', page: String(page), per_page: String(PER_PAGE), fields: INAT_FIELDS })}`))?.results || [];
  // By the creature's name; a search of the words is only for when nobody carries that name.
  const named = await find({ taxon_name: q });
  const rows = named.length ? named : await find({ q });
  return rows.flatMap((o): StockItem[] => {
    // One photo of each animal: the rest of a series looks the same.
    const p = (o.photos || []).find((x: any) => /^cc(0|-by)$/.test(String(x.license_code)));
    const small = String(p?.url || '');
    if (!small.includes('/square.')) return [];
    const license = p.license_code === 'cc0' ? 'CC0' : 'CC BY';
    const name = [o.taxon?.preferred_common_name, o.taxon?.name].filter(Boolean).join(' · ');
    const title = plain(name || q, 140);
    const pageUrl = `https://www.inaturalist.org/observations/${Number(o.id) || ''}`;
    const { width, height } = p.original_dimensions || {};
    return [
      {
        id: `inaturalist:${p.id}`,
        source: 'inaturalist',
        kind: 'image',
        title,
        thumb: small.replace('/square.', '/medium.'),
        preview: '',
        url: small.replace('/square.', '/original.'),
        width: width || undefined,
        height: height || undefined,
        creator: plain(o.user?.name || o.user?.login, 80),
        license,
        licenseUrl: license === 'CC0' ? 'https://creativecommons.org/publicdomain/zero/1.0/' : 'https://creativecommons.org/licenses/by/4.0/',
        pageUrl,
        credit: `"${title}" ${plain(p.attribution, 160)} ${pageUrl}`,
      },
    ];
  });
}

async function openverse(kind: StockKind, q: string, page: number): Promise<StockItem[]> {
  if (kind === 'video') throw Object.assign(new Error('Openverse has images and audio. For videos, use Pexels or Pixabay (free key).'), { status: 400 });
  const ep = kind === 'image' ? 'images' : 'audio';
  const params = new URLSearchParams({ q, page: String(page), page_size: String(PER_PAGE), mature: 'false' });
  // Only licences that allow use in a video that may be commercial and edited.
  params.set('license_type', 'commercial,modification');
  const data = await getJson(`https://api.openverse.org/v1/${ep}/?${params}`);
  return (data.results || []).map((r: any): StockItem => {
    const lic = `${String(r.license || '').toUpperCase()}${r.license_version ? ` ${r.license_version}` : ''}`;
    const needsCredit = !/^(cc0|pdm)$/i.test(String(r.license || ''));
    return {
      id: `openverse:${r.id}`,
      source: 'openverse',
      kind,
      title: r.title || '',
      thumb: r.thumbnail || (kind === 'image' ? r.url : ''),
      preview: kind === 'audio' ? r.url : '',
      url: r.url,
      width: r.width || undefined,
      height: r.height || undefined,
      duration: r.duration ? r.duration / 1000 : undefined,
      creator: r.creator || '',
      license: lic,
      licenseUrl: r.license_url || '',
      pageUrl: r.foreign_landing_url || '',
      credit: needsCredit ? `"${r.title || 'Untitled'}" by ${r.creator || 'unknown'} (${lic}) ${r.foreign_landing_url || ''}`.trim() : '',
    };
  });
}

async function pexels(kind: StockKind, q: string, page: number, key: string): Promise<StockItem[]> {
  if (kind === 'audio') throw Object.assign(new Error('Pexels has videos and photos. For music and sounds, use Openverse or Pixabay.'), { status: 400 });
  const h = { authorization: key };
  if (kind === 'video') {
    const data = await getJson(`https://api.pexels.com/videos/search?${new URLSearchParams({ query: q, page: String(page), per_page: String(PER_PAGE) })}`, h);
    return (data.videos || []).map((v: any): StockItem => {
      const files: any[] = (v.video_files || []).filter((f: any) => f.link && /mp4/.test(f.file_type || 'mp4'));
      // the largest file up to 1080p tall (or wide, for vertical clips), else the smallest one there is
      const fits = files.filter((f) => Math.min(f.width || 0, f.height || 0) <= 1080).sort((a, b) => (b.width || 0) * (b.height || 0) - (a.width || 0) * (a.height || 0));
      const best = fits[0] || files.sort((a, b) => (a.width || 0) - (b.width || 0))[0];
      const small = [...files].sort((a, b) => (a.width || 0) - (b.width || 0))[0];
      return {
        id: `pexels:v${v.id}`,
        source: 'pexels',
        kind,
        title: String(v.url || '').split('/').filter(Boolean).pop()?.replace(/-\d+$/, '').replace(/-/g, ' ') || 'Pexels video',
        thumb: v.image || '',
        preview: small?.link || '',
        url: best?.link || '',
        width: best?.width || v.width,
        height: best?.height || v.height,
        duration: v.duration,
        creator: v.user?.name || '',
        license: 'Pexels License',
        licenseUrl: STOCK_SOURCES.pexels.terms,
        pageUrl: v.url || '',
        credit: '',
      };
    });
  }
  const data = await getJson(`https://api.pexels.com/v1/search?${new URLSearchParams({ query: q, page: String(page), per_page: String(PER_PAGE) })}`, h);
  return (data.photos || []).map(
    (p: any): StockItem => ({
      id: `pexels:p${p.id}`,
      source: 'pexels',
      kind,
      title: p.alt || 'Pexels photo',
      thumb: p.src?.medium || p.src?.small || '',
      preview: '',
      url: p.src?.large2x || p.src?.original || '',
      width: p.width,
      height: p.height,
      creator: p.photographer || '',
      license: 'Pexels License',
      licenseUrl: STOCK_SOURCES.pexels.terms,
      pageUrl: p.url || '',
      credit: '',
    }),
  );
}

async function pixabay(kind: StockKind, q: string, page: number, key: string): Promise<StockItem[]> {
  const base = { key, q, page: String(page), per_page: String(PER_PAGE), safesearch: 'true' };
  if (kind === 'video') {
    const data = await getJson(`https://pixabay.com/api/videos/?${new URLSearchParams(base)}`);
    return (data.hits || []).map((v: any): StockItem => {
      const vs = v.videos || {};
      const best = [vs.large, vs.medium, vs.small, vs.tiny].find((f: any) => f?.url && Math.min(f.width || 0, f.height || 0) <= 1080 && f.width) || vs.medium || vs.small;
      const small = vs.tiny?.url ? vs.tiny : vs.small;
      return {
        id: `pixabay:v${v.id}`,
        source: 'pixabay',
        kind,
        title: v.tags || 'Pixabay video',
        thumb: small?.thumbnail || vs.medium?.thumbnail || '',
        preview: small?.url || '',
        url: best?.url || '',
        width: best?.width,
        height: best?.height,
        duration: v.duration,
        creator: v.user || '',
        license: 'Pixabay Content License',
        licenseUrl: STOCK_SOURCES.pixabay.terms,
        pageUrl: v.pageURL || '',
        credit: '',
      };
    });
  }
  if (kind === 'audio') throw Object.assign(new Error("Pixabay's music has no public API. Use Openverse for music and sounds, or download from pixabay.com/music and drop the file in."), { status: 400 });
  const data = await getJson(`https://pixabay.com/api/?${new URLSearchParams({ ...base, image_type: 'all' })}`);
  return (data.hits || []).map(
    (p: any): StockItem => ({
      id: `pixabay:p${p.id}`,
      source: 'pixabay',
      kind,
      title: p.tags || 'Pixabay image',
      thumb: p.webformatURL || p.previewURL || '',
      preview: '',
      url: p.largeImageURL || p.webformatURL || '',
      width: p.imageWidth,
      height: p.imageHeight,
      creator: p.user || '',
      license: 'Pixabay Content License',
      licenseUrl: STOCK_SOURCES.pixabay.terms,
      pageUrl: p.pageURL || '',
      credit: '',
    }),
  );
}

export async function searchStock(source: StockSource, kind: StockKind, q: string, page = 1, until = 0): Promise<{ items: StockItem[]; source: StockSource; kind: StockKind }> {
  if (!STOCK_SOURCES[source]) throw Object.assign(new Error(`Unknown source "${source}"`), { status: 400 });
  if (!['video', 'image', 'audio'].includes(kind)) throw Object.assign(new Error(`Unknown kind "${kind}"`), { status: 400 });
  const query = q.trim().slice(0, 100);
  if (!query) throw Object.assign(new Error('Type what to search for'), { status: 400 });
  const pg = Math.max(1, Math.min(50, Math.floor(page) || 1));
  const key = stockKey(source);
  if (STOCK_SOURCES[source].needsKey && !key) throw Object.assign(new Error(`${STOCK_SOURCES[source].label} needs a free API key. Get one at ${STOCK_SOURCES[source].keyUrl} and paste it in the Stock tab settings.`), { status: 400, code: 'needs_key' });
  const items = source === 'commons' ? await commons(kind, query, pg, until) : source === 'nasa' ? await nasa(kind, query, pg) : source === 'inaturalist' ? await inaturalist(query, pg) : source === 'openverse' ? await openverse(kind, query, pg) : source === 'pexels' ? await pexels(kind, query, pg, key) : await pixabay(kind, query, pg, key);
  return { items: items.filter((i) => i.url), source, kind };
}

/** Which sources can be used right now, and where to get a key for the others. */
export function stockStatus() {
  return Object.entries(STOCK_SOURCES).map(([id, s]) => {
    const key = stockKey(id as StockSource);
    return { id, label: s.label, kinds: s.kinds, needsKey: s.needsKey, hasKey: !!key, keyHint: key ? `…${key.slice(-4)}` : '', keyUrl: s.keyUrl, terms: s.terms };
  });
}
