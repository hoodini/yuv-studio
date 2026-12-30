// PRO: the results dashboard (server/pro/results): what happened to every published video. The numbers of each
// network as it gives them, each video against the creator's own usual, what went together with doing better (with
// the videos behind it, and only when there are enough of them), and the facts of the edit each video came from.
import { ArrowDownUp, ExternalLink, FolderOpen, Lightbulb, Link2, RefreshCw, TrendingUp, X } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { track } from '../analytics';
import { useT } from '../i18n';
import { useStore } from '../store';
import { Inspire } from './Inspire';
import { NextUp } from './NextUp';
import { call } from './publishApi';
import './results.css';

type Net = 'youtube' | 'instagram' | 'x';
interface Metrics {
  views?: number;
  reach?: number;
  likes?: number;
  comments?: number;
  saves?: number;
  shares?: number;
  avgWatch?: number;
  totalWatch?: number;
  held?: number;
  skipped?: number;
  followers?: number;
}
interface EditFacts {
  duration: number;
  opening?: string;
  opensWithQuestion?: boolean;
  cutsPerMinute: number;
  captions: boolean;
  broll: number;
  zooms: number;
  music: boolean;
  sounds: number;
  faster: boolean;
}
export interface Row {
  key: string;
  account: string;
  network: Net;
  kind: string;
  title: string;
  text: string;
  url: string;
  publishedAt: string;
  duration?: number;
  thumb?: boolean;
  projectId?: string;
  metrics: Metrics;
  edit?: EditFacts;
  times?: number;
  young: boolean;
}
interface Insight {
  id: string;
  account: string;
  status: 'signal' | 'same' | 'few';
  he: string;
  en: string;
  try?: { he: string; en: string };
  a: { n: number };
  b: { n: number };
  missing?: number;
  sides?: { he: [string, string]; en: [string, string] };
  lines?: { he: string; en: string; a: string; b: string; better: 'a' | 'b' }[];
  trade?: boolean;
  refs: string[];
}
interface Source {
  account: string;
  network: Net;
  label: string;
  level: 'full' | 'basic' | 'reconnect' | 'error';
  note?: { he: string; en: string };
  followers?: number;
  total?: number;
}
interface Series {
  account: string;
  network: Net;
  label: string;
  metric: string;
  points: [string, number][];
}
interface Overview {
  days: number;
  settings: { x: boolean; youtubeInsights: boolean; auto: boolean };
  reading: { running: boolean; done: number; of: number; what: string };
  updatedAt: string | null;
  accounts: Source[];
  totals: { posts: number; views?: number; typicalViews?: number; interactions?: number; stayed?: number; held?: number; watchHours?: number };
  daily: Series[];
  items: Row[];
  insights: Insight[];
  cited: Row[];
  insightsHeld: boolean;
}
type Detail = Row & { projectName: string; history: { day: string; metrics: Metrics }[]; curve: [number, number][] | null; curveNote: string };

/** One colour for each network everywhere (checked for colour blindness on the panel); names always stand beside it. */
export const NET: Record<Net, { color: string; name: string }> = { instagram: { color: '#129FB1', name: 'Instagram' }, youtube: { color: '#8272FF', name: 'YouTube' }, x: { color: '#B5802A', name: 'X' } };
const NETS: Net[] = ['instagram', 'youtube', 'x'];
export const short = (n?: number) => (n === undefined ? '–' : n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, '')}M` : n >= 1e4 ? `${Math.round(n / 1000)}K` : n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}K` : String(Math.round(n)));
const pct = (n?: number) => (n === undefined ? '–' : `${Math.round(n)}%`);
const secs = (n?: number) => (n === undefined ? '–' : n >= 60 ? `${Math.floor(n / 60)}:${String(Math.round(n % 60)).padStart(2, '0')}` : `${Math.round(n)}s`);
const times = (n: number) => `×${n >= 10 ? Math.round(n) : n.toFixed(1).replace(/\.0$/, '')}`;

function useWidth(): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const o = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)));
    o.observe(ref.current);
    return () => o.disconnect();
  }, []);
  return [ref, w];
}
export function Cover({ r }: { r: Row }) {
  return r.thumb ? <img className="rs-cover" src={`/api/pro/results/items/${encodeURIComponent(r.key)}/cover`} alt="" loading="lazy" /> : <span className="rs-cover rs-nocover" style={{ background: `color-mix(in srgb, ${NET[r.network].color} 35%, #14141b)` }} />;
}
/** The tooltip: one box for every chart, kept inside its chart. */
function Tip({ x, w, children }: { x: number; w: number; children: ReactNode }) {
  return (
    <div className="rs-tip" style={x > w / 2 ? { right: w - x + 12 } : { left: x + 12 }} role="status">
      {children}
    </div>
  );
}

