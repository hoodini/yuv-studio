// The main navigation: a labelled side bar (on the right in Hebrew) with the places of the studio in the order of
// the work: home and projects, the video being edited, raw media, publishing, costs. It folds to icons with the label
// under each (never icons alone: unlabelled icons are not found), and remembers that in this browser.
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { BarChart3, BookOpen, ChevronDown, Clapperboard, Home, Images, PanelRightClose, PanelRightOpen, Plug, RefreshCw, Send, TrendingUp, Users, Wrench } from 'lucide-react';
import { A11yButton } from './A11yPanel';
import { useT } from '../i18n';
import { useLayout } from '../layout';
import { useStore } from '../store';
import { NavSplitter } from './Splitter';

export type View = 'home' | 'editor';

/** One destination. Declared outside the bar so a re-render does not remount it (and drop the keyboard focus). */
function Item({ id, icon, label, onClick, current, open, fresh }: { /** A dot: something new to read. */ fresh?: string; id: string; icon: ReactNode; label: string; onClick: () => void; current?: boolean; /** For the one that opens a group. */ open?: boolean }) {
  return (
    <button className="nav" data-track={`side.${id}`} onClick={onClick} aria-current={current ? 'page' : undefined} aria-expanded={open}>
      {icon}
      <span>{label}</span>
      {fresh && <i className="nav-new" role="img" aria-label={fresh} />}
      {open !== undefined && <ChevronDown size={16} className={`nav-more${open ? ' open' : ''}`} aria-hidden="true" />}
    </button>
  );
}

