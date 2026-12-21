// PRO: clips ready to post (server/pro/shorts.ts). The open video in; short clips out, each with captions, zooms,
// a hook title, its sources on screen, a cover and a post text, and each an ordinary project to keep editing.
// The last run of a video comes back when the window opens again, so the review is never lost.
import { Check, Clapperboard, Copy, Download, ExternalLink, Loader2, Minus, Plus, RotateCcw, Send, Sparkles, Trash2, X } from 'lucide-react';
import { ApproveBox } from './ApproveBox';
import { PublishCenter } from './PublishCenter';
import { useEffect, useRef, useState } from 'react';
import type { Job } from '../../shared/types';
import { projectDuration } from '../../shared/types';
import { clientId } from '../api';
import { useT } from '../i18n';
import { flushSave, useStore } from '../store';
import { ErrorBox, fmtDur, fmtLeft, post, StudioError, waitJob } from './ReelMedia';
import './reel.css';
import './shorts.css';

type Aspect = '9:16' | '16:9' | '1:1';
interface Clip {
  projectId: string;
  name: string;
  title: string;
  hook: string;
  reason: string;
  refs: string[];
  post: string;
  hashtags: string[];
  duration: number;
  from: number;
  to: number;
  stitched: boolean;
  cover?: string;
}
interface Run {
  sourceId: string;
  at: string;
  topic: string;
  options: { aspect: Aspect };
  clips: Clip[];
  notes: string[];
}
type Stage = { step: 'loading' } | { step: 'form' } | { step: 'run'; progress: number; message: string } | { step: 'review' } | { step: 'error'; message: string; detail?: string };

