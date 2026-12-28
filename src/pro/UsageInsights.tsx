// PRO: the admin view of how people use the studio (server/insights.ts over the anonymous events of
// server/analytics.ts). Who comes, how far they get on the way to a finished video, what they use and look for, where
// they get stuck or annoyed, when they are happy, what AI agents do over MCP, who comes back, and the A/B tests.
// Only people who agreed to measuring are counted; nothing here is content.
import { ErrorNote } from '../components/ErrorNote';
import { FlaskConical, Loader2, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useT } from '../i18n';

interface Row {
  id: string;
  n: number;
}
/** Presses on one screen: where, how many, and how many hit nothing. */
export interface Heat {
  screen: string;
  lang: string;
  total: number;
  cells: { x: number; y: number; n: number; dead: number }[];
}
const SCREENS: Record<string, [string, string]> = { home: ['מסך הבית', 'Home'], simple: ['העורך, תצוגה פשוטה', 'Editor, simple view'], full: ['העורך המלא', 'Full editor'], 'phone-home': ['טלפון: בית', 'Phone: home'], 'phone-video': ['טלפון: סרטון', 'Phone: video'] };

/** One heat map: blue for a few presses, warm for many, a red ring where people pressed and nothing happened. */
function HeatMap({ h, he }: { h: Heat; he: boolean }) {
  const top = Math.max(...h.cells.map((c) => c.n + c.dead), 1);
  return (
    <div className="heat" role="img" aria-label={he ? `${h.total} לחיצות` : `${h.total} presses`}>
      {h.cells.map((c) => {
        const k = (c.n + c.dead) / top;
        return <i key={`${c.x},${c.y}`} title={`${c.n + c.dead}${c.dead ? ` (${c.dead} ✕)` : ''}`} style={{ left: `${c.x}%`, top: `${c.y}%`, ['--h' as any]: Math.round(200 - 185 * k), width: `${7 + 7 * k}%`, ...(c.dead ? { outline: '2px solid var(--bad)' } : {}) }} />;
      })}
    </div>
  );
}
interface Insights {
  totals: { users: number; newUsers: number; returning: number; sessions: number; events: number; mcpCalls: number };
  days: { day: string; users: number; sessions: number; events: number }[];
  funnel: { id: string; he: string; en: string; users: number }[];
  features: { name: string; count: number; users: number }[];
  views: Row[];
  clicks: Row[];
  frustration: { rage: Row[]; dead?: Row[]; errors: Row[]; undos: number };
  heat?: Heat[];
  happiness: { up: number; down: number; byFeature: { feature: string; up: number; down: number }[]; reasons: Row[] };
  timeToFirstVideo: { people: number; medianMinutes: number | null };
  mcp: { tools: { tool: string; calls: number; success: number; medianMs: number | null }[]; clients: Row[] };
  segments: { device: Row[]; lang: Row[]; country: Row[] };
  retention: { week: string; size: number; weeks: number[] }[];
  experiments: { id: string; name: string; goal: string; active: boolean; rows: { variant: string; users: number; converted: number; rate: number; p: number | null }[] }[];
  home?: { visitors: number; joinClicks: number; days: { day: string; visitors: number }[]; sources: { id: string; visitors: number; joined: number }[]; sections: Row[]; clicks: Row[] };
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const get = async <T,>(url: string): Promise<T> => {
  const r = await fetch(url);
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || String(r.status));
  return d as T;
};

/** A short list of name / count with a bar, for clicks, screens, reasons, segments. */
function Bars({ rows, empty }: { rows: Row[]; empty: string }) {
  if (!rows.length) return <p className="hint">{empty}</p>;
  const top = Math.max(...rows.map((r) => r.n), 1);
  return (
    <ul className="ui-bars">
      {rows.map((r) => (
        <li key={r.id}>
          <span dir="auto">{r.id}</span>
          <i style={{ width: `${Math.max(2, (r.n / top) * 100)}%` }} />
          <b dir="ltr">{r.n}</b>
        </li>
      ))}
    </ul>
  );
}