export function Sidebar({
  view,
  screen,
  mini,
  onMini,
  onHome,
  onEditor,
  onLibrary,
  onPublish,
  onResults,
  onClients,
  onCosts,
  onConnect,
  onAbout,
  onGuide,
  onUpdate,
  update,
  news,
}: {
  view: View;
  /** The window that is open over the page, so the menu shows where one is. */
  screen?: string;
  mini: boolean;
  onMini: (v: boolean) => void;
  onHome: () => void;
  onEditor: () => void;
  /** Everything that was ever sent to the studio. */
  onLibrary: () => void;
  /** Absent in the open-source edition. */
  onPublish?: () => void;
  onResults?: () => void;
  /** The owner's customers. Absent for a customer. */
  onClients?: () => void;
  onCosts?: () => void;
  onConnect?: () => void;
  onAbout: () => void;
  onGuide: () => void;
  /** New versions and save points of the studio itself. Absent for a customer. */
  onUpdate?: () => void;
  /** A newer version that can be installed. */
  update?: string;
  /** A version whose news was not read yet. */
  news?: boolean;
}) {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  // The advanced tools open in a small window beside the button: opening inside the bar pushed every other button away
  // from under the pointer. Where it stands: beside the bar, or above it when the bar is at the bottom (a phone).
  const [more, setMore] = useState<React.CSSProperties | null>(null);
  const group = useRef<HTMLDivElement>(null);
  const toggle = () => {
    const bar = group.current?.closest('.side')?.getBoundingClientRect();
    const at = group.current?.getBoundingClientRect();
    if (more || !bar || !at) return setMore(null);
    if (bar.width > innerWidth * 0.9) return setMore({ bottom: innerHeight - bar.top + 8, insetInline: 12 });
    setMore({ bottom: Math.max(8, innerHeight - at.bottom), ...(bar.left > innerWidth / 2 ? { right: innerWidth - bar.left + 8 } : { left: bar.right + 8 }) });
  };
  useEffect(() => {
    if (!more) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key !== 'Escape' : e.type === 'pointerdown' && group.current?.contains(e.target as Node)) return;
      setMore(null);
      if (e instanceof KeyboardEvent) group.current?.querySelector('button')?.focus();
    };
    for (const k of ['pointerdown', 'keydown', 'resize']) window.addEventListener(k, close);
    return () => ['pointerdown', 'keydown', 'resize'].forEach((k) => window.removeEventListener(k, close));
  }, [more]);
  const navW = useLayout((s) => s.navW || 228);
  return (
    <nav style={mini ? undefined : { width: `calc(${navW}px * var(--ts, 1) / 1.1)` }} className={`side${mini ? ' folded' : ''}`} aria-label={L('ניווט ראשי', 'Main navigation')}>
      <button className="side-brand" data-track="side.about" dir="ltr" onClick={onAbout} aria-label="YUV.AI Studio">
        <img src="/brand/mark-128.png" alt="" />
        <span>
          <b>YUV.AI</b> STUDIO
        </span>
      </button>
      <Item id="home" icon={<Home size={22} />} label={L('כל הפרויקטים', 'All projects')} onClick={onHome} current={!screen && view === 'home'} />
      <Item id="editor" icon={<Clapperboard size={22} />} label={L('הסרטון הפתוח', 'The open video')} onClick={onEditor} current={!screen && view === 'editor'} />
      <Item id="library" icon={<Images size={22} />} label={L('ספריית המדיה', 'Media library')} onClick={onLibrary} current={screen === 'library'} />
      {onClients && <Item id="clients" icon={<Users size={22} />} label={L('לקוחות', 'Customers')} onClick={onClients} current={screen === 'clients'} />}
      {onPublish && <Item id="publish" icon={<Send size={22} />} label={L('פרסום ברשתות', 'Post to networks')} onClick={onPublish} current={screen === 'publish'} />}
      {onResults && <Item id="results" icon={<TrendingUp size={22} />} label={L('תוצאות', 'Results')} onClick={onResults} current={screen === 'results'} />}
      {onCosts && <Item id="costs" icon={<BarChart3 size={22} />} label={L('עלויות ושימוש', 'Costs and usage')} onClick={onCosts} current={screen === 'costs'} />}
      <div className="side-gap" />
      <Item id="guide" icon={<BookOpen size={22} />} label={L('מדריך ומה חדש', "Guide and what's new")} onClick={onGuide} current={screen === 'guide'} fresh={news ? L('יש חדש', 'Something new') : undefined} />
      {onUpdate && <Item id="update" icon={<RefreshCw size={22} />} label={L('עדכון וגיבוי', 'Update and backup')} onClick={onUpdate} current={screen === 'update'} fresh={update ? L(`יש גרסה חדשה, ${update}`, `A new version, ${update}`) : undefined} />}
      {onConnect && (
        // For developers and for agents: out of the way of everyone else.
        <div ref={group} className="side-more">
          <Item id="more" icon={<Wrench size={22} />} label={L('מתקדם', 'Advanced')} onClick={toggle} open={!!more} />
          {more && (
            <div className="side-pop" style={more} role="group" aria-label={L('מתקדם', 'Advanced')}>
              <Item id="connect" icon={<Plug size={22} />} label={L('חיבור לסוכני AI', 'Connect AI agents')} onClick={() => (setMore(null), onConnect())} />
            </div>
          )}
        </div>
      )}
      <A11yButton className="nav" />
      <button className="nav" data-track="side.lang" onClick={() => useStore.setState({ lang: isHe ? 'en' : 'he' })} aria-label={L('מעבר לאנגלית (Switch to English)', 'Switch to Hebrew (מעבר לעברית)')}>
        <b className="side-lang" aria-hidden="true">
          {isHe ? 'EN' : 'עב'}
        </b>
        <span>{isHe ? 'English' : 'עברית'}</span>
      </button>
      <button className="nav" data-track="side.fold" onClick={() => onMini(!mini)} aria-expanded={!mini}>
        {mini ? <PanelRightOpen size={22} /> : <PanelRightClose size={22} />}
        <span>{mini ? L('הרחבה', 'Expand') : L('כיווץ התפריט', 'Collapse')}</span>
      </button>
      {!mini && <NavSplitter />}
    </nav>
  );
}
