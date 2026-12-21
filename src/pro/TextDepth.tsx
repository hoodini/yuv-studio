// PRO: behind / in front of the speaker, for the selected title (mounted in the inspector's text section).
// Behind moves the title to a text layer between the speaker's cut-out and the original video; when that clip has no
// cut-out yet, the background removal runs first (a job with progress). Server: server/pro/depth.ts.
import { Layers2, Loader2, UserRound } from 'lucide-react';
import { useRef, useState } from 'react';
import type { Clip, Job, Track } from '../../shared/types';
import { actions } from '../actions';
import { useT } from '../i18n';
import { useStore } from '../store';
import { depthOf, depthPlan, type Depth } from './depthCore';
import { post, waitJob } from './ReelMedia';
import './depth.css';

export function TextDepth({ clip }: { clip: Clip; track: Track }) {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const project = useStore((s) => s.project)!;
  const [polled, setJob] = useState<Job | null>(null);
  // The live job events move the bar; the long poll (which answers at the end or every 25 s) is the fallback.
  const live = useStore((s) => (polled ? s.jobs[polled.id] : undefined));
  const job = live && (live.progress || 0) >= (polled?.progress || 0) ? live : polled;
  const [busy, setBusy] = useState<Depth | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  const now = depthOf(project, clip.id) || 'front';
  const behind = depthPlan(project, clip, 'behind');
  const cutSeconds = behind.ok && behind.cutout ? Math.max(1, Math.round(behind.cutout.seconds)) : 0;

  const go = async (depth: Depth) => {
    if (busy || depth === now) return;
    const c = new AbortController();
    ctrl.current = c;
    setBusy(depth);
    setJob(null);
    try {
      await actions.server(async (projectId) => {
        const j = await post<Job>(`/api/projects/${projectId}/pro/depth/${clip.id}`, { depth });
        setJob(j);
        const end = await waitJob(j.id, setJob, c.signal);
        if (end.status === 'error') throw new Error(end.error || 'failed');
        return end.result;
      });
    } finally {
      setBusy(null);
      setJob(null);
    }
  };

  return (
    <section className="insp-section depth-box">
      <h4>{L('עומק', 'Depth')}</h4>
      <div className="depth-seg" role="radiogroup" aria-label={L('עומק הכותרת', 'Title depth')}>
        <button role="radio" aria-checked={now === 'behind'} className={now === 'behind' ? 'on' : ''} disabled={!!busy || !behind.ok} onClick={() => void go('behind')} title={behind.ok ? '' : L('אין וידאו של דובר מתחת לכותרת', 'There is no video of a speaker under this title')}>
          {busy === 'behind' ? <Loader2 size={16} className="spin" /> : <UserRound size={16} />} {L('מאחורי הדובר', 'Behind the speaker')}
        </button>
        <button role="radio" aria-checked={now === 'front'} className={now === 'front' ? 'on' : ''} disabled={!!busy} onClick={() => void go('front')}>
          {busy === 'front' ? <Loader2 size={16} className="spin" /> : <Layers2 size={16} />} {L('מלפנים', 'In front')}
        </button>
      </div>
      {busy ? (
        <>
          <div className="progress">
            <i style={{ width: `${Math.max(3, (job?.progress || 0) * 100)}%` }} />
          </div>
          <p className="hint">{job?.message || L('מתחיל…', 'Starting…')}</p>
        </>
      ) : now === 'front' && behind.ok && cutSeconds ? (
        <p className="hint">{L(`כדי שהכותרת תהיה מאחור, קודם מפרידים את הדובר מהרקע בקליפ שמתחתיה (${cutSeconds} שניות; עם כרטיס מסך זה לוקח בערך אותו זמן).`, `To go behind, the speaker is first cut out of the clip under it (${cutSeconds} seconds; about as long with a GPU).`)}</p>
      ) : now === 'behind' ? (
        <p className="hint">{L('הדובר מסתיר חלק מהכותרת. גדולה ובשליש העליון זה נראה הכי טוב.', 'The speaker covers part of the title. Big and in the upper third looks best.')}</p>
      ) : !behind.ok ? (
        <p className="hint">{L('כדי לשים מאחורי הדובר, הזיזו את הכותרת לזמן שבו הוא בתמונה.', 'To put it behind the speaker, move the title to a time the speaker is on screen.')}</p>
      ) : null}
    </section>
  );
}