/** Every video as a dot: when it came out, how many views (each step up is ten times more), and the usual line. */
function Dots({ rows, onPick, day, L }: { rows: Row[]; onPick: (k: string) => void; day: (s: string) => string; L: (h: string, e: string) => string }) {
  const [ref, w] = useWidth();
  const [at, setAt] = useState<number | null>(null);
  const H = 240;
  const pad = { l: 40, r: 12, t: 12, b: 24 };
  const list = useMemo(() => [...rows].filter((r) => (r.metrics.views || 0) > 0).sort((a, b) => a.publishedAt.localeCompare(b.publishedAt)), [rows]);
  if (list.length < 2) return <p className="hint" ref={ref as any}>{L('צריך לפחות שני סרטונים בטווח הזה.', 'At least two videos are needed in this range.')}</p>;
  const t0 = Date.parse(list[0].publishedAt);
  const t1 = Date.parse(list[list.length - 1].publishedAt);
  const vs = list.map((r) => r.metrics.views!);
  const lo = Math.floor(Math.log10(Math.min(...vs)));
  const hi = Math.max(lo + 1, Math.ceil(Math.log10(Math.max(...vs))));
  const X = (r: Row) => pad.l + ((Date.parse(r.publishedAt) - t0) / Math.max(1, t1 - t0)) * (w - pad.l - pad.r - 12) + 6;
  const Y = (v: number) => pad.t + (1 - (Math.log10(v) - lo) / (hi - lo)) * (H - pad.t - pad.b);
  const sorted = [...vs].sort((a, b) => a - b);
  const mid = sorted[sorted.length >> 1];
  const near = (e: React.PointerEvent<SVGSVGElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    const [px, py] = [e.clientX - b.left, e.clientY - b.top];
    let best = -1;
    let bd = 40 ** 2;
    list.forEach((r, i) => {
      const d = (X(r) - px) ** 2 + (Y(r.metrics.views!) - py) ** 2;
      if (d < bd) [bd, best] = [d, i];
    });
    return best < 0 ? null : best;
  };
  const cur = at === null ? null : list[at];
  return (
    <div className="rs-plot" ref={ref}>
      {w > 0 && (
        <svg width={w} height={H} role="group" aria-label={L('כל סרטון כנקודה: תאריך וצפיות', 'Every video as a dot: date and views')} onPointerMove={(e) => setAt(near(e))} onPointerLeave={() => setAt(null)} onClick={(e) => ((i) => i !== null && onPick(list[i].key))(near(e as any))}>
          {Array.from({ length: hi - lo + 1 }, (_, k) => 10 ** (lo + k)).map((v) => (
            <g key={v}>
              <line x1={pad.l} x2={w - pad.r} y1={Y(v)} y2={Y(v)} className="rs-grid" />
              <text x={pad.l - 8} y={Y(v) + 4} textAnchor="end" className="rs-tick">
                {short(v)}
              </text>
            </g>
          ))}
          <text x={pad.l} y={H - 6} className="rs-tick">
            {day(list[0].publishedAt)}
          </text>
          <text x={w - pad.r} y={H - 6} textAnchor="end" className="rs-tick">
            {day(list[list.length - 1].publishedAt)}
          </text>
          <line x1={pad.l} x2={w - pad.r} y1={Y(mid)} y2={Y(mid)} className="rs-usual" />
          {list.map((r, i) => (
            <circle key={r.key} cx={X(r)} cy={Y(r.metrics.views!)} r={i === at ? 7 : 5} fill={NET[r.network].color} className={`rs-dot${r.young ? ' young' : ''}`} tabIndex={0} role="button" aria-label={`${r.title}, ${short(r.metrics.views)} ${L('צפיות', 'views')}`} onFocus={() => setAt(i)} onBlur={() => setAt(null)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onPick(r.key))} />
          ))}
        </svg>
      )}
      {cur && (
        <Tip x={X(cur)} w={w}>
          <b dir="ltr">{short(cur.metrics.views)}</b> {L('צפיות', 'views')}
          {cur.times !== undefined && <span dir="ltr"> · {times(cur.times)}</span>}
          <span className="rs-tip-title" dir="auto">
            {cur.title}
          </span>
          <small>
            {NET[cur.network].name} · {day(cur.publishedAt)}
            {cur.young && ` · ${L('עדיין גדל', 'still growing')}`}
          </small>
        </Tip>
      )}
    </div>
  );
}

