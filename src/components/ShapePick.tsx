import { shapeFromText, type Shape } from '../../shared/shape';
import { useT } from '../i18n';

const KEY = 'studio.shape';
/** The shape this person chose last, for the next video. */
export const lastShape = (): Shape | null => {
  try {
    const s = localStorage.getItem(KEY);
    return s === '9:16' || s === '16:9' ? s : null;
  } catch {
    return null;
  }
};
export const keepShape = (s: Shape) => {
  try {
    localStorage.setItem(KEY, s);
  } catch {}
};
/** The shape newly asked for in what was typed; null when the words did not change it (a chip pressed later stays). */
export const typedShape = (before: string, after: string): Shape | null => {
  const s = shapeFromText(after);
  return s && s !== shapeFromText(before) ? s : null;
};

/** Tall or wide, always in the open: the first thing to know about a video (before 0.23.0 it was decided silently). */
export function ShapePick({ value, onChange }: { value: Shape; onChange: (s: Shape) => void }) {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const all: [Shape, string, string][] = [
    ['9:16', L('לאורך', 'Tall'), L('רילס, טיקטוק, שורטס', 'Reels, TikTok, Shorts')],
    ['16:9', L('לרוחב', 'Wide'), L('יוטיוב, מחשב', 'YouTube, computer')],
  ];
  return (
    <div className="shape-pick" role="radiogroup" aria-label={L('צורת הסרטון', 'Shape of the video')}>
      {all.map(([s, name, where]) => (
        <button key={s} type="button" role="radio" aria-checked={value === s} onClick={() => (keepShape(s), onChange(s))}>
          <i className={s === '9:16' ? 'tall' : 'wide'} aria-hidden="true" />
          <span>
            <b>
              {name} <bdi dir="ltr">{s}</bdi>
            </b>
            <small>{where}</small>
          </span>
        </button>
      ))}
    </div>
  );
}
