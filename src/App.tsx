import { Check, Redo2, Undo2, Layers, ChevronDown, Clapperboard, Download, FolderPlus, LayoutDashboard, Loader2, Plug, Send, Sparkles, Trash2, X } from 'lucide-react';
import { pro } from './proSlot';
import { useEffect, useRef, useState } from 'react';
import { setProjectSettings } from '../shared/ops';
import { EXPORT_PRESETS } from '../shared/presets';
import { projectDuration } from '../shared/types';
import { actions, installShortcuts } from './actions';
import { nameDir, niceName } from '../shared/names';
import { installDialogs } from './dialogs';
import { type ShelfVideo, type Uploaded, api } from './api';
import { AboutDialog } from './components/About';
import { openVersions, VersionsHost } from './components/Versions';
import { GuideDialog, unseenNews } from './components/Guide';
import { AgentFx } from './components/AgentFx';
import { ExportProgress, useFollowJob } from './components/ExportProgress';
import { UploadStatus } from './components/UploadStatus';
import { Inspector } from './components/Inspector';
import { McpGuide } from './components/McpGuide';
import { Home, type Shape } from './components/Home';
import { ErrorNote } from './components/ErrorNote';
import { MembersDialog } from './components/Members';
import { PostLinks } from './components/PostLinks';
import { UploadResume } from './components/UploadResume';
import { useMe } from './me';
import { UpdateDialog, useUpdate } from './components/UpdateDialog';
import { Sidebar, type View } from './components/Sidebar';
import { ScenesStrip } from './components/Scenes';
import { Steps } from './components/Steps';
import { NewProjectDialog } from './components/NewProject';
import { LeftPanel } from './components/LeftPanel';
import { LiquidSky } from './components/LiquidSky';
import { SideSplitter, TimelineSplitter } from './components/Splitter';
import { IconFill, IconFit } from './components/icons';
import { TL_LEAVES, sizeOf, useLayout } from './layout';
import { playback } from './playback';
import { openTool } from './tools';
import { Image as ImageIcon } from 'lucide-react';
import { destinationOf, destinationOfPreset } from '../shared/destinations';
import { CoverHost, openCover } from './components/Cover';
import { destNote } from './components/DestPick';
import { type FlowDone, type FlowStart, NewVideo } from './flow/NewVideo';
import { Library } from './flow/Library';
import { TOOLS, ToolDock } from './components/ToolDock';
import { Stage } from './components/Stage';
import { Timeline } from './components/Timeline';
import { useT } from './i18n';
import { connectEvents, flushSave, useStore } from './store';

function ProjectMenu() {
  const project = useStore((s) => s.project)!;
  const { open, edit, checkpoint } = useStore.getState();
  const { t, isHe } = useT();
  const [show, setShow] = useState(false);
  const [videos, setVideos] = useState<ShelfVideo[]>([]);
  const [newOpen, setNewOpen] = useState(false);
  const [reelOpen, setReelOpen] = useState(false);
  const [shortsOpen, setShortsOpen] = useState(false);
  const [centerOpen, setCenterOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!show) return;
    void api.shelf().then((d) => setVideos(d.videos), () => {});
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setShow(false);
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [show]);
  const create = () => {
    setShow(false);
    setNewOpen(true);
  };
  const remove = async () => {
    if (!confirm(t('confirmDelete'))) return;
    await flushSave();
    await api.remove(project.id);
    const rest = (await api.projects()).filter((x) => x.id !== project.id);
    await open(rest[0]?.id || (await api.create(t('newProject'))).id);
    setShow(false);
  };
  // The list has each video once (server/shelf.ts); all of them, with filters, are on the home screen.
  const mine = videos.find((v) => v.versions.some((x) => x.id === project.id))?.versions.filter((x) => !x.hidden || x.id === project.id) || [];
  const others = videos.filter((v) => !v.hidden && !v.versions.some((x) => x.id === project.id)).slice(0, 15);
  const item = (id: string, name: string, at: string) => (
    <button key={id} className={`menu-item${id === project.id ? ' active' : ''}`} onClick={async () => (await flushSave(), await open(id), setShow(false))}>
      <span dir={nameDir(name)}>{niceName(name, at, isHe)}</span>
      {id === project.id && <Check size={15} />}
    </button>
  );
  return (
    <div className="project-menu" ref={ref}>
      <input className="project-name" dir="auto" value={project.name} onFocus={checkpoint} onChange={(e) => edit((d) => setProjectSettings(d, { name: e.target.value }), true)} aria-label={t('name')} />
      <button className="icon-btn sm" onClick={() => setShow(!show)} aria-label={t('projects')} aria-expanded={show}>
        <ChevronDown size={18} />
      </button>
      {show && (
        <div className="menu">
          <button className="menu-item strong" onClick={create}>
            <FolderPlus size={16} /> {t('newProject')}
          </button>
          {pro && (
            <button className="menu-item strong" onClick={() => (setShow(false), setReelOpen(true))}>
              <Sparkles size={16} /> {isHe ? 'סרטון אוטומטי חדש (מעלים קבצים)' : 'New auto reel (upload files)'}
            </button>
          )}
          {pro?.ShortsWizard && (
            <button className="menu-item strong" onClick={() => (setShow(false), setShortsOpen(true))}>
              <Clapperboard size={16} /> {isHe ? 'קליפים מוכנים לפרסום' : 'Clips ready to post'}
            </button>
          )}
          {pro?.PublishCenter && (
            <button className="menu-item strong" onClick={() => (setShow(false), setCenterOpen(true))}>
              <Send size={16} /> {isHe ? 'מרכז הפרסום' : 'Publishing center'}
            </button>
          )}
          <div className="menu-list">
            {mine.length > 1 && <small className="menu-kicker">{isHe ? 'גרסאות של הסרטון הזה' : 'Versions of this video'}</small>}
            {mine.length > 1 && mine.map((p) => item(p.id, p.name, p.createdAt))}
            {others.length > 0 && <small className="menu-kicker">{isHe ? 'סרטונים אחרים' : 'Other videos'}</small>}
            {others.map((v) => item((v.versions.find((x) => !x.hidden) || v.versions[0]).id, v.name, v.createdAt))}
          </div>
          <button className="menu-item danger" onClick={remove}>
            <Trash2 size={15} /> {t('deleteProject')}
          </button>
        </div>
      )}
      {newOpen && <NewProjectDialog onClose={() => setNewOpen(false)} />}
      {reelOpen && pro && <pro.ReelWizard onClose={() => setReelOpen(false)} />}
      {shortsOpen && pro?.ShortsWizard && <pro.ShortsWizard onClose={() => setShortsOpen(false)} />}
      {centerOpen && pro?.PublishCenter && <pro.PublishCenter onClose={() => setCenterOpen(false)} />}
    </div>
  );
}

