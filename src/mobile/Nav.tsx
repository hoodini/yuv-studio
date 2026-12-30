// The phone's way around: one menu button on every screen, and the pages it opens (guide, what's new, update, results,
// publishing, customers), mounted once, over whatever is there (Yuval, 30.12.2026: "I miss a menu button on mobile").
import { ArrowUpRight, BookOpen, Flame, Home, Images, Languages, LayoutDashboard, Lightbulb, Menu, Monitor, Newspaper, RefreshCw, Send, TrendingUp, X } from 'lucide-react';
import { type ComponentType, useEffect, useState } from 'react';
import { GuideDialog, unseenNews } from '../components/Guide';
import { UpdateDialog, useUpdate } from '../components/UpdateDialog';
import { useMe } from '../me';
import { pro } from '../proSlot';
import { useStore } from '../store';

export type Page = 'guide' | 'news' | 'update' | 'publish' | 'results' | 'next' | 'inspire' | 'clients' | 'library' | 'home';
export const openPage = (page: Page) => window.dispatchEvent(new CustomEvent('m-page', { detail: page }));
/** For the page that owns it (the library is the home screen's). */
export const onPage = (fn: (page: Page) => void) => {
  const on = (e: Event) => fn((e as CustomEvent<Page>).detail);
  window.addEventListener('m-page', on);
  return () => window.removeEventListener('m-page', on);
};

export function NavButton() {
  const he = useStore((s) => s.lang) === 'he';
  const newer = useUpdate((s) => s.info?.available?.version);
  return (
    <button className="m-icon m-nav-btn" data-track="m.menu" onClick={() => window.dispatchEvent(new Event('m-nav'))} aria-haspopup="dialog" aria-label={he ? 'תפריט' : 'Menu'}>
      <Menu size={24} />
      {newer && <i aria-hidden="true" />}
    </button>
  );
}

export function NavHost({ onHome, onOpen, onIdea }: { onHome: () => void; onOpen: (id: string) => void; /** A video from words alone. */ onIdea?: (brief: string) => void }) {
  const he = useStore((s) => s.lang) === 'he';
  const L = (a: string, b: string) => (he ? a : b);
  const owner = useMe((s) => s.owner);
  const newer = useUpdate((s) => s.info?.available?.version);
  const [open, setOpen] = useState(false);
  // Links straight to a page: ?guide, ?update, ?results, ?results=next.
  const [page, setPage] = useState<Page | ''>(() => {
    const q = new URLSearchParams(location.search);
    return q.has('guide') ? 'guide' : q.has('update') ? 'update' : q.get('results') === 'next' ? 'next' : q.get('results') === 'inspire' ? 'inspire' : q.has('results') ? 'results' : '';
  });
  useEffect(() => {
    if (owner) void useUpdate.getState().load();
  }, [owner]);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener('m-nav', show);
    const off = onPage((p) => p !== 'library' && p !== 'home' && setPage(p));
    return () => (window.removeEventListener('m-nav', show), off());
  }, []);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open]);
  const go = (p: Page) => {
    setOpen(false);
    if (p === 'home') return onHome();
    if (p === 'library') (onHome(), setTimeout(() => openPage('library'), 60));
    else setPage(p);
  };
  const items: ([Page, ComponentType<{ size?: number }>, string, string?] | false | undefined)[] = [
    ['home', Home, L('דף הבית', 'Home')],
    ['library', Images, L('ספריית המדיה', 'Media library')],
    ['guide', BookOpen, L('מדריך', 'Guide')],
    ['news', Newspaper, L('מה חדש', "What's new"), unseenNews() ? L('חדש', 'New') : ''],
    owner && !!pro?.Results && ['next', Lightbulb, L('מה להעלות עכשיו', 'What to post next')],
    owner && !!pro?.Results && ['inspire', Flame, L('ערוצי השראה', 'Inspiration channels')],
    owner && !!pro?.Results && ['results', TrendingUp, L('איך הסרטונים הצליחו', 'How the videos did')],
    owner && !!pro?.PublishCenter && ['publish', Send, L('לפרסם ברשתות', 'Publish to social networks')],
    owner && !!pro?.Dashboard && ['clients', LayoutDashboard, L('לקוחות ועלויות', 'Customers and costs')],
    owner && ['update', RefreshCw, L('עדכון וגיבוי', 'Update and backup'), newer ? L(`יש ${newer}`, `${newer} is out`) : ''],
  ];
  const close = () => setPage('');
  const project = new URLSearchParams(location.search).get('project');
  return (
    <>
      {open && (
        <div className="m-nav-out" onPointerDown={(e) => e.target === e.currentTarget && setOpen(false)}>
          <nav className="m-nav" role="dialog" aria-modal="true" aria-label={L('תפריט', 'Menu')}>
            <header>
              <img src="/brand/mark-128.png" alt="" width={30} height={30} />
              <b>YUV.AI</b>
              <button className="m-icon" autoFocus onClick={() => setOpen(false)} aria-label={L('סגירה', 'Close')}>
                <X size={24} />
              </button>
            </header>
            {items.map(
              (x) =>
                x && (
                  <button key={x[0]} onClick={() => go(x[0])}>
                    {(({ 1: Icon }) => <Icon size={22} />)(x)}
                    <span>{x[2]}</span>
                    {x[3] && <em>{x[3]}</em>}
                  </button>
                ),
            )}
            <hr />
            <button onClick={() => (useStore.setState({ lang: he ? 'en' : 'he' }), setOpen(false))}>
              <Languages size={22} />
              <span lang={he ? 'en' : 'he'}>{he ? 'English' : 'עברית'}</span>
            </button>
            <a href="https://yuv.ai" target="_blank" rel="noopener noreferrer">
              <ArrowUpRight size={22} />
              <span>{L('האתר YUV.AI', 'The YUV.AI website')}</span>
            </a>
            <a href={project ? `/?m=0&project=${encodeURIComponent(project)}` : '/?m=0'}>
              <Monitor size={22} />
              <span>{L('העורך המלא (למחשב)', 'Full editor (for a computer)')}</span>
            </a>
          </nav>
        </div>
      )}
      {page === 'publish' && pro?.PublishCenter && <pro.PublishCenter onClose={close} />}
      {page === 'clients' && pro?.Dashboard && <pro.Dashboard onClose={close} onOpen={(id) => (close(), onOpen(id))} />}
      {(page === 'results' || page === 'next' || page === 'inspire') && pro?.Results && <pro.Results key={page} start={page === 'results' ? undefined : page} onIdea={onIdea && ((text) => (close(), onIdea(text)))} onClose={close} onOpen={(id) => (close(), onOpen(id))} />}
      {page === 'update' && owner && <UpdateDialog onClose={close} />}
      {(page === 'guide' || page === 'news') && (
        <GuideDialog
          key={page}
          phone
          news={page === 'news'}
          onClose={close}
          open={{
            update: owner ? () => setPage('update') : undefined,
            publish: owner && pro?.PublishCenter ? () => setPage('publish') : undefined,
            results: owner && pro?.Results ? () => setPage('results') : undefined,
            costs: owner && pro?.Dashboard ? () => setPage('clients') : undefined,
          }}
        />
      )}
    </>
  );
}
