// Mobile mode: the studio on a phone, for one job done well. One path: pick a video, it uploads in pieces (resumable),
// one question ("captions only" first, or "edit it for me"), then the finished video with one button to save it. Fixing a
// word, another look, a request in words and the shape to save in are tabs behind it; everything rarer is under
// "more". The heavy work runs on the computer that hosts the studio; the phone is the remote.
import { guardLeave } from '../actions';
import { A11yButton } from '../components/A11yPanel';
import { ErrorNote } from '../components/ErrorNote';
import { ReadyNote } from '../components/Setup';
import { useMe } from '../me';
import { playback, usePlayhead } from '../playback';
import { BookOpen, ArrowLeft, Captions, Check, ChevronDown, Download, Film, FolderOpen, Images, LayoutDashboard, TrendingUp, Loader2, MessageCircle, Monitor, MoreHorizontal, Palette, RectangleHorizontal, RectangleVertical, RotateCcw, Scissors, Send, Share2, Sparkles, Square, Upload, X } from 'lucide-react';
import { GuideDialog } from '../components/Guide';
import { useEffect, useRef, useState } from 'react';
import { CAPTION_LANGS, CAPTION_PRESETS, EXPORT_PRESETS } from '../../shared/presets';
import type { Job, Project } from '../../shared/types';
import { projectDuration } from '../../shared/types';
import { isFileName, dayName, nameDir, niceName } from '../../shared/names';
import { type Unfinished, type Uploaded, api, uploadChunked } from '../api';
import { exportStageText } from '../exportStage';
import { AgentFx } from '../components/AgentFx';
import { AgentTab } from '../components/AgentTab';
import { Stage } from '../components/Stage';
import { connectEvents, flushSave, useStore } from '../store';
import { pro } from '../proSlot';
import { takeShared } from './share';
import './mobile.css';

type L2 = { he: string; en: string };
const S = {
  newVideo: { he: 'להעלות סרטון', en: 'Upload a video' },
  newHint: { he: 'בוחרים סרטון, ואז בוחרים: רק כתוביות, או עריכה מלאה.', en: 'Pick a video, then choose: only captions, or a full edit.' },
  uploaded: { he: 'לבחור סרטון שכבר העליתי', en: 'Use a video I already uploaded' },
  recent: { he: 'הסרטונים שלי', en: 'My videos' },
  none: { he: 'עוד אין סרטונים.', en: 'No videos yet.' },
  uploading: { he: 'מעלה', en: 'Uploading' },
  preparing: { he: 'מכין את הסרטון', en: 'Preparing the video' },
  cancel: { he: 'ביטול', en: 'Cancel' },
  captions: { he: 'כתוביות', en: 'Captions' },
  style: { he: 'עיצוב', en: 'Style' },
  agent: { he: 'לבקש', en: 'Ask' },
  export: { he: 'שמירה', en: 'Save' },
  speech: { he: 'באיזו שפה מדברים?', en: 'Which language is spoken?' },
  auto: { he: 'שהסטודיו יזהה', en: 'Let the studio detect it' },
  hebrew: { he: 'עברית', en: 'Hebrew' },
  english: { he: 'אנגלית', en: 'English' },
  captionsIn: { he: 'באיזו שפה הכתוביות?', en: 'Captions in which language?' },
  sameLang: { he: 'אותה שפה', en: 'Same language' },
  make: { he: 'להוסיף כתוביות', en: 'Add captions' },
  silences: { he: 'לחתוך שתיקות', en: 'Cut the silences' },
  silencesDone: { he: 'השתיקות נחתכו', en: 'Silences removed' },
  edit: { he: 'יש טעות במילה? לוחצים עליה ומתקנים.', en: 'A wrong word? Tap it and fix it.' },
  translate: { he: 'לתרגם ל', en: 'Translate to' },
  translateGo: { he: 'לתרגם', en: 'Translate' },
  again: { he: 'יצירה מחדש', en: 'Make again' },
  srt: { he: 'להוריד את הטקסט', en: 'Download the text' },
  pickLook: { he: 'איך הכתוביות ייראו? לוחצים, ורואים מיד בסרטון.', en: 'Pick a look for the captions. It shows in the preview right away.' },
  noCaptions: { he: 'כאן בוחרים איך הכתוביות נראות. עוד אין כתוביות בסרטון.', en: 'This is where you choose how captions look. The video has none yet.' },
  where: { he: 'לאן הסרטון?', en: 'Where is it going?' },
  more: { he: 'עוד אפשרויות', en: 'More options' },
  another: { he: 'לשמור בצורה אחרת', en: 'Save in another shape' },
  reshaped: { he: 'הצורה השתנתה. ככה הסרטון ייראה.', en: 'The shape has changed. This is how it will look.' },
  start: { he: 'שמירה לטלפון', en: 'Save to phone' },
  exporting: { he: 'שומר', en: 'Saving' },
  ready: { he: 'הסרטון מוכן', en: 'Your video is ready' },
  download: { he: 'הורדה', en: 'Download' },
  fetching: { he: 'מוריד לטלפון', en: 'Downloading to the phone' },
  saveGallery: { he: 'שמירה בגלריה', en: 'Save to gallery' },
  saveIosHint: { he: 'בחלון שנפתח בוחרים "שמירת סרטון".', en: 'In the sheet that opens, choose "Save Video".' },
  savedIos: { he: 'אם בחרתם "שמירת סרטון", הסרטון נמצא בתמונות.', en: 'If you chose "Save Video", it is in Photos.' },
  downloading: { he: 'ההורדה התחילה. הסרטון נשמר בתיקיית ההורדות ומופיע בגלריה.', en: 'The download started. The video goes to Downloads and shows in your gallery.' },
  downloadAgain: { he: 'הורדה שוב', en: 'Download again' },
  share: { he: 'שיתוף (וואטסאפ ועוד)', en: 'Share (WhatsApp and more)' },
  fullEditor: { he: 'לעורך המלא (מתאים למחשב)', en: 'Full editor (made for a computer)' },
  sharedAsk: { he: 'לערוך את הסרטון ששיתפתם?', en: 'Edit the video you shared?' },
  sharedYes: { he: 'העלאה ועריכה', en: 'Upload and edit' },
  pickedAsk: { he: 'זה הסרטון להעלות?', en: 'Upload this video?' },
  pickOther: { he: 'בחירת קובץ אחר', en: 'Choose another file' },
  install: { he: 'אפשר להוסיף את הסטודיו למסך הבית מתפריט הדפדפן.', en: 'Add the studio to your home screen from the browser menu.' },
} satisfies Record<string, L2>;

