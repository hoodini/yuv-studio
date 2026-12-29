// The home screen: one box that asks what to make, three ways to start, and every project.
// It follows how the work goes: say what you want (or drop the footage), get a video, then fix and publish it.
// The projects come from the paid edition's dashboard data when it is there (picture, length, cost), and from the
// plain project list otherwise.
import { useEffect, useRef, useState } from 'react';
import { Captions, Film, ImagePlus, Lightbulb, Loader2, Mic, MoreVertical, RotateCcw, Search, Sparkles, Trash2, Upload } from 'lucide-react';
import { type Uploaded, api } from '../api';
import { useT } from '../i18n';
import { useMe } from '../me';
import { ErrorNote } from './ErrorNote';
import { type MemberRow, membersApi } from './Members';
import { ReadyNote } from './Setup';
import { nameDir, niceName } from '../../shared/names';

interface Card {
  id: string;
  name: string;
  createdAt?: string;
  updatedAt: string;
  clips: number;
  width?: number;
  height?: number;
  duration?: number;
  thumb?: string | null;
  usage?: { cost: number | null; runs: number } | null;
  /** The customer (login) it belongs to. */
  owner?: string;
}

export type Shape = '9:16' | '16:9';
/** What was chosen on the home screen: only captions, one video from all of it, or clips from a talk. */
export type Want = 'captions' | 'one' | 'reel' | 'clips';

