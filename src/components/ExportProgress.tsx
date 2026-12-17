// The export, while it runs: a film strip of the video itself that lights up frame by frame as the render goes,
// with a neon line at the point it has reached, a big percentage, the stage in words, the time left, and the steps.
// It follows the job two ways (live events and asking the server), so it never freezes when the live connection
// drops, and says plainly when a studio restart ended the export.
import { Check, RotateCcw } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Job, Project } from '../../shared/types';
import { clipEnd, projectDuration } from '../../shared/types';
import { thumbUrl } from '../api';
import { type ExportStage, exportStage, exportStageText } from '../exportStage';
import { useT } from '../i18n';
import { useStore } from '../store';

/** A job from the live events, and from the server directly; 'lost' when the server no longer knows it (a restart). */
export function useFollowJob(id: string): { job?: Job; lost: boolean } {
  const live = useStore((s) => (id ? s.jobs[id] : undefined));
  const [polled, setPolled] = useState<Job>();
  const [lost, setLost] = useState(false);
  useEffect(() => {
    if (!id) return;
    setLost(false);
    let stop = false;
    void (async () => {
      for (let fails = 0; !stop && fails < 40; ) {
        try {
          const res = await fetch(`/api/jobs/${id}?wait=1`);
          if (res.status === 404) return void (!stop && setLost(true));
          const j: Job = await res.json();
          fails = 0;
          if (stop) return;
          setPolled(j);
          if (j.status === 'done' || j.status === 'error') return;
        } catch {
          fails++;
          await new Promise((r) => setTimeout(r, 3000));
        }
      }
    })();
    return () => void (stop = true);
  }, [id]);
  const ended = (j?: Job) => j?.status === 'done' || j?.status === 'error';
  const job = ended(live) ? live : ended(polled) ? polled : (live?.progress || 0) >= (polled?.progress || 0) ? live || polled : polled;
  return { job, lost: lost && !ended(job) };
}

/** Frames along the timeline: the top picture at evenly spaced moments, as the studio's own small thumbnails. */
function stripFrames(p: Project, n: number) {
  const total = projectDuration(p);
  const out: (string | null)[] = [];
  for (let k = 0; k < n; k++) {
    const t = ((k + 0.5) / n) * total;
    let src: string | null = null;
    for (const tr of p.tracks) {
      if (tr.kind !== 'video' || tr.hidden) continue;
      const c = tr.clips.find((x) => t >= x.start && t < clipEnd(x));
      const a = c && p.assets.find((x) => x.id === c.assetId);
      if (!c || !a) continue;
      const thumbs = Math.max(1, (a as any).thumbs || 1);
      const at = a.kind === 'image' ? 0 : c.in + (t - c.start) * c.speed;
      const i = a.kind === 'image' ? 0 : Math.min(thumbs - 1, Math.max(0, Math.floor((at / Math.max(0.01, a.duration)) * thumbs)));
      src = thumbUrl(p.id, a.id, i);
      break;
    }
    out.push(src);
  }
  return out;
}

const STEPS: { s: ExportStage; he: string; en: string }[] = [
  { s: 'prepare', he: 'הכנה', en: 'Preparing' },
  { s: 'text', he: 'טקסט וכתוביות', en: 'Text and captions' },
  { s: 'encode', he: 'קידוד הווידאו', en: 'Encoding' },
  { s: 'done', he: 'מוכן', en: 'Done' },
];
const ORDER: ExportStage[] = ['waiting', 'prepare', 'text', 'encode', 'done'];

export function ExportProgress({ job, lost, onRetry, label }: { job?: Job; lost?: boolean; onRetry?: () => void; label?: string }) {
  const project = useStore((s) => s.project)!;
  const { isHe } = useT();
  const L = (h: string, e: string) => (isHe ? h : e);
  const n = 9;
  const frames = useMemo(() => stripFrames(project, n), [project.id, project.rev]);
  const p = Math.max(0, Math.min(1, job?.progress || 0));
  const { stage, ahead } = exportStage(job?.message, job?.status);
  // Time left, from the pace since the render itself began (not counting the wait in the queue).
  const began = useRef(0);
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(id);
  }, []);
  if (stage !== 'waiting' && !began.current) began.current = performance.now();
  const secs = began.current ? (performance.now() - began.current) / 1000 : 0;
  const left = p > 0.04 && secs > 3 ? (secs * (1 - p)) / p : NaN;
  const leftText = !isFinite(left) ? '' : left < 45 ? L('עוד כמה שניות', 'a few seconds left') : left < 90 ? L('עוד כדקה', 'about a minute left') : L(`עוד כ-${Math.round(left / 60)} דקות`, `about ${Math.round(left / 60)} minutes left`);
  const at = ORDER.indexOf(stage);

  if (lost)
    return (
      <div className="xp xp-lost" role="alert">
        <strong>{L('הסטודיו הופעל מחדש באמצע הייצוא, אז הייצוא נעצר.', 'The studio restarted during the export, so it stopped.')}</strong>
        <span className="hint">{L('שום דבר בפרויקט לא נפגע. אפשר פשוט לייצא שוב.', 'Nothing in the project was harmed. Just export again.')}</span>
        {onRetry && (
          <button className="pill-white" onClick={onRetry}>
            <RotateCcw size={14} /> {L('לייצא שוב', 'Export again')}
          </button>
        )}
      </div>
    );

  return (
    <div className={`xp${stage === 'waiting' ? ' waiting' : ''}`} aria-live="polite">
      {label && <div className="xp-label">{label}</div>}
      {/* Left to right like the timeline, in either language: the start of the video is on the left. */}
      <div className="xp-strip" dir="ltr" style={{ ['--p' as any]: p }}>
        {frames.map((src, k) => {
          const a = k / n;
          const b = (k + 1) / n;
          const state = p >= b ? 'done' : p > a ? 'now' : 'todo';
          return (
            <div key={k} className={`xp-frame ${state}`}>
              {src ? <img src={src} alt="" draggable={false} /> : <i />}
              {state === 'now' && <span className="xp-scan" />}
            </div>
          );
        })}
        <span className="xp-edge" aria-hidden />
      </div>
      <div className="xp-head">
        <strong dir="auto">{exportStageText(job?.message || '', isHe, job?.status)}</strong>
        <span className="xp-pct" dir="ltr">
          {Math.round(p * 100)}%
        </span>
      </div>
      <div className="xp-bar" dir="ltr">
        <i style={{ transform: `scaleX(${Math.max(0.01, p)})` }} />
      </div>
      <div className="xp-meta">
        <span>{stage === 'waiting' ? L(`עוד ${ahead} לפניו בתור. הוא יתחיל לבד.`, `${ahead} ahead in the queue. It starts by itself.`) : leftText || L('מחשב כמה זמן נשאר…', 'Working out the time left…')}</span>
      </div>
      <ol className="xp-steps">
        {STEPS.map((x) => {
          const i = ORDER.indexOf(x.s);
          return (
            <li key={x.s} className={at > i ? 'done' : at === i ? 'now' : ''}>
              <span className="dot">{at > i ? <Check size={11} strokeWidth={3} /> : null}</span>
              {L(x.he, x.en)}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
