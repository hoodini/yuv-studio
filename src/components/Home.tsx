// The home screen: upload a video or take one from the library (src/flow does the rest), and the projects (Shelf.tsx). An idea with
// no footage and an empty project wait under one line.
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { FilePlus, Images, Lightbulb, Sparkles, TrendingUp, Upload } from 'lucide-react';
import { type Unfinished, api } from '../api';
import { useT } from '../i18n';
import { ErrorNote } from './ErrorNote';
import { ReadyNote } from './Setup';
import { Shelf } from './Shelf';

export type Shape = '9:16' | '16:9';
export function Home({
  canAutoEdit,
  currentId,
  onOpen,
  onPrompt,
  onFiles,
  onLibrary,
  onBlank,
  onNext,
  flag,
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
  /** Ideas from what worked for this creator (paid results window). */
  onNext?: () => void;
  /** Something is taking off in a channel they love. */
  flag?: ReactNode;
  onDeleted: (id: string) => void;
  /** Why the last upload brought nothing in. */
  notice?: string;
}) {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const [text, setText] = useState('');
  const [shape, setShape] = useState<Shape>('9:16');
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

  const ready = text.trim().length >= 12;
  const pick = () => picker.current?.click();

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
      {flag}
      <div className="home-else">
        {canAutoEdit && (
          <button onClick={() => (setIdea(!idea), setTimeout(() => box.current?.focus()))} aria-expanded={idea}>
            <Lightbulb size={18} /> {L('אין לי צילומים, יש לי רעיון', 'I have an idea and no footage')}
          </button>
        )}
        {onNext && (
          <button data-track="home.next" onClick={onNext}>
            <TrendingUp size={18} /> {L('מה כדאי לי להעלות עכשיו?', 'What should I post next?')}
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
      <Shelf currentId={currentId} onOpen={onOpen} onDeleted={onDeleted} title={<h2>{L('הפרויקטים שלי', 'My projects')}</h2>} />
    </main>
  );
}
