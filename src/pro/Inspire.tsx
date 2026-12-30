// PRO: channels the creator loves (server/pro/results/inspire.ts). First what is taking off there now, with one question:
// shall we make our own? Then the channels themselves, and what each does again and again.
import { Check, Copy, ExternalLink, Flame, Loader2, Plus, RefreshCw, Sparkles, Trash2, X } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { track } from '../analytics';
import { copyText } from '../clipboard';
import { useT } from '../i18n';
import { call } from './publishApi';
import './inspire.css';

interface Clip {
  id: string;
  title: string;
  url: string;
  thumb: string;
  at: string;
  views: number;
}
interface Hot {
  clip: Clip;
  channel: string;
  times: number;
  perDay: number;
  days: number;
  answered?: 'no' | 'made';
}
export interface OwnIdea {
  id: string;
  from: string;
  fromTitle: string;
  channel: string;
  title: string;
  hook: string;
  beats: string[];
  show: string[];
  check: string[];
  brief: string;
}
interface State {
  channels: { id: string; name: string; url: string; note: string; error?: string; usual: number | null; videos: number; best: Clip[]; style?: { sum: string; points: string[] } }[];
  hot: Hot[];
  ideas: OwnIdea[];
  model: { ok: boolean; why?: string };
  work: { id: string; what: '' | 'style' | 'ours'; error: string };
  reading?: boolean;
}
const BASE = '/api/pro/results/inspire';
const num = (n: number) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);

