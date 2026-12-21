// Asks once whether the studio may measure how it is used (src/analytics.ts). Nothing is sent before a yes, and a no
// is final until the person changes it in the settings. Says plainly what is and is never collected (docs/PRIVACY.md).
import { BarChart3 } from 'lucide-react';
import { useState } from 'react';
import { consent, setConsent, track } from './analytics';
import { useT } from './i18n';

export function ConsentBanner() {
  const { isHe: H } = useT();
  const [asked, setAsked] = useState(() => consent() !== null);
  const [more, setMore] = useState(false);
  if (asked) return null;
  const answer = (v: 'yes' | 'no') => {
    setConsent(v);
    if (v === 'yes') track('view', { screen: location.search.includes('project=') ? 'editor' : 'home' });
    setAsked(true);
  };
  return (
    <div className="consent" role="dialog" aria-label={H ? 'מדידת שימוש' : 'Usage measurement'} dir={H ? 'rtl' : 'ltr'}>
      <BarChart3 size={18} aria-hidden />
      <div className="consent-text">
        <b>{H ? 'תעזרו לנו לשפר את הסטודיו?' : 'Help us make the studio better?'}</b>
        <span>
          {H
            ? 'נמדוד בעילום שם על מה לוחצים ואיפה נתקעים. אף פעם לא את הסרטונים, הטקסטים או השמות שלכם, ובלי שום צד שלישי.'
            : 'We count, anonymously, what gets clicked and where people get stuck. Never your videos, text or names, and no third party.'}
        </span>
        {more && (
          <ul>
            {(H
              ? ['מזהה אקראי שנוצר בדפדפן, לא קשור לחשבון', 'מסכים, לחיצות (לפי מזהה הכפתור, לא הטקסט עליו), שגיאות', 'השלבים עד סרטון מוכן, והאגודל אחרי עריכה אוטומטית', 'סוג מכשיר, שפה, מדינה. נמחק אחרי 180 יום', 'בהתקנה מקומית: נשאר במחשב שלכם בלבד']
              : ['A random id made in this browser, tied to no account', 'Screens, clicks (by button id, never its text), errors', 'The steps to a finished video, and your thumbs after an automatic edit', 'Device type, language, country. Deleted after 180 days', 'On a local install: it stays on your computer only']
            ).map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        )}
      </div>
      <div className="consent-actions">
        {!more && (
          <button className="link-btn" onClick={() => setMore(true)}>
            {H ? 'מה בדיוק?' : 'What exactly?'}
          </button>
        )}
        <button className="pill-ghost" data-track="consent.no" onClick={() => answer('no')}>
          {H ? 'לא, תודה' : 'No, thanks'}
        </button>
        <button className="pill-white" data-track="consent.yes" onClick={() => answer('yes')}>
          {H ? 'כן, אפשר' : 'Yes, fine'}
        </button>
      </div>
    </div>
  );
}
