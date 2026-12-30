// "Update and backup": is there a newer studio, what changed in it, one button that installs it, and save points to go
// back to. The rules are in server/update.ts: a save is made before anything is installed, and media is never touched.
import { ChevronDown, Download, RotateCcw, Save as SaveIcon, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { create } from 'zustand';
import type { Release } from '../../shared/guide';
import { useT } from '../i18n';
import { flushSave } from '../store';
import { ReleaseNotes } from './Guide';
import './update.css';

interface SavePoint {
  id: string;
  at: string;
  kind: 'auto' | 'update' | 'manual';
  label: string;
  version: string;
  projects: number;
}
interface UpdateInfo {
  version: string;
  available: { version: string; notes: Release[]; blocked?: string; files?: string[] } | null;
  checkedAt?: string;
  error?: string;
  settings: { check: boolean; autoUpdate: boolean; autoSave: boolean };
  ready: boolean;
  last: { ok: boolean; action: string; from: string; to: string; at: string } | null;
  saves: SavePoint[];
}
const call = async <T,>(method: string, url: string, body?: unknown): Promise<T> => {
  const r = await fetch(url, { method, headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `${r.status}`);
  return d;
};
/** Shared with the menus, which mark that there is a new version. */
export const useUpdate = create<{ info: UpdateInfo | null; load: () => Promise<void> }>((set) => ({
  info: null,
  load: () => call<UpdateInfo>('GET', '/api/update').then((info) => set({ info }), () => {}),
}));

/** The server's words, in Hebrew. */
const HE: [RegExp, string][] = [
  [/not started with "npm start"/, 'הסטודיו הופעל בדרך שלא מאפשרת לו להפעיל את עצמו מחדש. סוגרים אותו, מפעילים עם npm start, ומנסים שוב.'],
  [/being made or uploaded/, 'משהו נוצר או עולה עכשיו. ננסה שוב כשזה ייגמר.'],
  [/Could not reach GitHub|GitHub answered|fetch failed/, 'לא הצלחתי לבדוק אם יש גרסה חדשה. כדאי לבדוק את החיבור לאינטרנט ולנסות שוב.'],
  [/changes of its own/, 'בעותק הזה של הסטודיו יש שינויים משלו בקוד, ולכן הוא לא יכול להתעדכן לבד. צריך למזג עם git.'],
  [/already the newest/, 'זו כבר הגרסה החדשה ביותר.'],
  [/already updating|is updating/, 'הסטודיו כבר מתעדכן.'],
  [/already running/, 'הגרסה הזאת כבר פועלת.'],
  [/not complete/, 'ההורדה לא הושלמה. אפשר לנסות שוב.'],
];

export function UpdateDialog({ onClose }: { onClose: () => void }) {
  const { t, isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const { info, load } = useUpdate();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [label, setLabel] = useState('');
  const [back, setBack] = useState('');
  const [projects, setProjects] = useState(false);
  const [all, setAll] = useState(false);
  useEffect(() => void load(), [load]);

  const say = (e: any) => {
    const raw = String(e?.message || e);
    const files = /^These files were changed.*?: (.*)\. Undo/.exec(raw);
    if (!isHe) return raw;
    if (files) return `הקבצים האלה שונו במחשב הזה, וגם הגרסה החדשה משנה אותם: ${files[1]}. קודם מבטלים את השינוי או שומרים אותו ב-git.`;
    return HE.find(([rx]) => rx.test(raw))?.[1] || `זה לא הצליח: ${raw}`;
  };
  const act = async (name: string, fn: () => Promise<unknown>) => {
    setBusy(name);
    setError('');
    setNote('');
    try {
      await fn();
      await load();
    } catch (e) {
      setError(say(e));
    }
    setBusy('');
  };
  /** The studio goes down for this: what was just edited is saved first, and the page waits under a veil. */
  const leave = (name: string, url: string, body?: unknown) =>
    act(name, async () => {
      await flushSave();
      await call('POST', url, body);
      window.dispatchEvent(new Event('studio:updating'));
    });
  const when = (d: string) => new Date(d).toLocaleString(isHe ? 'he-IL' : 'en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  const nameOf = (s: SavePoint) => s.label || (s.kind === 'auto' ? L('שמירה אוטומטית', 'Automatic save') : s.kind === 'update' ? L('לפני עדכון או חזרה', 'Before an update or going back') : L('שמירה שלי', 'My save'));
  const a = info?.available;
  const saves = info?.saves || [];
  const set = (k: keyof UpdateInfo['settings'], v: boolean) => act('settings', () => call('PUT', '/api/update/settings', { [k]: v }));
  const option = (k: keyof UpdateInfo['settings'], title: string, what: string) => (
    <label className="check-row up-option">
      <input type="checkbox" checked={!!info?.settings[k]} disabled={busy === 'settings' || (k === 'check' && info?.settings.autoUpdate)} onChange={(e) => void set(k, e.target.checked)} />
      <span>
        <b>{title}</b>
        <small>{what}</small>
      </span>
    </label>
  );
  return (
    <div className="scrim" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog wide updates" role="dialog" aria-modal="true" aria-label={L('עדכון וגיבוי', 'Update and backup')}>
        <header>
          <h2>{L('עדכון וגיבוי', 'Update and backup')}</h2>
          <button className="icon-btn sm" onClick={onClose} aria-label={t('close')}>
            <X size={18} />
          </button>
        </header>
        {!info ? (
          <p className="hint">{L('בודק', 'Checking')}</p>
        ) : (
          <>
            {info.last && Date.now() - Date.parse(info.last.at) < 24 * 3600_000 && (
              <p className={info.last.ok ? 'up-note' : 'up-note bad'} role="status">
                {info.last.ok
                  ? info.last.action === 'restore'
                    ? L(`חזרת לשמירה, גרסה ${info.last.to}.`, `You are back at the save, version ${info.last.to}.`)
                    : L(`העדכון לגרסה ${info.last.to} הצליח.`, `The update to version ${info.last.to} worked.`)
                  : L(`גרסה ${info.last.to} לא עלתה, אז חזרנו לבד לגרסה ${info.last.from}. שום דבר לא אבד.`, `Version ${info.last.to} did not start, so the studio went back to ${info.last.from} by itself. Nothing was lost.`)}
              </p>
            )}
            <section>
              <h3>{a ? L(`גרסה ${a.version} מוכנה להתקנה`, `Version ${a.version} is ready to install`) : L('הסטודיו מעודכן', 'The studio is up to date')}</h3>
              <p className="hint">
                {L(`אצלך: גרסה ${info.version}`, `You have version ${info.version}`)}
                {info.checkedAt && !info.error && ` · ${L('נבדק', 'checked')} ${when(info.checkedAt)}`}
              </p>
              {info.error && !error && <p className="up-note bad">{say(info.error)}</p>}
              {a?.blocked && <p className="up-note bad">{say(a.blocked === 'diverged' ? 'changes of its own' : `These files were changed on this computer, and the new version changes them too: ${(a.files || []).join(', ')}. Undo or commit the changes first.`)}</p>}
              {a && (
                <div className="up-news">
                  <h4>{L('מה ישתנה', 'What will change')}</h4>
                  {a.notes.length ? a.notes.map((r) => <ReleaseNotes key={r.version} r={r} />) : <p className="hint">{L('לגרסה הזאת אין עדיין פירוט.', 'This version has no notes yet.')}</p>}
                </div>
              )}
              <div className="up-row">
                {a && (
                  <button className="pill strong" disabled={!!busy || !!a.blocked} onClick={() => void leave('install', '/api/update/install')}>
                    <Download size={18} /> {busy === 'install' ? L('שומר ומוריד', 'Saving and downloading') : L('לעדכן עכשיו', 'Update now')}
                  </button>
                )}
                <button className="pill" disabled={!!busy} onClick={() => void act('check', async () => void (await call('POST', '/api/update/check')))}>
                  {busy === 'check' ? L('בודק', 'Checking') : L('לבדוק אם יש חדש', 'Check for a new version')}
                </button>
              </div>
              {a && <p className="hint">{L('לפני העדכון נשמר גיבוי. הפרויקטים והסרטונים נשארים כמו שהם, והסטודיו יורד לרגע וחוזר.', 'A save is made first. Your projects and videos stay as they are, and the studio goes down for a moment and comes back.')}</p>}
              {!info.ready && <p className="hint">{say('not started with "npm start"')}</p>}
            </section>

            <section>
              <h3>{L('נקודות שמירה', 'Save points')}</h3>
              <p className="hint">{L('כמו במשחק: שומרים את המצב, וחוזרים אליו כשרוצים.', 'Like in a game: save where you are, and go back whenever you want.')}</p>
              <form
                className="up-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  void act('save', async () => {
                    await flushSave();
                    await call('POST', '/api/update/saves', { label });
                    setLabel('');
                    setNote(L('נשמר.', 'Saved.'));
                  });
                }}
              >
                <input className="text-input" value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} placeholder={L('שם לשמירה, לא חובה', 'A name for it, optional')} aria-label={L('שם לשמירה', 'A name for the save')} />
                <button className="pill" disabled={!!busy}>
                  <SaveIcon size={18} /> {L('לשמור עכשיו', 'Save now')}
                </button>
              </form>
              {note && (
                <p className="up-note" role="status">
                  {note}
                </p>
              )}
              {!saves.length && <p className="hint">{L('אין עדיין שמירות.', 'No saves yet.')}</p>}
              <ul className="up-saves">
                {(all ? saves : saves.slice(0, 5)).map((s) => (
                  <li key={s.id}>
                    <div className="up-save">
                      <span>
                        <b dir="auto">{nameOf(s)}</b>
                        <small>
                          {when(s.at)} · {L(`גרסה ${s.version}`, `version ${s.version}`)} · {s.projects === 1 ? L('פרויקט אחד', '1 project') : L(`${s.projects} פרויקטים`, `${s.projects} projects`)}
                        </small>
                      </span>
                      <button className="pill sm" aria-expanded={back === s.id} disabled={!!busy} onClick={() => (setBack(back === s.id ? '' : s.id), setProjects(s.version === info.version))}>
                        <RotateCcw size={15} /> {L('לחזור לכאן', 'Go back here')}
                      </button>
                      <button className="icon-btn sm" disabled={!!busy} aria-label={L(`למחוק את השמירה ${nameOf(s)}`, `Delete the save ${nameOf(s)}`)} onClick={() => confirm(L('למחוק את השמירה? הפרויקטים של היום נשארים.', "Delete this save? Today's projects stay.")) && void act('drop', () => call('DELETE', `/api/update/saves/${s.id}`))}>
                        <Trash2 size={16} />
                      </button>
                    </div>
                    {back === s.id && (
                      <div className="up-back">
                        <label className="check-row up-option">
                          <input type="checkbox" checked={projects} disabled={s.version === info.version} onChange={(e) => setProjects(e.target.checked)} />
                          <span>
                            <b>{L('להחזיר גם את הפרויקטים כמו שהיו אז', 'Also return the projects as they were then')}</b>
                            <small>{L('שינויים שנעשו מאז יירדו מהם. פרויקטים חדשים וקבצי וידאו נשארים.', 'Changes made since are taken off them. New projects and video files stay.')}</small>
                          </span>
                        </label>
                        <p className="hint">{L('המצב של עכשיו נשמר קודם, אז אפשר גם להתחרט.', 'Where you are now is saved first, so this can be undone too.')}</p>
                        <button className="pill strong" disabled={!!busy} onClick={() => void leave('back', `/api/update/saves/${s.id}/restore`, { projects })}>
                          {busy === 'back' ? L('שומר', 'Saving') : L('לחזור', 'Go back')}
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              {saves.length > 5 && !all && (
                <button className="pill sm" onClick={() => setAll(true)}>
                  <ChevronDown size={15} /> {L(`עוד ${saves.length - 5}`, `${saves.length - 5} more`)}
                </button>
              )}
            </section>

            <section>
              <h3>{L('אוטומטי', 'Automatic')}</h3>
              {option('autoSave', L('לשמור גיבוי פעם ביום', 'Save once a day'), L('רק אם משהו השתנה. נשמרים 14 הגיבויים האחרונים.', 'Only when something changed. The last 14 are kept.'))}
              {option('check', L('לבדוק פעם ביום אם יש גרסה חדשה', 'Look for a new version once a day'), L('הבדיקה היא מול GitHub. שום דבר שלך לא נשלח.', 'It asks GitHub. Nothing of yours is sent.'))}
              {option('autoUpdate', L('להתקין גרסאות חדשות לבד', 'Install new versions by itself'), L('רק כשלא עובדים 20 דקות ושום דבר לא נוצר. תמיד אחרי גיבוי.', 'Only after 20 minutes with no work and nothing being made. Always after a save.'))}
            </section>
            {error && (
              <p className="up-note bad" role="alert">
                {error}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
