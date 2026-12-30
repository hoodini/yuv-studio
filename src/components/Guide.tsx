// "Guide and what's new": everything the studio can do, where each thing is and whether it needs connecting, and what
// changed in each version. Both come from shared/guide.ts, the same list the documents are written from.
import { ArrowLeft, ArrowRight, Search, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { FEATURES, RELEASES, STATE_NAMES, VERSION, type Feature, type Release } from '../../shared/guide';
import { useT } from '../i18n';
import './guide.css';

const SEEN = 'studio.version';
/** The version whose news this browser has not opened yet. */
export const unseenNews = () => localStorage.getItem(SEEN) !== VERSION;

const plain = (s: string) => s.toLowerCase().replace(/["'״׳]/g, '');

/** What changed in one version. Also what a new one will bring, before it is installed (UpdateDialog.tsx). */
export function ReleaseNotes({ r }: { r: Release }) {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const say = (x: { he: string; en: string }) => (isHe ? x.he : x.en);
  const part = (title: string, list?: Release['added']) =>
    !!list?.length && (
      <>
        <h5>{title}</h5>
        <ul>
          {list.map((x) => (
            <li key={x.en}>{say(x)}</li>
          ))}
        </ul>
      </>
    );
  return (
    <section className="guide-release">
      <h3>{say(r.title)}</h3>
      <p className="hint">
        {L(`גרסה ${r.version}`, `Version ${r.version}`)} · {new Date(`${r.date}T12:00:00`).toLocaleDateString(isHe ? 'he-IL' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}
      </p>
      {part(L('חדש', 'New'), r.added)}
      {part(L('השתפר', 'Better'), r.better)}
      {part(L('תוקן', 'Fixed'), r.fixed)}
    </section>
  );
}

export function GuideDialog({ onClose, open = {}, phone, news }: { /** Start at what changed. */ news?: boolean; onClose: () => void; /** On the phone's own screens the directions still speak of the computer's. */ phone?: boolean; /** What this person can open from here, by the feature's target. */ open?: Record<string, (() => void) | undefined> }) {
  const { t, isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const say = (x: { he: string; en: string }) => (isHe ? x.he : x.en);
  const [tab, setTab] = useState<'features' | 'news'>(news ? 'news' : 'features');
  const [q, setQ] = useState('');
  const [ai, setAi] = useState(false);
  useEffect(() => {
    fetch('/api/ready')
      .then((r) => r.json())
      .then((r) => setAi(!!r.ai))
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (tab === 'news') localStorage.setItem(SEEN, VERSION);
  }, [tab]);
  const words = plain(q).split(/\s+/).filter(Boolean);
  const hit = (x: Feature) => words.every((k) => plain([x.name, x.what, x.where].map(say).join(' ')).includes(k));
  const groups = FEATURES.map((g) => ({ ...g, items: g.items.filter(hit) })).filter((g) => g.items.length);
  const Arrow = isHe ? ArrowLeft : ArrowRight;
  return (
    <div className="scrim" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog wide guidebook" role="dialog" aria-modal="true" aria-label={L('מדריך ומה חדש', "Guide and what's new")}>
        <header>
          <h2>{L('מדריך ומה חדש', "Guide and what's new")}</h2>
          <button className="icon-btn sm" onClick={onClose} aria-label={t('close')}>
            <X size={18} />
          </button>
        </header>
        <div className="guide-bar">
          <div className="seg guide-tabs">
            <button aria-pressed={tab === 'features'} className={tab === 'features' ? 'active' : ''} onClick={() => setTab('features')}>
              {L('מה אפשר לעשות', 'What you can do')}
            </button>
            <button aria-pressed={tab === 'news'} className={tab === 'news' ? 'active' : ''} onClick={() => setTab('news')}>
              {L('מה השתנה', 'What changed')}
            </button>
          </div>
          <span className="hint">{L(`גרסה ${VERSION}`, `Version ${VERSION}`)}</span>
        </div>
        {tab === 'features' ? (
          <>
            <label className="guide-search">
              <Search size={18} aria-hidden="true" />
              <input className="text-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={L('מה מחפשים? למשל: כתוביות', 'Looking for something? For example: captions')} aria-label={L('חיפוש במדריך', 'Search the guide')} />
            </label>
            {phone && <p className="hint">{L('ההוראות איפה ללחוץ הן למסך במחשב, או לעורך המלא.', 'Where to press is written for the screen on the computer, or the full editor.')}</p>}
            {!groups.length && <p className="hint">{L('לא נמצא. אפשר לנסות מילה אחרת.', 'Nothing found. Try another word.')}</p>}
            {groups.map((g) => (
              <section key={g.id}>
                <h3>{say(g.name)}</h3>
                <ul className="guide-list">
                  {g.items.map((it) => (ai && it.ai ? { ...it, state: 'ready' as const, needs: undefined } : it)).map((x) => (
                    <li key={x.id}>
                      <div>
                        <strong>{say(x.name)}</strong>
                        {x.state !== 'ready' && <span className={`guide-state ${x.state}`}>{say(STATE_NAMES[x.state])}</span>}
                        <p>{say(x.what)}</p>
                        <p className="hint">{say(x.where)}</p>
                        {x.needs && <p className="hint">{L(`לשים לב: ${x.needs.he}.`, `Note: ${x.needs.en}.`)}</p>}
                      </div>
                      {x.open && open[x.open] && (
                        <button className="pill sm" onClick={() => (onClose(), open[x.open!]!())} aria-label={L(`לפתוח: ${x.name.he}`, `Open: ${x.name.en}`)}>
                          {L('לפתוח', 'Open')} <Arrow size={15} />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </>
        ) : (
          RELEASES.map((r) => <ReleaseNotes key={r.version} r={r} />)
        )}
      </div>
    </div>
  );
}
