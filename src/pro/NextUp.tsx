// PRO: what to post next (server/pro/results/next.ts): ideas built on the creator's own videos that did better than
// their usual, each with those videos beside it, and what their numbers say about each subject.
import { Camera, Check, Copy, ExternalLink, Lightbulb, Loader2, Sparkles, X } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { track } from '../analytics';
import { useT } from '../i18n';
import { useStore } from '../store';
import { call } from './publishApi';
import { Cover, type Row, short } from './Results';
import './nextup.css';

interface Group {
  id: string;
  kind: 'topic' | 'way';
  he: string;
  en: string;
  n: number;
  views: number;
  kept?: number;
  keptOthers?: number;
  proof: 'strong' | 'early' | 'none' | 'weak';
}
interface Idea {
  id: string;
  title: string;
  hook: string;
  beats: string[];
  why: string;
  topic?: string;
  way?: string;
  refs: string[];
  times?: number;
  test: boolean;
  news?: { title: string; url: string };
  posted?: string;
}
interface State {
  ready: boolean;
  missing: number;
  videos: number;
  model: { ok: boolean; why?: string };
  state: { running: boolean; step: string; error: string };
  plan: { at: string; from: number; groups: Group[]; ideas: Idea[]; newer: number } | null;
  taken: Idea[];
  cited: Row[];
}
const x = (n: number) => `×${n >= 10 ? Math.round(n) : n.toFixed(1).replace(/\.0$/, '')}`;