/** One destination of a multi-export: the live progress while it renders (or waits its turn), then its file. */
function ExportRow({ id, label }: { id: string; label: string }) {
  const { job, lost } = useFollowJob(id);
  const { isHe } = useT();
  if (job?.status === 'done')
    return (
      <li>
        <strong>{label}</strong>
        <a className="chip-btn" href={job.result.url} download>
          <Download size={14} /> {job.result.width}×{job.result.height} · {(job.result.size / 1048576).toFixed(1)} MB
        </a>
      </li>
    );
  if (job?.status === 'error')
    return (
      <li>
        <strong>{label}</strong>
        <ErrorNote error={job.error} />
      </li>
    );
  return (
    <li>
      <ExportProgress job={job} lost={lost} label={label} />
      {!job && !lost && <span className="hint">{isHe ? 'מתחבר…' : 'Connecting…'}</span>}
    </li>
  );
}

function ExportDialog({ onClose }: { onClose: () => void }) {
  const project = useStore((s) => s.project)!;
  const { t } = useT();
  const [quality, setQuality] = useState('high');
  const [height, setHeight] = useState(0);
  const [fps, setFps] = useState(0);
  const [fullSound, setFullSound] = useState(false);
  // Several destinations can be picked: one export each, rendered one after the other.
  // Where it was said to go before the edit is picked already.
  const [picked, setPicked] = useState<string[]>(() => {
    return (project.dests || [project.dest]).flatMap((x) => {
      const d = destinationOf(x);
      return d && (d.shape === '16:9') === project.width > project.height ? [d.preset] : [];
    });
  });
  const preset = picked.length === 1 ? picked[0] : '';
  const [reframe, setReframe] = useState<'fit' | 'fill'>('fit');
  const [jobIds, setJobIds] = useState<string[]>([]);
  const jobId = jobIds.length === 1 ? jobIds[0] : '';
  const [error, setError] = useState('');
  // Followed through the live events and by asking the server, so a dropped connection never freezes the window.
  const { job, lost } = useFollowJob(jobId);
  const start = async () => {
    setError('');
    try {
      await flushSave();
      const ids: string[] = [];
      if (!picked.length)
        ids.push(
          (
            await api.exportVideo(project.id, {
              quality,
              ...(fullSound && { audio: 'lossless' }),
              ...(height && { height }),
              ...(fps && { fps }),
            })
          ).id,
        );
      for (const id of picked)
        ids.push(
          (
            await api.exportVideo(project.id, {
              quality,
              preset: id,
              reframe,
              ...(fps && { fps }),
            })
          ).id,
        );
      setJobIds(ids);
    } catch (e: any) {
      setError(String(e.message));
    }
  };
  const toggle = (id: string) => setPicked((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]));
  const heights = [2160, 1440, 1080, 720, 480].filter((h) => h < project.height);
  const chosen = EXPORT_PRESETS.find((x) => x.id === preset);
  const reshapes = picked.some((id) => {
    const x = EXPORT_PRESETS.find((y) => y.id === id)!;
    return Math.abs(x.width / x.height - project.width / project.height) > 0.01;
  });
  const { isHe } = useT();
  const many = jobIds.length > 1;
  const running = !many && job?.status === 'running';
  const mb = job?.result ? (job.result.size / 1048576).toFixed(1) : '';
  return (
    <div className="scrim" onPointerDown={(e) => e.target === e.currentTarget && !running && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={t('export')}>
        <header>
          <h2>{t('export')}</h2>
          <button className="icon-btn sm" onClick={onClose} aria-label={t('close')}>
            <X size={18} />
          </button>
        </header>
        {!jobIds.length && (
          <>
            <p className="hint">{isHe ? 'אפשר לבחור כמה יעדים, למשל יוטיוב וגם טיקטוק ורילס: כל אחד יוצא כקובץ משלו.' : 'Pick several destinations, for example YouTube and TikTok and Reels: each comes out as its own file.'}</p>
            <div className="preset-chips" role="group" aria-label={isHe ? 'יעדים' : 'Destinations'}>
              <button aria-pressed={!picked.length} className={`chip-btn${!picked.length ? ' active' : ''}`} onClick={() => setPicked([])}>
                {isHe ? 'כמו הפרויקט' : 'As the project'}
              </button>
              {EXPORT_PRESETS.map((x) => (
                <button key={x.id} aria-pressed={picked.includes(x.id)} className={`chip-btn${picked.includes(x.id) ? ' active' : ''}`} onClick={() => toggle(x.id)} title={`${x.width}×${x.height} · ${x.fps}fps`}>
                  {picked.includes(x.id) && <Check size={13} />} {isHe ? x.labelHe : x.label}
                </button>
              ))}
            </div>
            <button className="pill" onClick={() => (onClose(), openVersions())}>
              <Send size={16} /> {reshapes ? (isHe ? 'מומלץ: גרסה שנערכת לצורה הזאת' : 'Recommended: a version edited for this shape') : isHe ? 'לעוד יעדים, גם בצורה אחרת' : 'More places, in another shape too'}
            </button>
            {reshapes && (
              <div className="seg big" role="radiogroup">
                <button className={reframe === 'fit' ? 'active' : ''} onClick={() => setReframe('fit')}>
                <IconFit />
                  {isHe ? 'להכניס הכול, רקע מטושטש' : 'Fit, blurred background'}
                </button>
                <button className={reframe === 'fill' ? 'active' : ''} onClick={() => setReframe('fill')}>
                <IconFill />
                  {isHe ? 'למלא, לחתוך את השוליים' : 'Fill, crop the edges'}
                </button>
              </div>
            )}
            {chosen && destinationOfPreset(chosen.id) && <p className="hint">{destNote(destinationOfPreset(chosen.id), projectDuration(project), isHe)}</p>}
            {chosen && <p className="hint" dir="ltr">{`${chosen.width}×${chosen.height} · ${fps || chosen.fps} fps · ≤${chosen.maxrate} Mbit/s`}</p>}
            <div className="field-row" hidden={picked.length > 0}>
              <label className="select">
                <span>{t('quality')}</span>
                <select value={quality} onChange={(e) => setQuality(e.target.value)}>
                  <option value="high">{t('high')}</option>
                  <option value="medium">{t('medium')}</option>
                  <option value="draft">{t('draft')}</option>
                </select>
              </label>
              <label className="select">
                <span>{t('resolution')}</span>
                <select value={height} onChange={(e) => setHeight(Number(e.target.value))}>
                  <option value={0}>
                    {project.width}×{project.height}
                  </option>
                  {heights.map((h) => (
                    <option key={h} value={h}>
                      {Math.round((project.width * h) / project.height / 2) * 2}×{h}
                    </option>
                  ))}
                </select>
              </label>
              <label className="select">
                <span>{t('frameRate')}</span>
                <select value={fps} onChange={(e) => setFps(Number(e.target.value))}>
                  <option value={0}>{project.fps} fps</option>
                  {[60, 30, 25, 24]
                    .filter((f) => f !== project.fps)
                    .map((f) => (
                      <option key={f} value={f}>
                        {f} fps
                      </option>
                    ))}
                </select>
              </label>
            </div>
            {!picked.length && (
              <label className="check">
                <input type="checkbox" checked={fullSound} onChange={() => setFullSound(!fullSound)} />
                <span>{isHe ? 'קול באיכות מלאה, לארכיון או להמשך עריכה (קובץ גדול יותר)' : 'Full-quality sound, for an archive or more editing (a bigger file)'}</span>
              </label>
            )}
            {error && <ErrorNote error={error} />}
            <div className="cta-wrap">
              <button className="cta" onClick={start} disabled={projectDuration(project) === 0}>
                {picked.length > 1 ? (isHe ? `ייצוא ${picked.length} קבצים` : `Export ${picked.length} files`) : t('startExport')}
              </button>
            </div>
          </>
        )}
        {jobId && (running || lost || !job) && <ExportProgress job={job} lost={lost} onRetry={() => (setJobIds([]), void start())} />}
        {many && (
          <ul className="export-list">
            {jobIds.map((id, i) => {
              const x = EXPORT_PRESETS.find((y) => y.id === picked[i]);
              return <ExportRow key={id} id={id} label={x ? (isHe ? x.labelHe : x.label) : project.name} />;
            })}
          </ul>
        )}
        {job?.status === 'error' && <ErrorNote error={job.error} onRetry={() => (setJobIds([]), void start())} />}
        {job?.status === 'done' && (
          <div className="export-done">
            <video src={job.result.url} controls />
            <strong>{t('exportDone')}</strong>
            <span className="hint" dir="ltr">
              {job.result.width}×{job.result.height} · {job.result.fps}fps · {mb} MB
            </span>
            <div className="cta-wrap">
              <a className="cta" href={job.result.url} download>
                <Download size={20} /> {t('download')}
              </a>
            </div>
            <PostLinks />
            {/^([a-z]:|\/)/i.test(job.result.file || '') && (
              <details className="hint path">
                <summary>{isHe ? 'איפה הקובץ במחשב' : 'Where the file is on the computer'}</summary>
                <span dir="ltr">{job.result.file}</span>
              </details>
            )}
          </div>
        )}
        {(!jobIds.length || many || job?.status === 'done') && (
          <button className="pill export-cover" onClick={openCover}>
            <ImageIcon size={18} /> {isHe ? 'קאבר לסרטון' : 'A cover for the video'}
          </button>
        )}
      </div>
    </div>
  );
}

