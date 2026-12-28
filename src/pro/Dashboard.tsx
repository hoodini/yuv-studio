// PRO: the dashboard. Every project in one grid (picture, shape, length, when it was touched, what it has cost,
// how many runs), with search and sort, a new project, and a way to add raw media to any of them; and the
// analytics of the usage meter (server/pro/usage.ts): spend and tokens for 7 or 30 days, a bar a day, the recent
// runs and the cost per project. A cost with no price set reads "unknown"; estimated token counts are marked.
import { Activity, BarChart3, Film, FolderPlus, LayoutDashboard, Loader2, Search, Upload, UserPlus, Users, X } from 'lucide-react';
import { Onboarding, type ClientView } from './Onboarding';
import { UsageInsights } from './UsageInsights';
import { useEffect, useMemo, useRef, useState } from 'react';
import { actions } from '../actions';
import { clientId } from '../api';
import { ErrorNote } from '../components/ErrorNote';
import { Members } from '../components/Members';
import { NewProjectDialog } from '../components/NewProject';
import { useT } from '../i18n';
import { flushSave, useStore } from '../store';
import './dashboard.css';

interface Sum {
  calls: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  chars: number;
  seconds: number;
  cost: number | null;
  unknown: number;
  estimated: number;
}
interface Summary {
  totals: Sum & { runs: number };
  projects: (Sum & { projectId: string; name: string; runs: number; lastTs: string })[];
  runs: (Sum & { id: string; projectId: string; name: string; kind: string; ts: string; lastTs: string; models: string[] })[];
  days: (Sum & { day: string })[];
  unpriced: string[];
}
interface Card {
  id: string;
  name: string;
  width: number;
  height: number;
  updatedAt: string;
  clips: number;
  duration: number;
  assets: number;
  thumb: string | null;
  usage: { cost: number | null; unknown: number; estimated: number; runs: number; input: number; output: number } | null;
  /** The customer it belongs to (the brand kit its look follows). */
  brandId: string | null;
}

async function get<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: { 'x-client-id': clientId } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `${res.status}`);
  return data as T;
}

const KINDS: Record<string, [string, string]> = {
  reel: ['סרטון אוטומטי', 'Auto reel'],
  shorts: ['קליפים מוכנים', 'Ready clips'],
  agent: ['סוכן ה-AI', 'AI agent'],
  concept: ['קונספט עריכה', 'Editing concept'],
  captions: ['כתוביות ותרגום', 'Captions, translation'],
  transcribe: ['תמלול', 'Transcription'],
  smart: ['כלי חכם', 'Smart tool'],
  voice: ['קריינות', 'Narration'],
  music: ['מוזיקה', 'Music'],
  export: ['ייצוא', 'Export'],
  import: ['ייבוא', 'Import'],
  text: ['בקשת טקסט', 'Text request'],
};