export function NextUp({ onPick }: { onPick: (key: string) => void }) {
  const { isHe } = useT();
  const L = (h: string, e: string) => (isHe ? h : e);
  const [d, setD] = useState<State | null>(null);
  const [err, setErr] = useState('');
  const [wish, setWish] = useState('');
  const [busy, setBusy] = useState('');
  const [table, setTable] = useState(false);
  const [all, setAll] = useState(false);
  const load = () => call<State>('GET', '/api/pro/results/next').then(setD, (e) => setErr(String(e.message || e)));
  useEffect(() => void load(), []);
  useEffect(() => {
    if (!d?.state.running) return;
    const t = setTimeout(load, 2500);
    return () => clearTimeout(t);
  }, [d]);
  const act = async (id: string, fn: () => Promise<State>) => {
    setBusy(id);
    setErr('');
    try {
      setD(await fn());
    } catch (e: any) {
      setErr(String(e.message || e));
    } finally {
      setBusy('');
    }
  };
  const make = (e?: FormEvent) => {
    e?.preventDefault();
    track('next_ideas');
    void act('make', () => call<State>('POST', '/api/pro/results/next', { lang: isHe ? 'he' : 'en', wish: wish.trim() }));
  };
  const mark = (i: Idea, state: 'taken' | 'no' | 'open') => {
    track(`idea_${state}`);
    void act(i.id, () => call<State>('PUT', `/api/pro/results/next/${i.id}`, { state }));
  };
  const copy = (i: Idea) =>
    void navigator.clipboard.writeText([i.title, '', i.hook, '', ...i.beats.map((b, k) => `${k + 1}. ${b}`)].join('\n')).then(
      () => useStore.getState().notify(L('הועתק', 'Copied')),
      () => setErr(L('ההעתקה לא הצליחה', 'Could not copy')),
    );

  if (!d) return <p className="hint">{err || L('טוען…', 'Loading…')}</p>;
  const by = new Map(d.cited.map((r) => [r.key, r]));
  const group = (kind: Group['kind'], id?: string) => d.plan?.groups.find((g) => g.kind === kind && g.id === id);
  const name = (g: Group) => (isHe ? g.he : g.en);
  const steps: Record<string, string> = {
    labels: L('קורא על מה כל סרטון שלך', 'Reading what each video of yours is about'),
    counts: L('משווה כל נושא לרגיל שלך', 'Comparing each subject with your usual'),
    news: L('בודק מה חדש בנושאים שעובדים אצלך', 'Checking what is new in the subjects that work for you'),
    ideas: L('בונה רעיונות', 'Building ideas'),
  };
  /** What the whole subject did, so a few of its best videos do not look like all of it. */
  const subject = (i: Idea) => {
    const g = group('topic', i.topic);
    if (!g) return '';
    const says = { strong: L('הבדל ברור', 'a clear difference'), early: L('סימן טוב, עוד מעט סרטונים', 'a good sign, few videos yet'), none: L('בערך כמו הרגיל', 'about as usual'), weak: L('חלש מהרגיל', 'weaker than usual') }[g.proof];
    return L(`כל הנושא "${g.he}": ${says}, ${g.n} סרטונים`, `The whole subject "${g.en}": ${says}, ${g.n} videos`);
  };
  const covers = (keys: string[]) => (
    <div className="rs-refs">
      {keys.map((k) => by.get(k)).filter((r): r is Row => !!r).map((r) => (
        <button key={r.key} onClick={() => onPick(r.key)} title={r.title} aria-label={r.title}>
          <Cover r={r} />
          <span dir="ltr">{r.times !== undefined ? x(r.times) : short(r.metrics.views)}</span>
        </button>
      ))}
    </div>
  );
  const how = (i: Idea) => (
    <details className="nx-how">
      <summary>{L('איך מצלמים את זה', 'How to film it')}</summary>
      <ol dir="auto">
        {i.beats.map((b) => (
          <li key={b}>{b}</li>
        ))}
      </ol>
      {i.news && (
        <p>
          <a href={i.news.url} target="_blank" rel="noopener noreferrer" dir="auto">
            {i.news.title} <ExternalLink size={13} />
          </a>
          <small>{L('כותרת מהחדשות. כדאי לקרוא ולוודא לפני שמצלמים.', 'A headline from the news. Read and check it before filming.')}</small>
        </p>
      )}
    </details>
  );
  const ideas = d.plan?.ideas || [];
  const shown = all ? ideas : ideas.slice(0, 3);
  const running = d.state.running;

  return (
    <div className="nx">
      {(err || (!running && d.state.error)) && <p className="hint warn">{err || d.state.error}</p>}
      {!d.ready ? (
        <p className="rs-empty">{L(`כדי להמליץ באמת צריך עוד ${d.missing} סרטונים שפורסמו לפני שבוע או יותר. עד אז זה היה ניחוש.`, `${d.missing} more videos that are a week old are needed for a real recommendation. Until then it would be a guess.`)}</p>
      ) : (
        <form className="nx-ask" onSubmit={make}>
          {!d.plan && !running && (
            <p>
              <b>{L('מה להעלות עכשיו?', 'What to post next?')}</b>
              {L(`הסטודיו קורא את ${d.videos} הסרטונים שלך מהשנה האחרונה, בודק אילו נושאים הצליחו יותר מהרגיל שלך, ומציע מה לצלם. זה לוקח דקה או שתיים.`, `The studio reads your ${d.videos} videos from the last year, checks which subjects did better than your usual, and proposes what to film. It takes a minute or two.`)}
            </p>
          )}
          {running ? (
            <p className="nx-run" role="status">
              <Loader2 className="spin" size={18} /> {steps[d.state.step.split(' ')[0]] || L('עובד…', 'Working…')} <span dir="ltr">{d.state.step.split(' ')[1]}</span>
            </p>
          ) : (
            <>
              <input value={wish} onChange={(e) => setWish(e.target.value)} maxLength={300} dir="auto" aria-label={L('לכוון את הרעיונות (לא חובה)', 'Steer the ideas (optional)')} placeholder={L('על משהו מסוים? (לא חובה)', 'About something specific? (optional)')} />
              <button className={d.plan ? 'pill-ghost' : 'pill-white'} data-track="results.next.make" disabled={!!busy || !d.model.ok}>
                <Sparkles size={16} /> {d.plan ? L('רעיונות חדשים', 'New ideas') : L('להציע לי', 'Show me')}
              </button>
            </>
          )}
          {!d.model.ok && <p className="hint warn">{L('צריך לחבר AI בהגדרות כדי לקבל רעיונות.', 'Connect an AI in the settings to get ideas.')}</p>}
          {!!d.plan && !running && d.plan.newer > 0 && <small>{L(`מאז נוספו תוצאות של ${d.plan.newer} סרטונים.`, `Results of ${d.plan.newer} more videos came in since.`)}</small>}
        </form>
      )}

      {ideas.length > 0 && (
        <section>
          <div className="nx-ideas">
            {shown.map((i) => (
              <article key={i.id}>
                <h4 dir="auto">{i.title}</h4>
                <blockquote dir="auto">{i.hook}</blockquote>
                <div className="nx-proof">
                  {i.test ? (
                    <b>{L('ניסוי: עוד אין לזה הוכחה אצלך', 'A test: nothing of yours proves it yet')}</b>
                  ) : (
                    <b>
                      {L('נשען על סרטונים שלך שקיבלו', 'Built on videos of yours that got')} <span dir="ltr">{x(i.times!)}</span> {L('מהצפיות הרגילות', 'your usual views')}
                    </b>
                  )}
                  {subject(i) && <small>{subject(i)}</small>}
                </div>
                {covers(i.refs)}
                {i.why && <p dir="auto">{i.why}</p>}
                {how(i)}
                <footer>
                  <button className="pill-white" data-track="results.next.take" disabled={!!busy} onClick={() => mark(i, 'taken')}>
                    <Camera size={16} /> {L('לשמור לצילום', 'Save to film')}
                  </button>
                  <button className="pill-ghost" data-track="results.next.no" disabled={!!busy} onClick={() => mark(i, 'no')}>
                    <X size={15} /> {L('לא בשבילי', 'Not for me')}
                  </button>
                </footer>
              </article>
            ))}
          </div>
          {ideas.length > 3 && (
            <button className="link-btn" onClick={() => setAll(!all)} aria-expanded={all}>
              {all ? L('להציג פחות', 'Show fewer') : L(`עוד ${ideas.length - 3} רעיונות`, `${ideas.length - 3} more ideas`)}
            </button>
          )}
        </section>
      )}

      {d.taken.length > 0 && (
        <section>
          <h3>{L('שמור לצילום', 'Saved to film')}</h3>
          <ul className="nx-taken">
            {d.taken.map((i) => {
              const out = i.posted ? by.get(i.posted) : undefined;
              return (
                <li key={i.id}>
                  <div>
                    <b dir="auto">{i.title}</b>
                    {out ? (
                      <button className="link-btn" onClick={() => onPick(out.key)}>
                        <Check size={15} /> {out.young ? L('פורסם, עדיין גדל', 'Posted, still growing') : <>{L('פורסם:', 'Posted:')} <span dir="ltr">{out.times !== undefined ? x(out.times) : short(out.metrics.views)}</span> {L('מהרגיל', 'of usual')}</>}
                      </button>
                    ) : (
                      <span dir="auto">{i.hook}</span>
                    )}
                    {how(i)}
                  </div>
                  <button className="pill-ghost" onClick={() => copy(i)}>
                    <Copy size={14} /> {L('להעתיק', 'Copy')}
                  </button>
                  <button className="icon-btn sm" disabled={!!busy} onClick={() => mark(i, 'open')} aria-label={L(`להוריד מהרשימה: ${i.title}`, `Take off the list: ${i.title}`)}>
                    <X size={16} />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {d.plan && (
        <section>
          <button className="link-btn" onClick={() => setTable(!table)} aria-expanded={table}>
            <Lightbulb size={15} /> {table ? L('להסתיר את המספרים', 'Hide the numbers') : L('מה עבד אצלך, לפי נושא', 'What worked for you, by subject')}
          </button>
          {table && (
            <>
              {(['topic', 'way'] as const).map((k) => (
                <div className="nx-table" key={k}>
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">{k === 'topic' ? L('נושא', 'Subject') : L('סגנון', 'Way of telling')}</th>
                        <th scope="col">{L('סרטונים', 'Videos')}</th>
                        <th scope="col">{L('צפיות מול הרגיל', 'Views against usual')}</th>
                        <th scope="col">{L('שמירות ושיתופים ל-1,000', 'Saves and shares per 1,000')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.plan!.groups.filter((g) => g.kind === k).map((g) => (
                        <tr key={g.id} className={g.proof}>
                          <th scope="row">
                            {name(g)}
                            {g.proof !== 'none' && <small>{{ strong: L('הבדל ברור', 'clear difference'), early: L('סימן טוב', 'good sign'), weak: L('חלש', 'weak') }[g.proof]}</small>}
                          </th>
                          <td>{g.n}</td>
                          <td dir="ltr">{x(g.views)}</td>
                          <td dir="ltr">{g.kept ?? '–'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
              <p className="hint">{L('זה מה שהלך יחד אצלך, ולא הוכחה לסיבה. "הבדל ברור" מופיע רק כשהוא כנראה לא מקרי. סרטונים מהשבוע האחרון לא נספרים.', 'This is what went together for you, not proof of a cause. "Clear difference" appears only when it is unlikely to be luck. Videos from the last week are not counted.')}</p>
            </>
          )}
        </section>
      )}
    </div>
  );
}
