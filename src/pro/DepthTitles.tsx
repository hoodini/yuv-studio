// PRO: auto depth titles, in the Smart tab. One button: the model picks the key phrases of the talk and they become
// big animated titles timed to the words, alternating behind and in front of the speaker. Server: server/pro/depth.ts.
import { Layers2, Loader2, Sparkles, UserRound } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Job } from '../../shared/types';
import { actions } from '../actions';
import { useT } from '../i18n';
import { playback } from '../playback';
import { useStore } from '../store';
import { post, waitJob } from './ReelMedia';
import './depth.css';

interface Added {
  clipId: string;
  text: string;
  start: number;
  end: number;
  depth: 'behind' | 'front';
}
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function DepthTitles({ language }: { language: string }) {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const project = useStore((s) => s.project)!;
  const [count, setCount] = useState(0);
  const [polled, setJob] = useState<Job | null>(null);
  // The live job events move the bar; the long poll (which answers at the end or every 25 s) is the fallback.
  const live = useStore((s) => (polled ? s.jobs[polled.id] : undefined));
  const job = live && (live.progress || 0) >= (polled?.progress || 0) ? live : polled;
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState<Added[]>([]);
  const ctrl = useRef<AbortController | null>(null);
  useEffect(() => () => ctrl.current?.abort(), []);
  const hasVideo = project.tracks.some((t) => t.kind === 'video' && t.clips.some((c) => c.type === 'video'));

  const go = async () => {
    const c = new AbortController();
    ctrl.current = c;
    setBusy(true);
    setJob(null);
    try {
      const r = await actions.server(async (projectId) => {
        const j = await post<Job>(`/api/projects/${projectId}/pro/depth-titles`, { count: count || undefined, language });
        setJob(j);
        const end = await waitJob(j.id, setJob, c.signal);
        if (end.status === 'error') throw new Error(end.error || 'failed');
        return end.result as { titles: Added[]; behind: number; front: number };
      });
      if (r) {
        setAdded(r.titles);
        useStore.getState().notify(L(`נוספו ${r.titles.length} כותרות: ${r.behind} מאחורי הדובר, ${r.front} מלפנים`, `Added ${r.titles.length} titles: ${r.behind} behind the speaker, ${r.front} in front`));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="engine-box smart-card depth-card">
      <h4>
        <Layers2 size={16} /> {L('כותרות בעומק', 'Depth titles')} <span className="depth-pro">PRO</span>
      </h4>
      <p className="hint">{L('המודל קורא את התמלול ובוחר את המשפטים החזקים, והם עולים ככותרות גדולות בדיוק כשהם נאמרים: פעם מאחורי הדובר (הראש מסתיר חלק מהמילים) ופעם מלפנים. הדובר מופרד מהרקע אוטומטית.', 'The model reads the transcript and picks the strongest phrases; they pop up as big titles right when they are said, one behind the speaker (the head covers part of the words), the next in front. The speaker is cut out of the background automatically.')}</p>
      <label>
        <span>{L('כמה כותרות', 'How many')}</span>
        <select value={count} onChange={(e) => setCount(Number(e.target.value))} disabled={busy}>
          <option value={0}>{L('אוטומטי לפי האורך', 'Auto, by length')}</option>
          {[4, 5, 6, 7, 8].map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
      <button className="pill wide strong" onClick={() => void go()} disabled={busy || !hasVideo}>
        {busy ? <Loader2 size={17} className="spin" /> : <Sparkles size={17} />} {busy ? `${Math.round((job?.progress || 0) * 100)}%` : L('להוסיף כותרות בעומק', 'Add depth titles')}
      </button>
      {busy && (
        <>
          <div className="progress">
            <i style={{ width: `${Math.max(3, (job?.progress || 0) * 100)}%` }} />
          </div>
          <p className="hint">{job?.message || L('מתחיל…', 'Starting…')}</p>
        </>
      )}
      {!busy && !hasVideo && <p className="hint">{L('אין וידאו בציר הזמן.', 'There is no video on the timeline.')}</p>}
      {!busy && hasVideo && !added.length && <p className="hint">{L('בפעם הראשונה הפרדת הדובר לוקחת בערך כאורך הסרטון עם כרטיס מסך. משתמש במודל שבלשונית סוכן ה-AI.', 'The first time, cutting the speaker out takes about as long as the video with a GPU. Uses the model from the AI agent tab.')}</p>}
      {added.length > 0 && (
        <ul className="depth-list">
          {added.map((a) => (
            <li key={a.clipId}>
              <button onClick={() => (playback.seek(a.start), useStore.getState().select?.([a.clipId]))} title={L('לקפוץ לכותרת', 'Jump to the title')}>
                <span className={`depth-tag ${a.depth}`}>{a.depth === 'behind' ? <UserRound size={13} /> : <Layers2 size={13} />}{a.depth === 'behind' ? L('מאחור', 'Behind') : L('מלפנים', 'Front')}</span>
                <b dir="auto">{a.text}</b>
                <span dir="ltr" className="depth-time">{mmss(a.start)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
