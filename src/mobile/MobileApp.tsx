// Mobile mode: the studio on a phone, for one job done well. One path: pick a video, it uploads in pieces (resumable),
// one choice (only captions, or an advanced edit; src/flow), then the finished video with one button to save it. Fixing a
// word, another look, a request in words and the shape to save in are tabs behind it; everything rarer is under
// "more". The heavy work runs on the computer that hosts the studio; the phone is the remote.
import { actions, guardLeave } from '../actions';
import { A11yButton } from '../components/A11yPanel';
import { ErrorNote } from '../components/ErrorNote';
import { ReadyNote } from '../components/Setup';
import { Shelf } from '../components/Shelf';
import { useMe } from '../me';
import { playback, usePlayhead, usePlaying } from '../playback';
import { ArrowLeft, Captions, Check, ChevronDown, ChevronFirst, Download, Film, FolderOpen, Gem, Images, Image as ImageIcon, LayoutDashboard, Lightbulb, TrendingUp, Loader2, MessageCircle, Monitor, Maximize, MoreHorizontal, Palette, Pause, Play, RotateCcw, Scissors, Send, Shapes, Share2, Sparkles, Upload, X } from 'lucide-react';
import { DESTINATIONS, destinationOf, destinationOfPreset } from '../../shared/destinations';
import { CoverHost, openCover } from '../components/Cover';
import { destNote } from '../components/DestPick';
import { openVersions, VersionsHost } from '../components/Versions';
import { NavButton, NavHost, onPage, openPage } from './Nav';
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
import { type FlowDone, type FlowStart, NewVideo, doneOf } from '../flow/NewVideo';
import { Library } from '../flow/Library';
import { takeShared } from './share';
import './mobile.css';

type L2 = { he: string; en: string };
const S = {
  newVideo: { he: 'להעלות סרטון', en: 'Upload a video' },
  newHint: { he: 'בוחרים סרטון, ואז: כתוביות, או עריכה מתקדמת.', en: 'Pick a video, then: captions, or an advanced edit.' },
  uploaded: { he: 'ספריית המדיה שלי', en: 'My media library' },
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
    // For this one load only: a phone always comes back to the simple screen (main.tsx).
    const id = new URLSearchParams(location.search).get('project');
    location.href = id ? `/?m=0&project=${encodeURIComponent(id)}` : '/?m=0';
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

function Home({ onOpen, onNew }: { onOpen: (id: string) => void; onNew: (s: FlowStart) => void }) {
  const { t, he, lang } = useL();
  const [error, setError] = useState('');
  const owner = useMe((s) => s.owner);
  const [more, setMore] = useState(false);
  /** A file picked from the gallery or shared to the studio: shown first, uploaded only after a tap. */
  const [pending, setPending] = useState<{ file: File; from: 'pick' | 'share' } | null>(null);
  const input = useRef<HTMLInputElement>(null);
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
    onNew({ projectId: id });
  };
  /** Cancelled before anything came in: the empty project goes away. */
  const gpCancel = async () => {
    const id = gp;
    setGp('');
    const p = await api.load(id).catch(() => null);
    if (p && !p.assets.length) await api.remove(id).catch(() => {});
  };

  const [ups, setUps] = useState<{ videos: Uploaded[]; unfinished: Unfinished[] }>({ videos: [], unfinished: [] });
  const [library, setLibrary] = useState(false);
  const loadUps = () => void api.uploaded().then(setUps).catch(() => {});
  const drop = async (u: Unfinished) => {
    setUps((x) => ({ ...x, unfinished: x.unfinished.filter((y) => y.id !== u.id) }));
    await api.dropUpload(u.id).catch(() => {});
  };

  const start = (files: File[]) => onNew({ files });
  /** Automatic edits that are running, by the project they were started on: the list says so (Shelf.tsx), and is read again when they end. */
  const [editing, setEditing] = useState<Record<string, number>>({});
  useEffect(() => {
    let off = false;
    const look = async () => {
      const js = document.hidden ? null : await fetch('/api/jobs').then((r) => (r.ok ? (r.json() as Promise<Job[]>) : null)).catch(() => null);
      if (off || !js) return;
      const now = Object.fromEntries(js.filter((j) => (j.auto || j.kind === 'captions') && j.status === 'running').map((j) => [j.auto || j.projectId, j.progress]));
      setEditing(now);
    };
    void look();
    const timer = setInterval(look, 5000);
    return () => {
      off = true;
      clearInterval(timer);
    };
  }, []);

  useEffect(() => onPage((p) => p === 'library' && setLibrary(true)), []);
  useEffect(() => {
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
        <NavButton />
        <div className="m-brand">
          <img src="/brand/mark-128.png" alt="" width={30} height={30} />
          <b>YUV.AI</b>
          <span>STUDIO</span>
        </div>
        <A11yButton className="m-chip" phone />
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
            if (f.length) (setPending(null), start(f));
          }}
        />
        {pending ? (
          <PickedFile
            file={pending.file}
            ask={t('sharedAsk')}
            onUpload={() => (setPending(null), start([pending.file]))}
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
                {owner && pro?.TrendFlag && <pro.TrendFlag onYes={() => openPage('inspire')} />}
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
                <button className="m-btn" onClick={() => setLibrary(true)}>
                  <Images size={20} /> {t('uploaded')}
                </button>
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
            {more && !gp && owner && pro?.PublishCenter && (
              <button className="m-opt" onClick={() => openPage('publish')}>
                <Send size={20} /> {he ? 'לפרסם ברשתות' : 'Publish to social networks'}
              </button>
            )}
            {more && !gp && owner && pro?.Results && (
              <button className="m-opt" data-track="m.next" onClick={() => openPage('next')}>
                <Lightbulb size={20} /> {he ? 'מה להעלות עכשיו' : 'What to post next'}
              </button>
            )}
            {more && !gp && owner && pro?.Results && (
              <button className="m-opt" data-track="m.results" onClick={() => openPage('results')}>
                <TrendingUp size={20} /> {he ? 'איך הסרטונים הצליחו' : 'How the videos did'}
              </button>
            )}
            {more && !gp && owner && pro?.Dashboard && (
              <button className="m-opt" onClick={() => openPage('clients')}>
                <LayoutDashboard size={20} /> {he ? 'לקוחות ועלויות' : 'Customers and costs'}
              </button>
            )}
          </>
        )}
      </section>

      <section className="m-section">
        <Shelf working={editing} onOpen={onOpen} title={<h2 className="m-kicker">{t('recent')}</h2>} />
      </section>

      {library && <Library useLabel={he ? 'סרטון חדש מזה' : 'New video from this'} onUpload={(files) => (setLibrary(false), start(files))} onClose={() => (setLibrary(false), loadUps())} onUse={(items) => (setLibrary(false), onNew({ items }))} />}
      <footer className="m-foot">
        <p className="m-hint">{t('install')}</p>
      </footer>
    </div>
  );
}

