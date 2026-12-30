// One video, several places: which places it goes to, the shape each needs, and all the files at once. A place of
// another shape gets a version of its own, framed anew, and the edit is kept (Yuval, 30.12.2026: "a real pain for creators").
import { Check, Download, Loader2, RefreshCw, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { DESTINATIONS, destinationOf } from '../../shared/destinations';
import type { Job } from '../../shared/types';
import { api } from '../api';
import { useT } from '../i18n';
import { flushSave, useStore } from '../store';
import { ErrorNote } from './ErrorNote';

interface Version {
  id: string;
  name: string;
  shape: '9:16' | '16:9';
  dests: string[];
  updatedAt: string;
}
interface File1 {
  dest: string;
  job?: Job;
}
export const openVersions = () => window.dispatchEvent(new Event('studio-versions'));

/** Mounted once per screen; opens over whatever is there. `onSwitch` opens the other shape. */
export function VersionsHost({ onSwitch }: { onSwitch: (id: string) => Promise<unknown> | void }) {
  const id = useStore((s) => s.project?.id);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const on = () => setOpen(true);
    window.addEventListener('studio-versions', on);
    return () => window.removeEventListener('studio-versions', on);
  }, []);
  useEffect(() => setOpen(false), [id]);
  return open && id ? <Versions key={id} projectId={id} onSwitch={onSwitch} onClose={() => setOpen(false)} /> : null;
}

