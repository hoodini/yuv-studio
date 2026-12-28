// The admin dashboard's numbers, computed from the anonymous events (server/analytics.ts): who uses the studio, how
// far they get (the funnel from a first visit to a finished video), what they use, where they get stuck or annoyed,
// when they are happy, what agents do over MCP, how people come back, and how each A/B experiment is doing.
import { experiments, type AEvent } from './analytics';

const DAY = 86_400_000;

/** The way to a finished video, step by step: how many different people reached each step. */
export const FUNNEL: { id: string; he: string; en: string; events: string[] }[] = [
  { id: 'visit', he: 'נכנסו לסטודיו', en: 'Opened the studio', events: ['view'] },
  { id: 'media', he: 'העלו חומרי גלם', en: 'Uploaded media', events: ['upload'] },
  { id: 'auto', he: 'הריצו עריכה אוטומטית', en: 'Ran an automatic edit', events: ['auto_edit_start'] },
  { id: 'edited', he: 'קיבלו סרטון ערוך', en: 'Got an edited video', events: ['auto_edit_done'] },
  { id: 'export', he: 'ייצאו סרטון', en: 'Exported a video', events: ['export_done'] },
  { id: 'publish', he: 'פרסמו או תזמנו', en: 'Published or scheduled', events: ['publish_done'] },
];

const isPerson = (e: AEvent) => e.u !== 'server' && !e.u.startsWith('mcp:') && !e.u.startsWith('web_');

