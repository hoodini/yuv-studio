// "Personalise": the interface as this person likes it, in one window. Colours, the page behind everything, text
// size, font, language, which editor opens first, and the accessibility settings (contrast, motion, larger buttons).
// Everything applies at once, is remembered in this browser (src/look.ts, src/a11y.ts), and can be undone in one press.
import { useEffect, useRef, useState } from 'react';
import { Check, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { type A11y, DEFAULT_A11Y, TEXT_RANGE, TEXT_SIZES, loadA11y, saveA11y } from '../a11y';
import { consent, forgetMe, setConsent } from '../analytics';
import { useT } from '../i18n';
import { ACCENTS, DEFAULT_LOOK, type Look, loadLook, saveLook } from '../look';
import { useStore } from '../store';

/** One on/off setting. Declared outside the panel so a change does not remount it (and lose the keyboard focus). */
function Switch({ on, label, hint, onChange }: { on: boolean; label: string; hint: string; onChange: (v: boolean) => void }) {
  return (
    <label className="a11y-row">
      <span>
        <b>{label}</b>
        <small>{hint}</small>
      </span>
      <button type="button" role="switch" aria-checked={on} aria-label={label} className="a11y-switch" onClick={() => onChange(!on)} />
    </label>
  );
}

export function A11yButton({ className = 'pill', phone }: { className?: string; /** The phone app has one view. */ phone?: boolean }) {
  const { isHe, lang } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const [open, setOpen] = useState(false);
  const [a, setA] = useState<A11y>(loadA11y);
  const [look, setLook] = useState<Look>(loadLook);
  const [full, setFull] = useState(() => localStorage.getItem('studio.mode') === 'full');
  const [measured, setMeasured] = useState(() => consent() === 'yes');
  const first = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const set = (patch: Partial<A11y>) => {
    const next = { ...a, ...patch };
    setA(next);
    saveA11y(next);
  };
  const paint = (patch: Partial<Look>) => {
    const next = { ...look, ...patch };
    setLook(next);
    saveLook(next);
  };
  const mode = (v: boolean) => {
    setFull(v);
    window.dispatchEvent(new CustomEvent('studio:mode', { detail: v ? 'full' : 'simple' }));
  };
  const close = () => (setOpen(false), opener.current?.focus());
  useEffect(() => {
    if (!open) return;
    // The banner, the top bar or another tab may have changed these since the panel was made.
    setMeasured(consent() === 'yes');
    setFull(localStorage.getItem('studio.mode') === 'full');
    setA(loadA11y());
    setLook(loadLook());
    first.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const names = [L('קטן', 'Small'), L('רגיל', 'Regular'), L('גדול', 'Large'), L('גדול מאוד', 'Very large')];
  const preset = ACCENTS.find((x) => x.a === look.a.toLowerCase() && x.b === look.b.toLowerCase());
  const pages: [Look['bg'], string, string][] = [
    ['black', L('שחור', 'Black'), '#08080c'],
    ['graphite', L('אפור כהה', 'Graphite'), '#22222a'],
    ['night', L('כחול לילה', 'Night blue'), '#141a38'],
    ['light', L('בהיר', 'Light'), '#ffffff'],
  ];
  const fonts: [Look['font'], string, string][] = [
    ['default', L('ברירת מחדל', 'Default'), isHe ? 'Assistant' : 'Inter'],
    ['Heebo', 'Heebo', 'Heebo'],
    ['Noto Sans Hebrew', 'Noto Sans', 'Noto Sans Hebrew'],
    ['system', L('של המכשיר', "The device's"), 'system-ui'],
  ];
  const title = L('התאמה אישית ונגישות', 'Personalise and accessibility');
  return (
    <>
      <button ref={opener} className={className} data-track="side.personalise" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label={title} title={L('צבעים, גודל טקסט, גופן ונגישות', 'Colours, text size, font and accessibility')}>
        <SlidersHorizontal size={className === 'nav' ? 22 : 16} /> <span>{L('התאמה אישית', 'Personalise')}</span>
      </button>
      {open && (
        <div className="scrim" onPointerDown={(e) => e.target === e.currentTarget && close()}>
          <div className="dialog a11y-dialog" role="dialog" aria-modal="true" aria-label={title}>
            <header>
              <h2>
                <SlidersHorizontal size={20} /> {title}
              </h2>
              <button className="icon-btn sm" onClick={close} aria-label={L('סגירה', 'Close')}>
                <X size={18} />
              </button>
            </header>
            <p className="hint">{L('כל שינוי חל מיד ונשמר בדפדפן הזה. הסרטון עצמו לא משתנה.', 'Every change applies at once and is kept in this browser. The video itself does not change.')}</p>

            <div className="a11y-group" role="radiogroup" aria-label={L('צבעי הממשק', 'Interface colours')}>
              <b>{L('צבעי הממשק', 'Interface colours')}</b>
              <div className="look-accents">
                {ACCENTS.map((x, i) => (
                  <button key={x.id} ref={i === 0 ? first : undefined} type="button" role="radio" aria-checked={preset?.id === x.id} onClick={() => paint({ a: x.a, b: x.b })}>
                    <i className="look-swatch" style={{ background: `linear-gradient(90deg, ${x.a}, ${x.b})` }} aria-hidden="true">
                      {preset?.id === x.id && <Check size={18} strokeWidth={3} />}
                    </i>
                    {isHe ? x.he : x.en}
                  </button>
                ))}
              </div>
              <div className="look-own">
                <span>{L('או צבעים משלך:', 'Or your own:')}</span>
                <label>
                  <input type="color" value={look.a} onChange={(e) => paint({ a: e.target.value })} /> {L('ראשי', 'Main')}
                </label>
                <label>
                  <input type="color" value={look.b} onChange={(e) => paint({ b: e.target.value })} /> {L('משני', 'Second')}
                </label>
              </div>
            </div>

            <div className="a11y-group" role="radiogroup" aria-label={L('רקע', 'Background')}>
              <b>{L('רקע', 'Background')}</b>
              <div className="a11y-sizes">
                {pages.map(([id, name, c]) => (
                  <button key={id} type="button" role="radio" aria-checked={look.bg === id} className={look.bg === id ? 'active' : ''} onClick={() => paint({ bg: id })}>
                    <i className="look-page look-swatch" style={{ background: c }} aria-hidden="true" />
                    {name}
                  </button>
                ))}
              </div>
            </div>

            <div className="a11y-group" role="radiogroup" aria-label={L('גודל הטקסט', 'Text size')}>
              <b>{L('גודל הטקסט', 'Text size')}</b>
              <div className="a11y-sizes">
                {TEXT_SIZES.map((s, i) => (
                  <button key={s} type="button" role="radio" aria-checked={a.text === s} className={a.text === s ? 'active' : ''} onClick={() => set({ text: s })}>
                    <span style={{ fontSize: `${14 + i * 4}px` }} aria-hidden="true">
                      {isHe ? 'א' : 'A'}
                    </span>
                    {names[i]}
                  </button>
                ))}
              </div>
              <label className="look-range">
                <span className="visually-hidden">{L('גודל מדויק, באחוזים', 'Exact size, in percent')}</span>
                <input type="range" min={TEXT_RANGE[0]} max={TEXT_RANGE[1]} step={0.05} value={a.text} onChange={(e) => set({ text: Number(e.target.value) })} />
                <output dir="ltr">{Math.round((a.text / DEFAULT_A11Y.text) * 100)}%</output>
              </label>
            </div>

            <div className="a11y-group" role="radiogroup" aria-label={L('הגופן של הממשק', 'Interface font')}>
              <b>{L('הגופן של הממשק', 'Interface font')}</b>
              <div className="a11y-sizes">
                {fonts.map(([id, name, css]) => (
                  <button key={id} type="button" role="radio" aria-checked={look.font === id} className={look.font === id ? 'active' : ''} style={{ fontFamily: `'${css}', ${css}, sans-serif` }} onClick={() => paint({ font: id })}>
                    <span style={{ fontSize: 20 }} aria-hidden="true">
                      {isHe ? 'אבג' : 'Abc'}
                    </span>
                    {name}
                  </button>
                ))}
              </div>
            </div>

            <div className="look-two">
              <div className="a11y-group" role="radiogroup" aria-label={L('שפה', 'Language')}>
                <b>{L('שפה', 'Language')}</b>
                <div className="seg">
                  {(['he', 'en'] as const).map((l) => (
                    <button key={l} type="button" role="radio" aria-checked={lang === l} className={lang === l ? 'active' : ''} onClick={() => useStore.setState({ lang: l })}>
                      {l === 'he' ? 'עברית' : 'English'}
                    </button>
                  ))}
                </div>
              </div>
              {!phone && (
                <div className="a11y-group" role="radiogroup" aria-label={L('העורך נפתח ב', 'The editor opens in')}>
                  <b>{L('העורך נפתח ב', 'The editor opens in')}</b>
                  <div className="seg">
                    <button type="button" role="radio" aria-checked={!full} className={!full ? 'active' : ''} onClick={() => mode(false)}>
                      {L('תצוגה פשוטה', 'Simple view')}
                    </button>
                    <button type="button" role="radio" aria-checked={full} className={full ? 'active' : ''} onClick={() => mode(true)}>
                      {L('עורך מלא', 'Full editor')}
                    </button>
                  </div>
                </div>
              )}
            </div>

            <b className="a11y-sub">{L('נגישות', 'Accessibility')}</b>
            <Switch on={a.contrast} label={L('ניגודיות גבוהה', 'High contrast')} hint={L('טקסט חזק יותר וקווים ברורים', 'Stronger text and clearer lines')} onChange={(v) => set({ contrast: v })} />
            <Switch on={a.calm} label={L('פחות תנועה', 'Less motion')} hint={L('בלי אנימציות ומעברים בממשק', 'No animations or transitions in the interface')} onChange={(v) => set({ calm: v })} />
            <Switch on={a.big} label={L('כפתורים גדולים', 'Larger buttons')} hint={L('קל יותר ללחוץ, בעכבר ובמגע', 'Easier to press, with a mouse or by touch')} onChange={(v) => set({ big: v })} />
            <button type="button" className="pill" data-track="personalise.reset" onClick={() => (paint(DEFAULT_LOOK), set({ ...DEFAULT_A11Y }))}>
              <RotateCcw size={16} /> {L('להחזיר הכול לברירת המחדל', 'Back to the defaults')}
            </button>

            <b className="a11y-sub">{L('פרטיות', 'Privacy')}</b>
            <Switch
              on={measured}
              label={L('מדידת שימוש אנונימית', 'Anonymous usage measurement')}
              hint={L('על מה לוחצים ואיפה נתקעים. אף פעם לא הסרטונים, הטקסטים או השמות שלכם.', 'What gets clicked and where people get stuck. Never your videos, text or names.')}
              onChange={(v) => (setConsent(v ? 'yes' : 'no'), setMeasured(v))}
            />
            <button
              type="button"
              className="link-btn"
              data-track="privacy.forget"
              onClick={async () => {
                setMeasured(false);
                try {
                  await forgetMe();
                  useStore.getState().notify(L('נמחק כל מה שנמדד על הדפדפן הזה, והמדידה כבויה', 'Everything measured about this browser was deleted, and measuring is off'));
                } catch {
                  useStore.getState().notify(L('המדידה כבויה, אבל המחיקה לא הצליחה. נסו שוב בעוד רגע.', 'Measuring is off, but the deletion failed. Try again in a moment.'));
                }
              }}
            >
              {L('מחקו את כל מה שנמדד עליי', 'Delete everything measured about me')}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