/** One line over days (or over the length of a video): the pointer reads the nearest point. */
function Line({ points, color, label, value, h = 120, name }: { points: [string, number][]; color: string; label: (x: string) => string; value: (n: number) => string; h?: number; name: string }) {
  const [ref, w] = useWidth();
  const [at, setAt] = useState<number | null>(null);
  const pad = { l: 40, r: 10, t: 10, b: 20 };
  const vs = points.map((p) => p[1]);
  const max = Math.max(...vs);
  // Followers move by a hair on a big number: that line starts near its lowest value and says so on the axis.
  const min = Math.min(...vs) > max * 0.7 ? Math.min(...vs) : 0;
  const X = (i: number) => pad.l + (i / Math.max(1, points.length - 1)) * (w - pad.l - pad.r);
  const Y = (v: number) => pad.t + (1 - (v - min) / Math.max(1e-9, max - min)) * (h - pad.t - pad.b);
  return (
    <div className="rs-plot" ref={ref}>
      {w > 0 && (
        <svg
          width={w}
          height={h}
          role="img"
          aria-label={name}
          tabIndex={0}
          onPointerMove={(e) => setAt(Math.max(0, Math.min(points.length - 1, Math.round(((e.clientX - e.currentTarget.getBoundingClientRect().left - pad.l) / Math.max(1, w - pad.l - pad.r)) * (points.length - 1)))))}
          onPointerLeave={() => setAt(null)}
          onBlur={() => setAt(null)}
          onKeyDown={(e) => {
            const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
            if (d) (e.preventDefault(), setAt(Math.max(0, Math.min(points.length - 1, (at ?? points.length - 1) + d))));
          }}
        >
          {[max, min].map((v) => (
            <g key={v}>
              <line x1={pad.l} x2={w - pad.r} y1={Y(v)} y2={Y(v)} className="rs-grid" />
              <text x={pad.l - 8} y={Y(v) + 4} textAnchor="end" className="rs-tick">
                {value(v)}
              </text>
            </g>
          ))}
          <text x={pad.l} y={h - 4} className="rs-tick">
            {label(points[0][0])}
          </text>
          <text x={w - pad.r} y={h - 4} textAnchor="end" className="rs-tick">
            {label(points[points.length - 1][0])}
          </text>
          <polyline points={points.map((p, i) => `${X(i)},${Y(p[1])}`).join(' ')} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />
          {at !== null && (
            <>
              <line x1={X(at)} x2={X(at)} y1={pad.t} y2={h - pad.b} className="rs-cross" />
              <circle cx={X(at)} cy={Y(points[at][1])} r={4.5} fill={color} className="rs-dot" />
            </>
          )}
        </svg>
      )}
      {at !== null && (
        <Tip x={X(at)} w={w}>
          <b dir="ltr">{value(points[at][1])}</b> <small>{label(points[at][0])}</small>
        </Tip>
      )}
    </div>
  );
}