function ApiDialog({ onClose }: { onClose: () => void }) {
  const project = useStore((s) => s.project)!;
  const { isHe } = useT();
  const base = location.origin;
  return (
    <div className="scrim" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog wide" role="dialog" aria-modal="true" aria-label="API">
        <header>
          <h2>API · MCP</h2>
          <button className="icon-btn sm" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </header>
        <p className="hint">{isHe ? 'כל פעולה בעורך זמינה גם ל-AI. העורך מתעדכן בזמן אמת כשסוכן עורך את הפרויקט.' : 'Every edit is available to an AI agent. The editor updates live while an agent edits the project.'}</p>
        <h4>{isHe ? 'חיבור ה-MCP לכלי שלכם' : 'Connect the MCP server to your client'}</h4>
        <McpGuide />
        <h4>REST</h4>
        <pre dir="ltr">{`GET  ${base}/api/projects/${project.id}/summary
POST ${base}/api/projects/${project.id}/ops
     {"op":"cut_range","args":{"start":12.4,"end":15.1}}
POST ${base}/api/projects/${project.id}/captions   {"language":"he"}
POST ${base}/api/projects/${project.id}/export     {"quality":"high"}`}</pre>
        <p className="hint" dir="ltr">
          Project id: <code>{project.id}</code>
        </p>
      </div>
    </div>
  );
}

