// The home screen: upload a video or take one from the library (src/flow does the rest), and every project. An idea with
// no footage and an empty project wait under one line.
// The projects come from the paid edition's dashboard data when it is there (picture, length, cost), and from the
// plain project list otherwise.
import { useEffect, useRef, useState } from 'react';
import { FilePlus, Film, Images, Lightbulb, Loader2, MoreVertical, Search, Sparkles, Trash2, Upload } from 'lucide-react';
import { type Unfinished, api } from '../api';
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
export function Home({
  canAutoEdit,
  currentId,
  onOpen,
  onPrompt,
  onFiles,
  onLibrary,
  onBlank,
  onDeleted,
  notice,
}: {
  /** The automatic edit exists in this edition: a prompt alone can make a video. */
  canAutoEdit: boolean;
  currentId?: string;
  onOpen: (id: string) => void;
  onPrompt: (text: string, shape: Shape) => void;
  onFiles: (files: File[]) => void;
  onLibrary: () => void;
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
  /** The box for an idea is open. */
  const [idea, setIdea] = useState(false);
  const [over, setOver] = useState(false);
  /** An upload that was cut off: the same file, picked again, carries on. */
  const [cutOff, setCutOff] = useState<Unfinished | null>(null);
  useEffect(() => void api.uploaded().then((r) => setCutOff(r.unfinished[0] || null)).catch(() => {}), []);
  /** "Make it" was pressed with nothing written: say what is missing instead of a grey button that does nothing. */
  const [nudge, setNudge] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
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
  const pick = () => picker.current?.click();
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
      <div
        className={`home-new${over ? ' over' : ''}`}
        onDragOver={(e) => e.dataTransfer.types.includes('Files') && (e.preventDefault(), setOver(true))}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          setOver(false);
          if (!e.dataTransfer.files.length) return;
          e.preventDefault();
          onFiles([...e.dataTransfer.files]);
        }}
      >
        <button className="home-up" onClick={pick}>
          <Upload size={30} />
          <b>{L('להעלות סרטון', 'Upload a video')}</b>
          <small>{L('ואז בוחרים: כתוביות, או עריכה מתקדמת', 'Then choose: captions, or an advanced edit')}</small>
        </button>
        <button className="home-lib" onClick={onLibrary}>
          <Images size={30} />
          <b>{L('ספריית המדיה', 'Media library')}</b>
          <small>{L('קבצים שכבר העליתי', 'Files I already uploaded')}</small>
        </button>
      </div>
      {cutOff && (
        <div className="home-cut" role="status">
          <span>{L(`העלאה נקטעה ב-${Math.round((cutOff.received / cutOff.size) * 100)}%. בוחרים שוב את אותו סרטון, והיא ממשיכה.`, `An upload stopped at ${Math.round((cutOff.received / cutOff.size) * 100)}%. Pick the same video again and it carries on.`)}</span>
          <button className="pill" onClick={pick}>
            {L('להמשיך', 'Carry on')}
          </button>
          <button className="pill" onClick={() => (void api.dropUpload(cutOff.id).catch(() => {}), setCutOff(null))}>
            {L('לא צריך', 'Not needed')}
          </button>
        </div>
      )}
      <div className="home-else">
        {canAutoEdit && (
          <button onClick={() => (setIdea(!idea), setTimeout(() => box.current?.focus()))} aria-expanded={idea}>
            <Lightbulb size={18} /> {L('אין לי צילומים, יש לי רעיון', 'I have an idea and no footage')}
          </button>
        )}
        <button onClick={onBlank}>
          <FilePlus size={18} /> {L('פרויקט ריק', 'Empty project')}
        </button>
      </div>
      {idea && (
        <div className="home-ask">
          <label className="visually-hidden" htmlFor="home-ask">
            {L('על מה הסרטון?', 'What is the video about?')}
          </label>
          <textarea id="home-ask" ref={box} dir="auto" maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} placeholder={L('על מה הסרטון? למשל: הטלפון החדש, מה חדש בו ולמי הוא מתאים', 'What is it about? e.g. the new phone, what is new and who it is for')} />
          <div className="home-ask-row">
            <div className="home-shape" role="radiogroup" aria-label={L('צורת הסרטון', 'Video shape')}>
              {(['9:16', '16:9'] as Shape[]).map((s) => (
                <button key={s} role="radio" aria-checked={shape === s} className={shape === s ? 'active' : ''} onClick={() => setShape(s)}>
                  {s === '9:16' ? L('לאורך', 'Tall') : L('לרוחב', 'Wide')}
                </button>
              ))}
            </div>
            <button className="home-go" onClick={() => (ready ? onPrompt(text.trim(), shape) : (setNudge(true), box.current?.focus()))}>
              <Sparkles size={18} /> {L('ליצור', 'Make it')}
            </button>
          </div>
          <p className="hint">{nudge && !ready ? L('עוד קצת: משפט או שניים על מה הסרטון.', 'A little more: a sentence or two about the video.') : L('הסטודיו מביא צילומים רשמיים מהרשת ועורך מהם סרטון.', 'The studio brings official footage from the web and edits a video from it.')}</p>
        </div>
      )}
      <input
        ref={picker}
        type="file"
        multiple
        accept="video/*,image/*,audio/*"
        hidden
        onChange={(e) => {
          const files = [...(e.target.files || [])];
          e.target.value = '';
          if (files.length) onFiles(files);
        }}
      />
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
      {cards && !shown.length && <p className="hint">{q ? L('אין פרויקט בשם הזה.', 'No project with that name.') : L('עוד אין פרויקטים. הראשון מתחיל בהעלאת סרטון.', 'No projects yet. The first one starts with an upload.')}</p>}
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
