// The media library (server/library.ts): everything that was ever sent to the studio, in one place. Tap files to
// choose them, then use them: a new video from them, or into the video that is open.
import { AudioLines, Check, Images, Loader2, Trash2, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { niceName } from '../../shared/names';
import { type LibraryItem, api } from '../api';
import { ErrorNote } from '../components/ErrorNote';
import { useT } from '../i18n';
import './flow.css';

const KINDS = [
  { id: '', he: 'הכול', en: 'All' },
  { id: 'video', he: 'סרטונים', en: 'Videos' },
  { id: 'image', he: 'תמונות', en: 'Pictures' },
  { id: 'audio', he: 'שמע', en: 'Sound' },
] as const;

export function Library({ useLabel, busy, onUse, onUpload, onClose }: { /** What the button at the bottom does with the chosen files. */ useLabel: string; busy?: boolean; onUse: (items: LibraryItem[]) => void; onUpload?: (files: File[]) => void; onClose: () => void }) {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const [items, setItems] = useState<LibraryItem[] | null>(null);
  const [error, setError] = useState('');
  const [kind, setKind] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const load = () => void api.library().then(setItems).catch((e) => setError(String(e.message || e)));
  useEffect(load, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  const time = (s: number) => `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`;
  const kinds = KINDS.filter((k) => !k.id || items?.some((x) => x.kind === k.id));
  const shown = (items || []).filter((x) => !kind || x.kind === kind);
  const toggle = (id: string) => setPicked((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]));
  const remove = async () => {
    const n = picked.length;
    if (!confirm(L(`למחוק ${n === 1 ? 'את הקובץ' : `${n} קבצים`} מהספרייה? קובץ שאף פרויקט לא משתמש בו נמחק לגמרי, ואי אפשר לשחזר אותו.`, `Delete ${n === 1 ? 'this file' : `${n} files`} from the library? A file no project uses is deleted for good and cannot be brought back.`))) return;
    try {
      for (const id of picked) await api.forget(id);
    } catch (e: any) {
      setError(String(e.message || e));
    }
    setPicked([]);
    load();
  };
  return (
    <div className="fl fl-lib" role="dialog" aria-modal="true" aria-label={L('ספריית המדיה', 'Media library')}>
      <header className="fl-top">
        <h1>{L('ספריית המדיה', 'Media library')}</h1>
        <button className="fl-x" onClick={onClose} aria-label={L('סגירה', 'Close')}>
          <X size={22} />
        </button>
      </header>
      <div className="fl-body">
        {onUpload && (
          <>
            <button className="fl-own" onClick={() => input.current?.click()}>
              <Upload size={22} /> <span>{L('להעלות קובץ חדש', 'Upload a new file')}</span>
            </button>
            <input ref={input} type="file" hidden multiple accept="video/*,image/*,audio/*" onChange={(e) => (e.target.files?.length && onUpload([...e.target.files]), (e.target.value = ''))} />
          </>
        )}
        {error && <ErrorNote error={error} jump />}
        {kinds.length > 2 && (
          <div className="fl-chips" role="radiogroup" aria-label={L('סוג', 'Kind')}>
            {kinds.map((k) => (
              <button key={k.id} role="radio" aria-checked={kind === k.id} onClick={() => setKind(k.id)}>
                {isHe ? k.he : k.en}
              </button>
            ))}
          </div>
        )}
        {!items && !error ? (
          <Loader2 className="spin fl-wait" />
        ) : !shown.length ? (
          <p className="fl-empty">
            <Images size={30} />
            {L('כל קובץ שמעלים לסטודיו נשמר כאן, ואפשר להשתמש בו שוב בלי להעלות.', 'Every file you upload stays here, to use again with no upload.')}
          </p>
        ) : (
          <div className="fl-tiles">
            {shown.map((x) => {
              const at = picked.indexOf(x.id);
              return (
                <button key={x.id} role="checkbox" aria-checked={at >= 0} onClick={() => toggle(x.id)}>
                  <span className="fl-pic">
                    {x.thumb ? <img src={x.thumb} alt="" loading="lazy" /> : <AudioLines size={30} />}
                    {x.kind !== 'image' && <em dir="ltr">{time(x.duration)}</em>}
                    <i aria-hidden="true">{at >= 0 ? picked.length > 1 ? at + 1 : <Check size={16} /> : ''}</i>
                  </span>
                  <b dir="auto">{x.kind === 'video' ? niceName(x.name.replace(/\.[^.]+$/, ''), x.addedAt, isHe) : x.name.replace(/\.[^.]+$/, '')}</b>
                </button>
              );
            })}
          </div>
        )}
      </div>
      <footer className="fl-foot">
        <div className="fl-row">
          <button className="fl-go" disabled={!picked.length || busy} onClick={() => onUse(picked.map((id) => items!.find((x) => x.id === id)!).filter(Boolean))}>
            {busy ? <Loader2 size={20} className="spin" /> : picked.length ? `${useLabel}${picked.length > 1 ? ` (${picked.length})` : ''}` : L('לבחור קובץ', 'Choose a file')}
          </button>
          <button className="fl-x" disabled={!picked.length || busy} onClick={() => void remove()} aria-label={L('למחוק מהספרייה', 'Delete from the library')}>
            <Trash2 size={20} />
          </button>
        </div>
      </footer>
    </div>
  );
}
