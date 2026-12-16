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