type Sort = 'date' | 'views' | 'times' | 'stayed' | 'held' | 'saves';
export function Results({ onClose, onOpen, onIdea, start }: { onClose: () => void; onOpen?: (id: string) => void; /** Make a video from these words. */ onIdea?: (brief: string) => void; start?: 'next' | 'inspire' }) {
  const { isHe } = useT();
  const L = (h: string, e: string) => (isHe ? h : e);
  const [d, setD] = useState<Overview | null>(null);
  const [tab, setTab] = useState<'numbers' | 'next' | 'inspire'>(start || 'numbers');
  const [days, setDays] = useState(28);
  const [net, setNet] = useState<Net | ''>('');
  const [err, setErr] = useState('');
  const [sort, setSort] = useState<Sort>('date');
  const [picked, setPicked] = useState<Detail | null>(null);
  const [saved, setSaved] = useState<string[]>([]);
  const [more, setMore] = useState(24);
  const [allNotes, setAllNotes] = useState(false);
  const day = (s: string) => new Date(s).toLocaleDateString(isHe ? 'he-IL' : 'en-GB', { day: 'numeric', month: 'numeric' });
  const load = () =>
    call<Overview>('GET', `/api/pro/results?days=${days}${net ? `&network=${net}` : ''}`)
      .then((x) => (setD(x), setErr('')))
      .catch((e) => setErr(String(e.message || e)));
  useEffect(() => void load(), [days, net]);
  // While the accounts are being read, follow it; the numbers appear as they come.
  useEffect(() => {
    if (!d?.reading.running) return;
    const t = setTimeout(load, 4000);
    return () => clearTimeout(t);
  }, [d]);
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.origin !== location.origin || !e.data?.publish) return;
      void call('POST', '/api/pro/results/refresh').then(load, load);
    };
    window.addEventListener('message', on);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && (picked ? setPicked(null) : onClose());
    window.addEventListener('keydown', esc);
    return () => (window.removeEventListener('message', on), window.removeEventListener('keydown', esc));
  }, [picked, days, net]);
  const act = async (fn: () => Promise<unknown>) => {
    setErr('');
    try {
      await fn();
      await load();
    } catch (e: any) {
      setErr(String(e.message || e));
    }
  };
  const pick = (k: string) => {
    track('result_open');
    void call<Detail>('GET', `/api/pro/results/items/${encodeURIComponent(k)}`)
      .then(setPicked)
      .catch((e) => setErr(String(e.message || e)));
  };
  const connect = (n: Net) => void window.open(`/api/pro/publish/connect/${n}`, 'connect', 'width=560,height=720');
  const remember = (i: Insight) =>
    void act(async () => {
      await call('POST', '/api/pro/taste/notes', { note: isHe ? i.try!.he : i.try!.en });
      setSaved((s) => [...s, i.id]);
      track('insight_used');
      useStore.getState().notify(L('נשמר בטעם שלך: העריכות האוטומטיות הבאות יעשו כך', 'Saved in your taste: the next automatic edits will do this'));
    });

  const byKey = new Map([...(d?.items || []), ...(d?.cited || [])].map((r) => [r.key, r]));
  const val = (r: Row): number | string => ({ date: r.publishedAt, views: r.metrics.views ?? -1, times: r.times ?? -1, stayed: r.metrics.skipped === undefined ? -1 : 100 - r.metrics.skipped, held: r.metrics.held ?? -1, saves: r.metrics.saves ?? -1 })[sort];
  const rows = [...(d?.items || [])].sort((a, b) => (val(a) < val(b) ? 1 : val(a) > val(b) ? -1 : 0));
  const signals = (d?.insights || []).filter((i) => i.status === 'signal');
  const rest = (d?.insights || []).filter((i) => i.status !== 'signal');
  const present = NETS.filter((n) => d?.accounts.some((a) => a.network === n));
  const missing = (['instagram', 'youtube'] as Net[]).filter((n) => d && !present.includes(n));
  const empty = d && !d.items.length;
  const cols: [Sort, string][] = [
    ['views', L('צפיות', 'Views')],
    ['times', L('מול הרגיל', 'Against usual')],
    ['stayed', L('נשארו אחרי 3 שנ׳', 'Stayed past 3 s')],
    ['held', L('כמה נצפה', 'Watched')],
    ['saves', L('שמירות', 'Saves')],
  ];

  return (
    <div className="scrim" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog wide results" role="dialog" aria-modal="true" aria-label={L('תוצאות', 'Results')}>
        <header>
          <h2>
            <TrendingUp size={20} /> {L('תוצאות', 'Results')}
          </h2>
          <button className="icon-btn sm" onClick={onClose} aria-label={L('סגירה', 'Close')}>
            <X size={18} />
          </button>
        </header>

        <div className="seg rs-tabs" role="radiogroup" aria-label={L('מה להציג', 'What to show')}>
          {(['numbers', 'next', 'inspire'] as const).map((k) => (
            <button key={k} role="radio" aria-checked={tab === k} className={tab === k ? 'active' : ''} data-track={`results.tab.${k}`} onClick={() => setTab(k)}>
              {k === 'numbers' ? L('המספרים', 'The numbers') : k === 'next' ? L('מה להעלות עכשיו', 'What to post next') : L('השראה', 'Inspiration')}
            </button>
          ))}
        </div>
        {tab === 'next' && <NextUp onPick={pick} />}
        {tab === 'inspire' && <Inspire onIdea={onIdea} />}
        {tab === 'next' && err && <p className="hint warn">{err}</p>}
        {tab === 'numbers' && <div className="rs-bar">
          <div className="seg" role="radiogroup" aria-label={L('טווח', 'Range')}>
            {[7, 28, 90, 365].map((n) => (
              <button key={n} role="radio" aria-checked={days === n} className={days === n ? 'active' : ''} data-track={`results.days.${n}`} onClick={() => setDays(n)}>
                {n === 365 ? L('שנה', 'Year') : L(`${n} ימים`, `${n} days`)}
              </button>
            ))}
          </div>
          {present.length > 1 && (
            <div className="seg" role="radiogroup" aria-label={L('רשת', 'Network')}>
              {(['', ...present] as (Net | '')[]).map((n) => (
                <button key={n || 'all'} role="radio" aria-checked={net === n} className={net === n ? 'active' : ''} onClick={() => setNet(n)}>
                  {n ? NET[n].name : L('הכול', 'All')}
                </button>
              ))}
            </div>
          )}
          <button className="pill-ghost rs-refresh" data-track="results.refresh" disabled={!d || d.reading.running} onClick={() => void act(() => call('POST', '/api/pro/results/refresh'))}>
            <RefreshCw size={14} className={d?.reading.running ? 'spin' : ''} />
            {d?.reading.running ? (d.reading.of ? `${d.reading.done} / ${d.reading.of}` : L('קורא…', 'Reading…')) : L('לרענן', 'Refresh')}
          </button>
          {d?.updatedAt && !d.reading.running && (
            <small className="rs-when">
              {L('עודכן', 'Updated')} {new Date(d.updatedAt).toLocaleString(isHe ? 'he-IL' : 'en-GB', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })}
            </small>
          )}
        </div>}
        {tab === 'numbers' && err && <p className="hint warn">{err}</p>}
        {tab === 'numbers' && !d && !err && <p className="hint">{L('טוען…', 'Loading…')}</p>}

        {tab === 'numbers' && d && (
          <>
            {(d.accounts.some((a) => a.note) || missing.length > 0) && (
              <ul className="rs-links">
                {d.accounts
                  .filter((a) => a.note)
                  .map((a) => (
                    <li key={a.account}>
                      <span>
                        <b>{NET[a.network].name}</b> {isHe ? a.note!.he : a.note!.en}
                      </span>
                      <button className="pill-white" data-track={`results.connect.${a.network}`} onClick={() => connect(a.network)}>
                        <Link2 size={14} /> {L('לחבר מחדש', 'Connect again')}
                      </button>
                    </li>
                  ))}
                {missing.map((n) => (
                  <li key={n}>
                    <span>
                      <b>{NET[n].name}</b> {L('לא מחובר, ולכן אין ממנו נתונים.', 'is not connected, so there are no numbers from it.')}
                    </span>
                    <button className="pill-white" data-track={`results.connect.${n}`} onClick={() => connect(n)}>
                      <Link2 size={14} /> {L('לחבר', 'Connect')}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {empty && <p className="rs-empty">{d.reading.running ? L('קורא את הנתונים בפעם הראשונה. זה לוקח כמה דקות, ואפשר לסגור בינתיים.', 'Reading the numbers for the first time. It takes a few minutes; you can close this meanwhile.') : d.accounts.length ? L('לא פורסמו סרטונים בטווח הזה.', 'No videos were published in this range.') : L('מחברים חשבון, והתוצאות של הסרטונים שלך יופיעו כאן.', 'Connect an account and the results of your videos will appear here.')}</p>}

            {!empty && (
              <>
                <dl className="rs-tiles">
                  <div>
                    <dt>{L('צפיות בסרטונים מהטווח הזה', 'Views of the videos from this range')}</dt>
                    <dd dir="ltr">{short(d.totals.views)}</dd>
                    <small>{L(`${d.totals.posts} פרסומים`, `${d.totals.posts} posts`)}</small>
                  </div>
                  <div>
                    <dt>{L('פרסום רגיל שלך', 'A usual post of yours')}</dt>
                    <dd dir="ltr">{short(d.totals.typicalViews)}</dd>
                    <small>{L('צפיות, האמצע של כולם', 'views, the middle of them all')}</small>
                  </div>
                  <div>
                    <dt>{L('נשארו אחרי 3 שניות', 'Stayed past 3 seconds')}</dt>
                    <dd dir="ltr">{pct(d.totals.stayed)}</dd>
                    <small>{L('באינסטגרם', 'on Instagram')}</small>
                  </div>
                  <div>
                    <dt>{L('כמה מהסרטון נצפה', 'How much was watched')}</dt>
                    <dd dir="ltr">{pct(d.totals.held)}</dd>
                    <small>{d.totals.watchHours !== undefined && L(`${short(d.totals.watchHours)} שעות צפייה`, `${short(d.totals.watchHours)} hours watched`)}</small>
                  </div>
                  <div>
                    <dt>{L('לייקים, תגובות, שמירות ושיתופים', 'Likes, comments, saves and shares')}</dt>
                    <dd dir="ltr">{short(d.totals.interactions)}</dd>
                  </div>
                </dl>

                <section>
                  <h3>{L('מה עבד אצלך', 'What worked for you')}</h3>
                  {!signals.length && <p className="hint">{L('עדיין אין ממצא ברור. מוצג כאן רק הבדל שכנראה אינו מקרי, ורק כשיש מספיק סרטונים.', 'No clear finding yet. Only a difference that is unlikely to be luck is shown here, and only with enough videos.')}</p>}
                  <div className="rs-finds">
                    {signals.map((i) => (
                      <article key={i.id}>
                        <table className="rs-vs">
                          <thead>
                            <tr>
                              <td />
                              {(isHe ? i.sides!.he : i.sides!.en).map((s) => (
                                <th key={s} scope="col">
                                  {s}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {i.lines!.map((x) => (
                              <tr key={x.en}>
                                <th scope="row">{isHe ? x.he : x.en}</th>
                                {(['a', 'b'] as const).map((k) => (
                                  <td key={k} dir="ltr" className={x.better === k ? 'better' : ''}>
                                    {x[k]}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        {i.trade && <p>{L('כל צד טוב במשהו אחר, אז זה תלוי במה שחשוב לך.', 'Each side is better at something else, so it depends on what you want.')}</p>}
                        <div className="rs-refs">
                          {i.refs
                            .map((k) => byKey.get(k))
                            .filter((r): r is Row => !!r)
                            .slice(0, 5)
                            .map((r) => (
                              <button key={r.key} onClick={() => pick(r.key)} title={r.title} aria-label={r.title}>
                                <Cover r={r} />
                                <span dir="ltr">{short(r.metrics.views)}</span>
                              </button>
                            ))}
                        </div>
                        <footer>
                          <small>
                            <bdi>{d.accounts.find((a) => a.account === i.account)?.label}</bdi> · {L(`${i.a.n + i.b.n} סרטונים`, `${i.a.n + i.b.n} videos`)}
                          </small>
                          {i.try && (
                            <button className="pill-white" data-track="results.insight.use" disabled={saved.includes(i.id)} onClick={() => remember(i)}>
                              <Lightbulb size={14} /> {saved.includes(i.id) ? L('נשמר', 'Saved') : isHe ? i.try.he : i.try.en}
                            </button>
                          )}
                        </footer>
                      </article>
                    ))}
                  </div>
                  {signals.length > 0 && <p className="hint">{L('הדברים הלכו יחד. זה לא מוכיח שאחד גרם לשני, אז כדאי לנסות ולראות. הבדיקה היא על השנה האחרונה, בלי סרטונים מהשבוע האחרון.', 'These went together. It does not prove that one caused the other, so try it and see. The check covers the last year, without the last week.')}</p>}
                  {d.insightsHeld && (
                    <div className="rs-terms">
                      <p>{L('כדי להשוות בין סרטוני יוטיוב, יוטיוב דורשת לקבל תנאים נוספים למי שמחשב מספרים מהנתונים שלה.', 'To compare YouTube videos, YouTube asks for extra terms to be accepted by whoever computes numbers from its data.')} <a href="https://developers.google.com/youtube/terms/derived-metrics-policy" target="_blank" rel="noopener">{L('התנאים', 'The terms')}</a></p>
                      <button className="pill-ghost" onClick={() => void act(() => call('PUT', '/api/pro/results/settings', { youtubeInsights: true }))}>
                        {L('קיבלתי את התנאים', 'I accepted the terms')}
                      </button>
                    </div>
                  )}
                  {rest.length > 0 && (
                    <>
                      <button className="link-btn" aria-expanded={allNotes} onClick={() => setAllNotes(!allNotes)}>
                        {allNotes ? L('להסתיר', 'Hide') : L(`מה עוד נבדק (${rest.length})`, `What else was checked (${rest.length})`)}
                      </button>
                      {allNotes && (
                        <ul className="rs-rest">
                          {rest.map((i) => (
                            <li key={i.id}>
                              {isHe ? i.he : i.en}
                              {i.status === 'few' && <b> {L(`חסרים לפחות ${i.missing} סרטונים.`, `At least ${i.missing} more videos are needed.`)}</b>}
                            </li>
                          ))}
                        </ul>
                      )}
                    </>
                  )}
                </section>

                <section>
                  <div className="rs-head">
                    <h3>{L('כל הפרסומים', 'Every post')}</h3>
                    {present.length > 1 && !net && (
                      <ul className="rs-legend">
                        {present.map((n) => (
                          <li key={n}>
                            <i style={{ background: NET[n].color }} /> {NET[n].name}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <p className="hint">{L('כל נקודה היא פרסום. גבוה יותר = יותר צפיות, וכל קו הוא פי 10. הקו המקווקו הוא פרסום רגיל שלך. נקודה חלולה עוד גדלה (פחות משבוע).', 'Each dot is a post. Higher = more views, and each line is ten times more. The dashed line is a usual post of yours. A hollow dot is still growing (under a week).')}</p>
                  <Dots rows={d.items} onPick={pick} day={day} L={L} />
                </section>

                {d.daily.length > 0 && (
                  <div className="rs-two">
                    {d.daily.map((s) => {
                      const name = `${NET[s.network].name}: ${s.metric === 'reach' ? L('אנשים שנחשפו ביום', 'people reached a day') : s.metric === 'views' ? L('צפיות ביום', 'views a day') : L('עוקבים', 'followers')}`;
                      return (
                        <section key={`${s.account}${s.metric}`}>
                          <h3>{name}</h3>
                          <Line points={s.points} color={NET[s.network].color} label={day} value={s.metric === 'followers' ? (n) => n.toLocaleString('en') : short} name={name} />
                        </section>
                      );
                    })}
                  </div>
                )}

                <section>
                  <div className="rs-head">
                    <h3>{L('הסרטונים', 'The videos')}</h3>
                    <label className="select rs-sort">
                      <ArrowDownUp size={14} />
                      <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label={L('מיון', 'Sort')}>
                        <option value="date">{L('חדשים קודם', 'Newest first')}</option>
                        {cols.map(([k, n]) => (
                          <option key={k} value={k}>
                            {n}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="rs-table-wrap">
                    <table className="rs-table">
                      <thead>
                        <tr>
                          <th>{L('סרטון', 'Video')}</th>
                          {cols.map(([k, n]) => (
                            <th key={k} aria-sort={sort === k ? 'descending' : 'none'}>
                              <button onClick={() => setSort(k)}>{n}</button>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {rows.slice(0, more).map((r) => (
                          <tr key={r.key}>
                            <td>
                              <button className="rs-video" onClick={() => pick(r.key)}>
                                <Cover r={r} />
                                <span>
                                  <b dir="auto">{r.title}</b>
                                  <small>
                                    {NET[r.network].name} · {day(r.publishedAt)}
                                    {r.young && ` · ${L('עדיין גדל', 'still growing')}`}
                                  </small>
                                </span>
                              </button>
                            </td>
                            <td data-l={cols[0][1]} dir="ltr">
                              {short(r.metrics.views)}
                            </td>
                            <td data-l={cols[1][1]} dir="ltr" className={r.times !== undefined && !r.young && r.times >= 1.5 ? 'up' : ''}>
                              {r.times === undefined ? '–' : times(r.times)}
                            </td>
                            <td data-l={cols[2][1]} dir="ltr">
                              {pct(r.metrics.skipped === undefined ? undefined : 100 - r.metrics.skipped)}
                            </td>
                            <td data-l={cols[3][1]} dir="ltr">
                              {pct(r.metrics.held)}
                            </td>
                            <td data-l={cols[4][1]} dir="ltr">
                              {short(r.metrics.saves)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {rows.length > more && (
                    <button className="pill-ghost rs-more" onClick={() => setMore(more + 48)}>
                      {L(`עוד ${rows.length - more}`, `${rows.length - more} more`)}
                    </button>
                  )}
                </section>
              </>
            )}

            <details className="rs-settings">
              <summary>{L('הגדרות נתונים', 'Data settings')}</summary>
              <label>
                <input type="checkbox" checked={d.settings.auto} onChange={(e) => void act(() => call('PUT', '/api/pro/results/settings', { auto: e.target.checked }))} /> {L('לעדכן לבד כל 6 שעות', 'Update by itself every 6 hours')}
              </label>
              <label>
                <input type="checkbox" checked={d.settings.x} onChange={(e) => void act(() => call('PUT', '/api/pro/results/settings', { x: e.target.checked }))} /> {L('לקרוא גם מ-X. כל קריאה עולה לך קרדיטים ב-X, ולכן זה כבוי, וקורא רק פוסטים שפורסמו מהסטודיו.', 'Read X too. Every read costs you X credits, so it is off, and it reads only posts published from the studio.')}
              </label>
              <p className="hint">{L('הנתונים נשמרים במחשב הזה בלבד. ניתוק חשבון מוחק אותם.', 'The numbers are kept on this computer only. Disconnecting an account deletes them.')}</p>
            </details>
          </>
        )}
      </div>

      {picked && (
        <aside className="dialog results-one" role="dialog" aria-label={L('סרטון', 'Video')} data-screen="result">
          <header>
            <h2 dir="auto">{picked.title}</h2>
            <button className="icon-btn sm" onClick={() => setPicked(null)} aria-label={L('סגירה', 'Close')}>
              <X size={18} />
            </button>
          </header>
          <div className="rs-one-top">
            <Cover r={picked} />
            <div>
              <p>
                {NET[picked.network].name} · {new Date(picked.publishedAt).toLocaleString(isHe ? 'he-IL' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' })}
              </p>
              <a className="pill-ghost" href={picked.url} target="_blank" rel="noopener">
                <ExternalLink size={14} /> {L('לפתוח ברשת', 'Open the post')}
              </a>
              {picked.projectId && onOpen && picked.projectName && (
                <button className="pill-ghost" onClick={() => onOpen(picked.projectId!)}>
                  <FolderOpen size={14} /> {L('לפתוח את העריכה', 'Open the edit')}
                </button>
              )}
            </div>
          </div>
          <dl className="rs-facts">
            {(
              [
                [L('צפיות', 'Views'), short(picked.metrics.views)],
                [L('אנשים', 'People'), short(picked.metrics.reach)],
                [L('נשארו אחרי 3 שניות', 'Stayed past 3 s'), pct(picked.metrics.skipped === undefined ? undefined : 100 - picked.metrics.skipped)],
                [L('זמן צפייה ממוצע', 'Average watch'), secs(picked.metrics.avgWatch)],
                [L('כמה נצפה', 'Watched'), pct(picked.metrics.held)],
                [L('לייקים', 'Likes'), short(picked.metrics.likes)],
                [L('תגובות', 'Comments'), short(picked.metrics.comments)],
                [L('שמירות', 'Saves'), short(picked.metrics.saves)],
                [L('שיתופים', 'Shares'), short(picked.metrics.shares)],
                [L('עוקבים חדשים', 'New followers'), short(picked.metrics.followers)],
                [L('אורך', 'Length'), secs(picked.duration)],
              ] as [string, string][]
            )
              .filter(([, v]) => v !== '–')
              .map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd dir="ltr">{v}</dd>
                </div>
              ))}
          </dl>
          {picked.curve && picked.curve.length > 1 && (
            <section>
              <h3>{L('כמה עוד צופים, לאורך הסרטון', 'How many are still watching, along the video')}</h3>
              <Line points={picked.curve.map(([t, v]) => [String(t), v * 100] as [string, number])} color={NET[picked.network].color} label={(x) => secs(Number(x) * (picked.duration || 100))} value={(n) => `${Math.round(n)}%`} h={150} name={L('גרף נטישה', 'Retention')} />
            </section>
          )}
          {picked.network === 'instagram' && <p className="hint">{L('אינסטגרם לא נותנת גרף נטישה, רק כמה דילגו ב-3 השניות הראשונות.', 'Instagram gives no retention curve, only how many skipped in the first 3 seconds.')}</p>}
          {picked.history.length > 1 && (
            <section>
              <h3>{L('צפיות לאורך הזמן', 'Views over time')}</h3>
              <Line points={picked.history.filter((x) => x.metrics.views !== undefined).map((x) => [x.day, x.metrics.views!])} color={NET[picked.network].color} label={day} value={short} name={L('צפיות לאורך הזמן', 'Views over time')} />
            </section>
          )}
          <section>
            <h3>{L('איך הוא נערך', 'How it was edited')}</h3>
            {picked.edit ? (
              <ul className="rs-edit">
                {picked.edit.opening && (
                  <li>
                    {L('נפתח ב', 'Opens with')}: <q dir="auto">{picked.edit.opening}</q>
                  </li>
                )}
                <li>{L(`${picked.edit.cutsPerMinute} חיתוכים בדקה`, `${picked.edit.cutsPerMinute} cuts a minute`)}</li>
                <li>{picked.edit.captions ? L('עם כתוביות', 'With captions') : L('בלי כתוביות', 'No captions')}</li>
                <li>{picked.edit.broll ? L(`${picked.edit.broll} תמונות או קליפים מעל הדובר`, `${picked.edit.broll} pictures or clips over the speaker`) : L('בלי B-roll', 'No B-roll')}</li>
                <li>{picked.edit.music ? L('עם מוזיקה', 'With music') : L('בלי מוזיקה', 'No music')}</li>
              </ul>
            ) : (
              <>
                <p className="hint">{L('הסטודיו לא יודע מאיזה פרויקט הסרטון הזה יצא. אם זה הפרויקט הפתוח, אפשר לחבר ביניהם.', 'The studio does not know which project this video came from. If it is the open one, link them.')}</p>
                <button
                  className="pill-ghost"
                  disabled={!useStore.getState().project}
                  onClick={() =>
                    void act(async () => setPicked(await call<Detail>('PUT', `/api/pro/results/items/${encodeURIComponent(picked.key)}/project`, { projectId: useStore.getState().project!.id })))
                  }
                >
                  <Link2 size={14} /> {L('זה הפרויקט הפתוח', 'It is the open project')}
                </button>
              </>
            )}
          </section>
        </aside>
      )}
    </div>
  );
}
