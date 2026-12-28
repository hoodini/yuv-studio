// Cutting in plain words, for the simple view: play to a moment and press what should go. The full editor has the
// same edits as marks and a razor on the timeline; here each is one sentence and one button.
import { ArrowLeftToLine, ArrowRightToLine, Flag, Trash2, VolumeX } from 'lucide-react';
import { useState } from 'react';
import { cutRange } from '../../shared/ops';
import { projectDuration } from '../../shared/types';
import { actions } from '../actions';
import { api } from '../api';
import { useT } from '../i18n';
import { playback, usePlayhead } from '../playback';
import { useStore } from '../store';

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function CutTab() {
  const project = useStore((s) => s.project)!;
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const t = usePlayhead();
  const total = projectDuration(project);
  const [from, setFrom] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const cut = (a: number, b: number, then: number) => {
    useStore.getState().edit((p) => void cutRange(p, a, b));
    playback.pause();
    playback.seek(then);
    setFrom(null);
    useStore.getState().notify(L('נחתך. "ביטול" למעלה מחזיר.', 'Cut. "Undo" at the top brings it back.'));
  };
  if (!total)
    return (
      <div className="tab-body">
        <p className="hint">{L('קודם מוסיפים סרטון, ואז חותכים אותו כאן.', 'Add a video first, then cut it here.')}</p>
      </div>
    );
  const a = from == null ? 0 : Math.min(from, t);
  const b = from == null ? 0 : Math.max(from, t);
  return (
    <div className="tab-body cut-tab">
      <p className="hint">{L('עוצרים את הסרטון במקום הנכון, ולוחצים על מה שצריך לרדת.', 'Stop the video at the right moment, then press what should go.')}</p>
      <div className="cut-now">
        <span>{L('הסרטון עומד על', 'The video is at')}</span>
        <b dir="ltr">
          {clock(t)} / {clock(total)}
        </b>
      </div>
      <button className="cut-act" disabled={t < 0.1} onClick={() => cut(0, t, 0)}>
        {isHe ? <ArrowRightToLine size={22} /> : <ArrowLeftToLine size={22} />}
        <span>
          <b>{L('להוריד את ההתחלה', 'Remove the beginning')}</b>
          <small>{t < 0.1 ? L('קודם מזיזים את הסרטון קדימה', 'Move the video forward first') : L(`הסרטון יתחיל מ-${clock(t)}`, `The video will start at ${clock(t)}`)}</small>
        </span>
      </button>
      <button className="cut-act" disabled={t < 0.1 || t > total - 0.1} onClick={() => cut(t, total, Math.max(0, t - 0.1))}>
        {isHe ? <ArrowLeftToLine size={22} /> : <ArrowRightToLine size={22} />}
        <span>
          <b>{L('להוריד את הסוף', 'Remove the end')}</b>
          <small>{t < 0.1 ? L('קודם מזיזים את הסרטון קדימה', 'Move the video forward first') : L(`הסרטון יסתיים ב-${clock(t)}`, `The video will end at ${clock(t)}`)}</small>
        </span>
      </button>
      <div className="cut-mid">
        <b>{L('למחוק קטע מהאמצע', 'Remove a part from the middle')}</b>
        {/* Both steps are on the screen from the start: what comes next is seen before the first press. */}
        <div className="cut-step">
          <span>{L('1. עוצרים בתחילת הקטע', '1. Stop where the part begins')}</span>
          <button className={`pill${from == null ? ' strong' : ''}`} onClick={() => setFrom(t)}>
            <Flag size={16} /> {from == null ? L('הקטע מתחיל כאן', 'It begins here') : L(`מתחיל ב-${clock(from)}`, `Begins at ${clock(from)}`)}
          </button>
        </div>
        <div className="cut-step">
          <span>{L('2. עוצרים בסוף הקטע', '2. Stop where the part ends')}</span>
          <button className={`pill${from != null ? ' strong' : ''}`} disabled={from == null || b - a < 0.1} onClick={() => cut(a, b, a)}>
            <Trash2 size={16} /> {L('למחוק את הקטע', 'Remove the part')} {from != null && b - a >= 0.1 && <span dir="ltr">{`${clock(a)}–${clock(b)}`}</span>}
          </button>
        </div>
      </div>
      <button
        className="cut-act"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          const r: any = await actions.server((id) => api.silences(id, {}));
          setBusy(false);
          if (r) useStore.getState().notify(L('השתיקות ירדו. "ביטול" למעלה מחזיר.', 'The silences are gone. "Undo" at the top brings them back.'));
        }}
      >
        <VolumeX size={22} />
        <span>
          <b>{L('להוריד את כל השתיקות', 'Remove all the silences')}</b>
          <small>{busy ? L('עובד…', 'Working…') : L('הרווחים בין המשפטים נסגרים לבד', 'The gaps between sentences close by themselves')}</small>
        </span>
      </button>
    </div>
  );
}
