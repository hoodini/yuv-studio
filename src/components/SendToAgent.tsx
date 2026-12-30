import { Check, Copy, ExternalLink, Loader2, SendToBack, SquareTerminal, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { copyText } from '../clipboard';
import { ErrorNote } from './ErrorNote';
import { useT } from '../i18n';
import { playback } from '../playback';
import { flushSave, useStore } from '../store';

interface AgentInfo {
  id: string;
  label: string;
  installed: boolean;
  opens: 'app' | 'terminal' | null;
  /** It begins by itself; otherwise the user presses send there. */
  starts: boolean;
  connected: boolean;
  remote?: boolean;
}
interface Task {
  id: string;
  agent: string;
  request: string;
  snapshot: string;
  status: 'sent' | 'working' | 'done' | 'stuck';
  summary?: string;
  createdAt: string;
}
const NAMES: Record<string, string> = { codex: 'Codex', claude: 'Claude', copilot: 'GitHub Copilot', grok: 'Grok', muse: 'Muse' };
async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, { method, headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `${r.status}`);
  return d;
}
const HIDDEN = 'yuv-handoff-hidden';

/**
 * Work on the open video with an AI agent the user already has, on their own plan: the request opens in its app, it
 * edits through the studio's tools, and what it did comes back here with the changes to review.
 */
