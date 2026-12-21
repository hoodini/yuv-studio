// The Accessibility button and its panel: text size (four steps), high contrast, less motion, larger buttons.
// Everything applies at once and is remembered in this browser (src/a11y.ts).
import { useEffect, useRef, useState } from 'react';
import { Accessibility, X } from 'lucide-react';
import { type A11y, TEXT_SIZES, loadA11y, saveA11y } from '../a11y';
import { consent, forgetMe, setConsent } from '../analytics';
import { useT } from '../i18n';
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

export function A11yButton({ className = 'pill' }: { className?: string }) {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const [open, setOpen] = useState(false);
  const [a, setA] = useState<A11y>(loadA11y);
  const [measured, setMeasured] = useState(() => consent() === 'yes');
  const first = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const set = (patch: Partial<A11y>) => {
    const next = { ...a, ...patch };
    setA(next);
    saveA11y(next);
  };
  useEffect(() => {
    if (!open) return;
    // The banner or another tab may have changed it since this panel was made.
    setMeasured(consent() === 'yes');
    first.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && (setOpen(false), opener.current?.focus());
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const names = [L('קטן', 'Small'), L('רגיל', 'Regular'), L('גדול', 'Large'), L('גדול מאוד', 'Very large')];
  return (
    <>
      <button ref={opener} className={className} onClick={() => setOpen(true)} aria-haspopup="dialog" title={L('נגישות וגודל טקסט', 'Accessibility and text size')}>
        <Accessibility size={className === 'nav' ? 22 : 16} /> <span>{L('נגישות', 'Accessibility')}</span>
      </button>
      {open && (
        <div className="scrim" onPointerDown={(e) => e.target === e.currentTarget && setOpen(false)}>
          <div className="dialog a11y-dialog" role="dialog" aria-modal="true" aria-label={L('נגישות וגודל טקסט', 'Accessibility and text size')}>
            <header>
              <h2>
                <Accessibility size={20} /> {L('נגישות וגודל טקסט', 'Accessibility and text size')}
              </h2>
              <button className="icon-btn sm" onClick={() => setOpen(false)} aria-label={L('סגירה', 'Close')}>
                <X size={18} />
              </button>
            </header>
            <div className="a11y-group" role="radiogroup" aria-label={L('גודל הטקסט', 'Text size')}>
              <b>{L('גודל הטקסט', 'Text size')}</b>
              <div className="a11y-sizes">
                {TEXT_SIZES.map((s, i) => (
                  <button key={s} ref={i === 0 ? first : undefined} type="button" role="radio" aria-checked={a.text === s} className={a.text === s ? 'active' : ''} onClick={() => set({ text: s })}>
                    <span style={{ fontSize: `${14 + i * 4}px` }} aria-hidden="true">
                      {isHe ? 'א' : 'A'}
                    </span>
                    {names[i]}
                  </button>
                ))}
              </div>
            </div>
            <Switch on={a.contrast} label={L('ניגודיות גבוהה', 'High contrast')} hint={L('טקסט בהיר יותר וקווים ברורים', 'Brighter text and clearer lines')} onChange={(v) => set({ contrast: v })} />
            <Switch on={a.calm} label={L('פחות תנועה', 'Less motion')} hint={L('בלי אנימציות ומעברים בממשק', 'No animations or transitions in the interface')} onChange={(v) => set({ calm: v })} />
            <Switch on={a.big} label={L('כפתורים גדולים', 'Larger buttons')} hint={L('קל יותר ללחוץ, בעכבר ובמגע', 'Easier to press, with a mouse or by touch')} onChange={(v) => set({ big: v })} />
            <p className="hint">{L('ההגדרות נשמרות בדפדפן הזה. הטקסט שבתוך הסרטון עצמו לא משתנה.', 'The settings are kept in this browser. The text inside the video itself does not change.')}</p>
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
