// The main navigation: a labelled side bar (on the right in Hebrew) with the places of the studio in the order of
// the work: home and projects, the video being edited, raw media, publishing, costs. It folds to icons with the label
// under each (never icons alone: unlabelled icons are not found), and remembers that in this browser.
import type { ReactNode } from 'react';
import { BarChart3, Clapperboard, FolderOpen, Home, PanelRightClose, PanelRightOpen, Plug, Send, TrendingUp } from 'lucide-react';
import { A11yButton } from './A11yPanel';
import { useT } from '../i18n';
import { useStore } from '../store';

export type View = 'home' | 'editor';

/** One destination. Declared outside the bar so a re-render does not remount it (and drop the keyboard focus). */
function Item({ id, icon, label, onClick, current }: { id: string; icon: ReactNode; label: string; onClick: () => void; current?: boolean }) {
  return (
    <button className="nav" data-track={`side.${id}`} onClick={onClick} aria-current={current ? 'page' : undefined}>
      {icon}
      <span>{label}</span>
    </button>
  );
}

export function Sidebar({
  view,
  mini,
  onMini,
  onHome,
  onEditor,
  onMedia,
  onPublish,
  onResults,
  onCosts,
  onConnect,
  onAbout,
}: {
  view: View;
  mini: boolean;
  onMini: (v: boolean) => void;
  onHome: () => void;
  onEditor: () => void;
  onMedia: () => void;
  /** Absent in the open-source edition. */
  onPublish?: () => void;
  onResults?: () => void;
  onCosts?: () => void;
  onConnect: () => void;
  onAbout: () => void;
}) {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  return (
    <nav className={`side${mini ? ' folded' : ''}`} aria-label={L('ניווט ראשי', 'Main navigation')}>
      <button className="side-brand" data-track="side.about" dir="ltr" onClick={onAbout} aria-label="YUV.AI Studio">
        <img src="/brand/mark-128.png" alt="" />
        <span>
          <b>YUV.AI</b> STUDIO
        </span>
      </button>
      <Item id="home" icon={<Home size={22} />} label={L('בית ופרויקטים', 'Home and projects')} onClick={onHome} current={view === 'home'} />
      <Item id="editor" icon={<Clapperboard size={22} />} label={L('הסרטון הנוכחי', 'Current video')} onClick={onEditor} current={view === 'editor'} />
      <Item id="media" icon={<FolderOpen size={22} />} label={L('חומרי גלם', 'Raw media')} onClick={onMedia} />
      {onPublish && <Item id="publish" icon={<Send size={22} />} label={L('פרסום ותזמון', 'Publish and schedule')} onClick={onPublish} />}
      {onResults && <Item id="results" icon={<TrendingUp size={22} />} label={L('תוצאות', 'Results')} onClick={onResults} />}
      {onCosts && <Item id="costs" icon={<BarChart3 size={22} />} label={L('עלויות ושימוש', 'Costs and usage')} onClick={onCosts} />}
      <div className="side-gap" />
      <Item id="connect" icon={<Plug size={22} />} label={L('חיבור לסוכני AI', 'Connect AI agents')} onClick={onConnect} />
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
    </nav>
  );
}