export function UsageInsights() {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const [days, setDays] = useState(30);
  const [d, setD] = useState<Insights | null>(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState<{ id: string; name: string; goal: string; variants: string } | null>(null);
  const load = () =>
    get<Insights>(`/api/admin/analytics?days=${days}`)
      .then(setD)
      .catch((e) => setError(String(e.message || e)));
  useEffect(() => {
    setD(null);
    void load();
  }, [days]);

  const saveExperiment = async () => {
    if (!form) return;
    setError('');
    const variants = form.variants
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean)
      .map((id) => ({ id, weight: 1 }));
    const r = await fetch('/api/admin/experiments', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: form.id, name: form.name, goal: form.goal, variants }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return setError(j.error || String(r.status));
    setForm(null);
    void load();
  };
  const toggle = async (x: Insights['experiments'][number]) => {
    await fetch('/api/admin/experiments', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...x, variants: x.rows.map((r) => ({ id: r.variant, weight: 1 })), active: !x.active }) });
    void load();
  };

  const range = (
    <div className="seg" role="radiogroup" aria-label={L('טווח', 'Range')}>
      {[7, 30, 90].map((n) => (
        <button key={n} role="radio" aria-checked={days === n} className={days === n ? 'active' : ''} onClick={() => setDays(n)}>
          {L(`${n} ימים`, `${n} days`)}
        </button>
      ))}
    </div>
  );
  if (error && !d) return <ErrorNote error={error} />;
  if (!d)
    return (
      <p className="hint">
        <Loader2 className="spin" size={14} /> {L('טוען…', 'Loading…')}
      </p>
    );

  const happy = d.happiness.up + d.happiness.down;
  const topDay = Math.max(...d.days.map((x) => x.users), 1);
  const first = d.funnel[0]?.users || 0;
  return (
    <div className="usage-insights">
      <div className="db-head">
        <p className="hint">{L('רק מי שהסכימו למדידה נספרים. בלי תוכן: לא סרטונים, לא טקסט, לא שמות.', 'Only people who agreed to measuring are counted. No content: no videos, text or names.')}</p>
        {range}
      </div>
      {error && <ErrorNote error={error} />}

      <div className="db-stats">
        <div className="db-stat">
          <span>{L('משתמשים', 'People')}</span>
          <b dir="ltr">{d.totals.users}</b>
        </div>
        <div className="db-stat">
          <span>{L('חדשים / חוזרים', 'New / returning')}</span>
          <b dir="ltr">
            {d.totals.newUsers} / {d.totals.returning}
          </b>
        </div>
        <div className="db-stat">
          <span>{L('ביקורים', 'Visits')}</span>
          <b dir="ltr">{d.totals.sessions}</b>
        </div>
        <div className="db-stat">
          <span>{L('זמן עד סרטון ראשון (חציון)', 'Time to first video (median)')}</span>
          <b dir="ltr">{d.timeToFirstVideo.medianMinutes == null ? '–' : `${Math.round(d.timeToFirstVideo.medianMinutes)} min`}</b>
        </div>
        <div className="db-stat">
          <span>{L('מרוצים מעריכה אוטומטית', 'Happy with automatic edits')}</span>
          <b dir="ltr">{happy ? `${pct(d.happiness.up / happy)} (${happy})` : '–'}</b>
        </div>
        <div className="db-stat">
          <span>{L('קריאות של סוכני AI', 'AI agent calls (MCP)')}</span>
          <b dir="ltr">{d.totals.mcpCalls}</b>
        </div>
      </div>

      <section>
        <h3>{L('הדרך לסרטון מוכן', 'The way to a finished video')}</h3>
        <ul className="ui-funnel">
          {d.funnel.map((s, i) => (
            <li key={s.id}>
              <span>{isHe ? s.he : s.en}</span>
              <i style={{ width: `${first && s.users ? Math.max(2, (s.users / first) * 100) : 0}%` }} />
              <b dir="ltr">
                {s.users}
                {i > 0 && d.funnel[i - 1].users ? ` · ${pct(s.users / d.funnel[i - 1].users)}` : ''}
              </b>
            </li>
          ))}
        </ul>
        <p className="hint">{L('האחוז הוא מהשלב הקודם: השלב שבו הוא נופל הוא המקום לשפר.', 'The percentage is of the step before: where it drops is where to improve.')}</p>
      </section>

      <section>
        <h3>{L('משתמשים ביום', 'People a day')}</h3>
        <div className="db-chart" dir="ltr" role="img" aria-label={L('עמודה לכל יום', 'One bar a day')}>
          {d.days.map((x, i) => (
            <div key={x.day} className="db-col" title={`${x.day} · ${x.users}`}>
              <div className="db-track">
                <div className="db-fill" style={{ height: x.users ? `${Math.max(3, (x.users / topDay) * 100)}%` : '0%' }} />
              </div>
              {(d.days.length <= 7 || i % (d.days.length > 31 ? 15 : 5) === 0 || i === d.days.length - 1) && <span>{x.day.slice(5)}</span>}
            </div>
          ))}
        </div>
      </section>

      {!!d.heat?.length && (
        <section>
          <h3>{L('מפות חום: איפה לוחצים', 'Heat maps: where people press')}</h3>
          <p className="hint">{L('כל מלבן הוא מסך אחד. חם = הרבה לחיצות. מסגרת אדומה = לחצו שם על משהו שלא עושה כלום.', 'Each frame is one screen. Warm = many presses. A red ring = people pressed there on something that does nothing.')}</p>
          <div className="heat-grid">
            {d.heat.slice(0, 8).map((h) => (
              <figure key={h.screen + h.lang}>
                <HeatMap h={h} he={isHe} />
                <figcaption>
                  {SCREENS[h.screen]?.[isHe ? 0 : 1] || h.screen.replace('window:', L('חלון: ', 'Window: '))} · {h.lang} · {h.total}
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}

      <div className="ui-grid">
        <section>
          <h3>{L('פיצ׳רים בשימוש', 'Features used')}</h3>
          <Bars rows={d.features.map((f) => ({ id: f.name, n: f.users }))} empty={L('עוד אין', 'None yet')} />
        </section>
        <section>
          <h3>{L('מה מחפשים (לחיצות)', 'What people look for (clicks)')}</h3>
          <Bars rows={d.clicks.slice(0, 15)} empty={L('עוד אין', 'None yet')} />
        </section>
        <section>
          <h3>{L('מסכים וחלונות', 'Screens and windows')}</h3>
          <Bars rows={d.views.slice(0, 15)} empty={L('עוד אין', 'None yet')} />
        </section>
        <section>
          <h3>{L('איפה מתעצבנים', 'Where people get annoyed')}</h3>
          <p className="hint">{L(`לחיצות זעם (3 בשנייה), שגיאות, ו-${d.frustration.undos} ביטולים`, `Rage clicks (3 in a second), errors, and ${d.frustration.undos} undos`)}</p>
          <Bars rows={[...d.frustration.rage.map((r) => ({ ...r, id: `⚡ ${r.id}` })), ...(d.frustration.dead || []).map((r) => ({ ...r, id: `✕ ${r.id}` })), ...d.frustration.errors.map((r) => ({ ...r, id: `⚠ ${r.id}` }))]} empty={L('אין. יפה.', 'None. Good.')} />
        </section>
        <section>
          <h3>{L('למה לא היו מרוצים', 'Why people were unhappy')}</h3>
          <Bars rows={d.happiness.reasons} empty={L('אין עדיין אגודל למטה', 'No thumbs down yet')} />
          {d.happiness.byFeature.length > 0 && (
            <p className="hint" dir="ltr">
              {d.happiness.byFeature.map((f) => `${f.feature}: 👍${f.up} 👎${f.down}`).join(' · ')}
            </p>
          )}
        </section>
        <section>
          <h3>{L('סוכני AI (MCP)', 'AI agents (MCP)')}</h3>
          <Bars rows={d.mcp.clients} empty={L('עוד לא חובר סוכן', 'No agent connected yet')} />
          {d.mcp.tools.length > 0 && (
            <div className="db-table-wrap">
              <table className="db-table">
                <thead>
                  <tr>
                    <th>{L('כלי', 'Tool')}</th>
                    <th>{L('קריאות', 'Calls')}</th>
                    <th>{L('הצליחו', 'Worked')}</th>
                    <th>{L('זמן (חציון)', 'Time (median)')}</th>
                  </tr>
                </thead>
                <tbody>
                  {d.mcp.tools.slice(0, 20).map((t) => (
                    <tr key={t.tool}>
                      <td dir="ltr">{t.tool}</td>
                      <td dir="ltr">{t.calls}</td>
                      <td dir="ltr" className={t.success < 0.8 ? 'warn' : ''}>
                        {pct(t.success)}
                      </td>
                      <td dir="ltr">{t.medianMs == null ? '–' : t.medianMs > 5000 ? `${Math.round(t.medianMs / 1000)} s` : `${t.medianMs} ms`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        <section>
          <h3>{L('מי הם', 'Who they are')}</h3>
          <Bars rows={[...d.segments.device, ...d.segments.lang.map((r) => ({ ...r, id: `lang: ${r.id || '?'}` })), ...d.segments.country.slice(0, 8).map((r) => ({ ...r, id: `country: ${r.id || '?'}` }))]} empty={L('עוד אין', 'None yet')} />
        </section>
      </div>

      {d.home && (
        <section>
          <h3>{L('דף הבית ציבורי: מבקרים וקמפיינים', 'The public home page: visitors and campaigns')}</h3>
          <p className="hint">{L('נספר בלי עוגיות ובלי צד שלישי: מבקר הוא מזהה יומי שמתחלף כל יום. "הצטרפו" = לחצו על כפתור ההרשמה.', 'Counted without cookies or a third party: a visitor is an id that changes every day. "Joined" = pressed a sign-up button.')}</p>
          <div className="db-stats">
            <div className="db-stat">
              <span>{L('מבקרים (ביום)', 'Visitors (per day)')}</span>
              <b dir="ltr">{d.home.visitors}</b>
            </div>
            <div className="db-stat">
              <span>{L('לחצו להצטרף', 'Pressed join')}</span>
              <b dir="ltr">{d.home.visitors ? `${d.home.joinClicks} · ${pct(d.home.joinClicks / d.home.visitors)}` : d.home.joinClicks}</b>
            </div>
          </div>
          {d.home.sources.length > 0 && (
            <div className="db-table-wrap">
              <table className="db-table">
                <thead>
                  <tr>
                    <th>{L('מקור / קמפיין', 'Source / campaign')}</th>
                    <th>{L('מבקרים', 'Visitors')}</th>
                    <th>{L('לחצו להצטרף', 'Pressed join')}</th>
                    <th>{L('אחוז', 'Rate')}</th>
                  </tr>
                </thead>
                <tbody>
                  {d.home.sources.map((s) => (
                    <tr key={s.id}>
                      <td dir="ltr">{s.id}</td>
                      <td dir="ltr">{s.visitors}</td>
                      <td dir="ltr">{s.joined}</td>
                      <td dir="ltr">{pct(s.visitors ? s.joined / s.visitors : 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="ui-grid">
            <div>
              <h3>{L('עד איפה קוראים', 'How far people read')}</h3>
              <Bars rows={d.home.sections} empty={L('עוד אין', 'None yet')} />
            </div>
            <div>
              <h3>{L('על מה לוחצים', 'What they press')}</h3>
              <Bars rows={d.home.clicks} empty={L('עוד אין', 'None yet')} />
            </div>
          </div>
        </section>
      )}

      <section>
        <h3>{L('חוזרים (לפי שבוע הצטרפות)', 'Coming back (by week joined)')}</h3>
        {!d.retention.length ? (
          <p className="hint">{L('עוד אין', 'None yet')}</p>
        ) : (
          <div className="db-table-wrap">
            <table className="db-table">
              <thead>
                <tr>
                  <th>{L('שבוע', 'Week')}</th>
                  <th>{L('אנשים', 'People')}</th>
                  {d.retention[0].weeks.map((_, i) => (
                    <th key={i}>{L(`שבוע ${i}`, `Week ${i}`)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {d.retention.map((r) => (
                  <tr key={r.week}>
                    <td dir="ltr">{r.week}</td>
                    <td dir="ltr">{r.size}</td>
                    {r.weeks.map((w, i) => (
                      <td key={i} dir="ltr" style={{ background: `rgba(93,225,238,${(w * 0.5).toFixed(2)})` }}>
                        {pct(w)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section>
        <div className="db-head">
          <h3>
            <FlaskConical size={16} /> {L('ניסויי A/B', 'A/B tests')}
          </h3>
          {!form && (
            <button className="pill-ghost" onClick={() => setForm({ id: '', name: '', goal: 'export_done', variants: 'a, b' })}>
              <Plus size={14} /> {L('ניסוי חדש', 'New test')}
            </button>
          )}
        </div>
        {form && (
          <div className="ui-form">
            <input className="text-input" dir="ltr" placeholder="id: home_cta" value={form.id} onChange={(e) => setForm({ ...form, id: e.target.value })} aria-label="id" />
            <input className="text-input" dir="auto" placeholder={L('מה בודקים', 'What is tested')} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} aria-label={L('שם', 'Name')} />
            <input className="text-input" dir="ltr" placeholder="goal: export_done" value={form.goal} onChange={(e) => setForm({ ...form, goal: e.target.value })} aria-label={L('יעד', 'Goal')} />
            <input className="text-input" dir="ltr" placeholder="variants: a, b" value={form.variants} onChange={(e) => setForm({ ...form, variants: e.target.value })} aria-label={L('גרסאות', 'Variants')} />
            <button className="pill strong" onClick={saveExperiment}>
              {L('להפעיל', 'Start')}
            </button>
            <button className="pill-ghost" onClick={() => setForm(null)}>
              {L('ביטול', 'Cancel')}
            </button>
            <p className="hint">{L('בקוד: variant("id") מחזיר את הגרסה של כל אדם, קבועה. היעד הוא שם אירוע, למשל export_done או auto_edit_done.', 'In code: variant("id") returns each person\'s version, stable. The goal is an event name, e.g. export_done or auto_edit_done.')}</p>
          </div>
        )}
        {!d.experiments.length && !form && <p className="hint">{L('אין ניסויים. ניסוי מחלק את האנשים לגרסאות ומראה איזו מביאה יותר לסרטון מוכן.', 'No tests. A test splits people into versions and shows which one gets more of them to a finished video.')}</p>}
        {d.experiments.map((x) => (
          <div key={x.id} className="db-table-wrap">
            <p>
              <b dir="auto">{x.name}</b> <code dir="ltr">{x.id}</code> → <code dir="ltr">{x.goal}</code>{' '}
              <button className="link-btn" onClick={() => toggle(x)}>
                {x.active ? L('לעצור', 'Stop') : L('להפעיל שוב', 'Restart')}
              </button>
            </p>
            <table className="db-table">
              <thead>
                <tr>
                  <th>{L('גרסה', 'Version')}</th>
                  <th>{L('אנשים', 'People')}</th>
                  <th>{L('הגיעו ליעד', 'Reached the goal')}</th>
                  <th>{L('אחוז', 'Rate')}</th>
                  <th>{L('בטוחים? (p)', 'Sure? (p)')}</th>
                </tr>
              </thead>
              <tbody>
                {x.rows.map((r) => (
                  <tr key={r.variant}>
                    <td dir="ltr">{r.variant}</td>
                    <td dir="ltr">{r.users}</td>
                    <td dir="ltr">{r.converted}</td>
                    <td dir="ltr">{pct(r.rate)}</td>
                    <td dir="ltr" className={r.p != null && r.p < 0.05 ? 'good' : ''}>
                      {r.p == null ? L('בסיס', 'base') : r.p < 0.05 ? `${r.p.toFixed(3)} ✓` : r.p.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </section>
    </div>
  );
}
