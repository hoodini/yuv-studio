// Where the video goes, how long, in which shape, and whether it needs a cover: asked once, in the open, before the
// edit, and remembered for the next video (Yuval, 30.12.2026).
import { Check, Image as ImageIcon } from 'lucide-react';
import { DESTINATIONS, type Destination, cleanDests, type ShapeChoice, destinationOf, lengthFromText, lengthName } from '../../shared/destinations';
import { type Shape, shapeFromText } from '../../shared/shape';
import { useT } from '../i18n';

export interface Choice {
  /** The first one chosen: the edit itself is made for it. */
  dest: string;
  /** All of them, `dest` first. */
  dests: string[];
  shapes: ShapeChoice;
  /** Seconds; 0 = as long as the material holds up. */
  length: number;
  cover: boolean;
}
const KEY = 'studio.dest';
export const usual = (dest: string, cover = false): Choice => {
  const d = destinationOf(dest) || DESTINATIONS[0];
  return { dest: d.id, dests: [d.id], shapes: d.shape, length: d.length, cover };
};
/** What this person chose last. */
export const lastChoice = (): Choice | null => {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) || 'null');
    const dests = cleanDests([c?.dest, ...(Array.isArray(c?.dests) ? c.dests : [])]).map((d) => d.id);
    if (dests.length) return { ...usual(dests[0]), dests, ...(['9:16', '16:9', 'both'].includes(c.shapes) ? { shapes: c.shapes } : {}), ...(Number.isFinite(c.length) ? { length: c.length } : {}), cover: c.cover === true };
  } catch {}
  return null;
};
export const keepChoice = (c: Choice) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(c));
  } catch {}
};
/** The shape the edit itself is made in; with "both", the other one is made from it. */
export const mainShape = (c: Choice): Shape => (c.shapes === 'both' ? destinationOf(c.dest)!.shape : c.shapes);
/** What the request to the server says. */
export const choiceBody = (c: Choice) => ({ dest: c.dest, dests: c.dests, shapes: c.shapes, aspect: mainShape(c), length: c.length, cover: c.cover });
/** The choice after more words were typed: a shape or a length written in them counts. */
export const typedChoice = (c: Choice, before: string, after: string): Choice => {
  const s = shapeFromText(after);
  const n = lengthFromText(after);
  const next = { ...c, ...(s && s !== shapeFromText(before) ? { shapes: s } : {}), ...(n && n !== lengthFromText(before) ? { length: Math.min(n, destinationOf(c.dest)?.max || 900) } : {}) };
  return next.shapes === c.shapes && next.length === c.length ? c : next;
};
/** The same choice in words, for an agent. */
export const choiceWords = (c: Choice, he: boolean) => {
  const names = c.dests.map((x) => destinationOf(x)!).map((x) => (he ? x.he : x.en)).join(', ');
  const shape = c.shapes === 'both' ? (he ? 'בשתי גרסאות, 9:16 וגם 16:9' : 'in two versions, 9:16 and 16:9') : c.shapes;
  return he
    ? `היעד: ${names}, ${shape}, ${c.length ? `באורך של עד ${lengthName(c.length, true)}` : 'באורך שהחומר מצדיק'}. שהתמונה תמלא את כל המסך, בלי לחזור על אותו קטע פעמיים.${c.cover ? ' להכין גם קאבר.' : ''}`
    : `It goes to ${names}, ${shape}, ${c.length ? `up to ${lengthName(c.length, false)} long` : 'as long as the material holds up'}. Fill the frame, and never show the same footage twice.${c.cover ? ' Make a cover too.' : ''}`;
};

/** What a place takes, and whether this video fits it. */
export const destNote = (d: Destination | undefined, sec: number, he: boolean) => {
  if (!d) return '';
  const size = d.maxMB && (d.maxMB >= 1000 ? `${d.maxMB / 1000}GB` : `${d.maxMB}MB`);
  const squeeze = size ? (he ? `הקובץ נדחס לבד כדי להיכנס ל-${size}.` : `The file is compressed to fit ${size}.`) : '';
  if (d.max && sec > d.max + 0.5) return he ? `הסרטון ארוך מדי ל${d.he}: ${Math.round(sec)} שניות, והמקסימום הוא ${d.max}. ${squeeze}` : `Too long for ${d.en}: ${Math.round(sec)} s, and it takes up to ${d.max}. ${squeeze}`;
  return `${d.max ? (he ? `${d.he}: עד ${lengthName(d.max, true)}. ` : `${d.en}: up to ${lengthName(d.max, false)}. `) : ''}${squeeze || (he ? 'הקובץ יוצא באיכות שהיעד צריך.' : 'The file comes out in the quality it needs.')}`;
};