// ---------- the project: preview + captions / style / agent / export ----------

function CaptionsPanel({ project, onSave, onEdit }: { project: Project; onSave: () => void; /** Also cut, pictures, music. */ onEdit?: () => void }) {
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
      .then((j) => (j ? run(he ? 'מוסיף כתוביות' : 'Adding captions', async () => j) : undefined));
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
                <textarea dir={nameDir(c.text || '')} rows={1} defaultValue={c.text || ''} onBlur={(e) => void save(c.id, e.target.value, c.text || '')} />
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
  const ratio = project.width / project.height;
  // Where it was said to go before the edit; else the first place of its shape.
  const [preset, setPreset] = useState(() => {
    const own = destinationOf(project.dest);
    const fits = (id: string) => Math.abs(EXPORT_PRESETS.find((x) => x.id === id)!.width / EXPORT_PRESETS.find((x) => x.id === id)!.height - ratio) < 0.02;
    return own && fits(own.preset) ? own.preset : DESTINATIONS.find((d) => fits(d.preset))?.preset || (fits('square') ? 'square' : 'reels');
  });
  const [busy, setBusy] = useState<{ label: string; value: number } | null>(null);
  /** The finished export. On iOS `file` holds the video, already downloaded, so a tap saves it at once. */
  const [done, setDone] = useState<{ url: string; name: string; file?: File } | null>(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  /** A destination of another shape never changes this video: it gets a version of its own (components/Versions.tsx). */
  const choose = (id: string) => {
    const p = EXPORT_PRESETS.find((x) => x.id === id)!;
    if (id !== 'square' && Math.abs(p.width / p.height - ratio) > 0.02) return openVersions();
    setPreset(id);
    setError('');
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
          <div className="dest-chips" role="radiogroup" aria-label={t('where')}>
            {[...DESTINATIONS.map((d) => [d.preset, he ? d.he : d.en]), ['square', he ? 'ריבוע' : 'Square']].map(([id, label]) => (
              <button key={id} role="radio" aria-checked={preset === id} onClick={() => choose(id)}>
                {label}
              </button>
            ))}
          </div>
          <p className="m-hint">{destNote(destinationOfPreset(preset), projectDuration(project), he)}</p>
          <button className="m-cta" onClick={go} disabled={!projectDuration(project)}>
            <Download size={20} /> {t('start')}
          </button>
          <button className="m-btn" onClick={openCover}>
            <ImageIcon size={20} /> {he ? 'קאבר לסרטון' : 'A cover for it'}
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
  const playing = usePlaying();
  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  if (!end) return null;
  return (
    <div className="m-scrub" dir="ltr">
      <button className="m-play" onClick={() => playback.toggle()} aria-label={he ? 'ניגון' : 'Play'} aria-pressed={playing}>
        {playing ? <Pause size={24} fill="currentColor" /> : <Play size={24} fill="currentColor" />}
      </button>
      <button className="m-edge" onClick={() => playback.toEdge(false)} aria-label={he ? 'לתחילת הסרטון' : 'To the start'}>
        <ChevronFirst size={22} />
      </button>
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
      {/* An iPhone has no full screen for a page, and there the button did nothing. */}
      {document.fullscreenEnabled && (
        <button className="m-edge" onClick={() => actions.toggleFullscreen()} aria-label={he ? 'מסך מלא' : 'Full screen'}>
          <Maximize size={20} />
        </button>
      )}
    </div>
  );
}

type Tab = 'captions' | 'style' | 'agent' | 'export';

/** What the finished work gave: one video, or several short ones. */
type Made = { id: string; clips: string[]; /** The footage it was made from: another edit starts there. */ from: string; notes: string[]; /** The same video in the other shape. */ also?: string[] };

function ProjectScreen({ onReady, hand, setHand, made, setMade, onNew, onBack, onSwitch }: { /** Open what a finished edit made. */ onReady: (r: FlowDone) => void; /** They chose to work on it by hand: the tabs, and not the question. */ hand: boolean; setHand: (v: boolean) => void; made: Made | null; setMade: (m: Made | null) => void; onNew: (s: FlowStart) => void; onBack: () => void; onSwitch: (id: string) => Promise<void> }) {
  const project = useStore((s) => s.project)!;
  const { t, he } = useL();
  const [tab, setTab] = useState<Tab>('captions');
  const [menu, setMenu] = useState(false);
  const [library, setLibrary] = useState(false);
  const [upgrade, setUpgrade] = useState(false);
  const [anims, setAnims] = useState(false);
  const owner = useMe((x) => x.owner);
  const [adding, setAdding] = useState(false);
  const reload = useStore((x) => x.reload);
  const toDesktop = useDesktop();
  // What is on the timeline: pictures added to be shown over a talk are not videos to join to it.
  const used = new Set(project.tracks.flatMap((x) => (x.kind === 'video' ? x.clips.map((c) => c.assetId) : [])));
  const videos = project.assets.filter((a) => a.kind === 'video' && used.has(a.id) && !a.broll && !a.alpha && !/^(VO|SFX|FX|Music|Credit|Logo|Card) · /.test(a.name)).length;
  // Footage with no edit yet (no titles or captions): one question, and nothing else on the screen.
  const raw = videos >= 1 && !project.tracks.some((x) => (x.kind === 'text' || x.kind === 'caption') && x.clips.length);
  const view = made && made.clips.concat(made.id, made.also || []).includes(project.id) ? 'made' : raw && !hand ? 'ask' : 'tabs';
  /** An edit of this footage that ended while they were away. */
  const [ended, setEnded] = useState<FlowDone | null>(null);
  // Still being worked on, from before: back to that, and not to the question.
  useEffect(() => {
    let off = false;
    void fetch('/api/jobs')
      .then((r) => r.json())
      .then((js: Job[]) => {
        if (off) return;
        const last = js.filter((j) => j.auto === project.id && j.status === 'done').pop()?.result;
        setEnded(last ? doneOf(last, project.id) : null);
        if (js.some((j) => j.status === 'running' && (j.auto === project.id || (j.kind === 'captions' && j.projectId === project.id)))) onNew({ projectId: project.id });
      })
      .catch(() => {});
    return () => void (off = true);
  }, [project.id]);
  /** Files of the library go into this video, after what is there. */
  const add = async (items: { assetId: string }[]) => {
    setAdding(true);
    try {
      await flushSave();
      for (const it of items) {
        const a = await api.reuse(project.id, it);
        await api.op(project.id, 'add_clip', { assetId: a.id, ...(a.kind === 'audio' ? { start: 0 } : {}) });
      }
      await reload();
      setLibrary(false);
    } catch (e: any) {
      useStore.getState().notify(String(e.message || e));
    } finally {
      setAdding(false);
    }
  };
  const tabs: [Tab, typeof Captions, keyof typeof S][] = [
    ['captions', Captions, 'captions'],
    ['style', Palette, 'style'],
    ['agent', MessageCircle, 'agent'],
    ['export', Download, 'export'],
  ];
  const goTab = (x: Tab) => (setMade(null), setHand(true), setTab(x));
  return (
    <div className={`m-screen m-project${view === 'tabs' && tab !== 'captions' ? ' m-low' : ''}`}>
      <header className="m-top">
        <button className="m-icon" onClick={onBack} aria-label={he ? 'חזרה' : 'Back'}>
          <ArrowLeft size={22} className="flip-rtl" />
        </button>
        <NavButton />
        <h1 dir={nameDir(niceName(project.name, project.createdAt, he))}>{niceName(project.name, project.createdAt, he)}</h1>
        <button className="m-icon" onClick={() => setMenu(!menu)} aria-expanded={menu} aria-haspopup="menu" aria-label={t('more')}>
          <MoreHorizontal size={22} />
        </button>
        {menu && (
          <>
            <div className="m-menu-out" onPointerDown={() => setMenu(false)} />
            <div className="m-menu" role="menu" onClick={() => setMenu(false)}>
              {pro?.EditForMe && (
                <button role="menuitem" onClick={() => onNew({ projectId: project.id, advanced: true })}>
                  <Sparkles size={20} /> {he ? 'עריכה מתקדמת' : 'Advanced edit'}
                </button>
              )}
              {owner && pro?.Upgrade && (
                <button role="menuitem" data-track="m.upgrade" onClick={() => setUpgrade(true)}>
                  <Gem size={20} /> {he ? 'שדרוג בצילומים אמיתיים' : 'Upgrade with real footage'}
                </button>
              )}
              {pro?.Anims && (
                <button role="menuitem" data-track="m.anims" onClick={() => setAnims(true)}>
                  <Shapes size={20} /> {he ? 'אנימציות' : 'Animations'}
                </button>
              )}
              <button role="menuitem" onClick={openVersions}>
                <Send size={20} /> {he ? 'לעוד יעדים (ריל, יוטיוב...)' : 'More places (Reel, YouTube...)'}
              </button>
              <button role="menuitem" onClick={openCover}>
                <ImageIcon size={20} /> {he ? 'קאבר' : 'Cover'}
              </button>
              <button role="menuitem" onClick={() => setLibrary(true)}>
                <Images size={20} /> {he ? 'להוסיף מהספרייה' : 'Add from the library'}
              </button>
              {pro?.VoiceOverButton && <pro.VoiceOverButton variant="menu" />}
              <button role="menuitem" onClick={toDesktop}>
                <Monitor size={20} /> {t('fullEditor')}
              </button>
            </div>
          </>
        )}
      </header>
      <div className="m-stage">
        <Stage />
      </div>
      <Scrubber project={project} />
      {upgrade && pro?.Upgrade && (
        <div className="scrim" onPointerDown={(e) => e.target === e.currentTarget && setUpgrade(false)}>
          <div className="dialog wide" role="dialog" aria-modal="true" aria-label={he ? 'שדרוג בצילומים אמיתיים' : 'Upgrade with real footage'}>
            <header>
              <h2>
                <Gem size={20} /> {he ? 'שדרוג בצילומים' : 'Upgrade with footage'}
              </h2>
              <button className="icon-btn sm" onClick={() => setUpgrade(false)} aria-label={he ? 'סגירה' : 'Close'}>
                <X size={18} />
              </button>
            </header>
            <pro.Upgrade />
          </div>
        </div>
      )}
      {anims && pro?.Anims && (
        <div className="scrim" onPointerDown={(e) => e.target === e.currentTarget && setAnims(false)}>
          <div className="dialog wide" role="dialog" aria-modal="true" aria-label={he ? 'אנימציות' : 'Animations'}>
            <header>
              <h2>
                <Shapes size={20} /> {he ? 'אנימציות' : 'Animations'}
              </h2>
              <button className="icon-btn sm" onClick={() => setAnims(false)} aria-label={he ? 'סגירה' : 'Close'}>
                <X size={18} />
              </button>
            </header>
            <pro.Anims onDone={() => setAnims(false)} />
          </div>
        </div>
      )}
      {library && <Library useLabel={he ? 'להוסיף לסרטון' : 'Add to the video'} busy={adding} onClose={() => setLibrary(false)} onUse={(items) => void add(items)} />}
      {view === 'ask' && (
        <div className="m-ask">
          {ended && (
            <button className="m-cta" onClick={() => onReady(ended)}>
              <Check size={20} /> {he ? 'הסרטון הערוך מוכן. לפתוח' : 'The edited video is ready. Open'}
            </button>
          )}
          <button className={ended ? 'm-btn' : 'm-cta'} onClick={() => onNew({ projectId: project.id })}>
            <Sparkles size={20} /> {he ? 'כתוביות או עריכה' : 'Captions or an edit'}
          </button>
          <button className="m-btn" onClick={() => setHand(true)}>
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
          {made.clips.length < 2 && (
            <button className="m-btn" onClick={openVersions}>
              <Send size={20} /> {made.also?.length ? (he ? 'לגרסה השנייה, ולכל היעדים' : 'The other version, and all the places') : he ? 'להתאים לעוד יעדים' : 'Fit it to more places'}
            </button>
          )}
          <button className="m-btn" onClick={openCover}>
            <ImageIcon size={20} /> {he ? 'קאבר' : 'Cover'}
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
          <button className="m-btn" onClick={() => goTab('captions')}>
            <Captions size={20} /> {he ? 'לתקן או לערוך' : 'Fix or edit'}
          </button>
          <button className="m-link" onClick={() => onNew({ projectId: made.from, advanced: true })}>
            <RotateCcw size={18} /> {he ? 'לנסות שוב, בבחירות אחרות' : 'Try again with other choices'}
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
            {tab === 'captions' && <CaptionsPanel key={project.id} project={project} onSave={() => setTab('export')} onEdit={pro?.EditForMe && project.tracks.every((x) => x.kind !== 'text' || !x.clips.length) ? () => onNew({ projectId: project.id, advanced: true }) : undefined} />}
            {tab === 'style' && <StylePanel project={project} onMake={() => setTab('captions')} />}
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

  /** A new video being made, over whatever is open. */
  const [flow, setFlow] = useState<FlowStart | null>(null);
  const [made, setMade] = useState<Made | null>(null);
  const [hand, setHand] = useState(false);
  const done = async (r: FlowDone) => {
    await (screen === 'project' ? swap(r.projectId) : open(r.projectId));
    setMade(r.kind === 'free' ? null : { id: r.projectId, clips: r.clips, from: r.from, notes: r.notes, also: (r.also || []).map((x) => x.projectId) });
    setHand(r.kind === 'free');
    setFlow(null);
  };
  /** A video from words alone: the work starts, and the screen of every other new video follows it. */
  const fromIdea = async (text: string) => {
    const p = await api.create(text.split('\n')[0].slice(0, 56), { width: 1080, height: 1920 });
    const r = await fetch(`/api/projects/${p.id}/pro/auto`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ context: text, aspect: '9:16', ui: document.documentElement.lang === 'en' ? 'en' : 'he' }) });
    if (!r.ok) {
      await api.remove(p.id).catch(() => {});
      throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
    }
    setFlow({ projectId: p.id, advanced: true });
  };
  const open = async (id: string) => {
    await useStore.getState().open(id);
    setHand(false);
    setMade(null);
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
      {screen === 'project' && project ? <ProjectScreen onReady={(r) => void done(r).catch((e) => useStore.getState().notify(String(e.message || e)))} hand={hand} setHand={setHand} made={made} setMade={setMade} onNew={setFlow} onBack={back} onSwitch={swap} /> : screen === 'project' ? <div className="m-loading"><Loader2 className="spin" /></div> : <Home key={flow ? 'flow' : 'home'} onNew={setFlow} onOpen={(id) => void open(id)} />}
      <CoverHost />
      <VersionsHost onSwitch={swap} />
      <NavHost onIdea={pro?.EditForMe ? (text) => void fromIdea(text).catch((e) => useStore.getState().notify(String(e.message || e))) : undefined} onHome={() => (setFlow(null), screen === 'project' && back())} onOpen={(id) => void open(id).catch((e) => useStore.getState().notify(String(e.message || e)))} />
      {flow && <NewVideo start={flow} onClose={(working) => (setFlow(null), working && screen === 'project' && back())} onDone={(r) => void done(r).catch((e) => useStore.getState().notify(String(e.message || e)))} />}
      {toast && <div className="m-toast" dir="auto">{toast}</div>}
      {screen === 'project' && project && <AgentFx />}
    </div>
  );
}