export function App() {
  const project = useStore((s) => s.project);
  const saving = useStore((s) => s.saving);
  const toast = useStore((s) => s.toast);
  const jobs = useStore((s) => s.jobs);
  const { t, lang, isHe } = useT();
  const [exporting, setExporting] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [autoEdit, setAutoEdit] = useState(false);
  const [dashboard, setDashboard] = useState<false | 'projects' | 'clients'>(false);
  const [customers, setCustomers] = useState(false);
  const owner = useMe((s) => s.owner);
  /** Why an upload from the home screen brought nothing in. */
  const [notice, setNotice] = useState('');
  // ?results=1: an agent's answer links straight to the results.
  const [results, setResults] = useState<boolean | 'next' | 'inspire'>(() => (['next', 'inspire'].includes(new URLSearchParams(location.search).get('results') || '') ? (new URLSearchParams(location.search).get('results') as 'next' | 'inspire') : new URLSearchParams(location.search).has('results')));
  /** The clips "edit it for me" made from a talk, in their review. */
  const [review, setReview] = useState(false);
  // Where we are: the home screen (what to make, the projects) or the editor of the open video. A link to a
  // project opens the editor; otherwise the studio opens at home.
  const [view, setView] = useState<View>(() => (new URLSearchParams(location.search).has('project') ? 'editor' : 'home'));
  const [sideMini, setSideMini] = useState(() => (localStorage.getItem('studio.side.2') ?? (innerWidth < 1000 ? 'mini' : 'wide')) === 'mini');
  // The editor's two faces: simple (the video, its scenes, the assistant beside it) and full (every track and tool).
  const [simple, setSimpleState] = useState(() => (localStorage.getItem('studio.mode') || 'simple') === 'simple');
  const setSimple = (v: boolean) => (setSimpleState(v), localStorage.setItem('studio.mode', v ? 'simple' : 'full'));
  /** What was written on the home screen, handed to "edit it for me" (and whether to start at once). */
  const [autoCtx, setAutoCtx] = useState<{ context: string; start: boolean; shape: Shape } | null>(null);
  /** A new video on its own screen (src/flow): from the file to the result. */
  const [flow, setFlow] = useState<FlowStart | null>(null);
  const [library, setLibrary] = useState(false);
  /** Just made: one line that says so, with what to do next. */
  const [fresh1, setFresh1] = useState('');
  /** It came out in both shapes. */
  const [twins, setTwins] = useState(false);
  const [showApi, setShowApi] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  // ?guide=1: a link straight to the guide.
  const [guide, setGuide] = useState(() => new URLSearchParams(location.search).has('guide'));
  // ?update=1: a link straight to updates and save points.
  const [updates, setUpdates] = useState(() => new URLSearchParams(location.search).has('update'));
  const newer = useUpdate((s) => s.info?.available?.version);
  useEffect(() => {
    if (owner) void useUpdate.getState().load();
  }, [owner]);
  const [dragging, setDragging] = useState(false);
  /** The tool open beside the video in the simple view. */
  const [side, setSideState] = useState(() => localStorage.getItem('studio.tool') || 'agent');
  const setSide = (id: string) => (setSideState(id), id !== 'edit' && localStorage.setItem('studio.tool', id));
  const past = useStore((s) => s.past.length);
  const future = useStore((s) => s.future.length);
  useEffect(() => {
    const mode = (e: Event) => setSimple((e as CustomEvent).detail === 'simple');
    const setup = (e: Event) => {
      // A voice is chosen in its tab of the full editor.
      if ((e as CustomEvent).detail !== 'voice') return;
      setAutoEdit(false);
      setView('editor');
      tool(new CustomEvent('', { detail: 'voice' }));
    };
    const tool = (e: Event) => {
      const id = String((e as CustomEvent).detail);
      setSide(id);
      if (id === 'edit') return;
      useStore.getState().set({ leftTab: id });
      useLayout.getState().setLayout({ leftOpen: true });
    };
    window.addEventListener('studio:tool', tool);
    window.addEventListener('studio:mode', mode);
    window.addEventListener('studio:setup', setup);
    return () => (window.removeEventListener('studio:tool', tool), window.removeEventListener('studio:mode', mode), window.removeEventListener('studio:setup', setup));
  }, []);
  const lay = useLayout();
  const leftTab = useStore((s) => s.leftTab);

  useEffect(() => {
    const { open, notify } = useStore.getState();
    (async () => {
      const wanted = new URLSearchParams(location.search).get('project') || localStorage.getItem('studio.project');
      const list = await api.projects();
      const id = list.find((p) => p.id === wanted)?.id || list[0]?.id || (await api.create(isHe ? 'הפרויקט שלי' : 'My project')).id;
      await open(id);
    })().catch((e) => notify(String(e.message)));
    const off1 = connectEvents();
    const off2 = installShortcuts();
    const off3 = installDialogs();
    // One light for every glass surface: it follows the pointer (see --px / --py in styles.css).
    const light = (e: PointerEvent) => {
      document.documentElement.style.setProperty('--px', `${e.clientX}px`);
      document.documentElement.style.setProperty('--py', `${e.clientY}px`);
    };
    window.addEventListener('pointermove', light, { passive: true });
    return () => (off1(), off2(), off3(), window.removeEventListener('pointermove', light));
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = isHe ? 'rtl' : 'ltr';
    localStorage.setItem('studio.lang', lang);
  }, [lang]);

  // The address says where we are, so a reload or a shared link lands on the same screen: the editor has
  // ?project=..., the home screen has none (opening a project writes it, so home takes it off again).
  useEffect(() => {
    if (!project) return;
    const want = view === 'editor' ? `?project=${project.id}` : location.pathname;
    if (location.search !== (view === 'editor' ? want : '')) history.replaceState(null, '', want);
  }, [view, project?.id]);

  if (!project)
    return (
      <>
        <LiquidSky />
        <div className="loading">YUV.AI STUDIO</div>
      </>
    );
  // Exported once (in any visit from this browser): the video has passed "review" and stands at "publish".
  const exportedKey = `studio.exported.${project.id}`;
  const exported = Object.values(jobs).some((j) => j.kind === 'export' && j.status === 'done' && j.projectId === project.id) || localStorage.getItem(exportedKey) === '1';
  if (exported && localStorage.getItem(exportedKey) !== '1') localStorage.setItem(exportedKey, '1');
  const proxy = Object.values(jobs).find((j) => j.kind === 'proxy' && j.status === 'running' && j.projectId === project.id);
  const go = (v: View) => (setNotice(''), setView(v));
  const openProject = async (id: string) => {
    await useStore.getState().open(id);
    go('editor');
  };
  /** A new project in the chosen shape, opened in the editor. */
  const fresh = async (name: string, shape?: Shape) => {
    const base = name.replace(/\s+/g, ' ').slice(0, 56) || (isHe ? 'סרטון חדש' : 'New video');
    // Two projects never share a name: the second is "name 2".
    const taken = new Set((await api.projects().catch(() => [])).map((x) => x.name));
    let title = base;
    for (let n = 2; taken.has(title); n++) title = `${base} ${n}`;
    const p = await api.create(title, !shape ? {} : shape === '16:9' ? { width: 1920, height: 1080 } : { width: 1080, height: 1920 });
    await openProject(p.id);
    return p.id;
  };
  /** Another project in place of one that was deleted. */
  const leave = async (id: string) => {
    if (useStore.getState().project?.id !== id) return;
    const rest = await api.projects();
    await useStore.getState().open(rest[0]?.id || (await api.create(isHe ? 'הפרויקט שלי' : 'My project')).id);
    history.replaceState(null, '', location.pathname);
  };
  const fromPrompt = (text: string, shape: Shape) =>
    void fresh(text, shape)
      .then(() => (setAutoCtx({ context: text, start: true, shape }), setAutoEdit(true)))
      .catch((e) => useStore.getState().notify(String(e.message || e)));
  /** Footage that is in the open project: the choice of what to do with it. */
  const editThis = () => void flushSave().then(() => setFlow({ projectId: project.id, advanced: true }));
  /** The new video is made: it opens, or its clips open in their review. */
  const made = async (r: FlowDone) => {
    const many = r.clips.length > 1;
    await openProject(many ? r.from : r.projectId);
    setFlow(null);
    setSimple(true);
    if (many) setReview(true);
    else if (r.kind !== 'free') (setFresh1(r.projectId), setTwins(!!r.also?.length));
    for (const n of r.notes.slice(0, 1)) useStore.getState().notify(n);
  };
  return (
   <div className={sideMini ? 'shell' : 'shell side-wide'}>
    {/* First Tab stop: past the side bar and the top bar (it took 34 presses to reach the first tool). */}
    <a className="skip-link" href="#stage-panel" onClick={(e) => (e.preventDefault(), view !== 'editor' ? (document.querySelector('.home textarea, .home button') as HTMLElement | null)?.focus() : (document.querySelector('.play-btn') as HTMLElement | null)?.focus())}>
      {isHe ? 'דילוג לתוכן' : 'Skip to content'}
    </a>
    <Sidebar
      view={view}
      mini={sideMini}
      onMini={(v) => (setSideMini(v), localStorage.setItem('studio.side.2', v ? 'mini' : 'wide'))}
      onHome={() => go('home')}
      onEditor={() => go('editor')}
      screen={library ? 'library' : updates ? 'update' : guide ? 'guide' : publishing ? 'publish' : results ? 'results' : dashboard === 'clients' || customers ? 'clients' : dashboard ? 'costs' : ''}
      onLibrary={() => setLibrary(true)}
      onClients={owner ? () => (pro?.Dashboard ? setDashboard('clients') : setCustomers(true)) : undefined}
      onPublish={owner && pro?.PublishCenter ? () => setPublishing(true) : undefined}
      onResults={owner && pro?.Results ? () => setResults(true) : undefined}
      onCosts={owner && pro?.Dashboard ? () => setDashboard('projects') : undefined}
      onConnect={owner ? () => setShowApi(true) : undefined}
      onAbout={() => setShowAbout(true)}
      onGuide={() => setGuide(true)}
      onUpdate={owner ? () => setUpdates(true) : undefined}
      update={newer}
      news={unseenNews()}
    />
    {view === 'home' && <Home canAutoEdit={!!pro?.EditForMe} onNext={owner && pro?.Results ? () => setResults('next') : undefined} flag={owner && pro?.TrendFlag ? <pro.TrendFlag onYes={() => setResults('inspire')} /> : undefined} currentId={project.id} onOpen={(id) => void openProject(id)} onPrompt={fromPrompt} onFiles={(files) => setFlow({ files })} onLibrary={() => setLibrary(true)} onBlank={() => void fresh('', '16:9')} onDeleted={(id) => void leave(id)} notice={notice} key={flow ? 'flow' : 'home'} />}
    <div
      hidden={view !== 'editor'}
      className={`app${simple ? ' simple' : ''}`}
      style={{ gridTemplateRows: `auto minmax(0, 1fr) 16px ${simple ? (lay.stripOpen ? `min(${sizeOf(lay, 'stripH')}px, 100vh - 430px)` : '0px') : lay.tlOpen ? `min(${sizeOf(lay, 'tlH')}px, max(150px, 100vh - ${TL_LEAVES}px))` : '0px'}` }}
      onDragOver={(e) => e.dataTransfer.types.includes('Files') && (e.preventDefault(), setDragging(true))}
      onDragLeave={(e) => e.currentTarget === e.target && setDragging(false)}
      onDrop={(e) => {
        setDragging(false);
        if (!e.dataTransfer.files.length || e.defaultPrevented) return;
        e.preventDefault();
        void actions.upload([...e.dataTransfer.files]);
      }}
    >
      <LiquidSky />
      <header className="topbar">
        <ProjectMenu />
        <span className="save-state">{saving ? t('saving') : t('saved')}</span>
        {proxy && (
          <span className="save-state">
            <Loader2 className="spin" size={14} /> {proxy.message} {Math.round(proxy.progress * 100)}%
          </span>
        )}
        <Steps
          project={project}
          exported={exported}
          onMedia={() => openTool('media')}
          onEdit={() => (pro?.EditForMe ? editThis() : setSimple(false))}
          onReview={() => (playback.pause(), playback.seek(0), playback.play())}
          onPublish={() => setExporting(true)}
        />
        <div className="tool-spacer" />
        <div className="undo-pair">
          <button className="pill" disabled={!past} onClick={() => useStore.getState().undo()} title={`${t('undo')} (Ctrl+Z)`}>
            <Undo2 size={16} /> {t('undo')}
          </button>
          <button className="icon-btn" disabled={!future} onClick={() => useStore.getState().redo()} title={`${t('redo')} (Ctrl+Y)`} aria-label={t('redo')}>
            <Redo2 size={17} />
          </button>
        </div>
        <button className="pill" onClick={() => setSimple(!simple)} aria-pressed={!simple} title={isHe ? 'מעבר בין התצוגה הפשוטה (הסרטון, הסצנות והעוזר) לעורך המלא' : 'Switch between the simple view (video, scenes, assistant) and the full editor'}>
          <Layers size={16} /> {simple ? (isHe ? 'עורך מלא' : 'Full editor') : isHe ? 'תצוגה פשוטה' : 'Simple view'}
        </button>
        {pro && (
          <button className="pill auto-pill" onClick={editThis} title={isHe ? 'ערוך לי: הרבה קליפים הופכים לסרטון אחד מהיר, שיעור או הרצאה לקליפים מוכנים, ודיבור קצר לקליפ מלוטש. בטעם שלך.' : 'Edit it for me: many clips become one fast video, a class or a talk becomes ready clips, a short talk one polished clip. In your taste.'}>
            <Sparkles size={16} /> {isHe ? 'ערוך לי' : 'Edit for me'}
          </button>
        )}
        <button className="pill places-pill" data-track="versions.open" onClick={openVersions} title={isHe ? 'אותו סרטון לריל, ליוטיוב, לטיקטוק ועוד: כל יעד בצורה שלו' : 'The same video for Reels, YouTube, TikTok and more: each place in its own shape'}>
          <Send size={16} /> {isHe ? 'יעדים' : 'Places'}
        </button>
        <div className="cta-wrap sm">
          <button className="cta" onClick={() => setExporting(true)}>
            <Download size={19} /> {t('export')}
          </button>
        </div>
      </header>
      {simple ? (
        <>
          {/* Simple view: the video, and the assistant beside it (after the video: on the left in Hebrew). */}
          <main className={`workspace simple-ws${lay.big ? ' big' : ''}`} style={{ gridTemplateColumns: `minmax(0, 1fr) 16px ${lay.big ? 'auto' : `min(${sizeOf(lay, 'dockW')}px, 100% - 300px)`}` }}>
            <Stage />
            <SideSplitter side="dock" />
            <ToolDock tool={side} onTool={(id) => (setSide(id), lay.big && lay.setLayout({ big: false, stripOpen: true, tlOpen: true, leftOpen: true, rightOpen: true }))} />
          </main>
          <TimelineSplitter strip />
          <div className="tl-slot strip-slot" hidden={!lay.stripOpen}>
            <ScenesStrip onFull={() => setSimple(false)} />
          </div>
        </>
      ) : (
        <>
          <main
            className={`workspace${lay.leftOpen ? '' : ' start-closed'}${lay.rightOpen ? '' : ' end-closed'}`}
            style={{ gridTemplateColumns: `${lay.leftOpen ? `minmax(240px, min(${sizeOf(lay, 'leftW')}px, 100% - ${lay.rightOpen ? 580 : 320}px))` : '0px'} 16px minmax(${lay.rightOpen && lay.leftOpen ? 300 : 0}px, 1fr) 16px ${lay.rightOpen ? `minmax(240px, ${sizeOf(lay, 'rightW')}px)` : '0px'}` }}
          >
            <LeftPanel />
            <SideSplitter side="start" />
            <Stage />
            <SideSplitter side="end" />
            <Inspector />
          </main>
          <TimelineSplitter />
          <div className="tl-slot" hidden={!lay.tlOpen}>
            <Timeline />
          </div>
        </>
      )}
      {exporting && <ExportDialog onClose={() => setExporting(false)} />}
      {autoEdit && pro?.EditForMe && (
        <pro.EditForMe
          projectId={project.id}
          initialContext={autoCtx?.context}
          initialShape={autoCtx?.shape}
          autoStart={autoCtx?.start}
          onClose={() => (setAutoEdit(false), setAutoCtx(null))}
          onDone={(r) => {
            setAutoEdit(false);
            setAutoCtx(null);
            if (r.kind === 'reel') void openProject(r.projectId).then(() => (setFresh1(r.projectId), setTwins(!!r.also?.length)));
            else setReview(true);
          }}
        />
      )}
      {review && pro?.ShortsWizard && <pro.ShortsWizard onClose={() => setReview(false)} />}
      <AgentFx />
      <UploadStatus />
      {dragging && <div className="drop-veil">{t('dropHere')}</div>}
    </div>
    {/* Windows the side bar opens live beside the editor, not in it: the editor is hidden on the home screen, and
        they opened there invisible (the costs, publishing, agents and about windows did nothing from home). */}
    {publishing && pro?.PublishCenter && <pro.PublishCenter onClose={() => setPublishing(false)} onDownload={() => (setPublishing(false), go('editor'), setExporting(true))} />}
    {customers && <MembersDialog onClose={() => setCustomers(false)} />}
    <UploadResume onOpen={openProject} />
    {library && <Library useLabel={isHe ? 'סרטון חדש מזה' : 'New video from this'} onUpload={(files) => (setLibrary(false), setFlow({ files }))} onClose={() => setLibrary(false)} onUse={(items) => (setLibrary(false), setFlow({ items }))} />}
    {flow && <NewVideo start={flow} onSettings={() => (setFlow(null), go('editor'), setAutoEdit(true))} onClose={() => setFlow(null)} onDone={(r) => void made(r).catch((e) => useStore.getState().notify(String(e.message || e)))} />}
    {fresh1 && fresh1 === project.id && view === 'editor' && (
      <div className="made-bar" role="status">
        <b>{isHe ? 'הסרטון מוכן' : 'Your video is ready'}</b>
        <button className="pill strong" onClick={() => (setFresh1(''), setExporting(true))}>
          <Download size={18} /> {isHe ? 'לשמור' : 'Save'}
        </button>
        <button className="pill" onClick={() => (setFresh1(''), playback.seek(0), playback.play())}>
          {isHe ? 'לצפות' : 'Watch'}
        </button>
        <button className="pill" onClick={openCover}>
          <ImageIcon size={18} /> {isHe ? 'קאבר' : 'Cover'}
        </button>
        <button className="pill" onClick={openVersions}>
          <Send size={18} /> {twins ? (isHe ? 'לגרסה השנייה, ולכל היעדים' : 'The other version, and all the places') : isHe ? 'לעוד יעדים' : 'More places'}
        </button>
        <button className="pill" onClick={() => setFresh1('')}>
          {isHe ? 'לערוך' : 'Edit'}
        </button>
      </div>
    )}
    <CoverHost />
    <VersionsHost onSwitch={openProject} />
    {dashboard && pro?.Dashboard && <pro.Dashboard initialTab={dashboard} onClose={() => setDashboard(false)} />}
    {results && pro?.Results && <pro.Results start={results === true ? undefined : results} onIdea={(text) => (setResults(false), fromPrompt(text, '9:16'))} onClose={() => setResults(false)} onOpen={(id) => (setResults(false), void openProject(id))} />}
    {showApi && <ApiDialog onClose={() => setShowApi(false)} />}
    {guide && (
      <GuideDialog
        onClose={() => setGuide(false)}
        open={{
          home: () => go('home'),
          update: owner ? () => setUpdates(true) : undefined,
          edit: pro?.EditForMe ? () => (go('editor'), editThis()) : undefined,
          library: () => setLibrary(true),
          full: () => (go('editor'), setSimple(false)),
          export: () => (go('editor'), setExporting(true)),
          publish: owner && pro?.PublishCenter ? () => setPublishing(true) : undefined,
          results: owner && pro?.Results ? () => setResults(true) : undefined,
          costs: owner && pro?.Dashboard ? () => setDashboard('projects') : undefined,
          clients: owner ? () => (pro?.Dashboard ? setDashboard('clients') : setCustomers(true)) : undefined,
          connect: owner ? () => setShowApi(true) : undefined,
          ...Object.fromEntries(TOOLS.map((x) => [`tool:${x.id}`, () => (go('editor'), openTool(x.id))])),
        }}
      />
    )}
    {updates && owner && <UpdateDialog onClose={() => setUpdates(false)} />}
    {showAbout && <AboutDialog onClose={() => setShowAbout(false)} />}
    {toast && (
      <div className="toast" role="status">
        {toast}
      </div>
    )}
   </div>
  );
}
