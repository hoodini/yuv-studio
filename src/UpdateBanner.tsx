// A tab that stays open for days keeps running the app it loaded. When the studio was updated (its build changed),
// say so and offer a reload, instead of quietly running old code against a new server. Checked when the tab comes
// back into view and every 5 minutes; never reloads by itself, since the user may be in the middle of something.
import { RefreshCw, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useT } from './i18n';

async function build(): Promise<string> {
  const r = await fetch('/api/health', { cache: 'no-store' });
  if (!r.ok) return '';
  const d = await r.json().catch(() => ({}));
  return typeof d.build === 'string' ? d.build : '';
}

/**
 * The studio is down to install a version or go back to one: a veil over the page, so nothing is edited that could not
 * be saved, with what is happening. The page loads anew when the studio answers again.
 */
export function Updating() {
  const { isHe: H } = useT();
  const [phase, setPhase] = useState('');
  const [long, setLong] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let on = false;
    const begin = () => {
      if (on) return;
      on = true;
      setPhase('save');
      const t0 = Date.now();
      let down = false;
      let was = 0;
      const ask = async () => {
        const r = await fetch('/api/health', { cache: 'no-store', signal: AbortSignal.timeout(5000) }).catch(() => null);
        const d = r ? await r.json().catch(() => ({})) : {};
        if (!r || d.updating || !r.ok) down = true;
        else was ||= d.started;
        // Back: it was seen down, or it is another start than the one this began with (returning projects takes a second).
        if (r?.ok && (down || d.started !== was || Date.now() - t0 > 60_000)) return void setTimeout(() => location.reload(), 1200);
        if (d.phase) setPhase(d.phase);
        if (Date.now() - t0 > 6 * 60_000) setLong(true);
        timer = setTimeout(ask, 1200);
      };
      void ask();
    };
    window.addEventListener('studio:updating', begin);
    return () => (window.removeEventListener('studio:updating', begin), clearTimeout(timer));
  }, []);
  if (!phase) return null;
  const now: Record<string, [string, string]> = {
    save: ['הכול נשמר. מתחילים.', 'Everything is saved. Starting.'],
    code: ['מחליף גרסה', 'Changing the version'],
    packages: ['מתקין רכיבים. זה יכול לקחת כמה דקות', 'Installing parts. This can take a few minutes'],
    build: ['מכין את המסכים', 'Preparing the screens'],
    start: ['מפעיל מחדש', 'Starting again'],
  };
  return (
    <div className="scrim updating" role="alertdialog" aria-modal="true" aria-live="polite" dir={H ? 'rtl' : 'ltr'}>
      <div className="dialog">
        <RefreshCw size={30} className="spin" aria-hidden="true" />
        <h2>{H ? 'הסטודיו מתעדכן' : 'The studio is updating'}</h2>
        <p>{(now[phase] || now.save)[H ? 0 : 1]}</p>
        <p className="hint">{long ? (H ? 'זה לוקח יותר מהרגיל. אפשר לסגור את הסטודיו במחשב ולהפעיל אותו שוב.' : 'This is taking longer than usual. You can close the studio on the computer and start it again.') : H ? 'הפרויקטים והסרטונים נשארים במקומם. הדף ייפתח לבד.' : 'Your projects and videos stay where they are. The page opens by itself.'}</p>
      </div>
    </div>
  );
}

export function UpdateBanner() {
  const { isHe: H } = useT();
  const mine = useRef('');
  const [fresh, setFresh] = useState(false);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    let alive = true;
    void build().then((b) => (mine.current = b));
    const check = async () => {
      if (!mine.current || mine.current === 'dev' || document.hidden) return;
      const b = await build().catch(() => '');
      if (alive && b && b !== mine.current && b !== 'none') setFresh(true);
    };
    const id = setInterval(check, 300_000);
    const onVis = () => !document.hidden && void check();
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', onVis);
    return () => {
      alive = false;
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', onVis);
    };
  }, []);
  if (!fresh || hidden) return null;
  return (
    <div className="update-banner" role="status" dir={H ? 'rtl' : 'ltr'}>
      <RefreshCw size={16} />
      <span>{H ? 'יש גרסה חדשה של הסטודיו.' : 'A new version of the studio is ready.'}</span>
      <button className="pill-white" onClick={() => location.reload()}>
        {H ? 'לרענן' : 'Reload'}
      </button>
      <button className="mini" onClick={() => setHidden(true)} aria-label={H ? 'לא עכשיו' : 'Not now'} title={H ? 'לא עכשיו' : 'Not now'}>
        <X size={14} />
      </button>
    </div>
  );
}