/** The public home page: visitors a day, where they came from, how far they read, what they pressed. */
function homePage(events: AEvent[], from: number, to: number) {
  const web = events.filter((e) => e.u.startsWith('web_'));
  const views = web.filter((e) => e.n === 'home_view');
  const visitors = new Set(views.map((e) => `${e.u}:${new Date(e.t).toISOString().slice(0, 10)}`));
  const tally = (xs: string[]) => {
    const m = new Map<string, number>();
    for (const x of xs) m.set(x, (m.get(x) || 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([id, n]) => ({ id, n }));
  };
  const days: { day: string; visitors: number }[] = [];
  for (let d = Math.floor(from / DAY) * DAY; d <= to; d += DAY) {
    const day = new Date(d).toISOString().slice(0, 10);
    days.push({ day, visitors: new Set(views.filter((e) => new Date(e.t).toISOString().slice(0, 10) === day).map((e) => e.u)).size });
  }
  const joined = new Set(web.filter((e) => e.n === 'home_click' && String(e.p?.target || '').startsWith('join:')).map((e) => e.u));
  // One pass: each section with the visitors who reached it.
  const reached = new Map<string, Set<string>>();
  for (const e of web) if (e.n === 'home_section') reached.set(String(e.p?.section || ''), (reached.get(String(e.p?.section || '')) || new Set()).add(e.u));
  const sections = [...reached.entries()].map(([id, us]) => ({ id, n: us.size })).sort((a, b) => b.n - a.n).slice(0, 20);
  // A campaign is its source / medium / name; a visit with none is "direct" or its referring site.
  const origin = (e: AEvent) => (e.p?.utm_source ? [e.p.utm_source, e.p.utm_medium, e.p.utm_campaign].filter(Boolean).join(' / ') : e.p?.ref ? `ref: ${e.p.ref}` : 'direct');
  const byOrigin = new Map<string, { visitors: Set<string>; joined: Set<string> }>();
  for (const e of views) {
    const k = String(origin(e));
    const cur = byOrigin.get(k) || { visitors: new Set(), joined: new Set() };
    cur.visitors.add(e.u);
    if (joined.has(e.u)) cur.joined.add(e.u);
    byOrigin.set(k, cur);
  }
  return {
    visitors: visitors.size,
    joinClicks: joined.size,
    days,
    sources: [...byOrigin.entries()].map(([id, v]) => ({ id, visitors: v.visitors.size, joined: v.joined.size })).sort((a, b) => b.visitors - a.visitors).slice(0, 20),
    sections,
    clicks: tally(web.filter((e) => e.n === 'home_click').map((e) => String(e.p?.target || '?'))),
  };
}

/** A two-proportion z-test: how sure we are that variant B converts differently from A (two-sided p-value). */
function pValue(c1: number, n1: number, c2: number, n2: number) {
  if (!n1 || !n2) return 1;
  const p = (c1 + c2) / (n1 + n2);
  const se = Math.sqrt(p * (1 - p) * (1 / n1 + 1 / n2));
  if (!se) return 1;
  const z = Math.abs(c1 / n1 - c2 / n2) / se;
  // The normal tail, Abramowitz-Stegun.
  const t = 1 / (1 + 0.2316419 * z);
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const tail = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return Math.min(1, 2 * tail);
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

export function summarize(events: AEvent[], from: number, to: number, firstSeen?: Map<string, number>) {
  const people = events.filter(isPerson);
  const users = new Set(people.map((e) => e.u));
  const sessions = new Set(people.filter((e) => e.s).map((e) => `${e.u}:${e.s}`));
  // New = first seen in this range (with the earlier history when the caller passes it).
  const first = new Map<string, number>(firstSeen || []);
  for (const e of people) if (!first.has(e.u) || first.get(e.u)! > e.t) first.set(e.u, e.t);
  const newUsers = [...users].filter((u) => (first.get(u) || 0) >= from).length;

  // Every day of the range, with the days with nothing.
  const days: { day: string; users: number; sessions: number; events: number }[] = [];
  for (let d = Math.floor(from / DAY) * DAY; d <= to; d += DAY) {
    const day = new Date(d).toISOString().slice(0, 10);
    const es = people.filter((e) => new Date(e.t).toISOString().slice(0, 10) === day);
    days.push({ day, users: new Set(es.map((e) => e.u)).size, sessions: new Set(es.filter((e) => e.s).map((e) => `${e.u}:${e.s}`)).size, events: es.length });
  }

  const reached = (names: string[]) => new Set(people.filter((e) => names.includes(e.n)).map((e) => e.u));
  const funnel = FUNNEL.map((s) => ({ ...s, users: reached(s.events).size }));

  const count = <K>(xs: K[]) => {
    const m = new Map<K, number>();
    for (const x of xs) m.set(x, (m.get(x) || 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };
  const byName = new Map<string, AEvent[]>();
  for (const e of people) byName.set(e.n, [...(byName.get(e.n) || []), e]);
  const features = [...byName.entries()]
    .filter(([n]) => !['click', 'dead_click', 'view', 'rage_click', 'error', 'consent'].includes(n))
    .map(([n, es]) => ({ name: n, count: es.length, users: new Set(es.map((e) => e.u)).size }))
    .sort((a, b) => b.users - a.users || b.count - a.count);

  const clicks = count(people.filter((e) => e.n === 'click').map((e) => String(e.p?.id || e.p?.el || '?'))).slice(0, 40).map(([id, n]) => ({ id, n }));
  const views = count(people.filter((e) => e.n === 'view').map((e) => String(e.p?.screen || '?'))).map(([id, n]) => ({ id, n }));
  const rage = count(people.filter((e) => e.n === 'rage_click').map((e) => String(e.p?.id || e.p?.el || '?'))).slice(0, 20).map(([id, n]) => ({ id, n }));
  const dead = count(people.filter((e) => e.n === 'dead_click').map((e) => `${String(e.p?.on || '?')} ${String(e.p?.el || '?')}`)).slice(0, 20).map(([id, n]) => ({ id, n }));
  // The heat maps: presses per screen in cells of 4 percent, apart for each language (Hebrew mirrors the screen).
  const cells = new Map<string, Map<string, { x: number; y: number; n: number; dead: number }>>();
  for (const e of people) {
    const { x, y, on } = e.p || {};
    if ((e.n !== 'click' && e.n !== 'dead_click') || typeof x !== 'number' || typeof y !== 'number' || x < 0 || x > 100 || y < 0 || y > 100) continue;
    const key = `${on}|${e.c?.lang === 'en' ? 'en' : 'he'}`;
    const m = cells.get(key) || cells.set(key, new Map()).get(key)!;
    const [cx, cy] = [Math.min(24, Math.floor(x / 4)) * 4 + 2, Math.min(24, Math.floor(y / 4)) * 4 + 2];
    const c = m.get(`${cx},${cy}`) || { x: cx, y: cy, n: 0, dead: 0 };
    c[e.n === 'click' ? 'n' : 'dead']++;
    m.set(`${cx},${cy}`, c);
  }
  const heat = [...cells.entries()].map(([k, m]) => ({ screen: k.split('|')[0], lang: k.split('|')[1], cells: [...m.values()], total: [...m.values()].reduce((s, c) => s + c.n + c.dead, 0) })).sort((a, b) => b.total - a.total);
  const errors = count(people.filter((e) => e.n === 'error').map((e) => String(e.p?.where || e.p?.kind || '?'))).slice(0, 20).map(([id, n]) => ({ id, n }));
  const undos = people.filter((e) => e.n === 'undo').length;

  // Happiness: the thumbs after an automatic edit, per feature.
  const ratings = people.filter((e) => e.n === 'rating');
  const ratingBy = new Map<string, { up: number; down: number }>();
  for (const r of ratings) {
    const k = String(r.p?.feature || 'all');
    const cur = ratingBy.get(k) || { up: 0, down: 0 };
    if (r.p?.value === 'up') cur.up++;
    else if (r.p?.value === 'down') cur.down++;
    ratingBy.set(k, cur);
  }
  const reasons = count(ratings.filter((r) => r.p?.value === 'down' && r.p?.reason).map((r) => String(r.p!.reason))).slice(0, 12).map(([id, n]) => ({ id, n }));

  // Time from the first visit to the first exported video, per person (minutes).
  const firstExport = new Map<string, number>();
  for (const e of people.filter((x) => x.n === 'export_done')) if (!firstExport.has(e.u) || firstExport.get(e.u)! > e.t) firstExport.set(e.u, e.t);
  const ttfv = [...firstExport.entries()].map(([u, t]) => (t - (first.get(u) || t)) / 60000).filter((m) => m >= 0);

  // Agents over MCP: which tools, how often they work, how long they take, which clients.
  const mcp = events.filter((e) => e.n === 'mcp_tool');
  const tools = new Map<string, { calls: number; ok: number; ms: number[] }>();
  for (const e of mcp) {
    const k = String(e.p?.tool || '?');
    const cur = tools.get(k) || { calls: 0, ok: 0, ms: [] };
    cur.calls++;
    if (e.p?.ok) cur.ok++;
    if (typeof e.p?.ms === 'number') cur.ms.push(e.p.ms);
    tools.set(k, cur);
  }
  const mcpTools = [...tools.entries()].map(([tool, v]) => ({ tool, calls: v.calls, success: v.calls ? v.ok / v.calls : 0, medianMs: median(v.ms) })).sort((a, b) => b.calls - a.calls);
  const mcpClients = count(mcp.map((e) => e.u.replace(/^mcp:/, ''))).map(([id, n]) => ({ id, n }));

  // Segments: people by device, language, country.
  const seg = (k: string) => count([...new Map(people.map((e) => [e.u, e.c?.[k] || '?'])).values()]).map(([id, n]) => ({ id, n }));

  // Weekly retention: of the people first seen in a week, how many were active in each later week.
  const week = (t: number) => Math.floor((t - from) / (7 * DAY));
  const activeWeeks = new Map<string, Set<number>>();
  for (const e of people) activeWeeks.set(e.u, (activeWeeks.get(e.u) || new Set()).add(week(e.t)));
  const cohorts = new Map<number, string[]>();
  for (const u of users) {
    const w = week(Math.max(from, first.get(u) || from));
    cohorts.set(w, [...(cohorts.get(w) || []), u]);
  }
  const retention = [...cohorts.entries()].sort((a, b) => a[0] - b[0]).map(([w, us]) => ({
    week: new Date(from + w * 7 * DAY).toISOString().slice(0, 10),
    size: us.length,
    weeks: Array.from({ length: Math.max(0, week(to) - w + 1) }, (_, k) => us.filter((u) => activeWeeks.get(u)?.has(w + k)).length / us.length),
  }));

  // A/B experiments: per variant, people exposed and people who reached the goal; p-value against the first variant.
  const exps = experiments().map((x) => {
    const inVariant = new Map<string, string>();
    for (const e of people) {
      const v = e.c?.[`x_${x.id}`];
      if (v && !inVariant.has(e.u)) inVariant.set(e.u, v);
    }
    const goalUsers = new Set(people.filter((e) => e.n === x.goal).map((e) => e.u));
    const rows = x.variants.map((v) => {
      const us = [...inVariant.entries()].filter(([, vv]) => vv === v.id).map(([u]) => u);
      const conv = us.filter((u) => goalUsers.has(u)).length;
      return { variant: v.id, users: us.length, converted: conv, rate: us.length ? conv / us.length : 0 };
    });
    const base = rows[0];
    return { ...x, rows: rows.map((r, i) => ({ ...r, p: i === 0 ? null : pValue(base.converted, base.users, r.converted, r.users) })) };
  });

  return {
    range: { from, to },
    totals: { users: users.size, newUsers, returning: users.size - newUsers, sessions: sessions.size, events: people.length, mcpCalls: mcp.length },
    days,
    funnel,
    features,
    views,
    clicks,
    frustration: { rage, dead, errors, undos },
    heat,
    happiness: { up: ratings.filter((r) => r.p?.value === 'up').length, down: ratings.filter((r) => r.p?.value === 'down').length, byFeature: [...ratingBy.entries()].map(([feature, v]) => ({ feature, ...v })), reasons },
    timeToFirstVideo: { people: ttfv.length, medianMinutes: median(ttfv) },
    mcp: { tools: mcpTools, clients: mcpClients },
    segments: { device: seg('device'), lang: seg('lang'), country: seg('country') },
    retention,
    experiments: exps,
    home: homePage(events, from, to),
  };
}