export function SendToAgent({ text, onSent }: { text: string; onSent: () => void }) {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const projectId = useStore((s) => s.project?.id);
  const reviewing = useStore((s) => !!s.review);
  const nameOf = (id: string) => NAMES[id] || L('הסוכן שלך', 'Your agent');
  const [open, setOpen] = useState(false);
  const [agents, setAgents] = useState<AgentInfo[] | null>(null);
  const [request, setRequest] = useState('');
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [tasks, setTasks] = useState<Task[]>([]);
  const [hidden, setHidden] = useState<string[]>(() => (localStorage.getItem(HIDDEN) || '').split(',').filter(Boolean));
  const hide = (id: string) => {
    const next = [id, ...hidden].slice(0, 50);
    localStorage.setItem(HIDDEN, next.join(','));
    setHidden(next);
  };

  const refresh = useCallback(async () => {
    if (!projectId) return;
    const list = await call<Task[]>('GET', `/api/projects/${projectId}/handoffs`).catch(() => null);
    if (list && useStore.getState().project?.id === projectId) setTasks(list);
  }, [projectId]);
  useEffect(() => {
    setTasks([]);
    void refresh();
    const on = () => void refresh();
    window.addEventListener('studio-handoff', on);
    return () => window.removeEventListener('studio-handoff', on);
  }, [refresh]);
  const shown = tasks.filter((t) => !hidden.includes(t.id) && !(t.agent === 'any' && t.status === 'sent')).slice(0, 2);
  const waiting = shown.some((t) => (t.status === 'sent' || t.status === 'working') && Date.now() - Date.parse(t.createdAt) < 86_400_000);
  useEffect(() => {
    if (!waiting) return;
    const id = setInterval(() => !document.hidden && void refresh(), 4000);
    return () => clearInterval(id);
  }, [waiting, refresh]);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [open]);

  const show = () => {
    setRequest(text);
    setNote('');
    setError('');
    setOpen(true);
    void call<AgentInfo[]>('GET', '/api/handoff/agents').then(setAgents, (e) => setError(e.message));
  };
  const send = async (a: AgentInfo, how: 'app' | 'terminal' | 'copy') => {
    setBusy(`${a.id}:${how}`);
    setError('');
    setNote('');
    try {
      if (how !== 'copy' && !a.connected) {
        await call('POST', '/api/handoff/connect', { agent: a.id });
        setAgents((x) => x && x.map((y) => (y.id === a.id ? { ...y, connected: true } : y)));
      }
      await flushSave();
      const r = await call<{ task: Task; prompt: string; link?: string }>('POST', `/api/projects/${projectId}/handoff`, { agent: a.id, request, how, playhead: playback.time, selection: useStore.getState().selection });
      setTasks((x) => [r.task, ...x]);
      const paste = how === 'copy' || (how === 'terminal' && !a.starts);
      if (paste) await copyText(r.prompt);
      if (r.link) {
        const link = document.createElement('a');
        link.href = r.link;
        link.click();
      }
      setNote(
        how === 'copy'
          ? L(`הבקשה הועתקה. הדביקו אותה ב-${a.label}.`, `The request is copied. Paste it in ${a.label}.`)
          : how === 'app'
            ? L(`${a.label} נפתח עם הבקשה. לחצו שם על שליחה.`, `${a.label} opened with the request. Press send there.`)
            : a.starts
              ? L(`נפתח חלון של ${a.label} והוא מתחיל לעבוד. אם הוא מבקש להתחבר לחשבון או לאשר, עושים את זה שם.`, `A window with ${a.label} opened and it starts working. If it asks you to sign in or approve, do it there.`)
              : L(`נפתח חלון של ${a.label} והבקשה הועתקה. הדביקו אותה שם.`, `A window with ${a.label} opened and the request is copied. Paste it there.`),
      );
      onSent();
    } catch (e: any) {
      setError(String(e?.message || e));
    } finally {
      setBusy('');
    }
  };
  if (!projectId) return null;
  const remote = agents?.some((a) => a.remote);

  return (
    <>
      {shown.map((task) => (
        <div key={task.id} className={`handoff-task ${task.status}`} role="status">
          <span className="handoff-head">
            {task.status === 'working' ? <Loader2 className="spin" size={15} /> : task.status === 'done' ? <Check size={15} /> : <SendToBack size={15} />}
            <b>
              {task.status === 'sent'
                ? L(`נשלח ל-${nameOf(task.agent)}, עוד לא התחיל`, `Sent to ${nameOf(task.agent)}, not started yet`)
                : task.status === 'working'
                  ? L(`${nameOf(task.agent)} עובד על הסרטון`, `${nameOf(task.agent)} is working on the video`)
                  : task.status === 'done'
                    ? L(`${nameOf(task.agent)} סיים`, `${nameOf(task.agent)} is done`)
                    : L(`${nameOf(task.agent)} לא הצליח`, `${nameOf(task.agent)} could not do it`)}
            </b>
            <button className="mini" onClick={() => hide(task.id)} aria-label={L('הסתרה', 'Hide')} title={L('הסתרה', 'Hide')}>
              <X size={13} />
            </button>
          </span>
          <p dir="auto">{task.summary || task.request.slice(0, 160)}</p>
          {task.status !== 'sent' && !reviewing && (
            <button className="link-btn" onClick={() => void useStore.getState().startReview(task.snapshot).catch(() => useStore.getState().notify(L('העותק מלפני העבודה כבר נמחק', 'The copy from before the work is gone')))}>
              {L('לראות מה השתנה ולאשר או להחזיר', 'See what changed, keep it or take it back')}
            </button>
          )}
        </div>
      ))}
      <button className="link-btn handoff-open" data-track="agent.sendto" onClick={show}>
        <SendToBack size={15} />
        {L('לפתוח ישר בסוכן שבמחשב', 'Open it in an agent on this computer')}
      </button>
      {open &&
        createPortal(
          <div className="scrim" onPointerDown={(e) => e.target === e.currentTarget && setOpen(false)}>
            <div className="dialog handoff" role="dialog" aria-modal="true" aria-label={L('שליחה לסוכן', 'Send to an agent')}>
              <header>
                <h2>{L('שליחה לסוכן', 'Send to an agent')}</h2>
                <button className="icon-btn sm" onClick={() => setOpen(false)} aria-label={L('סגירה', 'Close')}>
                  <X size={18} />
                </button>
              </header>
              <p className="hint">{L('הסוכן רואה את הסרטון ועורך אותו כאן, על המנוי שלכם אצלו. מה שהוא משנה מופיע מיד, ואפשר להחזיר הכול.', 'The agent sees the video and edits it here, on your own plan with it. Changes show at once, and you can take them all back.')}</p>
              <textarea className="text-input" dir={request ? 'auto' : isHe ? 'rtl' : 'ltr'} rows={4} autoFocus value={request} onChange={(e) => setRequest(e.target.value)} aria-label={L('מה לעשות', 'What to do')} placeholder={L('מה לעשות בסרטון?', 'What should it do with the video?')} />
              {remote && <p className="hint">{L('ממכשיר אחר אי אפשר לפתוח את הסוכנים שבמחשב. אפשר להעתיק את הבקשה ולהדביק אותה אצלם.', 'From another device the agents on the computer cannot be opened. Copy the request and paste it there.')}</p>}
              {!agents && !error && <Loader2 className="spin" size={18} />}
              <ul className="handoff-list">
                {agents?.map((a) => (
                  <li key={a.id}>
                    <span>
                      <b dir="ltr">{a.label}</b>
                      {!a.remote && <small>{!a.installed ? L('לא מותקן במחשב הזה', 'Not installed on this computer') : !a.connected ? L('יחובר לסטודיו בשליחה', 'Gets connected to the studio on sending') : a.opens === 'app' ? L('נפתח באפליקציה', 'Opens in its app') : L('נפתח בחלון טרמינל', 'Opens in a terminal window')}</small>}
                    </span>
                    <button className="icon-btn sm" disabled={!request.trim() || !!busy} onClick={() => void send(a, 'copy')} aria-label={L(`העתקת הבקשה ל-${a.label}`, `Copy the request for ${a.label}`)} title={L('העתקת הבקשה', 'Copy the request')}>
                      <Copy size={16} />
                    </button>
                    {a.installed && a.opens && (
                      <button className="pill-white" disabled={!request.trim() || !!busy} onClick={() => void send(a, a.opens!)} aria-label={L(`שליחה ל-${a.label}`, `Send to ${a.label}`)}>
                        {busy.startsWith(`${a.id}:`) ? <Loader2 className="spin" size={15} /> : a.opens === 'app' ? <ExternalLink size={15} /> : <SquareTerminal size={15} />}
                        {L('שליחה', 'Send')}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              {error && <ErrorNote error={error} />}
              <p className="handoff-note" role="status">
                {note}
              </p>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