const mmss = (sec: number) => {
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const PRESET: Record<Aspect, string> = { '9:16': 'reels', '16:9': 'youtube', '1:1': 'square' };

function Choice<T extends string | number>({ value, set, options, label }: { value: T; set: (v: T) => void; options: [T, string][]; label: string }) {
  return (
    <div className="chip-row wrap" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={String(v)} role="radio" aria-checked={value === v} className={`chip-btn${value === v ? ' active' : ''}`} onClick={() => set(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}

export function ShortsWizard({ onClose }: { onClose: () => void }) {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const project = useStore((s) => s.project)!;
  const { open, notify } = useStore.getState();
  const length = projectDuration(project);
  const [stage, setStage] = useState<Stage>({ step: 'loading' });
  const [run, setRun] = useState<Run | null>(null);
  const [auto, setAuto] = useState(false);
  const [count, setCount] = useState(3);
  const [maxSec, setMaxSec] = useState(60);
  const [aspect, setAspect] = useState<Aspect>('9:16');
  const [style, setStyle] = useState<'respectful' | 'energetic'>('respectful');
  const [faithful, setFaithful] = useState(true);
  const [captions, setCaptions] = useState(true);
  const [zoom, setZoom] = useState(true);
  const [tighten, setTighten] = useState(true);
  const [title, setTitle] = useState(true);
  const [bumpers, setBumpers] = useState(false);
  const [cover, setCover] = useState(true);
  const [focus, setFocus] = useState('');
  const [exports, setExports] = useState<Record<string, { state: 'busy' | 'done' | 'error'; progress: number; url?: string; error?: string }>>({});
  const [copied, setCopied] = useState('');
  const [center, setCenter] = useState(false);
  const ctrl = useRef<AbortController | null>(null);
  const t0 = useRef(0);

  useEffect(() => {
    fetch(`/api/projects/${project.id}/pro/shorts`, { headers: { 'x-client-id': clientId } })
      .then((r) => r.json())
      .then((d) => {
        if (d?.run?.clips?.length) (setRun(d.run), setStage({ step: 'review' }));
        else setStage({ step: 'form' });
      })
      .catch(() => setStage({ step: 'form' }));
    return () => ctrl.current?.abort();
  }, [project.id]);
  // The calm style is the faithful one by default; the energetic one may stitch.
  useEffect(() => setFaithful(style === 'respectful'), [style]);

  const clipsWanted = auto ? 6 : count;
  // A rough time: the transcription (only the first time), one read of the talk, then each clip (cut, follow, cover).
  const willTake = Math.min(length / 6, 900) + 45 + clipsWanted * 30;
  const busy = stage.step === 'run';

  const go = async () => {
    const c = new AbortController();
    ctrl.current = c;
    t0.current = performance.now();
    try {
      await flushSave();
      setStage({ step: 'run', progress: 0, message: L('מתחיל', 'Starting') });
      const job = await post<Job>(`/api/projects/${project.id}/pro/shorts`, { count: auto ? 0 : count, maxSec, aspect, style, faithful, captions, zoom, tighten, title, bumpers, cover, focus, ui: isHe ? 'he' : 'en' });
      const end = await waitJob(
        job.id,
        (j) => setStage({ step: 'run', progress: j.progress, message: j.message }),
        c.signal,
        (w) => w && setStage((s) => (s.step === 'run' ? { ...s, message: L('החיבור לסטודיו נפל לרגע, ממשיך לנסות…', 'Lost the studio for a moment, still trying…') } : s)),
      );
      if (end.status === 'error') throw new StudioError(end.error || 'failed', `shorts job ${job.id}: ${end.error || ''}`);
      setRun(end.result);
      setExports({});
      setStage({ step: 'review' });
    } catch (e: any) {
      if (c.signal.aborted) return;
      setStage({ step: 'error', message: String(e.message || e), detail: e instanceof StudioError ? e.detail : '' });
    }
  };

  const exportOne = async (c: Clip) => {
    setExports((x) => ({ ...x, [c.projectId]: { state: 'busy', progress: 0 } }));
    try {
      const job = await post<Job>(`/api/projects/${c.projectId}/export`, { preset: PRESET[run?.options.aspect || '9:16'] });
      const ac = new AbortController();
      const end = await waitJob(job.id, (j) => setExports((x) => ({ ...x, [c.projectId]: { state: 'busy', progress: j.progress } })), ac.signal);
      if (end.status === 'error') throw new Error(end.error || 'export failed');
      setExports((x) => ({ ...x, [c.projectId]: { state: 'done', progress: 1, url: end.result?.url } }));
    } catch (e: any) {
      setExports((x) => ({ ...x, [c.projectId]: { state: 'error', progress: 0, error: String(e.message || e) } }));
    }
  };
  const exportAll = async () => {
    for (const c of run?.clips || []) if (exports[c.projectId]?.state !== 'done') await exportOne(c);
  };
  const remove = async (c: Clip) => {
    if (!confirm(L(`למחוק את הקליף "${c.title}"? הפרויקט שלו יימחק.`, `Delete the clip "${c.title}"? Its project will be deleted.`))) return;
    await fetch(`/api/projects/${project.id}/pro/shorts/${c.projectId}`, { method: 'DELETE', headers: { 'x-client-id': clientId } });
    setRun((r) => r && { ...r, clips: r.clips.filter((x) => x.projectId !== c.projectId) });
  };
  const copy = async (c: Clip) => {
    const text = `${c.post}\n\n${c.hashtags.join(' ')}`;
    try {
      await navigator.clipboard.writeText(text);
    } catch {}
    setCopied(c.projectId);
    setTimeout(() => setCopied(''), 1600);
  };
  const left = stage.step === 'run' && stage.progress > 0.05 ? ((performance.now() - t0.current) / 1000) * ((1 - stage.progress) / stage.progress) : NaN;

  return (
    <div className="scrim" onPointerDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="dialog wide reel-wizard shorts-wizard" role="dialog" aria-modal="true" aria-label={L('קליפים מוכנים לפרסום', 'Clips ready to post')}>
        <header>
          <h2>
            <Clapperboard size={20} /> {L('קליפים מוכנים לפרסום', 'Clips ready to post')} <span className="pro-badge">PRO</span>
          </h2>
          <button className="icon-btn sm" onClick={busy ? () => (ctrl.current?.abort(), setStage({ step: 'form' })) : onClose} aria-label={L('סגירה', 'Close')}>
            <X size={18} />
          </button>
        </header>

        {stage.step === 'loading' && (
          <div className="reel-progress">
            <Loader2 size={30} className="spin" />
          </div>
        )}

        {stage.step === 'run' && (
          <div className="reel-progress">
            <div className="sw-run">
              <Loader2 size={34} className="spin" />
              <strong dir="auto">{stage.message}</strong>
              <div className="reel-bar">
                <i style={{ width: `${Math.round(stage.progress * 100)}%` }} />
              </div>
              <span className="hint">{fmtLeft(left, isHe) ? L(`${fmtLeft(left, isHe)} (לפי הקצב עד עכשיו)`, `${fmtLeft(left, isHe)} (at the pace so far)`) : L(`בדרך כלל ${fmtDur(willTake, true)}`, `Usually ${fmtDur(willTake, false)}`)}</span>
              <ol className="sw-steps">
                <li className={stage.progress >= 0.26 ? 'done' : 'now'}>{L('תמלול', 'Transcribing')}</li>
                <li className={stage.progress >= 0.4 ? 'done' : stage.progress >= 0.26 ? 'now' : ''}>{L('קריאת כל השיעור ובחירה', 'Reading it all and choosing')}</li>
                <li className={stage.progress >= 0.99 ? 'done' : stage.progress >= 0.4 ? 'now' : ''}>{L('חיתוך, זומים, כתוביות וקאבר', 'Cutting, zooms, captions, cover')}</li>
              </ol>
            </div>
            <button className="mini" onClick={() => (ctrl.current?.abort(), setStage({ step: 'form' }))}>
              {L('ביטול', 'Cancel')}
            </button>
          </div>
        )}

        {stage.step === 'review' && run && (
          <div className="sw-review">
            <div className="sw-head">
              <div>
                {run.topic && (
                  <p className="sw-topic" dir="auto">
                    <b>{L('הנושא:', 'Topic:')}</b> {run.topic}
                  </p>
                )}
                <p className="hint">{L(`${run.clips.length} קליפים. כל אחד הוא פרויקט רגיל: אפשר לפתוח ולערוך ביד או עם סוכן ה-AI.`, `${run.clips.length} clips. Each one is an ordinary project: open it and edit by hand or with the AI agent.`)}</p>
              </div>
              <div className="sw-actions">
                <button className="pill strong" onClick={() => void exportAll()} disabled={!run.clips.length}>
                  <Download size={16} /> {L('ייצוא של כולם', 'Export all')}
                </button>
                <button className="pill-ghost" onClick={() => setCenter(true)}>
                  <Send size={14} /> {L('מרכז הפרסום', 'Publishing center')}
                </button>
                <button className="pill-ghost" onClick={() => setStage({ step: 'form' })}>
                  <RotateCcw size={14} /> {L('סבב חדש', 'New run')}
                </button>
              </div>
            </div>
            {run.notes.map((n, i) => (
              <p key={i} className="hint warn" dir="auto">
                {n}
              </p>
            ))}
            <div className="sw-grid">
              {run.clips.map((c, i) => {
                const ex = exports[c.projectId];
                return (
                  <article key={c.projectId} className="sw-card">
                    <div className={`sw-cover a${(run.options.aspect || '9:16').replace(':', '')}`}>
                      {c.cover ? <img src={c.cover} alt={c.title} loading="lazy" /> : <span className="sw-nocover">{c.title}</span>}
                      <span className="sw-num">{i + 1}</span>
                      <span className="sw-dur" dir="ltr">
                        {Math.round(c.duration)}s
                      </span>
                    </div>
                    <div className="sw-body">
                      <h3 dir="auto">{c.title}</h3>
                      <p className="sw-hook" dir="auto">
                        “{c.hook}”
                      </p>
                      <p className="hint" dir="auto">
                        {c.reason}
                      </p>
                      <p className="sw-meta" dir="auto">
                        {L('מהסרטון:', 'From the video:')}{' '}
                        <span dir="ltr">
                          {mmss(c.from)}–{mmss(c.to)}
                        </span>
                        {c.stitched ? L(' · מחובר מכמה חלקים', ' · joined from several parts') : ''}
                      </p>
                      {c.refs.length > 0 && (
                        <div className="sw-refs">
                          {c.refs.map((r) => (
                            <span key={r} dir="auto">
                              {r}
                            </span>
                          ))}
                        </div>
                      )}
                      {c.post && (
                        <div className="sw-post">
                          <p dir="auto">{c.post}</p>
                          <p dir="ltr" className="sw-tags">
                            {c.hashtags.join(' ')}
                          </p>
                          <button className="pill-ghost" onClick={() => void copy(c)}>
                            {copied === c.projectId ? <Check size={13} /> : <Copy size={13} />} {copied === c.projectId ? L('הועתק', 'Copied') : L('להעתיק טקסט לפוסט', 'Copy the post text')}
                          </button>
                        </div>
                      )}
                      <div className="sw-btns">
                        {ex?.state === 'done' && ex.url ? (
                          <a className="pill-white" href={`${ex.url}?dl=1`} download>
                            <Download size={14} /> {L('הורדה', 'Download')}
                          </a>
                        ) : (
                          <button className="pill-white" onClick={() => void exportOne(c)} disabled={ex?.state === 'busy'}>
                            {ex?.state === 'busy' ? <Loader2 size={14} className="spin" /> : <Download size={14} />} {ex?.state === 'busy' ? `${Math.round(ex.progress * 100)}%` : L('ייצוא', 'Export')}
                          </button>
                        )}
                        {c.cover && (
                          <a className="pill-ghost" href={`${c.cover}?dl=1`} download>
                            {L('קאבר', 'Cover')}
                          </a>
                        )}
                        <button className="pill-ghost" onClick={() => (onClose(), void open(c.projectId))}>
                          <ExternalLink size={14} /> {L('לעריכה', 'Edit')}
                        </button>
                        <button className="mini" onClick={() => void remove(c)} aria-label={L('מחיקה', 'Delete')} title={L('מחיקה', 'Delete')}>
                          <Trash2 size={14} />
                        </button>
                      </div>
                      <ApproveBox clip={{ projectId: c.projectId, sourceId: run.sourceId, title: c.title, caption: c.post, hashtags: c.hashtags, cover: c.cover }} he={isHe} onOpenCenter={() => setCenter(true)} />
                      {ex?.state === 'error' && (
                        <p className="hint warn" dir="auto">
                          {ex.error}
                        </p>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
            {!run.clips.length && <p className="hint">{L('אין קליפים בסבב הזה. אפשר להריץ סבב חדש.', 'No clips in this run. Start a new one.')}</p>}
          </div>
        )}

        {(stage.step === 'form' || stage.step === 'error') && (
          <>
            <section>
              <p className="sw-source" dir="auto">
                {L('מתוך:', 'From:')} <b>{project.name}</b> · <span dir="ltr">{mmss(length)}</span>
              </p>
              {length < 30 && <p className="hint warn">{L('הסרטון בפרויקט קצר מדי. קודם מעלים את השיעור או ההרצאה המלאים.', 'The video in this project is too short. Upload the full talk first.')}</p>}
            </section>
            <section className="reel-grid">
              <div>
                <h3>{L('1. כמה קליפים', '1. How many clips')}</h3>
                <div className="sw-count">
                  <button className="icon-btn sm" onClick={() => setCount((n) => Math.max(1, n - 1))} disabled={auto || count <= 1} aria-label={L('פחות', 'Fewer')}>
                    <Minus size={16} />
                  </button>
                  <b dir="ltr" className={auto ? 'off' : ''}>
                    {count}
                  </b>
                  <button className="icon-btn sm" onClick={() => setCount((n) => Math.min(12, n + 1))} disabled={auto || count >= 12} aria-label={L('יותר', 'More')}>
                    <Plus size={16} />
                  </button>
                </div>
                <label className="reel-check">
                  <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> {L('כמה שיש טובים (עד 12)', 'As many good ones as there are (up to 12)')}
                </label>
              </div>
              <div>
                <h3>{L('2. אורך מקסימלי', '2. Longest clip')}</h3>
                <Choice value={maxSec} set={setMaxSec} label={L('אורך', 'Length')} options={[[30, L('30 שניות', '30 s')], [45, L('45 שניות', '45 s')], [60, L('60 שניות', '60 s')], [90, L('90 שניות', '90 s')]]} />
              </div>
            </section>
            <section className="reel-grid">
              <div>
                <h3>{L('3. צורה', '3. Shape')}</h3>
                <Choice value={aspect} set={setAspect} label={L('צורה', 'Shape')} options={[['9:16', L('9:16 · רילס, טיקטוק', '9:16 · Reels, TikTok')], ['16:9', L('16:9 · יוטיוב', '16:9 · YouTube')], ['1:1', L('1:1 · פיד', '1:1 · Feed')]]} />
              </div>
              <div>
                <h3>{L('4. סגנון', '4. Style')}</h3>
                <Choice value={style} set={setStyle} label={L('סגנון', 'Style')} options={[['respectful', L('מכובד · שיעורים והרצאות', 'Calm · classes and talks')], ['energetic', L('אנרגטי · פודקאסט ורשתות', 'Energetic · podcasts and social')]]} />
              </div>
            </section>
            <section>
              <h3>{L('5. מה להוסיף', '5. What to add')}</h3>
              <div className="sw-checks">
                <label className="reel-check">
                  <input type="checkbox" checked={faithful} onChange={(e) => setFaithful(e.target.checked)} /> {L('נאמן למקור: כל קליף קטע רציף אחד, בלי חיבורים', 'Faithful: each clip one continuous stretch, never joined')}
                </label>
                <label className="reel-check">
                  <input type="checkbox" checked={captions} onChange={(e) => setCaptions(e.target.checked)} /> {L('כתוביות', 'Captions')}
                </label>
                <label className="reel-check">
                  <input type="checkbox" checked={zoom} onChange={(e) => setZoom(e.target.checked)} /> {L('זומים חלקים', 'Smooth zooms')}
                </label>
                <label className="reel-check">
                  <input type="checkbox" checked={tighten} onChange={(e) => setTighten(e.target.checked)} /> {L('להוריד מילות מילוי ושתיקות ארוכות', 'Cut fillers and long pauses')}
                </label>
                <label className="reel-check">
                  <input type="checkbox" checked={title} onChange={(e) => setTitle(e.target.checked)} /> {L('כותרת הוק בהתחלה', 'A hook title at the start')}
                </label>
                <label className="reel-check">
                  <input type="checkbox" checked={cover} onChange={(e) => setCover(e.target.checked)} /> {L('תמונת קאבר לכל קליף', 'A cover image for each clip')}
                </label>
                <label className="reel-check">
                  <input type="checkbox" checked={bumpers} onChange={(e) => setBumpers(e.target.checked)} /> {L('פתיח וסגיר מערכת המותג', 'Intro and outro from the brand kit')}
                </label>
              </div>
            </section>
            <section>
              <h3>{L('6. לכוון לנושא (לא חובה)', '6. Steer to a topic (optional)')}</h3>
              <input className="text-input" dir="auto" value={focus} maxLength={300} onChange={(e) => setFocus(e.target.value)} placeholder={L('למשל: רק על שבת · הסיפור על הרבי · הטיפ המעשי', 'e.g. only about Shabbat · the story about the Rebbe · the practical tip')} />
            </section>
            {stage.step === 'error' && <ErrorBox error={stage} he={isHe} onRetry={() => void go()} />}
            <div className="cta-wrap">
              <button className="cta" onClick={() => void go()} disabled={length < 30}>
                <Sparkles size={20} /> {auto ? L('ליצור את הקליפים', 'Make the clips') : count === 1 ? L('ליצור קליף אחד', 'Make one clip') : L(`ליצור ${count} קליפים`, `Make ${count} clips`)}
              </button>
            </div>
            <p className="reel-eta">{L(`ייקח ${fmtDur(willTake, true)}. השיעור נקרא כולו לפני הבחירה, וכל קליף נבדק שהוא עומד בפני עצמו.`, `About ${fmtDur(willTake, false)}. The whole talk is read before choosing, and each clip is checked to stand on its own.`)}</p>
            {run && (
              <p className="reel-eta">
                <button className="link-btn" onClick={() => setStage({ step: 'review' })}>
                  {L(`חזרה לקליפים מהסבב הקודם (${run.clips.length})`, `Back to the clips of the last run (${run.clips.length})`)}
                </button>
              </p>
            )}
          </>
        )}
      </div>
      {center && <PublishCenter onClose={() => setCenter(false)} />}
    </div>
  );
}
