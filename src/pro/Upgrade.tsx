// Upgrade a finished video with real footage (server/pro/upgrade.ts). It looks, it shows a list with the sentence each
// piece belongs to, and only what stays ticked goes in. The voice and the length never change, and one press takes it out.
import { Check, Copy, ExternalLink, Film, Loader2, Play, RotateCcw, Shapes, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Job } from '../../shared/types';
import { actions } from '../actions';
import { copyText } from '../clipboard';
import { CopyForAgent } from '../components/CopyForAgent';
import { ErrorNote } from '../components/ErrorNote';
import { useT } from '../i18n';
import { playback } from '../playback';
import { useStore } from '../store';
import { post, waitJob } from './ReelMedia';
import './upgrade.css';

interface Moment {
  id: string;
  start: number;
  duration: number;
  says: string;
  what: string;
  why: string;
  kind: 'video' | 'photo' | 'drawing';
  assetId: string;
  from: number;
  source?: { name: string; url: string; license: string; credit: string };
}
interface Found {
  moments: Moment[];
  missing: string[];
  burned: boolean;
  placed: number;
}
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function Upgrade() {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const id = useStore((s) => s.project!.id);
  const [found, setFound] = useState<Found | null>(null);
  const [off, setOff] = useState<string[]>([]);
  const [wish, setWish] = useState('');
  const [drawings, setDrawings] = useState(true);
  const [busy, setBusy] = useState<'' | 'find' | 'put'>('');
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const ctrl = useRef<AbortController | null>(null);
  const load = (after?: (f: Found | null) => void) =>
    fetch(`/api/projects/${id}/pro/upgrade`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && (setFound(d.found), after?.(d.found)))
      .catch(() => {});
  useEffect(() => {
    void load();
    return () => ctrl.current?.abort();
  }, [id]);

  const find = async () => {
    setError('');
    setBusy('find');
    setJob(null);
    ctrl.current = new AbortController();
    try {
      const j = await post<Job>(`/api/projects/${id}/pro/upgrade`, { wish: wish.trim(), drawings, ui: isHe ? 'he' : 'en' });
      await waitJob(j.id, setJob, ctrl.current.signal);
      setOff([]);
      await load();
    } catch (e: any) {
      if (!ctrl.current?.signal.aborted) setError(String(e?.message || e));
    }
    if (!ctrl.current?.signal.aborted) setBusy('');
  };
  const change = async (method: 'POST' | 'DELETE') => {
    setError('');
    setBusy('put');
    try {
      await actions.server(async (pid) => {
        const r = await fetch(`/api/projects/${pid}/pro/upgrade${method === 'POST' ? '/apply' : ''}`, { method, headers: { 'content-type': 'application/json' }, body: method === 'POST' ? JSON.stringify({ ids: chosen.map((m) => m.id) }) : undefined });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || r.statusText);
        setFound(d.found);
      });
      if (method === 'POST' && chosen[0]) playback.seek(Math.max(0, chosen[0].start - 0.5));
    } catch (e: any) {
      setError(String(e?.message || e));
    }
    setBusy('');
  };

  const moments = found?.moments || [];
  const chosen = moments.filter((m) => !off.includes(m.id));
  const credits = [...new Set(chosen.map((m) => m.source?.credit).filter(Boolean))] as string[];
  const request = `${L(
    'לשדרג את הסרטון המוכן הזה: להבין על מה מדברים, למצוא צילומים אמיתיים של הדברים עצמם ממקורות שמותר להשתמש בהם (ויקימדיה, NASA, מאגרים חופשיים), ולשלב אותם על המשפטים המתאימים. הקול והאורך נשארים.',
    'Upgrade this finished video: understand what it talks about, find real footage of the things themselves from sources that allow it (Wikimedia, NASA, free libraries), and lay it over the right sentences. The voice and the length stay.',
  )}${wish.trim() ? ` ${wish.trim()}` : ''}`;

  return (
    <div className="tab-body upg">
      <h3>{L('לשדרג סרטון מוכן', 'Upgrade a finished video')}</h3>
      <p className="hint">
        {L('הסטודיו מבין על מה מדברים, מוצא צילומים אמיתיים שמותר להשתמש בהם, ומציע איפה לשלב. הקול והאורך לא משתנים.', 'The studio understands what is said, finds real footage you may use, and suggests where it goes. The voice and the length do not change.')}
      </p>
      <label>
        <span>{L('משהו מיוחד שחשוב לראות? (לא חובה)', 'Anything special to show? (optional)')}</span>
        <textarea rows={2} dir="auto" maxLength={500} value={wish} onChange={(e) => setWish(e.target.value)} placeholder={L('למשל: להראות את הקסדה האמיתית על הטייס', 'For example: show the real helmet on the pilot')} />
      </label>
      <label className="check">
        <input type="checkbox" checked={drawings} onChange={(e) => setDrawings(e.target.checked)} />
        <span>{L('להוסיף גם הנפשות למה שאי אפשר לצלם', 'Also add animations for what cannot be filmed')}</span>
      </label>
      <button className={`pill wide${moments.length ? '' : ' strong'}`} disabled={!!busy} data-track="upgrade.find" onClick={() => void find()}>
        {busy === 'find' ? <Loader2 size={18} className="spin" /> : <Sparkles size={18} />}
        {busy === 'find' ? L('מחפש', 'Looking') : moments.length ? L('לחפש שוב', 'Look again') : L('למצוא קטעים אמיתיים', 'Find real footage')}
      </button>
      {busy === 'find' && (
        <div className="upg-run" role="status">
          <progress max={1} value={job?.progress || 0} />
          <small>{job?.message || L('מתחיל', 'Starting')}</small>
          <small>{L('זה לוקח כמה דקות. אפשר להמשיך לעבוד.', 'This takes a few minutes. You can keep working.')}</small>
        </div>
      )}
      {error && <ErrorNote error={error} jump />}

      {!busy && found && !moments.length && <p className="hint">{L('לא נמצא קטע אמיתי שמתאים ומותר בשימוש. אפשר לכתוב למעלה מה חשוב לראות ולנסות שוב.', 'No real footage that fits and may be used was found. Write above what matters to see and try again.')}</p>}
      {busy !== 'find' && moments.length > 0 && (
        <>
          <ul className="upg-list">
            {moments.map((m) => {
              const on = !off.includes(m.id);
              return (
                <li key={m.id} className={on ? 'on' : ''}>
                  <button className="upg-pic" onClick={() => playback.seek(m.start + 0.1)} aria-label={L(`לעבור ל-${clock(m.start)}`, `Go to ${clock(m.start)}`)}>
                    <img src={`/api/projects/${id}/pro/upgrade/picture/${m.id}`} alt="" loading="lazy" />
                    <b>
                      <Play size={12} /> {clock(m.start)}
                    </b>
                  </button>
                  <label className="upg-what">
                    <input type="checkbox" checked={on} onChange={() => setOff(on ? [...off, m.id] : off.filter((x) => x !== m.id))} />
                    <span>
                      <strong dir="auto">{m.says ? `"${m.says}"` : m.what}</strong>
                      <small dir="auto">{m.why || m.what}</small>
                    </span>
                  </label>
                  <small className="upg-src">
                    {m.kind === 'drawing' ? <Shapes size={14} /> : <Film size={14} />}
                    {m.kind === 'drawing' ? L('הנפשה', 'Animation') : m.kind === 'photo' ? L('תמונה אמיתית', 'Real photo') : L('צילום אמיתי', 'Real footage')}
                    {m.source && (
                      <a href={m.source.url || undefined} target="_blank" rel="noreferrer noopener">
                        <bdi>{m.source.name}</bdi> <ExternalLink size={12} />
                      </a>
                    )}
                  </small>
                </li>
              );
            })}
          </ul>
          <button className="pill wide strong" disabled={!!busy || !chosen.length} data-track="upgrade.place" onClick={() => void change('POST')}>
            {busy === 'put' ? <Loader2 size={18} className="spin" /> : <Check size={18} />}
            {found?.placed ? L(`לעדכן בסרטון (${chosen.length})`, `Update the video (${chosen.length})`) : L(`לשלב בסרטון (${chosen.length})`, `Put in the video (${chosen.length})`)}
          </button>
          {!!found?.placed && (
            <button className="pill wide" disabled={!!busy} onClick={() => void change('DELETE')}>
              <RotateCcw size={17} /> {L('להוציא הכול ולחזור למקור', 'Take it all out')}
            </button>
          )}
          {credits.length > 0 && (
            <button className="pill wide" onClick={() => void copyText(credits.join('\n')).then((ok) => ok && setCopied(true))}>
              {copied ? <Check size={17} /> : <Copy size={17} />} {copied ? L('הקרדיטים הועתקו', 'Credits copied') : L('להעתיק קרדיטים לתיאור הסרטון', 'Copy credits for the description')}
            </button>
          )}
          {!!found?.missing.length && <p className="hint">{L(`לא נמצא צילום אמיתי ומותר עבור ${found.missing.length} רגעים נוספים, והם נשארו כמו שהם.`, `No real, permitted footage was found for ${found.missing.length} more moments. They stay as they are.`)}</p>}
        </>
      )}
      <CopyForAgent projectId={id} request={request} />
    </div>
  );
}