export function Inspire({ onIdea }: { onIdea?: (brief: string) => void }) {
  const { isHe } = useT();
  const L = (h: string, e: string) => (isHe ? h : e);
  const lang = isHe ? 'he' : 'en';
  const [d, setD] = useState<State | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [link, setLink] = useState('');
  const [note, setNote] = useState('');
  const [adding, setAdding] = useState(false);
  const [copied, setCopied] = useState('');
  const [more, setMore] = useState(false);
  const act = async (id: string, fn: () => Promise<State>) => {
    setBusy(id);
    setErr('');
    try {
      setD(await fn());
      return true;
    } catch (e: any) {
      setErr(String(e?.message || e));
      return false;
    } finally {
      setBusy('');
    }
  };
  const load = () => call<State>('GET', BASE).then(setD, (e) => setErr(String(e?.message || e)));
  useEffect(() => void load(), []);
  useEffect(() => {
    if (!d?.work.what && !d?.reading) return;
    const t = setTimeout(load, 2500);
    return () => clearTimeout(t);
  }, [d]);
  if (!d) return <p className="hint">{err || L('טוען…', 'Loading…')}</p>;

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!link.trim()) return;
    track('inspire_add');
    if (await act('add', () => call<State>('POST', `${BASE}/channels`, { link: link.trim(), note: note.trim() }))) (setLink(''), setNote(''), setAdding(false));
  };
  const ours = (id: string) => {
    track('inspire_ours');
    void act(id, () => call<State>('POST', `${BASE}/videos/${id}/ours`, { lang }));
  };
  const copy = async (id: string, get: () => Promise<string>) => {
    try {
      if (await copyText(await get())) setCopied(id);
      else setErr(L('ההעתקה לא הצליחה', 'Could not copy'));
    } catch (e: any) {
      setErr(String(e?.message || e));
    }
  };
  const request = (id: string) => call<{ text: string }>('GET', `${BASE}/videos/${id}/request?lang=${lang}`).then((r) => r.text);
  const open = d.hot.filter((h) => !h.answered);
  const shown = more ? open : open.slice(0, 3);
  const form = (
    <form className="ins-add" onSubmit={(e) => void add(e)}>
      <input className="text-input" dir="ltr" value={link} onChange={(e) => setLink(e.target.value)} maxLength={500} placeholder="youtube.com/@channel" aria-label={L('קישור לערוץ או לסרטון ביוטיוב', 'Link to a YouTube channel or video')} />
      <input className="text-input" dir="auto" value={note} onChange={(e) => setNote(e.target.value)} maxLength={400} placeholder={L('מה אהבת בו? (לא חובה)', 'What do you love in it? (optional)')} aria-label={L('מה אהבת בערוץ', 'What you love in the channel')} />
      <button className="pill-white" disabled={!!busy || !link.trim()} data-track="inspire.add">
        {busy === 'add' ? <Loader2 size={16} className="spin" /> : <Plus size={16} />} {L('להוסיף ערוץ', 'Add channel')}
      </button>
      <small>{L('אפשר להדביק גם קישור לסרטון או לשורט. רק יוטיוב: אינסטגרם וטיקטוק לא מאפשרים לקרוא ערוצים של אחרים.', 'A link to a video or a Short works too. YouTube only: Instagram and TikTok do not let others\' channels be read.')}</small>
    </form>
  );

  return (
    <div className="ins">
      {(err || d.work.error) && <p className="hint warn">{err || d.work.error}</p>}
      {!d.channels.length ? (
        <section>
          <h3>{L('ערוצים שנותנים לך השראה', 'Channels that inspire you')}</h3>
          <p>{L('הסטודיו עוקב אחרי ערוצי יוטיוב שאהבת, מראה איזה סרטון מתפוצץ שם עכשיו, ומציע להכין גרסה מקורית משלך.', 'The studio follows YouTube channels you love, shows which video is taking off there now, and offers to prepare an original version of your own.')}</p>
          {form}
        </section>
      ) : (
        <>
          <section>
            <header>
              <h3>
                <Flame size={19} /> {L('מתפוצץ עכשיו', 'Taking off now')}
              </h3>
              <button className="link-btn" disabled={!!busy || d.reading} onClick={() => void act('refresh', () => call<State>('POST', `${BASE}/refresh`))}>
                <RefreshCw size={15} className={busy === 'refresh' || d.reading ? 'spin' : ''} /> {L('לבדוק שוב', 'Check again')}
              </button>
            </header>
            {!open.length && <p className="hint">{L('אין כרגע סרטון שהרבה מעל הרגיל של הערוץ שלו. נבדוק שוב בפעם הבאה שהסטודיו פתוח.', 'No video is far above its channel\'s usual right now. The studio checks again the next time it is open.')}</p>}
            <div className="ins-hot">
              {shown.map((h) => (
                <article key={h.clip.id}>
                  <a className="ins-thumb" href={h.clip.url} target="_blank" rel="noopener noreferrer">
                    <img src={h.clip.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" />
                    <b dir="ltr">×{h.times}</b>
                  </a>
                  <h4 dir="auto">{h.clip.title}</h4>
                  <small>
                    <bdi>{h.channel}</bdi> · {L(`${num(h.clip.views)} צפיות, פי ${h.times} מהרגיל שלו`, `${num(h.clip.views)} views, ${h.times} times its usual`)}
                  </small>
                  {d.work.id === h.clip.id ? (
                    <p className="ins-run" role="status">
                      <Loader2 size={17} className="spin" /> {L('כותב גרסה מקורית משלך', 'Writing an original version of your own')}
                    </p>
                  ) : (
                    <footer>
                      {d.model.ok ? (
                        <button className="pill-white" disabled={!!busy || !!d.work.what} onClick={() => ours(h.clip.id)}>
                          <Sparkles size={16} /> {L('להכין גרסה משלנו', 'Make our own')}
                        </button>
                      ) : (
                        <button className="pill-white" onClick={() => void copy(h.clip.id, () => request(h.clip.id))}>
                          {copied === h.clip.id ? <Check size={16} /> : <Copy size={16} />} {copied === h.clip.id ? L('הועתק, להדביק ב-AI שלך', 'Copied, paste it in your AI') : L('להעתיק בקשה ל-AI שלך', 'Copy a request for your AI')}
                        </button>
                      )}
                      <button className="pill-ghost" disabled={!!busy} onClick={() => void act(h.clip.id, () => call<State>('PUT', `${BASE}/videos/${h.clip.id}`, { answer: 'no' }))}>
                        <X size={15} /> {L('לא הפעם', 'Not this one')}
                      </button>
                    </footer>
                  )}
                </article>
              ))}
            </div>
            {open.length > 3 && (
              <button className="link-btn" onClick={() => setMore(!more)} aria-expanded={more}>
                {more ? L('להציג פחות', 'Show fewer') : L(`עוד ${open.length - 3}`, `${open.length - 3} more`)}
              </button>
            )}
          </section>

          {d.ideas.length > 0 && (
            <section>
              <h3>{L('הגרסאות שלך', 'Your versions')}</h3>
              <div className="ins-ideas">
                {d.ideas.map((i) => (
                  <article key={i.id}>
                    <h4 dir="auto">{i.title}</h4>
                    <blockquote dir="auto">{i.hook}</blockquote>
                    <details>
                      <summary>{L('התסריט המלא', 'The full script')}</summary>
                      <ol dir="auto">
                        {i.beats.map((b) => (
                          <li key={b}>{b}</li>
                        ))}
                      </ol>
                    </details>
                    {i.check.length > 0 && (
                      <details>
                        <summary>{L(`לבדוק לפני שאומרים (${i.check.length})`, `Check before saying (${i.check.length})`)}</summary>
                        <ul dir="auto">
                          {i.check.map((b) => (
                            <li key={b}>{b}</li>
                          ))}
                        </ul>
                      </details>
                    )}
                    <small>
                      {L('בהשראת', 'Inspired by')} <bdi>{i.channel}</bdi>
                    </small>
                    <footer>
                      {onIdea && (
                        <button className="pill-white" data-track="inspire.make" onClick={() => onIdea(i.brief)}>
                          <Sparkles size={16} /> {L('ליצור את הסרטון', 'Make the video')}
                        </button>
                      )}
                      <button className="pill-ghost" onClick={() => void copy(i.id, async () => i.brief)}>
                        {copied === i.id ? <Check size={15} /> : <Copy size={15} />} {copied === i.id ? L('הועתק', 'Copied') : L('להעתיק', 'Copy')}
                      </button>
                      <button className="icon-btn sm" disabled={!!busy} aria-label={L(`למחוק: ${i.title}`, `Delete: ${i.title}`)} onClick={() => void act(i.id, () => call<State>('DELETE', `${BASE}/ideas/${i.id}`))}>
                        <Trash2 size={16} />
                      </button>
                    </footer>
                  </article>
                ))}
              </div>
            </section>
          )}

          <section>
            <header>
              <h3>{L('הערוצים שלי', 'My channels')}</h3>
              <button className="link-btn" onClick={() => setAdding(!adding)} aria-expanded={adding}>
                <Plus size={15} /> {L('ערוץ נוסף', 'Another channel')}
              </button>
            </header>
            {adding && form}
            <ul className="ins-channels">
              {d.channels.map((c) => (
                <li key={c.id}>
                  <div className="ins-name">
                    <a href={c.url} target="_blank" rel="noopener noreferrer">
                      <bdi>{c.name}</bdi> <ExternalLink size={13} />
                    </a>
                    <button className="icon-btn sm" disabled={!!busy} aria-label={L(`להסיר את ${c.name}`, `Remove ${c.name}`)} onClick={() => void act(c.id, () => call<State>('DELETE', `${BASE}/channels/${c.id}`))}>
                      <X size={16} />
                    </button>
                  </div>
                  <small>{c.error ? L('לא הצלחנו לקרוא את הערוץ הפעם.', 'The channel could not be read this time.') : c.usual ? L(`סרטון רגיל שם מקבל ${num(c.usual)} צפיות`, `A usual video there gets ${num(c.usual)} views`) : L('עוד אין מספיק סרטונים כדי לדעת מה רגיל שם', 'Not enough videos yet to know what is usual there')}</small>
                  <input className="text-input" dir="auto" defaultValue={c.note} maxLength={400} placeholder={L('מה אהבת בו? זה מכוון את הגרסאות שלך', 'What do you love in it? It guides your versions')} aria-label={L(`מה אהבת ב-${c.name}`, `What you love in ${c.name}`)} onBlur={(e) => e.target.value.trim() !== c.note && void act(c.id, () => call<State>('PUT', `${BASE}/channels/${c.id}`, { note: e.target.value }))} />
                  {c.style && (
                    <details open={d.channels.length === 1}>
                      <summary>{L('מה אפשר ללמוד ממנו', 'What to learn from it')}</summary>
                      <p dir="auto">{c.style.sum}</p>
                      <ul dir="auto">
                        {c.style.points.map((p) => (
                          <li key={p}>{p}</li>
                        ))}
                      </ul>
                      <small>{L('לפי הכותרות, התיאורים והתמונות. ה-AI לא צפה בסרטונים.', 'From the titles, descriptions and pictures. The AI did not watch the videos.')}</small>
                    </details>
                  )}
                  {d.model.ok && !c.style && (
                    <button className="pill-ghost" disabled={!!busy || !!d.work.what} onClick={() => void act(c.id, () => call<State>('POST', `${BASE}/channels/${c.id}/style`, { lang }))}>
                      {d.work.id === c.id ? <Loader2 size={15} className="spin" /> : <Sparkles size={15} />} {L('מה אפשר ללמוד ממנו?', 'What can I learn from it?')}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}

/** The flag on the home screen: one video that is taking off, and one question. */
export function TrendFlag({ onYes }: { onYes: () => void }) {
  const { isHe } = useT();
  const L = (h: string, e: string) => (isHe ? h : e);
  const [f, setF] = useState<{ id: string; title: string; thumb: string; channel: string; times: number } | null>(null);
  const load = () => void fetch(`${BASE}/flag`).then((r) => (r.ok ? r.json() : null)).then((d) => setF(d?.flag || null)).catch(() => {});
  useEffect(load, []);
  if (!f) return null;
  return (
    <aside className="ins-flag" aria-label={L('מתפוצץ עכשיו', 'Taking off now')}>
      <img src={f.thumb} alt="" referrerPolicy="no-referrer" />
      <div>
        <b>
          <Flame size={17} /> {L(`פי ${f.times} מהרגיל אצל`, `${f.times} times the usual at`)} <bdi>{f.channel}</bdi>
        </b>
        <span dir="auto">{f.title}</span>
      </div>
      <button className="pill-white" data-track="home.flag.yes" onClick={onYes}>
        {L('להכין גרסה משלנו?', 'Make our own?')}
      </button>
      <button className="icon-btn sm" aria-label={L('לא הפעם', 'Not this one')} onClick={() => void call('PUT', `${BASE}/videos/${f.id}`, { answer: 'no' }).then(load, load)}>
        <X size={18} />
      </button>
    </aside>
  );
}