export function DestPick({ value, onChange, noLength, noCover }: { value: Choice; onChange: (c: Choice) => void; /** The length is decided by what is said (several clips, or everything kept). */ noLength?: boolean; noCover?: boolean }) {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const d = destinationOf(value.dest)!;
  const set = (p: Partial<Choice>) => {
    const next = { ...value, ...p };
    keepChoice(next);
    onChange(next);
  };
  const all = value.dests.map((x) => destinationOf(x)!);
  /** Places of one shape share the video; both shapes make two. */
  const put = (list: Destination[]) => {
    const first = list[0];
    const both = new Set(list.map((x) => x.shape)).size > 1;
    const max = Math.min(...list.map((x) => x.max || 1e9));
    const was = list.length > 1 || value.dests.length > 1 ? value.length : first.length;
    set({ dest: first.id, dests: list.map((x) => x.id), shapes: both ? 'both' : first.shape, length: max < 1e9 && (!was || was > max) ? (first.lengths.filter((x) => x && x <= max).pop() ?? max) : was });
  };
  const toggle = (x: Destination) => (value.dests.includes(x.id) ? all.length > 1 && put(all.filter((y) => y.id !== x.id)) : put([...all, x]));
  const tight = all.filter((x) => x.max).sort((a, b) => a.max! - b.max!)[0];
  const lengths0 = all.length > 1 && tight ? d.lengths.filter((x) => x && x <= tight.max!) : d.lengths;
  const lengths = lengths0.includes(value.length) ? lengths0 : [...lengths0, value.length].sort((a, b) => (a || 1e9) - (b || 1e9));
  const shapes: [ShapeChoice, string][] = [
    ['9:16', L('לאורך', 'Tall')],
    ['16:9', L('לרוחב', 'Wide')],
    ['both', L('גם וגם', 'Both')],
  ];
  return (
    <div className="dest-pick">
      <div className="dest-chips" role="group" aria-label={L('לאן הסרטון? אפשר כמה', 'Where does it go? Several are fine')}>
        {DESTINATIONS.map((x) => (
          <button key={x.id} type="button" aria-pressed={value.dests.includes(x.id)} onClick={() => toggle(x)}>
            {value.dests.includes(x.id) && <Check size={16} aria-hidden="true" />}
            {isHe ? x.he : x.en}
          </button>
        ))}
      </div>
      {!noLength && (
        <>
          <h4>{L('כמה זמן?', 'How long?')}</h4>
          <div className="dest-chips" role="radiogroup" aria-label={L('כמה זמן?', 'How long?')}>
            {lengths.map((s) => (
              <button key={s} type="button" role="radio" aria-checked={value.length === s} onClick={() => set({ length: s })}>
                {lengthName(s, isHe)}
              </button>
            ))}
          </div>
        </>
      )}
      {all.length === 1 && <h4>{L('באיזו צורה?', 'Which shape?')}</h4>}
      {all.length === 1 && (
      <div className="shape-pick three" role="radiogroup" aria-label={L('צורת הסרטון', 'Shape of the video')}>
        {shapes.map(([s, name]) => (
          <button key={s} type="button" role="radio" aria-checked={value.shapes === s} onClick={() => set({ shapes: s })}>
            <span className="shp" aria-hidden="true">
              {s !== '16:9' && <i className="tall" />}
              {s !== '9:16' && <i className="wide" />}
            </span>
            <b>{name}</b>
          </button>
        ))}
      </div>
      )}
      <p className="dest-note">
        {value.shapes === 'both' ? L('יוצאים שני סרטונים, וכל אחד ממוסגר מחדש לצורה שלו. ', 'Two videos come out, each framed anew for its shape. ') : ''}
        {all.length === 1
          ? destNote(d, 0, isHe)
          : value.shapes === 'both'
            ? (['9:16', '16:9'] as Shape[]).map((x) => `${x === '9:16' ? L('לאורך', 'Tall') : L('לרוחב', 'Wide')}: ${all.filter((y) => y.shape === x).map((y) => L(y.he, y.en)).join(', ')}. `)
            : L('סרטון אחד לכולם, וקובץ מתאים לכל יעד. ', 'One video for all, and a fitting file for each place. ')}
        {all.length > 1 && tight && L(`האורך לפי הקצר שבהם: ${tight.he}, עד ${lengthName(tight.max!, true)}.`, `The length follows the shortest of them: ${tight.en}, up to ${lengthName(tight.max!, false)}.`)}
      </p>
      {!noCover && (
        <div className="fl-switch">
          <button type="button" role="switch" aria-checked={value.cover} onClick={() => set({ cover: !value.cover })}>
            <ImageIcon size={22} />
            <span>
              <b>{L('להכין גם קאבר', 'Make a cover too')}</b>
              <small>{L('תמונה עם כותרת, בצורה של הסרטון', 'A picture with a title, in the shape of the video')}</small>
            </span>
            <i aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