/** Where a video goes, by its shape. Reels, TikTok, Shorts and WhatsApp take the same file, so they are one choice. */
const SHAPES: { id: string; icon: typeof Square; label: L2; sub: L2 }[] = [
  { id: 'reels', icon: RectangleVertical, label: { he: 'לאורך', en: 'Tall' }, sub: { he: 'רילס, טיקטוק, שורטס, סטורי, וואטסאפ', en: 'Reels, TikTok, Shorts, Stories, WhatsApp' } },
  { id: 'youtube', icon: RectangleHorizontal, label: { he: 'לרוחב', en: 'Wide' }, sub: { he: 'יוטיוב, מחשב, טלוויזיה', en: 'YouTube, a computer, a TV' } },
  { id: 'square', icon: Square, label: { he: 'ריבוע', en: 'Square' }, sub: { he: 'פוסט בפייסבוק או בלינקדאין', en: 'A Facebook or LinkedIn post' } },
];

function useL() {
  const lang = useStore((s) => s.lang);
  return { lang, he: lang === 'he', t: (k: keyof typeof S) => S[k][lang === 'he' ? 'he' : 'en'] };
}

/** Wait for a job; long-polls, so it also works after the phone sleeps (an event stream may have dropped). */
async function waitJob(job: Job, onUpdate: (j: Job) => void): Promise<Job> {
  let j = job;
  onUpdate(j);
  while (j.status === 'running' || j.status === 'queued') {
    try {
      const res = await fetch(`/api/jobs/${j.id}?wait=1`);
      if (res.ok) j = await res.json();
      else if (res.status === 404) throw Object.assign(new Error('Job not found'), { gone: true });
      else await new Promise((r) => setTimeout(r, 2000));
    } catch (e: any) {
      if (e?.gone) throw e;
      await new Promise((r) => setTimeout(r, 2000));
    }
    onUpdate(j);
  }
  if (j.status === 'error') throw new Error(j.error || 'Failed');
  return j;
}

function Progress({ label, value, onCancel }: { label: string; value: number; onCancel?: () => void }) {
  const { t } = useL();
  return (
    <div className="m-progress" role="status">
      <div className="m-progress-row">
        <Loader2 size={18} className="spin" />
        <span dir="auto">{label}</span>
        <b>{Math.round(value * 100)}%</b>
      </div>
      <div className="m-bar">
        <i style={{ width: `${Math.max(2, value * 100)}%` }} />
      </div>
      {onCancel && (
        <button className="m-link" onClick={onCancel}>
          <X size={16} /> {t('cancel')}
        </button>
      )}
    </div>
  );
}

/** iPhone and iPad (an iPad asks for the desktop site, so it reports a Mac with a touch screen). */
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** Start saving a finished export as a file. */
function saveLink(url: string, name: string) {
  const a = document.createElement('a');
  a.href = `${url}?dl=1`;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Download a file into memory, reporting progress (0-1) and megabytes. */
async function fetchFile(url: string, name: string, onProgress: (value: number, mb: string) => void): Promise<File> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`${res.status}`);
  const total = Number(res.headers.get('content-length')) || 0;
  const reader = res.body.getReader();
  const parts: BlobPart[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    onProgress(total ? got / total : 0, `${(got / 1048576).toFixed(0)}${total ? ` / ${(total / 1048576).toFixed(0)}` : ''} MB`);
  }
  return new File(parts, name, { type: 'video/mp4' });
}

function useDesktop() {
  return () => {
    try {
      // For this visit only: a phone always comes back to the simple screen (main.tsx).
      sessionStorage.setItem('studio.ui', 'desktop');
    } catch {}
    const id = new URLSearchParams(location.search).get('project');
    location.href = id ? `/?project=${encodeURIComponent(id)}` : '/';
  };
}