const tokens = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 1 : 2)}M` : n >= 1000 ? `${(n / 1000).toFixed(n >= 1e5 ? 0 : 1)}K` : String(Math.round(n)));
const usd = (n: number) => `$${n >= 100 ? n.toFixed(0) : n >= 1 ? n.toFixed(2) : n >= 0.01 || n === 0 ? n.toFixed(2) : n.toFixed(4)}`;
const length = (s: number) => {
  const t = Math.round(s);
  return t >= 3600 ? `${Math.floor(t / 3600)}:${String(Math.floor((t % 3600) / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}` : `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};
/** 9:16, 16:9, 1:1, 4:5; any other shape as its pixels. */
const shape = (w: number, h: number) => {
  const r = w / h;
  for (const [a, b] of [[9, 16], [16, 9], [1, 1], [4, 5], [4, 3], [3, 4]]) if (Math.abs(r - a / b) < 0.01) return `${a}:${b}`;
  return `${w}×${h}`;
};

export function Dashboard({ onClose, onOpen, initialTab = 'projects' }: { /** The side menu's "Customers" opens there. */ initialTab?: 'projects' | 'clients'; onClose: () => void; onOpen?: (id: string) => void }) {
  const { isHe } = useT();
  const L = (h: string, e: string) => (isHe ? h : e);
  const current = useStore((s) => s.project?.id);
  const [tab, setTab] = useState<'projects' | 'clients' | 'analytics' | 'users'>(initialTab);
  /** The customers (server/pro/clients.ts), a project filter by customer, and the onboarding (new or edit). */
  const [clients, setClients] = useState<ClientView[] | null>(null);
  const [clientFilter, setClientFilter] = useState('');
  const [onboard, setOnboard] = useState<ClientView | 'new' | null>(null);
  const loadClients = () =>
    get<ClientView[]>('/api/pro/clients')
      .then(setClients)
      .catch((e) => setErr(String(e.message || e)));
  useEffect(() => void loadClients(), []);
  const [cards, setCards] = useState<Card[] | null>(null);
  const [sum, setSum] = useState<Summary | null>(null);
  const [days, setDays] = useState(30);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<'updated' | 'name' | 'cost'>('updated');
  const [metric, setMetric] = useState<'cost' | 'tokens'>('cost');
  const [newOpen, setNewOpen] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const pick = useRef<HTMLInputElement>(null);
  const target = useRef('');

  const loadCards = () =>
    get<{ projects: Card[] }>('/api/pro/dashboard')
      .then((r) => setCards(r.projects))
      .catch((e) => setErr(String(e.message || e)));
  useEffect(() => void loadCards(), []);
  useEffect(() => {
    setSum(null);
    void get<Summary>(`/api/pro/usage?days=${days}`)
      .then(setSum)
      .catch((e) => setErr(String(e.message || e)));
  }, [days]);

  const when = (ts: string) => {
    const d = new Date(ts);
    const mins = (Date.now() - d.getTime()) / 60000;
    if (mins < 1) return L('עכשיו', 'just now');
    if (mins < 60) return L(`לפני ${Math.round(mins)} דק׳`, `${Math.round(mins)} min ago`);
    if (mins < 1440) return L(`לפני ${Math.round(mins / 60)} שע׳`, `${Math.round(mins / 60)} h ago`);
    return d.toLocaleDateString(isHe ? 'he-IL' : 'en-GB', { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
  };
  const unknown = L('לא ידוע', 'unknown');
  /** A cost: the sum of what has a price; "unknown" when nothing has; a "+ ?" when only part of it has. */
  const money = (s: { cost: number | null; unknown: number } | null | undefined) => {
    if (!s || (s.cost == null && !s.unknown)) return <span className="db-dim">{usd(0)}</span>;
    if (s.cost == null) return <span className="db-unknown">{unknown}</span>;
    return (
      <>
        {usd(s.cost)}
        {s.unknown > 0 && (
          <span className="db-unknown" title={L(`ועוד ${s.unknown} קריאות שאין להן מחיר`, `plus ${s.unknown} calls with no price set`)}>
            {' '}
            + ?
          </span>
        )}
      </>
    );
  };
  const est = (s: { estimated: number }) => s.estimated > 0 && <span className="db-est" title={L('הספק לא החזיר ספירת טוקנים: המספר הוערך לפי אורך הטקסט', 'The provider sent no token counts: estimated from the length of the text')}>{L('הערכה', 'estimated')}</span>;
  const kind = (k: string) => (KINDS[k] ? (isHe ? KINDS[k][0] : KINDS[k][1]) : k);
  const projectName = (id: string, name: string) => name || (id ? L('פרויקט שנמחק', 'Deleted project') : L('לא משויך לפרויקט', 'Not tied to a project'));

  const open = async (id: string) => {
    setBusy(id);
    try {
      if (onOpen) onOpen(id);
      else {
        await flushSave();
        await useStore.getState().open(id);
      }
      onClose();
    } catch (e: any) {
      setErr(String(e.message || e));
      setBusy('');
    }
  };
  /** Raw media into a project: it is opened, and the files go up through the editor's own upload. */
  const addMedia = async (files: File[]) => {
    const id = target.current;
    if (!id || !files.length) return;
    setBusy(id);
    try {
      await flushSave();
      await useStore.getState().open(id);
      onOpen?.(id);
      onClose();
      void actions.upload(files);
    } catch (e: any) {
      setErr(String(e.message || e));
      setBusy('');
    }
  };

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = (cards || []).filter((c) => (!needle || c.name.toLowerCase().includes(needle)) && (!clientFilter || (clientFilter === 'none' ? !c.brandId : c.brandId === clientFilter)));
    if (sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name, isHe ? 'he' : 'en'));
    else if (sort === 'cost') list.sort((a, b) => (b.usage?.cost || 0) - (a.usage?.cost || 0) || (b.usage?.input || 0) + (b.usage?.output || 0) - ((a.usage?.input || 0) + (a.usage?.output || 0)));
    else list.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
    return list;
  }, [cards, q, sort, isHe, clientFilter]);

  /** One bar for every day of the range, the days with nothing included. */
  const bars = useMemo(() => {
    const by = new Map((sum?.days || []).map((d) => [d.day, d]));
    const out: { day: string; label: string; cost: number | null; unknown: number; tokens: number }[] = [];
    const start = new Date();
    start.setHours(12, 0, 0, 0);
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(start.getTime() - i * 86_400_000);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const row = by.get(key);
      out.push({ day: key, label: `${d.getDate()}.${d.getMonth() + 1}`, cost: row ? row.cost : 0, unknown: row?.unknown || 0, tokens: row ? row.input + row.output : 0 });
    }
    return out;
  }, [sum, days]);
  const value = (b: (typeof bars)[number]) => (metric === 'cost' ? b.cost || 0 : b.tokens);
  const top = Math.max(...bars.map(value), 0);

  return (
    <>
    <div className="scrim" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog wide reel-wizard dashboard" role="dialog" aria-modal="true" aria-label={L('הפרויקטים שלי', 'My projects')}>
        <header>
          <h2>
            <LayoutDashboard size={20} /> {tab === 'clients' ? L('לקוחות', 'Customers') : L('הפרויקטים שלי', 'My projects')} <span className="pro-badge">PRO</span>
          </h2>
          <button className="icon-btn sm" onClick={onClose} aria-label={L('סגירה', 'Close')}>
            <X size={18} />
          </button>
        </header>
        <div className="db-bar">
          <div className="seg" role="tablist">
            <button role="tab" aria-selected={tab === 'projects'} className={tab === 'projects' ? 'active' : ''} onClick={() => setTab('projects')}>
              <Film size={15} /> {L('פרויקטים', 'Projects')}
              {cards ? ` · ${cards.length}` : ''}
            </button>
            <button role="tab" aria-selected={tab === 'clients'} className={tab === 'clients' ? 'active' : ''} onClick={() => setTab('clients')}>
              <Users size={15} /> {L('לקוחות', 'Customers')}
              {clients ? ` · ${clients.length}` : ''}
            </button>
            <button role="tab" aria-selected={tab === 'analytics'} className={tab === 'analytics' ? 'active' : ''} onClick={() => setTab('analytics')}>
              <BarChart3 size={15} /> {L('עלויות', 'Costs')}
            </button>
            <button role="tab" aria-selected={tab === 'users'} className={tab === 'users' ? 'active' : ''} onClick={() => setTab('users')}>
              <Activity size={15} /> {L('משתמשים ושימוש', 'Users and usage')}
            </button>
          </div>
          {tab === 'projects' ? (
            <>
              <label className="db-search">
                <Search size={15} />
                <input className="text-input" dir="auto" value={q} onChange={(e) => setQ(e.target.value)} placeholder={L('חיפוש לפי שם', 'Search by name')} aria-label={L('חיפוש', 'Search')} />
              </label>
              {clients && clients.length > 1 && (
                <label className="select db-sort">
                  <select value={clientFilter} onChange={(e) => setClientFilter(e.target.value)} aria-label={L('לקוח', 'Customer')}>
                    <option value="">{L('כל הלקוחות', 'All customers')}</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                    <option value="none">{L('בלי לקוח', 'No customer')}</option>
                  </select>
                </label>
              )}
              <label className="select db-sort">
                <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label={L('מיון', 'Sort')}>
                  <option value="updated">{L('עודכנו לאחרונה', 'Last updated')}</option>
                  <option value="name">{L('לפי שם', 'By name')}</option>
                  <option value="cost">{L('לפי עלות', 'By cost')}</option>
                </select>
              </label>
              <button className="pill strong" onClick={() => setNewOpen(true)}>
                <FolderPlus size={16} /> {L('פרויקט חדש', 'New project')}
              </button>
            </>
          ) : tab === 'clients' ? (
            <button className="pill strong" onClick={() => setOnboard('new')}>
              <UserPlus size={16} /> {L('לקוח חדש', 'New customer')}
            </button>
          ) : tab === 'users' ? null : (
            <div className="seg" role="radiogroup" aria-label={L('טווח', 'Range')}>
              {[7, 30].map((n) => (
                <button key={n} role="radio" aria-checked={days === n} className={days === n ? 'active' : ''} onClick={() => setDays(n)}>
                  {L(`${n} ימים`, `${n} days`)}
                </button>
              ))}
            </div>
          )}
        </div>
        {err && <ErrorNote error={err} />}
        {tab === 'users' && <UsageInsights />}

        {tab === 'projects' && (
          <>
            {!cards && (
              <p className="hint">
                <Loader2 className="spin" size={14} /> {L('טוען…', 'Loading…')}
              </p>
            )}
            {cards && !shown.length && <p className="hint">{q ? L('אין פרויקט בשם הזה.', 'No project with that name.') : L('עדיין אין פרויקטים.', 'No projects yet.')}</p>}
            <div className="db-grid">
              {shown.map((c) => (
                <article key={c.id} className={`db-card${c.id === current ? ' current' : ''}`}>
                  <button className="db-open" onClick={() => void open(c.id)} disabled={!!busy} aria-label={L(`פתיחת ${c.name}`, `Open ${c.name}`)}>
                    <span className="db-thumb">
                      {c.thumb ? <img src={c.thumb} alt="" loading="lazy" /> : <Film size={26} />}
                      <span className="db-chip" dir="ltr">
                        {shape(c.width, c.height)}
                      </span>
                      {c.duration > 0 && (
                        <span className="db-chip end" dir="ltr">
                          {length(c.duration)}
                        </span>
                      )}
                      {busy === c.id && <Loader2 className="spin db-busy" size={22} />}
                    </span>
                    <strong dir="auto">{c.name}</strong>
                    <span className="db-meta">
                      {when(c.updatedAt)} · {L(`${c.clips} קליפים`, `${c.clips} clips`)} · {L(`${c.assets} קבצים`, `${c.assets} files`)}
                    </span>
                    <span className="db-cost">
                      <b>{money(c.usage)}</b>
                      <span>{c.usage ? L(`${c.usage.runs} הרצות`, `${c.usage.runs} ${c.usage.runs === 1 ? 'run' : 'runs'}`) : L('בלי הרצות AI', 'No AI runs')}</span>
                      {c.usage && est(c.usage)}
                    </span>
                  </button>
                  <button
                    className="pill-ghost db-add"
                    disabled={!!busy}
                    onClick={() => {
                      target.current = c.id;
                      pick.current?.click();
                    }}
                    title={L('הקבצים עולים לפרויקט הזה והוא נפתח', 'The files go into this project and it opens')}
                  >
                    <Upload size={14} /> {L('הוספת חומרי גלם', 'Add raw media')}
                  </button>
                </article>
              ))}
            </div>
            <input
              ref={pick}
              type="file"
              multiple
              hidden
              accept="video/*,audio/*,image/*"
              onChange={(e) => {
                const files = [...(e.target.files || [])];
                e.target.value = '';
                void addMedia(files);
              }}
            />
          </>
        )}

        {tab === 'clients' && (
          <>
            {!clients && (
              <p className="hint">
                <Loader2 className="spin" size={14} /> {L('טוען…', 'Loading…')}
              </p>
            )}
            {clients && clients.length <= 1 && <p className="hint">{L('עדיין אין לקוחות. לקוח חדש: לוגו, שם לקרדיט, צבעים, כתוביות ושקף סיום, פעם אחת, ומאז כל סרטון שלו נערך בעיצוב שלו.', 'No customers yet. A new customer: logo, credit, colours, captions and end slide, once; then every video of theirs is edited in their look.')}</p>}
            <div className="db-grid db-clients">
              {(clients || []).map((c) => (
                <article key={c.id} className="db-card db-client">
                  <div className="db-client-head" style={{ ['--c' as any]: c.colors.primary }}>
                    {c.logoUrl ? <img src={c.logoUrl} alt="" /> : <span className="db-client-dot" />}
                    <div>
                      <strong dir="auto">{c.name}</strong>
                      {c.isDefault && <span className="db-dim"> · {L('המותג שלי', 'My brand')}</span>}
                      {c.profile?.credit.name && (
                        <span className="db-meta" dir="auto">
                          {c.profile.credit.name}
                        </span>
                      )}
                    </div>
                  </div>
                  <span className="db-meta">
                    {L(`${c.projects} פרויקטים`, `${c.projects} projects`)}
                    {c.lastActivity ? ` · ${when(c.lastActivity)}` : ''}
                  </span>
                  <span className="db-meta">
                    {c.look ? (c.look.from === 'onboarding' ? L('עיצוב מהאונבורדינג', 'Look from the onboarding') : L('עיצוב שנשמר מפרויקט', 'Look saved from a project')) : L('בלי עיצוב שמור', 'No saved look')}
                    {c.outroUrl ? L(' · שקף סיום', ' · end slide') : ''}
                  </span>
                  <div className="db-client-actions">
                    <button className="pill-ghost" onClick={() => (setClientFilter(c.id), setTab('projects'))}>
                      <Film size={14} /> {L('הפרויקטים', 'Projects')}
                    </button>
                    <button className="pill-ghost" onClick={() => setOnboard(c)}>
                      {L('עריכה', 'Edit')}
                    </button>
                  </div>
                </article>
              ))}
            </div>
            <Members />
          </>
        )}

        {tab === 'analytics' && !sum && (
          <p className="hint">
            <Loader2 className="spin" size={14} /> {L('טוען…', 'Loading…')}
          </p>
        )}
        {tab === 'analytics' && sum && (
          <>
            <div className="db-stats">
              <div className="db-stat">
                <span>{L(`עלות, ${days} ימים`, `Spend, ${days} days`)}</span>
                <b>{money(sum.totals)}</b>
              </div>
              <div className="db-stat">
                <span>{L('טוקנים שנשלחו', 'Tokens in')}</span>
                <b dir="ltr">{tokens(sum.totals.input + sum.totals.cacheRead + sum.totals.cacheWrite)}</b>
              </div>
              <div className="db-stat">
                <span>{L('טוקנים שנכתבו', 'Tokens out')}</span>
                <b dir="ltr">{tokens(sum.totals.output)}</b>
              </div>
              <div className="db-stat">
                <span>{L('הרצות', 'Runs')}</span>
                <b dir="ltr">{sum.totals.runs}</b>
              </div>
              {sum.totals.chars > 0 && (
                <div className="db-stat">
                  <span>{L('תווי קריינות', 'Narration characters')}</span>
                  <b dir="ltr">{tokens(sum.totals.chars)}</b>
                </div>
              )}
              {sum.totals.seconds > 0 && (
                <div className="db-stat">
                  <span>{L('מוזיקה שהולחנה', 'Music composed')}</span>
                  <b dir="ltr">{length(sum.totals.seconds)}</b>
                </div>
              )}
            </div>
            {sum.unpriced.length > 0 && (
              <p className="hint warn">
                {L('אין מחיר עבור: ', 'No price set for: ')}
                <span dir="ltr">{sum.unpriced.join(', ')}</span>
                {L('. העלות שלהם מוצגת כ"לא ידוע". מגדירים מחירים בקובץ ', '. Their cost is shown as "unknown". Set prices in ')}
                <code dir="ltr">data/pro-prices.json</code>
                {L(' והעבר יתעדכן לפיהם.', ' and the past is priced with them too.')}
              </p>
            )}
            {sum.totals.estimated > 0 && <p className="hint">{L(`ב-${sum.totals.estimated} קריאות הספק לא החזיר ספירת טוקנים: הן מסומנות "הערכה".`, `${sum.totals.estimated} calls came back without token counts: they are marked "estimated".`)}</p>}

            <section>
              <div className="db-head">
                <h3>{L('לפי יום', 'By day')}</h3>
                <div className="seg" role="radiogroup">
                  <button role="radio" aria-checked={metric === 'cost'} className={metric === 'cost' ? 'active' : ''} onClick={() => setMetric('cost')}>
                    {L('עלות', 'Cost')}
                  </button>
                  <button role="radio" aria-checked={metric === 'tokens'} className={metric === 'tokens' ? 'active' : ''} onClick={() => setMetric('tokens')}>
                    {L('טוקנים', 'Tokens')}
                  </button>
                </div>
              </div>
              <div className="db-chart" dir="ltr" role="img" aria-label={L('עמודה לכל יום', 'One bar a day')}>
                {bars.map((b, i) => (
                  <div key={b.day} className="db-col" title={`${b.day} · ${metric === 'cost' ? (b.cost == null ? unknown : usd(b.cost) + (b.unknown ? ' + ?' : '')) : `${tokens(b.tokens)} tokens`}`}>
                    <div className="db-track">
                      <div className={`db-fill${metric === 'cost' && b.unknown && !b.cost ? ' unknown' : ''}`} style={{ height: top > 0 && value(b) > 0 ? `${Math.max(3, (value(b) / top) * 100)}%` : metric === 'cost' && b.unknown ? '3%' : '0%' }} />
                    </div>
                    {(days <= 7 || i % 5 === 0 || i === bars.length - 1) && <span>{b.label}</span>}
                  </div>
                ))}
              </div>
              <p className="hint" dir="ltr">
                {metric === 'cost' ? `max ${usd(top)} / day` : `max ${tokens(top)} tokens / day`}
              </p>
            </section>

            <section>
              <h3>{L('הרצות אחרונות', 'Recent runs')}</h3>
              {!sum.runs.length && <p className="hint">{L('עוד לא נרשמה אף הרצה בטווח הזה. המדידה מתחילה מהרגע שהגרסה הזו עלתה.', 'No runs in this range yet. Metering starts from the moment this version went live.')}</p>}
              {sum.runs.length > 0 && (
                <div className="db-table-wrap">
                  <table className="db-table">
                    <thead>
                      <tr>
                        <th>{L('פרויקט', 'Project')}</th>
                        <th>{L('מה רץ', 'What ran')}</th>
                        <th>{L('מודל', 'Model')}</th>
                        <th>{L('טוקנים פנימה / החוצה', 'Tokens in / out')}</th>
                        <th>{L('עלות', 'Cost')}</th>
                        <th>{L('מתי', 'When')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sum.runs.slice(0, 40).map((r) => (
                        <tr key={r.id}>
                          <td dir="auto">{r.name ? <button className="db-link" onClick={() => void open(r.projectId)}>{r.name}</button> : <span className="db-dim">{projectName(r.projectId, '')}</span>}</td>
                          <td>{kind(r.kind)}</td>
                          <td dir="ltr" className="db-mono">
                            {r.models.join(', ') || '-'}
                          </td>
                          <td dir="ltr" className="db-mono">
                            {r.input + r.output + r.cacheRead + r.cacheWrite > 0 ? `${tokens(r.input + r.cacheRead + r.cacheWrite)} / ${tokens(r.output)}` : r.chars ? `${tokens(r.chars)} chars` : r.seconds ? `${Math.round(r.seconds)} s` : '-'} {est(r)}
                          </td>
                          <td dir="ltr">{money(r)}</td>
                          <td>{when(r.lastTs)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {sum.projects.length > 0 && (
              <section>
                <h3>{L('לפי פרויקט', 'By project')}</h3>
                <div className="db-table-wrap">
                  <table className="db-table">
                    <thead>
                      <tr>
                        <th>{L('פרויקט', 'Project')}</th>
                        <th>{L('הרצות', 'Runs')}</th>
                        <th>{L('טוקנים פנימה / החוצה', 'Tokens in / out')}</th>
                        <th>{L('עלות', 'Cost')}</th>
                        <th>{L('חלק מהסך', 'Share')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sum.projects.map((p) => (
                        <tr key={p.projectId || '-'}>
                          <td dir="auto">{p.name ? <button className="db-link" onClick={() => void open(p.projectId)}>{p.name}</button> : <span className="db-dim">{projectName(p.projectId, '')}</span>}</td>
                          <td dir="ltr">{p.runs}</td>
                          <td dir="ltr" className="db-mono">
                            {tokens(p.input + p.cacheRead + p.cacheWrite)} / {tokens(p.output)} {est(p)}
                          </td>
                          <td dir="ltr">{money(p)}</td>
                          <td>
                            <span className="db-share">
                              <i style={{ width: `${sum.totals.cost ? Math.round(((p.cost || 0) / sum.totals.cost) * 100) : 0}%` }} />
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </div>
      {onboard && (
        <Onboarding
          client={onboard === 'new' ? null : onboard}
          onClose={() => setOnboard(null)}
          onDone={() => {
            setOnboard(null);
            void loadClients();
          }}
        />
      )}
      {newOpen && (
        <NewProjectDialog
          onClose={() => {
            setNewOpen(false);
            // The dialog opens the project it made: then the dashboard has done its job.
            const now = useStore.getState().project?.id;
            if (now && now !== current) (onOpen?.(now), onClose());
          }}
        />
      )}
    </>
  );
}
