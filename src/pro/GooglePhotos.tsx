// PRO: pick from Google Photos for the auto reel (server/pro/gphotos.ts). One button that does what is needed next:
// set up the OAuth client (once), connect the account (once), then open Google's own picker and wait for the pick.
import { Check, ExternalLink, Images, Loader2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { clientId } from '../api';

export interface GItem {
  id: string;
  video: boolean;
  name: string;
  width: number;
  height: number;
  /** false: Google is still processing this video and can't hand it over yet */
  ready: boolean;
}
export interface GPick {
  sessionId: string;
  count: number;
  videos: number;
  photos: number;
  items: GItem[];
}
/** A sharp thumbnail of a pick, sized for the screen it is shown on (Google crops it to a square). */
export const gThumb = (sid: string, id: string, css = 120) => `/api/pro/gphotos/sessions/${encodeURIComponent(sid)}/items/${encodeURIComponent(id)}/thumb?s=${Math.min(1600, Math.ceil((css * (window.devicePixelRatio || 1)) / 64) * 64)}`;

/** Google's picker can't live inside the page (Google forbids framing it), so on a computer it opens as a window
 *  centred over the studio, and closes itself when the pick is done. A phone opens it in Google Photos / a new tab. */
function openPickerWindow() {
  const phone = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820;
  if (phone) return window.open('', '_blank');
  const w = Math.min(1040, screen.availWidth - 40);
  const h = Math.min(780, screen.availHeight - 60);
  const left = Math.round((window.screenX || 0) + (window.outerWidth - w) / 2);
  const top = Math.round((window.screenY || 0) + (window.outerHeight - h) / 2);
  return window.open('', 'gphotos-picker', `popup=yes,width=${w},height=${h},left=${left},top=${top}`);
}
type Status = { configured: boolean; connected: boolean; clientHint: string };

async function call<T>(method: string, url: string, body?: any): Promise<T> {
  const res = await fetch(url, { method, headers: { 'x-client-id': clientId, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `${res.status}`);
  return data as T;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function GooglePhotosPick({ he, onPicked, disabled }: { he: boolean; onPicked: (p: GPick) => void; disabled?: boolean }) {
  const L = (h: string, e: string) => (he ? h : e);
  const [status, setStatus] = useState<Status | null>(null);
  const [setup, setSetup] = useState(false);
  const [id, setId] = useState('');
  const [secret, setSecret] = useState('');
  const [redirect, setRedirect] = useState('');
  const [wait, setWait] = useState<'' | 'connect' | 'pick'>('');
  const [error, setError] = useState('');
  const [openUrl, setOpenUrl] = useState('');
  const stop = useRef(false);

  const refresh = () => call<Status>('GET', '/api/pro/gphotos/status').then(setStatus).catch(() => setStatus(null));
  useEffect(() => {
    void refresh();
    void call<{ redirectUri: string }>('GET', '/api/pro/gphotos/redirect-uri').then((r) => setRedirect(r.redirectUri)).catch(() => {});
    const onMsg = (e: MessageEvent) => e.origin === location.origin && e.data?.gphotos && void refresh().then(() => setWait(''));
    window.addEventListener('message', onMsg);
    return () => {
      stop.current = true;
      window.removeEventListener('message', onMsg);
    };
  }, []);

  const save = async () => {
    setError('');
    try {
      await call('POST', '/api/pro/gphotos/config', { clientId: id, clientSecret: secret });
      setSecret('');
      setSetup(false);
      await refresh();
    } catch (e: any) {
      setError(String(e.message || e));
    }
  };

  const connect = async () => {
    setError('');
    setWait('connect');
    window.open('/api/pro/gphotos/connect', 'gphotos', 'width=520,height=700');
    // The popup tells us when it is done; poll too, in case the message never arrives (iOS opens a tab).
    stop.current = false;
    for (let i = 0; i < 150 && !stop.current; i++) {
      await sleep(2000);
      const s = await call<Status>('GET', '/api/pro/gphotos/status').catch(() => null);
      if (s?.connected) {
        setStatus(s);
        break;
      }
    }
    setWait('');
  };

  const pick = async () => {
    setError('');
    setOpenUrl('');
    // Open the window now, inside the tap, or the browser blocks it; it gets Google's address a moment later.
    const w = openPickerWindow();
    setWait('pick');
    stop.current = false;
    try {
      const s = await call<{ id: string; pickerUri: string; pollMs: number; timeoutMs: number }>('POST', '/api/pro/gphotos/sessions');
      const url = `${s.pickerUri.replace(/\/$/, '')}/autoclose`;
      if (w) w.location.href = url;
      else setOpenUrl(url);
      const until = Date.now() + Math.min(s.timeoutMs || 1_800_000, 3_600_000);
      let poll = s.pollMs;
      while (!stop.current && Date.now() < until) {
        await sleep(poll);
        const g = await call<{ done: boolean; pollMs: number }>('GET', `/api/pro/gphotos/sessions/${s.id}`);
        poll = g.pollMs || poll;
        if (g.done) {
          if (w && !w.closed) w.close();
          window.focus();
          const n = await call<Omit<GPick, 'sessionId'>>('GET', `/api/pro/gphotos/sessions/${s.id}/items`);
          if (n.count) onPicked({ sessionId: s.id, ...n });
          return;
        }
        if (w && w.closed && poll > 2500) poll = 2500; // closed without "Done": one more look, then the timeout ends it
      }
      if (stop.current) void call('DELETE', `/api/pro/gphotos/sessions/${s.id}`).catch(() => {});
    } catch (e: any) {
      w?.close();
      setError(String(e.message || e));
      void refresh();
    } finally {
      setWait('');
      setOpenUrl('');
    }
  };

  const disconnect = async () => {
    await call('POST', '/api/pro/gphotos/disconnect').catch(() => {});
    await refresh();
  };

  if (!status) return null;
  return (
    <div className="gp">
      {wait ? (
        <div className="gp-wait" aria-live="polite">
          <Loader2 size={18} className="spin" />
          <span>{wait === 'connect' ? L('מתחברים לגוגל בחלון שנפתח…', 'Signing in to Google in the window that opened…') : L('בוחרים בחלון של גוגל פוטוס ולוחצים "סיום". החלון ייסגר לבד, והבחירות יופיעו כאן.', 'Pick in the Google Photos window and tap "Done". It closes by itself and your picks show up here.')}</span>
          {openUrl && (
            <a className="mini" href={openUrl} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={14} /> {L('לפתוח את גוגל פוטוס', 'Open Google Photos')}
            </a>
          )}
          <button className="mini" onClick={() => ((stop.current = true), setWait(''))}>
            <X size={14} /> {L('ביטול', 'Cancel')}
          </button>
        </div>
      ) : (
        <div className="gp-row">
          <button className="pill strong gp-btn" disabled={disabled} onClick={() => (!status.configured ? setSetup((v) => !v) : !status.connected ? void connect() : void pick())}>
            <Images size={17} /> {!status.configured ? L('חיבור לגוגל פוטוס', 'Connect Google Photos') : !status.connected ? L('התחברות לגוגל פוטוס', 'Sign in to Google Photos') : L('בחירה מגוגל פוטוס', 'Pick from Google Photos')}
          </button>
          {status.connected && (
            <button className="mini" onClick={() => void disconnect()}>
              {L('ניתוק', 'Disconnect')}
            </button>
          )}
          {status.configured && !status.connected && (
            <button className="mini" onClick={() => setSetup((v) => !v)}>
              {L('הגדרות', 'Settings')}
            </button>
          )}
        </div>
      )}
      {setup && !wait && (
        <div className="gp-setup">
          <p className="hint">
            {L(
              'פעם אחת: יוצרים ב-Google Cloud מפתח OAuth מסוג Web application, מדליקים את Photos Picker API, ומוסיפים את הכתובת הזו ל-Authorized redirect URIs:',
              'Once: in Google Cloud create an OAuth client of type Web application, enable the Photos Picker API, and add this address to Authorized redirect URIs:',
            )}
          </p>
          {redirect && (
            <code className="gp-uri" dir="ltr">
              {redirect}
            </code>
          )}
          <input className="text-input" dir="ltr" value={id} onChange={(e) => setId(e.target.value)} placeholder="Client ID (…apps.googleusercontent.com)" autoComplete="off" spellCheck={false} />
          <input className="text-input" dir="ltr" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={status.configured ? L('Client secret (ריק = להשאיר את השמור)', 'Client secret (empty = keep the saved one)') : 'Client secret'} autoComplete="off" />
          <button className="pill strong" onClick={() => void save()} disabled={!id || (!secret && !status.configured)}>
            <Check size={16} /> {L('שמירה', 'Save')}
          </button>
          <p className="hint">{L('המפתחות נשמרים רק במחשב שלך, ולא נשלחים לדפדפן.', 'The keys stay on your computer and are never sent to the browser.')}</p>
        </div>
      )}
      {error && (
        <p className="hint warn" role="alert" dir="auto">
          {error}
        </p>
      )}
    </div>
  );
}