/** The chosen file before it goes up: a playable preview, its name and size, and an explicit button to upload. */
function PickedFile({ file, ask, onUpload, onOther, onCancel }: { file: File; ask: string; onUpload: () => void; onOther: () => void; onCancel: () => void }) {
  const { t } = useL();
  const [url, setUrl] = useState('');
  const [dur, setDur] = useState(0);
  useEffect(() => {
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  const audio = file.type.startsWith('audio/');
  const mins = dur ? `${Math.floor(dur / 60)}:${String(Math.round(dur % 60)).padStart(2, '0')} · ` : '';
  return (
    <div className="m-picked">
      <p className="m-picked-ask">{ask}</p>
      {url &&
        (audio ? (
          <audio className="m-picked-media" src={url} controls preload="metadata" onLoadedMetadata={(e) => setDur(e.currentTarget.duration || 0)} />
        ) : (
          <video className="m-picked-media" src={url} controls playsInline muted preload="metadata" onLoadedMetadata={(e) => setDur(e.currentTarget.duration || 0)} />
        ))}
      <p className="m-picked-meta" dir="auto">
        <b dir="auto">{file.name}</b>
        <span dir="ltr">
          {mins}
          {(file.size / 1048576).toFixed(file.size < 10485760 ? 1 : 0)} MB
        </span>
      </p>
      <button className="m-cta" onClick={onUpload}>
        <Upload size={20} /> {t('sharedYes')}
      </button>
      <div className="m-picked-row">
        <button className="m-link" onClick={onOther}>
          <FolderOpen size={16} /> {t('pickOther')}
        </button>
        <button className="m-link" onClick={onCancel}>
          <X size={16} /> {t('cancel')}
        </button>
      </div>
    </div>
  );
}

// ---------- home: new video + recent projects ----------

function Home({ onOpen }: { onOpen: (id: string) => void }) {
  const { t, he, lang } = useL();
  const [list, setList] = useState<{ id: string; name: string; createdAt?: string; updatedAt: string; clips: number }[] | null>(null);
  const [up, setUp] = useState<{ label: string; value: number } | null>(null);
  const [error, setError] = useState('');
  const owner = useMe((s) => s.owner);
  const [more, setMore] = useState(false);
  /** A file picked from the gallery or shared to the studio: shown first, uploaded only after a tap. */
  const [pending, setPending] = useState<{ file: File; from: 'pick' | 'share' } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const toDesktop = useDesktop();
  const [reel, setReel] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [dashboard, setDashboard] = useState(false);
  const [guide, setGuide] = useState(() => new URLSearchParams(location.search).has('guide'));
  const [results, setResults] = useState(() => new URLSearchParams(location.search).has('results'));
  /** A new project being filled from Google Photos (its id), while the picker and downloads run. */
  const [gp, setGp] = useState('');
  const fromGoogle = async () => {
    setError('');
    try {
      setGp((await api.create(he ? 'מגוגל פוטוס' : 'From Google Photos')).id);
    } catch (e: any) {
      setError(String(e.message || e));
    }
  };
  /** The picks are in: on the timeline in their order, and the project asks what to do with them, like any upload. */
  const gpDone = async (ids: string[]) => {
    const id = gp;
    setGp('');
    for (const assetId of ids.filter(Boolean)) await api.op(id, 'add_clip', { assetId }).catch(() => {});
    onOpen(id);
  };
  /** Cancelled before anything came in: the empty project goes away. */
  const gpCancel = async () => {
    const id = gp;
    setGp('');
    const p = await api.load(id).catch(() => null);
    if (p && !p.assets.length) await api.remove(id).catch(() => {});
  };

  /** Videos that already came up: any of them can be worked on again with no upload. */
  const [ups, setUps] = useState<{ videos: Uploaded[]; unfinished: Unfinished[] }>({ videos: [], unfinished: [] });
  const [again, setAgain] = useState(false);
  const loadUps = () => void api.uploaded().then(setUps).catch(() => {});
  /** A new project's name, that no other project has. */
  const nameFor = (own: string) => {
    // A name the camera made up tells nobody which video it is: the day and the hour do.
    const name = isFileName(own) ? dayName(new Date(), he) : own;
    const taken = new Set((list || []).map((x) => x.name));
    let title = name;
    for (let n = 2; taken.has(title); n++) title = `${name} (${n})`;
    return title;
  };
  const reuse = async (v: Uploaded) => {
    setError('');
    let made = '';
    try {
      setUp({ label: t('preparing'), value: 1 });
      made = (await api.create(nameFor(v.name.replace(/\.[^.]+$/, '').slice(0, 60)))).id;
      const a = await api.reuse(made, v);
      await api.op(made, 'add_clip', { assetId: a.id });
      onOpen(made);
    } catch (e: any) {
      if (made) await api.remove(made).catch(() => {});
      setError(String(e.message || e));
      setUp(null);
    }
  };
  const drop = async (u: Unfinished) => {
    setUps((x) => ({ ...x, unfinished: x.unfinished.filter((y) => y.id !== u.id) }));
    await api.dropUpload(u.id).catch(() => {});
  };

  const start = async (files: File[]) => {
    setError('');
    abort.current = new AbortController();
    const free = guardLeave();
    let made = '';
    try {
      setUp({ label: t('uploading'), value: 0 });
      const p = await api.create(nameFor(files[0].name.replace(/\.[^.]+$/, '').slice(0, 60)));
      made = p.id;
      const all = files.reduce((n, f) => n + f.size, 0);
      let before = 0;
      for (const [i, file] of files.entries()) {
        const part = files.length > 1 ? ` ${i + 1} ${he ? 'מתוך' : 'of'} ${files.length}` : '';
        const a = await uploadChunked(p.id, file, (sent) => setUp({ label: `${t('uploading')}${part}`, value: Math.min(0.99, (before + sent) / all) }), abort.current.signal, i === 0);
        made = '';
        before += file.size;
        if (i === files.length - 1) setUp({ label: t('preparing'), value: 1 });
        await api.op(p.id, 'add_clip', { assetId: a.id });
      }
      setUp(null);
      onOpen(p.id);
    } catch (e: any) {
      setUp(null);
      // A file that did not come in leaves no empty project behind.
      if (made) await api.remove(made).catch(() => {});
      else void api.projects().then(setList).catch(() => {});
      loadUps();
      if (e.message !== 'Cancelled') setError(String(e.message || e));
    } finally {
      free();
    }
  };
  /** Automatic edits that are running, by the project they were started on: the list says so, and learns when they end. */
  const [editing, setEditing] = useState<Record<string, number>>({});
  useEffect(() => {
    let off = false;
    let had = false;
    const look = async () => {
      const js = document.hidden ? null : await fetch('/api/jobs').then((r) => (r.ok ? (r.json() as Promise<Job[]>) : null)).catch(() => null);
      if (off || !js) return;
      const now = Object.fromEntries(js.filter((j) => j.auto && j.status === 'running').map((j) => [j.auto!, j.progress]));
      setEditing(now);
      const any = Object.keys(now).length > 0;
      if (had && !any) void api.projects().then((l) => !off && setList(l)).catch(() => {});
      had = any;
    };
    void look();
    const timer = setInterval(look, 5000);
    return () => {
      off = true;
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    void api.projects().then(setList).catch((e) => setError(String(e.message)));
    loadUps();
    // A video shared to the studio from the phone's gallery (Android share sheet, see public/sw.js).
    // It waits for a tap: a file that arrives from outside is never uploaded without the user saying so.
    if (new URLSearchParams(location.search).has('shared'))
      void takeShared().then((f) => {
        history.replaceState(null, '', '/?m=1');
        if (f) setPending({ file: f, from: 'share' });
      });
  }, []);

  return (
    <div className="m-screen">
      <header className="m-top">
        <div className="m-brand">
          <img src="/brand/mark-128.png" alt="" width={30} height={30} />
          <b>YUV.AI</b>
          <span>STUDIO</span>
        </div>
        <A11yButton className="m-chip" phone />
        <button className="m-chip" onClick={() => useStore.setState({ lang: he ? 'en' : 'he' })} aria-label="Language">
          {he ? 'EN' : 'עב'}
        </button>
      </header>

      {error && <ErrorNote error={error} jump />}
      {pro && <ReadyNote />}
      <section className="m-hero">
        <input
          ref={input}
          type="file"
          accept="video/*,audio/*"
          multiple
          hidden
          onChange={(e) => {
            const f = [...(e.target.files || [])];
            e.target.value = '';
            // Picking the file is the choice: it goes up right away (only a file shared from outside asks first).
            if (f.length) (setPending(null), void start(f));
          }}
        />
        {up ? (
          <Progress label={up.label} value={up.value} onCancel={up.value < 1 ? () => abort.current?.abort() : undefined} />
        ) : pending ? (
          <PickedFile
            file={pending.file}
            ask={t('sharedAsk')}
            onUpload={() => (setPending(null), void start([pending.file]))}
            onOther={() => input.current?.click()}
            onCancel={() => setPending(null)}
          />
        ) : (
          <>
            {!gp && (
              <>
                <button className="m-cta" onClick={() => input.current?.click()}>
                  <Upload size={22} /> {t('newVideo')}
                </button>
                <p className="m-hint">{t('newHint')}</p>
                {ups.unfinished.slice(0, 1).map((u) => (
                  <div key={u.id} className="m-cut" role="status">
                    <b>{he ? `העלאה נקטעה ב-${Math.round((u.received / u.size) * 100)}%` : `An upload stopped at ${Math.round((u.received / u.size) * 100)}%`}</b>
                    <p className="m-hint">{he ? 'בוחרים שוב את אותו סרטון, והיא ממשיכה מאותו מקום.' : 'Pick the same video again and it carries on from there.'}</p>
                    <div className="m-inline">
                      <button className="m-btn" onClick={() => input.current?.click()}>
                        {he ? 'להמשיך' : 'Carry on'}
                      </button>
                      <button className="m-link" onClick={() => void drop(u)}>
                        {he ? 'לא צריך' : 'Not needed'}
                      </button>
                    </div>
                  </div>
                ))}
                {ups.videos.length > 0 && (
                  <button className="m-opt" onClick={() => setAgain(!again)} aria-expanded={again}>
                    <RotateCcw size={20} /> {t('uploaded')}
                  </button>
                )}
                {again && (
                  <div className="m-ups">
                    {ups.videos.map((v) => (
                      <button key={`${v.projectId}.${v.assetId}`} onClick={() => void reuse(v)}>
                        <img src={v.thumb} alt="" loading="lazy" />
                        <span>
                          <b dir="auto">{niceName(v.name.replace(/\.[^.]+$/, ''), v.addedAt, he)}</b>
                          <small dir="ltr">{`${Math.floor(v.duration / 60)}:${String(Math.floor(v.duration % 60)).padStart(2, '0')}`}</small>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
            {pro?.GooglePhotosImport && gp && (
              <div className="m-gp">
                <pro.GooglePhotosImport projectId={gp} onImported={(ids) => void gpDone(ids)} />
                <button className="m-link" onClick={() => void gpCancel()}>
                  {t('cancel')}
                </button>
              </div>
            )}
            {pro && !gp && (
              // What a first video does not need waits behind one row.
              <button className="m-link m-more" onClick={() => setMore(!more)} aria-expanded={more}>
                {t('more')} <ChevronDown size={18} className={`nav-more${more ? ' open' : ''}`} />
              </button>
            )}
            {more && !gp && pro?.GooglePhotosImport && (
              <button className="m-opt" onClick={() => void fromGoogle()}>
                <Images size={20} /> {he ? 'להביא מגוגל תמונות' : 'Bring from Google Photos'}
              </button>
            )}
            {more && !gp && pro && (
              <button className="m-opt" onClick={() => setReel(true)}>
                <Sparkles size={20} /> {he ? 'סרטון מהרבה תמונות וסרטונים' : 'A video from many photos and clips'}
              </button>
            )}
            {more && !gp && owner && pro?.PublishCenter && (
              <button className="m-opt" onClick={() => setPublishing(true)}>
                <Send size={20} /> {he ? 'לפרסם ברשתות' : 'Publish to social networks'}
              </button>
            )}
            {more && !gp && owner && pro?.Results && (
              <button className="m-opt" data-track="m.results" onClick={() => setResults(true)}>
                <TrendingUp size={20} /> {he ? 'איך הסרטונים הצליחו' : 'How the videos did'}
              </button>
            )}
            {more && !gp && owner && pro?.Dashboard && (
              <button className="m-opt" onClick={() => setDashboard(true)}>
                <LayoutDashboard size={20} /> {he ? 'לקוחות ועלויות' : 'Customers and costs'}
              </button>
            )}
          </>
        )}
      </section>

      <section className="m-section">
        <h2 className="m-kicker">{t('recent')}</h2>
        {list === null ? (
          <Loader2 className="spin" />
        ) : list.length ? (
          <div className="m-list">
            {list.slice(0, 30).map((p) => (
              <button key={p.id} className="m-row" onClick={() => onOpen(p.id)}>
                {p.id in editing ? <Loader2 size={20} className="spin" /> : <Film size={20} aria-hidden="true" />}
                <span>
                  <b dir={nameDir(p.name)}>{niceName(p.name, p.createdAt || p.updatedAt, he)}</b>
                  <small>{p.id in editing ? `${he ? 'בעריכה' : 'Being edited'} · ${Math.round(editing[p.id] * 100)}%` : new Date(p.updatedAt).toLocaleDateString(lang === 'he' ? 'he-IL' : 'en-US', { day: 'numeric', month: 'long' })}</small>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <p className="m-hint">{t('none')}</p>
        )}
      </section>

      {reel && pro && <pro.ReelWizard onClose={() => setReel(false)} onDone={onOpen} />}
      {publishing && pro?.PublishCenter && <pro.PublishCenter onClose={() => setPublishing(false)} />}
      {dashboard && pro?.Dashboard && <pro.Dashboard onClose={() => setDashboard(false)} onOpen={onOpen} />}
      {results && pro?.Results && <pro.Results onClose={() => setResults(false)} onOpen={onOpen} />}
      {guide && (
        <GuideDialog
          phone
          onClose={() => setGuide(false)}
          open={{
            publish: owner && pro?.PublishCenter ? () => setPublishing(true) : undefined,
            results: owner && pro?.Results ? () => setResults(true) : undefined,
            costs: owner && pro?.Dashboard ? () => setDashboard(true) : undefined,
          }}
        />
      )}
      <footer className="m-foot">
        <button className="m-link" onClick={() => setGuide(true)}>
          <BookOpen size={16} /> {he ? 'מדריך ומה חדש' : "Guide and what's new"}
        </button>
        <button className="m-link" onClick={toDesktop}>
          <Monitor size={16} /> {t('fullEditor')}
        </button>
        <p className="m-hint">{t('install')}</p>
      </footer>
    </div>
  );
}

// ---------- the project: preview + captions / style / agent / export ----------

/** `begin`: captions were chosen on the way in, so they are made at once. */
function CaptionsPanel({ project, begin, onSave, onEdit }: { project: Project; begin?: boolean; onSave: () => void; /** Also cut, pictures, music. */ onEdit?: () => void }) {
  const { t, he } = useL();
  const reload = useStore((s) => s.reload);
  const [speech, setSpeech] = useState<'auto' | 'he' | 'en'>(he ? 'he' : 'auto');
  const [to, setTo] = useState('');
  const [tr, setTr] = useState('en');
  const [busy, setBusy] = useState<{ label: string; value: number } | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [more, setMore] = useState(false);
  const track = project.tracks.find((x) => x.kind === 'caption' && x.clips.length);
  const lines = track ? [...track.clips].sort((a, b) => a.start - b.start) : [];
  const run = async (label: string, start: () => Promise<Job>) => {
    setError('');
    setNote('');
    try {
      await flushSave();
      await waitJob(await start(), (j) => setBusy({ label, value: j.progress || 0 }));
      await reload();
    } catch (e: any) {
      setError(String(e.message || e));
    } finally {
      setBusy(null);
    }
  };
  const make = () => run(he ? 'מוסיף כתוביות' : 'Adding captions', () => api.captions(project.id, { language: speech, preset: 'glass', ...(to ? { translateTo: to } : {}) }));
  const begun = useRef(false);
  useEffect(() => {
    if (begun.current || track) return;
    begun.current = true;
    // Left while they were being made, and came back: that work is shown, not started again.
    void fetch('/api/jobs')
      .then((r) => r.json())
      .then((js: Job[]) => js.find((j) => j.kind === 'captions' && j.projectId === project.id && j.status === 'running'))
      .catch(() => undefined)
      .then((j) => (j ? run(he ? 'מוסיף כתוביות' : 'Adding captions', async () => j) : begin ? make() : undefined));
  }, []);
  const silences = async () => {
    setError('');
    try {
      setBusy({ label: t('silences'), value: 0.5 });
      await flushSave();
      await api.silences(project.id, {});
      await reload();
      setNote(t('silencesDone'));
    } catch (e: any) {
      setError(String(e.message || e));
    } finally {
      setBusy(null);
    }
  };
  const save = async (clipId: string, text: string, old: string) => {
    if (text.trim() === old.trim()) return;
    try {
      await api.op(project.id, 'update_clip', { clipId, patch: { text: text.trim() } });
      await reload();
    } catch (e: any) {
      setError(String(e.message || e));
    }
  };
  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const langs = Object.entries(CAPTION_LANGS);

  if (busy) return <Progress label={busy.label} value={busy.value} />;
  return (
    <div className="m-panel">
      {error && <ErrorNote error={error} jump />}
      {!track ? (
        <>
          <button className="m-cta" onClick={make}>
            <Sparkles size={20} /> {t('make')}
          </button>
          <button className="m-link m-more" onClick={() => setMore(!more)} aria-expanded={more}>
            {he ? 'שפה אחרת, או תרגום' : 'Another language, or a translation'} <ChevronDown size={18} className={`nav-more${more ? ' open' : ''}`} />
          </button>
          {more && (
            <>
              <label className="m-field">
                <span>{t('speech')}</span>
                <select value={speech} onChange={(e) => setSpeech(e.target.value as any)}>
                  <option value="auto">{t('auto')}</option>
                  <option value="he">{t('hebrew')}</option>
                  <option value="en">{t('english')}</option>
                </select>
              </label>
              <label className="m-field">
                <span>{t('captionsIn')}</span>
                <select value={to} onChange={(e) => setTo(e.target.value)}>
                  <option value="">{t('sameLang')}</option>
                  {langs.map(([id, l]) => (
                    <option key={id} value={id}>
                      {he ? l.he : l.name}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
        </>
      ) : (
        <>
          <div className="m-fix">
            <p className="m-hint">{t('edit')}</p>
            <button className="m-chip m-next" onClick={onSave}>
              <Download size={18} /> {t('start')}
            </button>
          </div>
          <div className="m-lines">
            {lines.map((c) => (
              <label key={c.id} className="m-line">
                <small dir="ltr">{fmt(c.start)}</small>
                <textarea dir="auto" rows={1} defaultValue={c.text || ''} onBlur={(e) => void save(c.id, e.target.value, c.text || '')} />
              </label>
            ))}
          </div>
          {onEdit && (
            <button className="m-opt" onClick={onEdit}>
              <Sparkles size={20} /> {he ? 'להוסיף גם עריכה, תמונות ומוזיקה' : 'Also add cuts, pictures and music'}
            </button>
          )}
          <button className="m-link m-more" onClick={() => setMore(!more)} aria-expanded={more}>
            {t('more')} <ChevronDown size={18} className={`nav-more${more ? ' open' : ''}`} />
          </button>
          {more && (
            <>
              <div className="m-inline">
                <select value={tr} onChange={(e) => setTr(e.target.value)} aria-label={t('translate')}>
                  {langs.map(([id, l]) => (
                    <option key={id} value={id}>
                      {t('translate')}
                      {he ? l.he : ` ${l.name}`}
                    </option>
                  ))}
                </select>
                <button className="m-btn" onClick={() => run(t('translateGo'), () => api.translateCaptions(project.id, { to: tr, trackId: track.id }))}>
                  {t('translateGo')}
                </button>
              </div>
              <div className="m-inline">
                <button className="m-btn" onClick={silences}>
                  <Scissors size={18} /> {t('silences')}
                </button>
                <a className="m-btn" href={`/api/projects/${project.id}/captions.srt`} download>
                  <Download size={18} /> {t('srt')}
                </a>
              </div>
            </>
          )}
        </>
      )}
      {note && <p className="m-ok">{note}</p>}
    </div>
  );
}

function StylePanel({ project, onMake }: { project: Project; onMake: () => void }) {
  const { t, he } = useL();
  const reload = useStore((s) => s.reload);
  const [busy, setBusy] = useState('');
  const track = project.tracks.find((x) => x.kind === 'caption' && x.clips.length);
  if (!track)
    return (
      <div className="m-panel">
        <p className="m-hint">{t('noCaptions')}</p>
        <button className="m-cta" onClick={onMake}>
          <Captions size={20} /> {t('make')}
        </button>
      </div>
    );
  const pick = async (id: string) => {
    setBusy(id);
    try {
      await api.op(project.id, 'set_caption_style', { trackId: track.id, preset: id });
      await reload();
    } finally {
      setBusy('');
    }
  };
  return (
    <div className="m-panel">
      <p className="m-hint">{t('pickLook')}</p>
      <div className="m-grid">
        {CAPTION_PRESETS.map((p) => {
          const st = p.style || {};
          return (
            <button key={p.id} className="m-tile" onClick={() => void pick(p.id)} aria-busy={busy === p.id}>
              <span
                className="m-sample"
                style={{
                  fontFamily: st.fontFamily,
                  fontWeight: st.fontWeight,
                  color: st.color,
                  background: st.bgColor,
                  textTransform: st.uppercase ? 'uppercase' : undefined,
                  borderRadius: st.bgRadius ? 999 : undefined,
                }}
              >
                {he ? 'כתובית' : 'Caption'}
              </span>
              <small>{he ? p.labelHe : p.label}</small>
              {busy === p.id && <Loader2 size={14} className="spin" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ExportPanel({ project }: { project: Project }) {
  const { t, he } = useL();
  const reload = useStore((s) => s.reload);
  const ratio = project.width / project.height;
  const [preset, setPreset] = useState(() => SHAPES.map((x) => x.id).find((id) => { const p = EXPORT_PRESETS.find((x) => x.id === id)!; return Math.abs(p.width / p.height - ratio) < 0.02; }) || 'reels');
  const [reshaped, setReshaped] = useState(false);
  const [busy, setBusy] = useState<{ label: string; value: number } | null>(null);
  /** The finished export. On iOS `file` holds the video, already downloaded, so a tap saves it at once. */
  const [done, setDone] = useState<{ url: string; name: string; file?: File } | null>(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  /** A destination of another shape reshapes the project now (server op "reshape"), so the preview shows the result. */
  const choose = async (id: string) => {
    setPreset(id);
    setError('');
    const p = EXPORT_PRESETS.find((x) => x.id === id)!;
    if (Math.abs(p.width / p.height - project.width / project.height) < 0.02) return;
    try {
      await flushSave();
      // The whole picture on a blurred copy of itself, never black bars and never a crop that cuts the speaker off.
      await api.op(project.id, 'reshape', { width: p.width, height: p.height, mode: 'fit' });
      await reload();
      setReshaped(true);
    } catch (e: any) {
      setError(String(e.message || e));
    }
  };
  /**
   * Export, then get the video onto the phone without a second "download" step.
   * - Android and computers: the download starts by itself (?dl=1 makes it a file, not a page with a player).
   * - iOS: Safari saves to Photos only through the share sheet, and opens that sheet only on a tap. So the video is
   *   downloaded right away, and the one button left, "save to gallery", opens the sheet with it at once.
   */
  const go = async () => {
    setError('');
    setDone(null);
    setSaved(false);
    try {
      await flushSave();
      const j = await waitJob(await api.exportVideo(project.id, { preset, quality: 'high', reframe: 'fit' }), (x) => setBusy({ label: exportStageText(x.message || '', he, x.status), value: x.progress || 0 }));
      const url: string = j.result.url;
      const name = decodeURIComponent(url.split('/').pop() || 'video.mp4');
      if (IOS && 'share' in navigator) {
        const file = await fetchFile(url, name, (v, mb) => setBusy({ label: `${t('fetching')} · ${mb}`, value: v }));
        setDone({ url, name, file: navigator.canShare?.({ files: [file] }) ? file : undefined });
      } else {
        setDone({ url, name });
        saveLink(url, name);
      }
    } catch (e: any) {
      setError(String(e.message || e));
    } finally {
      setBusy(null);
    }
  };
  const save = async () => {
    if (!done) return;
    setError('');
    try {
      if (done.file) {
        await navigator.share({ files: [done.file] });
        setSaved(true);
      } else saveLink(done.url, done.name);
    } catch (e: any) {
      if (e?.name !== 'AbortError') setError(String(e.message || e));
    }
  };
  const share = async () => {
    if (!done) return;
    try {
      const file = done.file || (await fetchFile(done.url, done.name, () => {}));
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: project.name });
      else saveLink(done.url, done.name);
    } catch (e: any) {
      if (e?.name !== 'AbortError') setError(String(e.message || e));
    }
  };
  if (busy) return <Progress label={busy.label} value={busy.value} />;
  return (
    <div className="m-panel">
      {error && <ErrorNote error={error} onRetry={() => void go()} jump />}
      {done ? (
        <div className="m-done">
          <Check size={28} />
          <h3>{t('ready')}</h3>
          {done.file ? (
            <>
              <button className="m-cta" onClick={save}>
                <Download size={20} /> {t('saveGallery')}
              </button>
              <p className="m-hint">{saved ? t('savedIos') : t('saveIosHint')}</p>
            </>
          ) : (
            <>
              <p className="m-hint">{t('downloading')}</p>
              <a className="m-btn" href={`${done.url}?dl=1`} download={done.name}>
                <Download size={18} /> {t('downloadAgain')}
              </a>
            </>
          )}
          {'share' in navigator && !done.file && (
            <button className="m-btn" onClick={share}>
              <Share2 size={18} /> {t('share')}
            </button>
          )}
          <button className="m-link" onClick={() => setDone(null)}>
            {t('another')}
          </button>
        </div>
      ) : (
        <>
          <h3 className="m-q">{t('where')}</h3>
          <div className="m-choices" role="radiogroup">
            {SHAPES.map(({ id, icon: Icon, label }) => (
              <button key={id} role="radio" aria-checked={preset === id} className="m-choice" onClick={() => void choose(id)}>
                <Icon size={24} aria-hidden="true" />
                <b>{he ? label.he : label.en}</b>
              </button>
            ))}
          </div>
          <p className="m-hint">{(() => { const x = SHAPES.find((y) => y.id === preset); return x ? (he ? x.sub.he : x.sub.en) : ''; })()}</p>
          {reshaped && <p className="m-hint">{t('reshaped')}</p>}
          <button className="m-cta" onClick={go} disabled={!projectDuration(project)}>
            <Download size={20} /> {t('start')}
          </button>
        </>
      )}
    </div>
  );
}

/** Drag to any moment of the video. The phone had play and pause only. */
function Scrubber({ project }: { project: Project }) {
  const { he } = useL();
  const t = usePlayhead();
  const end = projectDuration(project);
  const was = useRef(false);
  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  if (!end) return null;
  return (
    <div className="m-scrub" dir="ltr">
      <span>{fmt(Math.min(t, end))}</span>
      <input
        type="range"
        min={0}
        max={end}
        step={0.05}
        value={Math.min(t, end)}
        aria-label={he ? 'המקום בסרטון' : 'Place in the video'}
        aria-valuetext={`${fmt(t)} / ${fmt(end)}`}
        style={{ ['--p' as any]: `${(Math.min(t, end) / end) * 100}%` }}
        onPointerDown={() => {
          was.current = playback.playing;
          playback.pause();
        }}
        onPointerUp={() => was.current && playback.play()}
        onChange={(e) => playback.seek(Number(e.target.value))}
      />
      <span>{fmt(end)}</span>
    </div>
  );
}

type Tab = 'captions' | 'style' | 'agent' | 'export';

/** What the finished edit gave: one video, or several short ones. */
type Made = { id: string; clips: string[]; /** The footage it was made from: another edit starts there. */ from: string; notes: string[] };
type Want = 'one' | 'clips' | 'reel';

function ProjectScreen({ onBack, onSwitch }: { onBack: () => void; onSwitch: (id: string) => Promise<void> }) {
  const project = useStore((s) => s.project)!;
  const { t, he } = useL();
  const [tab, setTab] = useState<Tab>('captions');
  const [auto, setAuto] = useState(false);
  const [want, setWant] = useState<Want | undefined>();
  const editFor = (w?: Want) => (setWant(w), setAuto(true));
  const [menu, setMenu] = useState(false);
  /** The person chose to work on it: the tabs, and not the question. `captions` starts making them. */
  const [hand, setHand] = useState<'' | 'captions' | 'free'>('');
  const [made, setMade] = useState<Made | null>(null);
  /** An edit of this footage that ended while they were away: it is another project, so the way to it is shown. */
  const [ended, setEnded] = useState<{ kind: string; projectId: string; clips?: string[]; notes?: string[] } | null>(null);
  const toDesktop = useDesktop();
  // What is on the timeline: pictures added to be shown over a talk are not videos to join to it.
  const used = new Set(project.tracks.flatMap((x) => (x.kind === 'video' ? x.clips.map((c) => c.assetId) : [])));
  const videos = project.assets.filter((a) => a.kind === 'video' && used.has(a.id) && !a.broll && !a.alpha && !/^(VO|SFX|FX|Music|Credit|Logo|Card) · /.test(a.name)).length;
  // Footage with no edit yet (no titles or captions): one question, and nothing else on the screen.
  const raw = videos >= 1 && !project.tracks.some((x) => (x.kind === 'text' || x.kind === 'caption') && x.clips.length);
  const long = projectDuration(project) >= 60 && videos === 1;
  const view = made && made.clips.concat(made.id).includes(project.id) ? 'made' : raw && !hand ? 'ask' : 'tabs';
  // Still being edited, or captioned, from before: back to that and not to the question.
  useEffect(() => {
    let off = false;
    setEnded(null);
    void fetch('/api/jobs')
      .then((r) => r.json())
      .then((js: Job[]) => {
        if (off) return;
        const last = js.filter((j) => j.auto === project.id && j.status === 'done').pop()?.result;
        if (last) setEnded({ kind: last.kind, projectId: last.projectId || project.id, clips: (last.run?.clips || []).map((c: any) => c.projectId), notes: last.run?.notes || last.notes });
        const mine = js.filter((j) => j.status === 'running');
        if (mine.some((j) => j.auto === project.id)) setAuto(true);
        else if (mine.some((j) => j.kind === 'captions' && j.projectId === project.id)) setHand('free');
      })
      .catch(() => {});
    return () => void (off = true);
  }, [project.id]);
  const tabs: [Tab, typeof Captions, keyof typeof S][] = [
    ['captions', Captions, 'captions'],
    ['style', Palette, 'style'],
    ['agent', MessageCircle, 'agent'],
    ['export', Download, 'export'],
  ];
  const goTab = (x: Tab) => (setMade(null), setHand((h) => h || 'free'), setTab(x));
  const edited = async (r: { kind: string; projectId: string; clips?: string[]; notes?: string[] }) => {
    setAuto(false);
    const from = project.id;
    const clips = r.clips || [];
    const id = r.kind === 'reel' ? r.projectId : clips[0] || r.projectId;
    await onSwitch(id);
    setMade({ id, clips, from, notes: r.notes || [] });
  };
  return (
    <div className="m-screen m-project">
      <header className="m-top">
        <button className="m-icon" onClick={onBack} aria-label={he ? 'חזרה' : 'Back'}>
          <ArrowLeft size={22} className="flip-rtl" />
        </button>
        <h1 dir={nameDir(niceName(project.name, project.createdAt, he))}>{niceName(project.name, project.createdAt, he)}</h1>
        <button className="m-icon" onClick={() => setMenu(!menu)} aria-expanded={menu} aria-haspopup="menu" aria-label={t('more')}>
          <MoreHorizontal size={22} />
        </button>
        {menu && (
          <>
            <div className="m-menu-out" onPointerDown={() => setMenu(false)} />
            <div className="m-menu" role="menu" onClick={() => setMenu(false)}>
              {pro?.EditForMe && (
                <button role="menuitem" onClick={() => editFor(videos === 1 ? 'one' : undefined)}>
                  <Sparkles size={20} /> {raw ? (he ? 'לערוך לי את הסרטון' : 'Edit it for me') : he ? 'לערוך לי מחדש' : 'Edit it again for me'}
                </button>
              )}
              {pro?.VoiceOverButton && <pro.VoiceOverButton variant="menu" />}
              <button role="menuitem" onClick={toDesktop}>
                <Monitor size={20} /> {t('fullEditor')}
              </button>
            </div>
          </>
        )}
      </header>
      <div className={`m-stage${view === 'tabs' ? '' : ' big'}`}>
        <Stage />
      </div>
      <Scrubber project={project} />
      {auto && pro?.EditForMe && <pro.EditForMe key={project.id} projectId={project.id} canLeave want={want} onClose={() => setAuto(false)} onDone={(r) => void edited(r)} />}
      {view === 'ask' && (
        <div className="m-ask">
          {ended && (
            <button className="m-pick" onClick={() => void edited(ended)}>
              <Check size={26} aria-hidden="true" />
              <span>
                <b>{(ended.clips?.length || 0) > 1 ? (he ? 'הסרטונים הערוכים מוכנים' : 'The edited videos are ready') : he ? 'הסרטון הערוך מוכן' : 'The edited video is ready'}</b>
                <small>{he ? 'לחיצה פותחת אותו' : 'Tap to open'}</small>
              </span>
            </button>
          )}
          <h2 className="m-q">{ended ? (he ? 'לעשות משהו אחר?' : 'Do something else?') : he ? 'מה לעשות עם הסרטון?' : 'What should we do with it?'}</h2>
          <button className="m-pick main" onClick={() => (setTab('captions'), setHand('captions'))}>
            <Captions size={26} aria-hidden="true" />
            <span>
              <b>{he ? 'רק להוסיף כתוביות' : 'Only add captions'}</b>
              <small>{he ? 'הסרטון נשאר בדיוק כמו שצולם' : 'The video stays exactly as it was filmed'}</small>
            </span>
          </button>
          {pro?.EditForMe && (
            <button className="m-pick" onClick={() => editFor(videos > 1 ? 'reel' : 'one')}>
              <Sparkles size={26} aria-hidden="true" />
              <span>
                <b>{videos > 1 ? (he ? 'לחבר ולערוך לסרטון אחד' : 'Join and edit into one video') : he ? 'לערוך לי את הסרטון' : 'Edit it for me'}</b>
                <small>{he ? 'חיתוך, כתוביות, תמונות, מוזיקה וצלילים' : 'Cuts, captions, pictures, music and sounds'}</small>
              </span>
            </button>
          )}
          {pro?.EditForMe && long && (
            <button className="m-pick" onClick={() => editFor('clips')}>
              <Scissors size={26} aria-hidden="true" />
              <span>
                <b>{he ? 'להכין ממנו כמה סרטונים קצרים' : 'Make several short videos from it'}</b>
                <small>{he ? 'כל רגע חזק הופך לסרטון נפרד' : 'Each strong moment becomes its own video'}</small>
              </span>
            </button>
          )}
          <button className="m-link" onClick={() => setHand('free')}>
            {he ? 'לערוך לבד' : 'I will edit it myself'}
          </button>
        </div>
      )}
      {view === 'made' && made && (
        <div className="m-ask">
          <h2 className="m-q">
            <Check size={24} aria-hidden="true" /> {made.clips.length > 1 ? (he ? `${made.clips.length} סרטונים מוכנים` : `${made.clips.length} videos are ready`) : he ? 'הסרטון מוכן' : 'Your video is ready'}
          </h2>
          {made.clips.length > 1 ? (
            <div className="m-nums" role="radiogroup" aria-label={he ? 'איזה סרטון לראות' : 'Which video to watch'}>
              {made.clips.map((id, i) => (
                <button key={id} role="radio" aria-checked={id === project.id} aria-label={`${he ? 'סרטון' : 'Video'} ${i + 1}`} onClick={() => void onSwitch(id)}>
                  {i + 1}
                </button>
              ))}
            </div>
          ) : (
            <p className="m-hint">{he ? 'לוחצים על הנגן כדי לראות אותו.' : 'Press play to watch it.'}</p>
          )}
          <button className="m-cta" onClick={() => goTab('export')}>
            <Download size={20} /> {t('start')}
          </button>
          {made.notes.length > 0 && (
            <details className="m-notes" open={made.clips.length > 0}>
              <summary>{he ? 'כדאי לדעת' : 'Good to know'}</summary>
              {made.notes.map((n) => (
                <p key={n} dir="auto">
                  {n}
                </p>
              ))}
            </details>
          )}
          <h3 className="m-kicker">{he ? 'משהו לא טוב? מה לתקן?' : 'Something not right? What to fix?'}</h3>
          <button className="m-opt" onClick={() => goTab('captions')}>
            <Captions size={20} /> {he ? 'מילה שגויה בכתוביות' : 'A wrong word in the captions'}
          </button>
          <button className="m-opt" onClick={() => goTab('style')}>
            <Palette size={20} /> {he ? 'איך הכתוביות נראות' : 'How the captions look'}
          </button>
          <button className="m-opt" onClick={() => goTab('agent')}>
            <MessageCircle size={20} /> {he ? 'משהו אחר, אכתוב מה לשנות' : 'Something else, I will write what to change'}
          </button>
          <button className="m-opt" onClick={() => void onSwitch(made.from).then(() => (setMade(null), setHand(''), editFor(want)))}>
            <RotateCcw size={20} /> {he ? 'לערוך שוב מההתחלה' : 'Edit again from the start'}
          </button>
        </div>
      )}
      {view === 'tabs' && (
        <>
          <nav className="m-tabs" role="tablist">
            {tabs.map(([id, Icon, k]) => (
              <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
                <Icon size={20} />
                <span>{t(k)}</span>
              </button>
            ))}
          </nav>
          <div className="m-body">
            {tab === 'captions' && <CaptionsPanel key={project.id} project={project} begin={hand === 'captions'} onSave={() => setTab('export')} onEdit={hand === 'captions' && pro?.EditForMe ? () => editFor(videos === 1 ? 'one' : undefined) : undefined} />}
            {tab === 'style' && <StylePanel project={project} onMake={() => (setHand('captions'), setTab('captions'))} />}
            {tab === 'agent' && (
              <div className="m-agent">
                <AgentTab phone />
              </div>
            )}
            {tab === 'export' && <ExportPanel key={project.id} project={project} />}
          </div>
        </>
      )}
    </div>
  );
}

export function MobileApp() {
  const project = useStore((s) => s.project);
  const lang = useStore((s) => s.lang);
  const toast = useStore((s) => s.toast);
  const [screen, setScreen] = useState<'home' | 'project'>(() => (new URLSearchParams(location.search).get('project') ? 'project' : 'home'));

  useEffect(() => {
    const off = connectEvents();
    const wanted = new URLSearchParams(location.search).get('project');
    if (wanted) void useStore.getState().open(wanted).catch(() => setScreen('home'));
    if ('serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').catch(() => {});
    // Lock the page to vertical scrolling (mobile.css), and stop iOS from zooming into a field on focus:
    // maximum-scale only blocks that automatic zoom there; a pinch still zooms.
    document.documentElement.classList.add('m-mode');
    const vp = document.querySelector('meta[name="viewport"]');
    const before = vp?.getAttribute('content') || '';
    vp?.setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover');
    return () => {
      off();
      document.documentElement.classList.remove('m-mode');
      vp?.setAttribute('content', before);
    };
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'he' ? 'rtl' : 'ltr';
    try {
      localStorage.setItem('studio.lang', lang);
    } catch {}
  }, [lang]);
  useEffect(() => {
    // The phone's back button leaves the project instead of the studio.
    const onPop = () => setScreen(new URLSearchParams(location.search).get('project') ? 'project' : 'home');
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const open = async (id: string) => {
    await useStore.getState().open(id);
    history.pushState(null, '', `/?m=1&project=${encodeURIComponent(id)}`);
    setScreen('project');
  };
  /** The finished edit is another project: it takes this one's place, so a refresh opens it and Back goes home. */
  const swap = async (id: string) => {
    await useStore.getState().open(id);
    history.replaceState(null, '', `/?m=1&project=${encodeURIComponent(id)}`);
  };
  const back = () => {
    history.pushState(null, '', '/?m=1');
    setScreen('home');
  };

  return (
    <div className="m-app">
      {screen === 'project' && project ? <ProjectScreen onBack={back} onSwitch={swap} /> : screen === 'project' ? <div className="m-loading"><Loader2 className="spin" /></div> : <Home onOpen={(id) => void open(id)} />}
      {toast && <div className="m-toast" dir="auto">{toast}</div>}
      {screen === 'project' && project && <AgentFx />}
    </div>
  );
}