function Versions({ projectId, onSwitch, onClose }: { projectId: string; onSwitch: (id: string) => Promise<unknown> | void; onClose: () => void }) {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const [list, setList] = useState<Version[] | null>(null);
  const [busy, setBusy] = useState<'' | 'places' | 'refresh' | 'open'>('');
  const [ask, setAsk] = useState(false);
  const [files, setFiles] = useState<File1[]>([]);
  const [error, setError] = useState('');
  const live = useRef(true);
  const url = `/api/projects/${projectId}/versions`;
  const call = async (what: typeof busy, path: string, body?: unknown) => {
    setBusy(what);
    setError('');
    try {
      await flushSave();
      const r = await fetch(url + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined);
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || r.statusText);
      if (live.current) setList(j.versions);
    } catch (e: any) {
      if (live.current) setError(String(e.message || e));
    } finally {
      if (live.current) setBusy('');
    }
  };
  useEffect(() => {
    live.current = true;
    void call('places', '');
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => ((live.current = false), window.removeEventListener('keydown', esc));
  }, []);

  const on = (list || []).flatMap((v) => v.dests);
  const toggle = (id: string) => void call('places', '', { dests: on.includes(id) ? on.filter((x) => x !== id) : [...on, id] });
  const shapeName = (s: string) => (s === '16:9' ? L('לרוחב', 'Wide') : L('לאורך', 'Tall'));
  const other = list?.[1];
  const go = async (id: string) => {
    setBusy('open');
    try {
      await flushSave();
      await onSwitch(id);
    } catch (e: any) {
      if (live.current) (setError(String(e.message || e)), setBusy(''));
    }
  };
  const working = files.some((f) => !f.job || f.job.status === 'running' || f.job.status === 'queued');
  /** Every place gets its file: its size, its rate, and its limit. */
  const saveAll = async () => {
    setError('');
    const jobs = (list || []).flatMap((v) => v.dests.map((d) => ({ v, d })));
    setFiles(jobs.map(({ d }) => ({ dest: d })));
    try {
      await flushSave();
      for (const { v, d } of jobs) {
        let j: Job = await api.exportVideo(v.id, { preset: destinationOf(d)!.preset, quality: 'high', reframe: 'fit' });
        const put = () => live.current && setFiles((x) => x.map((f) => (f.dest === d ? { dest: d, job: j } : f)));
        put();
        while (live.current && (j.status === 'running' || j.status === 'queued')) {
          await new Promise((r) => setTimeout(r, 900));
          const r = await fetch(`/api/jobs/${j.id}`).catch(() => null);
          if (r?.ok) ((j = await r.json()), put());
          else if (r?.status === 404) throw new Error('Job not found');
        }
        if (!live.current) return;
      }
    } catch (e: any) {
      if (live.current) (setFiles([]), setError(String(e.message || e)));
    }
  };
  return (
    <div className="scrim" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog cover-dlg vers" role="dialog" aria-modal="true" aria-label={L('לאן הסרטון עולה?', 'Where does the video go?')}>
        <header>
          <h2>{L('לאן הסרטון עולה?', 'Where does the video go?')}</h2>
          <button className="icon-btn sm" onClick={onClose} aria-label={L('סגירה', 'Close')}>
            <X size={18} />
          </button>
        </header>
        <p className="hint">{L('בוחרים כמה שרוצים. יעד בצורה אחרת מקבל גרסה משלו: אותה עריכה, ממוסגרת מחדש.', 'Pick as many as you like. A place of another shape gets a version of its own: the same edit, framed anew.')}</p>
        {error && <ErrorNote error={error} />}
        <div className="dest-chips" role="group" aria-label={L('יעדים', 'Places')}>
          {DESTINATIONS.map((d) => (
            <button key={d.id} type="button" aria-pressed={on.includes(d.id)} disabled={!list || !!busy || working} onClick={() => toggle(d.id)}>
              {on.includes(d.id) && <Check size={16} aria-hidden="true" />}
              {isHe ? d.he : d.en}
            </button>
          ))}
        </div>
        {!list && !error && <Loader2 className="spin" />}
        {(list || []).map((v) => (
          <div key={v.id} className={`vers-row${v.id === projectId ? ' here' : ''}`}>
            <i className={v.shape === '16:9' ? 'wide' : 'tall'} aria-hidden="true" />
            <span>
              <b>{shapeName(v.shape)}</b>
              <small>{v.dests.map((d) => L(destinationOf(d)!.he, destinationOf(d)!.en)).join(', ') || L('בלי יעד', 'No place chosen')}</small>
            </span>
            {v.id === projectId ? (
              <em>{L('פתוח עכשיו', 'Open now')}</em>
            ) : (
              <button type="button" className="pill" disabled={!!busy} onClick={() => void go(v.id)}>
                {L('לפתוח', 'Open')}
              </button>
            )}
          </div>
        ))}
        {busy === 'places' && list && (
          <p className="hint" role="status">
            <Loader2 size={16} className="spin" /> {L('מתאים את הסרטון', 'Fitting the video')}
          </p>
        )}
        {other && !files.length && (
          ask ? (
            <div className="vers-ask" role="alertdialog" aria-label={L('עדכון הגרסה השנייה', 'Update the other version')}>
              <p>{L(`הגרסה ${shapeName(other.shape)} תיבנה מחדש מהסרטון שפתוח כאן. מה שתיקנת שם ביד יוחלף.`, `The ${shapeName(other.shape).toLowerCase()} version is made again from the video open here. What you changed there by hand is replaced.`)}</p>
              <button type="button" className="pill strong" disabled={!!busy} onClick={() => void call('refresh', '/refresh', {}).then(() => live.current && setAsk(false))}>
                {busy === 'refresh' ? <Loader2 size={18} className="spin" /> : <RefreshCw size={18} />} {L('לעדכן', 'Update')}
              </button>
              <button type="button" className="pill" onClick={() => setAsk(false)}>
                {L('ביטול', 'Cancel')}
              </button>
            </div>
          ) : (
            <button type="button" className="pill" disabled={!!busy} onClick={() => setAsk(true)}>
              <RefreshCw size={18} /> {L(`שיניתי כאן משהו: לעדכן גם את הגרסה ${shapeName(other.shape)}`, `I changed something here: update the ${shapeName(other.shape).toLowerCase()} version too`)}
            </button>
          )
        )}
        {files.length > 0 ? (
          <div className="vers-files" role="status">
            {files.map((f) => (
              <div key={f.dest}>
                <b>{L(destinationOf(f.dest)!.he, destinationOf(f.dest)!.en)}</b>
                {f.job?.status === 'done' ? (
                  <a className="pill" href={`${f.job.result.url}?dl=1`} download>
                    <Download size={18} /> {L('הורדה', 'Download')}
                  </a>
                ) : f.job?.status === 'error' ? (
                  <span dir="auto">{f.job.error}</span>
                ) : (
                  <span>{f.job ? `${Math.round((f.job.progress || 0) * 100)}%` : L('ממתין', 'Waiting')}</span>
                )}
              </div>
            ))}
            {!working && (
              <button type="button" className="pill" onClick={() => setFiles([])}>
                {L('חזרה לבחירה', 'Back to the places')}
              </button>
            )}
          </div>
        ) : (
          <button type="button" className="pill strong" data-track="versions.save" disabled={!on.length || !!busy} onClick={() => void saveAll()}>
            <Download size={18} /> {on.length > 1 ? L(`לשמור ${on.length} קבצים, אחד לכל יעד`, `Save ${on.length} files, one for each place`) : L('לשמור', 'Save')}
          </button>
        )}
      </div>
    </div>
  );
}