export function Home({
  canAutoEdit,
  currentId,
  onOpen,
  onPrompt,
  onFiles,
  onReuse,
  onBlank,
  onDeleted,
  notice,
}: {
  /** The automatic edit exists in this edition: a prompt alone can make a video. */
  canAutoEdit: boolean;
  currentId?: string;
  onOpen: (id: string) => void;
  onPrompt: (text: string, shape: Shape) => void;
  onFiles: (files: File[], text: string, shape: Shape, want?: Want) => void;
  /** A video that already came up, in a new project. */
  onReuse: (v: Uploaded, text: string, shape: Shape) => void;
  onBlank: () => void;
  onDeleted: (id: string) => void;
  /** Why the last upload brought nothing in. */
  notice?: string;
}) {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const [text, setText] = useState('');
  const [shape, setShape] = useState<Shape>('9:16');
  const [cards, setCards] = useState<Card[] | null>(null);
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  /** "Make it" was pressed with nothing attached: ask whether there is footage, instead of guessing. */
  const [ask, setAsk] = useState(false);
  /** "Make it" was pressed with nothing written: say what is missing instead of a grey button that does nothing. */
  const [nudge, setNudge] = useState(false);
  /** Videos that already came up; `again` shows them. */
  const [ups, setUps] = useState<Uploaded[]>([]);
  const [again, setAgain] = useState(false);
  useEffect(() => void api.uploaded().then((r) => setUps(r.videos)).catch(() => {}), []);
  const box = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const want = useRef<Want | undefined>(undefined);
  const owner = useMe((s) => s.owner);
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [menu, setMenu] = useState('');
  const [busy, setBusy] = useState('');
  useEffect(() => {
    if (owner) void membersApi<MemberRow[]>('GET', '/api/members').then(setMembers, () => {});
  }, [owner]);
  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => (e instanceof KeyboardEvent ? e.key === 'Escape' : !(e.target as HTMLElement).closest?.('.home-menu, .home-more')) && setMenu('');
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', close);
    return () => (window.removeEventListener('pointerdown', close), window.removeEventListener('keydown', close));
  }, [menu]);
  const remove = async (c: Card) => {
    setMenu('');
    if (!confirm(L(`למחוק את "${c.name}"? העריכה שלו נמחקת, ואי אפשר לשחזר.`, `Delete "${c.name}"? Its edit is deleted and cannot be brought back.`))) return;
    setBusy(c.id);
    try {
      await api.remove(c.id);
      setCards((x) => (x || []).filter((y) => y.id !== c.id));
      onDeleted(c.id);
    } catch (e: any) {
      setError(String(e.message || e));
    } finally {
      setBusy('');
    }
  };
  const assign = async (c: Card, member: string) => {
    try {
      await membersApi('PUT', `/api/projects/${c.id}/owner`, { member: member || null });
      setCards((x) => (x || []).map((y) => (y.id === c.id ? { ...y, owner: member || undefined } : y)));
      setMenu('');
    } catch (e: any) {
      setError(String(e.message || e));
    }
  };

  useEffect(() => {
    let live = true;
    fetch('/api/pro/dashboard')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('none'))))
      .then((d) => live && setCards(d.projects as Card[]))
      .catch(() =>
        api
          .projects()
          .then((list) => live && setCards(list))
          .catch((e) => live && setError(String(e.message || e))),
      );
    return () => void (live = false);
  }, []);

  const ready = text.trim().length >= 12;
  const pick = (w?: Want) => {
    want.current = w;
    picker.current?.click();
  };
  const time = (s?: number) => (s ? `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}` : '');
  const when = (iso: string) => new Date(iso).toLocaleDateString(isHe ? 'he-IL' : 'en-GB', { day: 'numeric', month: 'short' });
  const shown = (cards || []).filter((c) => !q.trim() || c.name.toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <main className="home" id="main">
      <h1>
        {L('מה ', 'What are we ')}
        <em>{L('יוצרים', 'making')}</em>
        {L(' היום?', ' today?')}
      </h1>
      {notice && <ErrorNote error={notice} jump />}
      {canAutoEdit && <ReadyNote />}
      <div className="home-ask">
        <label className="visually-hidden" htmlFor="home-ask">
          {L('תארו את הסרטון', 'Describe the video')}
        </label>
        <textarea
          id="home-ask"
          ref={box}
          dir="auto"
          maxLength={4000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={canAutoEdit ? L('למשל: סרטון על הכנס שהייתי בו, עם ההכרזות הכי חשובות. או: סרטון על הטלפון החדש, מה חדש בו ולמי הוא מתאים', 'e.g. a video about the conference I went to, with the key announcements. Or: a video about the new phone, what is new and who it is for') : L('שם לפרויקט החדש', 'A name for the new project')}
        />
        <div className="home-ask-row">
          <button className="pill" onClick={() => pick()}>
            <Upload size={18} /> {L('העלאת קבצים', 'Upload files')}
          </button>
          {ups.length > 0 && (
            <button className="pill" onClick={() => setAgain(!again)} aria-expanded={again}>
              <RotateCcw size={18} /> {L('סרטון שכבר העליתי', 'A video I already uploaded')}
            </button>
          )}
          <div className="home-shape" role="radiogroup" aria-label={L('צורת הסרטון', 'Video shape')}>
            {(['9:16', '16:9'] as Shape[]).map((s) => (
              <button key={s} role="radio" aria-checked={shape === s} className={shape === s ? 'active' : ''} onClick={() => setShape(s)}>
                {s}
              </button>
            ))}
          </div>
          <button className="home-go" onClick={() => (!canAutoEdit ? onBlank() : ready ? setAsk(true) : (setNudge(true), box.current?.focus()))}>
            <Sparkles size={18} /> {canAutoEdit ? L('ליצור', 'Make it') : L('פרויקט חדש', 'New project')}
          </button>
        </div>
        {again && (
          <div className="home-uploads">
            {ups.map((v) => (
              <button key={`${v.projectId}.${v.assetId}`} onClick={() => onReuse(v, text.trim(), shape)}>
                <img src={v.thumb} alt="" loading="lazy" />
                <b dir="auto">{niceName(v.name.replace(/\.[^.]+$/, ''), v.addedAt, isHe)}</b>
                <small>{[time(v.duration), when(v.addedAt)].filter(Boolean).join(' · ')}</small>
              </button>
            ))}
          </div>
        )}
        {ask && (
          // A person who writes "a video from the clip I filmed" and presses the button expects to be asked for the
          // clip. Starting at once made a video from the web, or failed with "no official footage found".
          <div className="home-which" role="group" aria-label={L('מאיפה הצילומים?', 'Where is the footage from?')}>
            <b>{L('מאיפה הצילומים?', 'Where is the footage from?')}</b>
            <button className="pill" onClick={() => (setAsk(false), pick())}>
              <Upload size={18} /> {L('יש לי צילומים: לבחור קבצים', 'I have footage: choose files')}
            </button>
            <button className="pill" onClick={() => (setAsk(false), onPrompt(text.trim(), shape))}>
              <Lightbulb size={18} /> {L('אין לי: שהסטודיו יביא צילומים רשמיים מהרשת', 'I have none: let the studio fetch official footage')}
            </button>
          </div>
        )}
        {canAutoEdit && !ready && (nudge || text.trim().length > 0) && <p className="hint">{text.trim() ? L('עוד קצת: משפט או שניים על מה הסרטון.', 'A little more: a sentence or two about the video.') : L('כתבו כאן על מה הסרטון, או לחצו על "העלאת קבצים".', 'Write here what the video is about, or press "Upload files".')}</p>}
      </div>
      <input
        ref={picker}
        type="file"
        multiple
        accept="video/*,image/*,audio/*"
        hidden
        onChange={(e) => {
          const files = [...(e.target.files || [])];
          e.target.value = '';
          if (files.length) onFiles(files, text.trim(), shape, want.current);
        }}
      />
      <div className="home-starts" aria-label={L('דרכים להתחיל', 'Ways to start')}>
        <button onClick={() => pick('captions')}>
          <Captions size={24} />
          <b>{L('רק כתוביות', 'Only captions')}</b>
          <small>{L('הסרטון נשאר כמו שצולם, עם כתוביות', 'The video stays as it was filmed, with captions')}</small>
        </button>
        <button onClick={() => pick('reel')}>
          <ImagePlus size={24} />
          <b>{L('מהצילומים שלי', 'From my footage')}</b>
          <small>{L('מעלים קליפים ותמונות, מקבלים סרטון אחד עם סיפור', 'Upload clips and photos, get one video with a story')}</small>
        </button>
        <button onClick={() => pick('clips')}>
          <Mic size={24} />
          <b>{L('קליפים מהרצאה', 'Clips from a talk')}</b>
          <small>{L('מעלים שיעור, הרצאה או פודקאסט, מקבלים קליפים מוכנים', 'Upload a class, a lecture or a podcast, get clips ready to post')}</small>
        </button>
        <button onClick={() => box.current?.focus()} disabled={!canAutoEdit}>
          <Lightbulb size={24} />
          <b>{L('רק רעיון', 'Just an idea')}</b>
          <small>{L('כותבים נושא, הסטודיו מביא צילומים רשמיים ועורך', 'Write a subject, the studio fetches official footage and edits')}</small>
        </button>
      </div>

      <div className="home-head">
        <h2>{L('הפרויקטים שלי', 'My projects')}</h2>
        <label className="home-search">
          <Search size={18} />
          <span className="visually-hidden">{L('חיפוש פרויקט', 'Search projects')}</span>
          <input dir="auto" value={q} onChange={(e) => setQ(e.target.value)} placeholder={L('חיפוש לפי שם', 'Search by name')} />
        </label>
      </div>
      {error && <ErrorNote error={error} />}
      {!cards && !error && <p className="hint">{L('טוען…', 'Loading…')}</p>}
      {cards && !shown.length && <p className="hint">{q ? L('אין פרויקט בשם הזה.', 'No project with that name.') : L('עוד אין פרויקטים. הראשון מתחיל בתיבה למעלה.', 'No projects yet. The first one starts in the box above.')}</p>}
      <div className="home-grid">
        {shown.map((c) => (
          <div key={c.id} className="home-item">
          <button className={`home-card${c.id === currentId ? ' current' : ''}`} onClick={() => onOpen(c.id)}>
            <span className="home-thumb">{c.thumb ? <img src={c.thumb} alt="" loading="lazy" /> : <Film size={28} />}</span>
            <span className="home-card-body">
              <b dir={nameDir(c.name)}>{niceName(c.name, c.createdAt || c.updatedAt, isHe)}</b>
              <small>
                {[time(c.duration), c.width && c.height ? (c.width >= c.height ? '16:9' : '9:16') : '', when(c.updatedAt), c.usage?.cost != null ? L(`עלות AI: $${c.usage.cost.toFixed(2)}`, `AI cost: $${c.usage.cost.toFixed(2)}`) : ''].filter(Boolean).join(' · ')}
              </small>
              {c.owner && members.length > 0 && <i className="home-who">{members.find((m) => m.id === c.owner)?.name}</i>}
              {c.id === currentId && <i>{L('פתוח עכשיו', 'Open now')}</i>}
            </span>
          </button>
          <button className="home-more" onClick={() => setMenu(menu === c.id ? '' : c.id)} aria-expanded={menu === c.id} aria-label={L(`אפשרויות: ${c.name}`, `Options: ${c.name}`)} disabled={!!busy}>
            {busy === c.id ? <Loader2 className="spin" size={18} /> : <MoreVertical size={18} />}
          </button>
          {menu === c.id && (
            <div className="home-menu">
              {owner && members.length > 0 && (
                <label>
                  <span>{L('שייך ללקוח', 'Belongs to')}</span>
                  <select value={c.owner || ''} onChange={(e) => void assign(c, e.target.value)}>
                    <option value="">{L('רק שלי', 'Only me')}</option>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <button className="menu-item danger" onClick={() => void remove(c)}>
                <Trash2 size={16} /> {L('למחוק את הפרויקט', 'Delete the project')}
              </button>
            </div>
          )}
          </div>
        ))}
      </div>
    </main>
  );
}
