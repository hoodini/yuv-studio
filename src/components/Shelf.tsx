// The projects, as videos (server/shelf.ts): one card for each film, with everything that was made from it inside.
// Filters by customer and by date, and what a person puts in order by hand: join, take out, name, hide. The same on
// the home screen of a computer and of a phone.
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, EyeOff, Eye, Film, Layers, Loader2, MoreVertical, Pencil, Search, SplitSquareHorizontal, Trash2, X } from 'lucide-react';
import { nameDir, niceName } from '../../shared/names';
import { type ShelfData, type ShelfVersion, type ShelfVideo, api } from '../api';
import { useT } from '../i18n';
import { useMe } from '../me';
import { ErrorNote } from './ErrorNote';
import { type MemberRow, membersApi } from './Members';
import './shelf.css';

const PAGE = 24;
const DAY = 24 * 3600e3;
const month = (iso: string) => iso.slice(0, 7);

export function Shelf({ currentId, onOpen, onDeleted, working, title }: { currentId?: string; onOpen: (id: string) => void; onDeleted?: (id: string) => void; /** Edits that are running: project id -> 0..1. */ working?: Record<string, number>; title: ReactNode }) {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const owner = useMe((s) => s.owner);
  const [data, setData] = useState<ShelfData | null>(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [client, setClient] = useState('all');
  const [when, setWhen] = useState('all');
  const [hidden, setHidden] = useState(false);
  const [page, setPage] = useState(PAGE);
  const [open, setOpen] = useState('');
  const [menu, setMenu] = useState('');
  const [busy, setBusy] = useState('');
  /** Choosing the video this one belongs with. */
  const [joining, setJoining] = useState<ShelfVideo | null>(null);
  const [members, setMembers] = useState<MemberRow[]>([]);
  const load = useCallback(() => api.shelf().then((d) => (setData(d), setError('')), (e) => setError(String(e.message || e))), []);
  useEffect(() => void load(), [load]);
  useEffect(() => {
    if (owner) void membersApi<MemberRow[]>('GET', '/api/members').then(setMembers, () => {});
  }, [owner]);
  // An edit that ended may have made a new version.
  const count = Object.keys(working || {}).length;
  const had = useRef(count);
  useEffect(() => {
    if (count < had.current) void load();
    had.current = count;
  }, [count, load]);
  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => (e instanceof KeyboardEvent ? e.key === 'Escape' : !(e.target as HTMLElement).closest?.('.home-menu, .home-more')) && setMenu('');
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', close);
    return () => (window.removeEventListener('pointerdown', close), window.removeEventListener('keydown', close));
  }, [menu]);

  const act = async (id: string, fn: () => Promise<unknown>) => {
    setMenu('');
    setBusy(id);
    try {
      await fn();
      await load();
    } catch (e: any) {
      setError(String(e.message || e));
    } finally {
      setBusy('');
    }
  };
  const all = (v: ShelfVideo) => v.versions.map((x) => x.id);
  const nice = (x: { name: string; createdAt: string }) => niceName(x.name, x.createdAt, isHe);
  const remove = (x: ShelfVersion) => {
    if (!confirm(L(`למחוק את "${nice(x)}"? העריכה שלו נמחקת, ואי אפשר לשחזר. הקובץ שהעליתם נשאר בספריית המדיה.`, `Delete "${nice(x)}"? Its edit is deleted and cannot be brought back. The file you uploaded stays in the media library.`))) return;
    void act(x.id, async () => (await api.remove(x.id), onDeleted?.(x.id)));
  };
  const rename = (v: ShelfVideo) => {
    const name = prompt(L('איך לקרוא לסרטון ברשימה?', 'What to call this video in the list?'), nice(v));
    if (name !== null) void act(v.id, () => api.shelve('name', all(v), { name }));
  };

  const months = useMemo(() => [...new Set((data?.videos || []).filter((v) => hidden || !v.hidden).map((v) => month(v.updatedAt)))], [data, hidden]);
  const monthName = (m: string) => new Date(`${m}-15T12:00:00`).toLocaleDateString(isHe ? 'he-IL' : 'en-GB', { month: 'long', year: 'numeric' });
  const text = q.trim().toLowerCase();
  const seen = (v: ShelfVideo) => v.versions.filter((x) => hidden || !x.hidden);
  const base = (data?.videos || []).filter((v) => hidden || !v.hidden);
  const fits = (v: ShelfVideo) =>
    (client === 'all' || v.client === client) &&
    (when === 'all' || (when === 'week' ? Date.now() - Date.parse(v.updatedAt) < 7 * DAY : month(v.updatedAt) === when)) &&
    (!text || nice(v).toLowerCase().includes(text) || seen(v).some((x) => x.name.toLowerCase().includes(text)));
  const shown = base.filter(fits);
  const off = (data?.videos || []).reduce((n, v) => n + v.versions.filter((x) => x.hidden).length, 0);
  const clients = data?.clients || [];
  const clientName = (id: string) => clients.find((c) => c.id === id)?.name || '';
  const filtered = client !== 'all' || when !== 'all' || !!text;

  const time = (s?: number) => (s ? `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}` : '');
  const date = (iso: string) => new Date(iso).toLocaleDateString(isHe ? 'he-IL' : 'en-GB', { day: 'numeric', month: 'short', ...(iso.slice(0, 4) !== String(new Date().getFullYear()) ? { year: 'numeric' } : {}) });
  const hour = (iso: string) => new Date(iso).toLocaleTimeString(isHe ? 'he-IL' : 'en-GB', { hour: '2-digit', minute: '2-digit' });
  const kind = (x: ShelfVersion) => ({ source: L('המקור', 'Original'), short: L('סרטון קצר', 'Short'), edit: L('עריכה', 'Edit'), empty: L('ריק', 'Empty') })[x.kind];
  const picture = (thumb: string | null) => <Picture key={thumb} src={thumb} />;
  const more = (id: string, name: string) => (
    <button className="home-more" onClick={() => setMenu(menu === id ? '' : id)} aria-expanded={menu === id} aria-label={L(`אפשרויות: ${name}`, `Options: ${name}`)} disabled={!!busy}>
      {busy && busy === id.replace(/^v:/, '') ? <Loader2 className="spin" size={18} /> : <MoreVertical size={18} />}
    </button>
  );
  const belongs = (ids: string[], now: string) =>
    owner &&
    members.length > 0 && (
      <label>
        <span>{L('מי רואה אותו', 'Who can see it')}</span>
        <select value={now} onChange={(e) => void act(ids[0], async () => { for (const id of ids) await membersApi('PUT', `/api/projects/${id}/owner`, { member: e.target.value || null }); })}>
          <option value="">{L('רק אני', 'Only me')}</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </label>
    );

  const current = data?.videos.find((v) => v.id === open);
  return (
    <section className="shelf" aria-label={L('הפרויקטים שלי', 'My projects')}>
      <div className="shelf-head">
        {title}
        <label className="home-search">
          <Search size={18} />
          <span className="visually-hidden">{L('חיפוש פרויקט', 'Search projects')}</span>
          <input dir="auto" value={q} onChange={(e) => (setQ(e.target.value), setPage(PAGE))} placeholder={L('חיפוש לפי שם', 'Search by name')} />
        </label>
      </div>
      {data && base.length > 0 && (
        <div className="shelf-filters">
          {clients.length > 0 && (
            <select aria-label={L('לקוח', 'Customer')} className={client !== 'all' ? 'on' : ''} value={client} onChange={(e) => (setClient(e.target.value), setPage(PAGE))}>
              <option value="all">{L('כל הלקוחות', 'All customers')}</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
              <option value="">{L('ללא לקוח', 'No customer')}</option>
            </select>
          )}
          <select aria-label={L('תאריך', 'Date')} className={when !== 'all' ? 'on' : ''} value={when} onChange={(e) => (setWhen(e.target.value), setPage(PAGE))}>
            <option value="all">{L('כל הזמן', 'Any time')}</option>
            <option value="week">{L('השבוע האחרון', 'The last week')}</option>
            {months.map((m) => (
              <option key={m} value={m}>
                {monthName(m)}
              </option>
            ))}
          </select>
          {filtered && (
            <button className="shelf-clear" onClick={() => (setClient('all'), setWhen('all'), setQ(''))}>
              <X size={16} /> {L('לנקות', 'Clear')}
            </button>
          )}
        </div>
      )}
      {error && <ErrorNote error={error} />}
      {!data && !error && <p className="hint">{L('טוען…', 'Loading…')}</p>}
      {data && !shown.length && <p className="hint">{filtered ? L('אין סרטון שמתאים לסינון.', 'No video fits the filter.') : L('עוד אין פרויקטים. הראשון מתחיל בהעלאת סרטון.', 'No projects yet. The first one starts with an upload.')}</p>}
      {joining && (
        <div className="shelf-join" role="status">
          <span>{L(`לאיזה סרטון שייך "${nice(joining)}"? לוחצים עליו.`, `Which video does "${nice(joining)}" belong with? Press it.`)}</span>
          <button className="pill" onClick={() => setJoining(null)}>
            {L('ביטול', 'Cancel')}
          </button>
        </div>
      )}
      <div className="shelf-grid">
        {shown.slice(0, page).map((v) => {
          const vs = seen(v);
          const front = vs[0] || v.versions[0];
          const run = v.versions.find((x) => working && x.id in working);
          const here = !!currentId && v.versions.some((x) => x.id === currentId);
          return (
            <div key={v.id} className={`home-item shelf-item${vs.length > 1 ? ' many' : ''}${v.hidden ? ' off' : ''}${joining?.id === v.id ? ' moving' : ''}`}>
              <button
                className={`home-card${here ? ' current' : ''}`}
                disabled={joining?.id === v.id}
                onClick={() => {
                  if (joining) {
                    const from = joining;
                    setJoining(null);
                    void act(v.id, () => api.shelve('join', all(from), { with: front.id }));
                  } else if (vs.length > 1) setOpen(v.id);
                  else onOpen(front.id);
                }}
              >
                <span className="home-thumb">
                  {picture(front.thumb)}
                  {vs.length > 1 && (
                    <em className="shelf-n">
                      <Layers size={14} /> {vs.length} <span>{L('גרסאות', 'versions')}</span>
                    </em>
                  )}
                  {!!front.duration && <em>{time(front.duration)}</em>}
                </span>
                <span className="home-card-body">
                  <b dir={nameDir(nice(v))}>{nice(v)}</b>
                  <small>
                    {run ? `${L('בעבודה', 'Working')} · ${Math.round(working![run.id] * 100)}%` : date(v.updatedAt)}
                    {here && !run ? ` · ${L('פתוח עכשיו', 'open now')}` : ''}
                  </small>
                  {v.client && <i>{clientName(v.client)}</i>}
                  {front.owner && members.length > 0 && <i className="home-who">{members.find((m) => m.id === front.owner)?.name}</i>}
                </span>
              </button>
              {!joining && more(`v:${v.id}`, nice(v))}
              {menu === `v:${v.id}` && (
                <div className="home-menu">
                  {owner && clients.length > 0 && (
                    <label>
                      <span>{L('לקוח', 'Customer')}</span>
                      <select value={v.client} onChange={(e) => void act(v.id, () => api.shelve('client', all(v), { client: e.target.value }))}>
                        <option value="">{L('ללא לקוח', 'No customer')}</option>
                        {clients.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {belongs(all(v), front.owner || '')}
                  <button className="menu-item" onClick={() => (setMenu(''), rename(v))}>
                    <Pencil size={16} /> {L('לשנות שם', 'Rename')}
                  </button>
                  <button className="menu-item" onClick={() => (setMenu(''), setJoining(v))}>
                    <Layers size={16} /> {L('לאחד עם סרטון אחר', 'Join with another video')}
                  </button>
                  <button className="menu-item" onClick={() => void act(v.id, () => api.shelve('hide', all(v), { hide: !v.hidden }))}>
                    {v.hidden ? <Eye size={16} /> : <EyeOff size={16} />} {v.hidden ? L('להחזיר לרשימה', 'Back to the list') : L('להסתיר מהרשימה', 'Hide from the list')}
                  </button>
                  {v.versions.length === 1 && (
                    <button className="menu-item danger" onClick={() => remove(v.versions[0])}>
                      <Trash2 size={16} /> {L('למחוק את הפרויקט', 'Delete the project')}
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {shown.length > page && (
        <button className="pill shelf-more" onClick={() => setPage(page + PAGE)}>
          {L(`להציג עוד (${shown.length - page})`, `Show more (${shown.length - page})`)}
        </button>
      )}
      {off > 0 && (
        <button className="shelf-off" onClick={() => setHidden(!hidden)} aria-pressed={hidden}>
          {hidden ? <EyeOff size={16} /> : <Eye size={16} />} {hidden ? L('להסתיר שוב את המוסתרים', 'Hide them again') : L(`${off} פרויקטים מוסתרים · להציג`, `${off} hidden projects · show`)}
        </button>
      )}
      {current && (
        <Versions title={nice(current)} sub={[L(`${seen(current).length} גרסאות מאותו סרטון`, `${seen(current).length} versions of one video`), clientName(current.client)].filter(Boolean).join(' · ')} close={L('סגירה', 'Close')} onClose={() => (setOpen(''), setMenu(''))}>
          {seen(current).map((x) => (
            <div key={x.id} className={`shelf-row${x.hidden ? ' off' : ''}`}>
              <button onClick={() => onOpen(x.id)}>
                <span className="shelf-pic">{picture(x.thumb)}</span>
                <span className="shelf-words">
                  <b dir={nameDir(nice(x))}>{nice(x)}</b>
                  <small>
                    {[kind(x), time(x.duration), `${date(x.updatedAt)}, ${hour(x.updatedAt)}`, x.cost ? L(`עלות AI: $${x.cost.toFixed(2)}`, `AI cost: $${x.cost.toFixed(2)}`) : ''].filter(Boolean).join(' · ')}
                  </small>
                  {x.id === currentId && (
                    <i>
                      <Check size={14} /> {L('פתוח עכשיו', 'Open now')}
                    </i>
                  )}
                </span>
                {working && x.id in working ? <Loader2 className="spin" size={20} /> : <ArrowRight className="shelf-go" size={20} />}
              </button>
              {more(x.id, nice(x))}
              {menu === x.id && (
                <div className="home-menu">
                  {belongs([x.id], x.owner || '')}
                  <button className="menu-item" onClick={() => void act(x.id, () => api.shelve('split', [x.id]))}>
                    <SplitSquareHorizontal size={16} /> {L('להוציא לכרטיס נפרד', 'Give it its own card')}
                  </button>
                  <button className="menu-item" onClick={() => void act(x.id, () => api.shelve('hide', [x.id], { hide: !x.hidden }))}>
                    {x.hidden ? <Eye size={16} /> : <EyeOff size={16} />} {x.hidden ? L('להחזיר לרשימה', 'Back to the list') : L('להסתיר מהרשימה', 'Hide from the list')}
                  </button>
                  <button className="menu-item danger" onClick={() => remove(x)}>
                    <Trash2 size={16} /> {L('למחוק את הגרסה', 'Delete this version')}
                  </button>
                </div>
              )}
            </div>
          ))}
        </Versions>
      )}
    </section>
  );
}

function Picture({ src }: { src: string | null }) {
  const [bad, setBad] = useState(false);
  return src && !bad ? <img src={src} alt="" loading="lazy" onError={() => setBad(true)} /> : <Film size={28} />;
}

function Versions({ title, sub, close, onClose, children }: { title: string; sub: string; close: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('.shelf-row .home-menu') && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  return (
    <div className="shelf-veil" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="shelf-box" role="dialog" aria-modal="true" aria-label={title}>
        <header>
          <div>
            <h2 dir={nameDir(title)}>{title}</h2>
            <small>{sub}</small>
          </div>
          <button className="fl-x" onClick={onClose} aria-label={close}>
            <X size={22} />
          </button>
        </header>
        <div className="shelf-rows">{children}</div>
      </div>
    </div>
  );
}
