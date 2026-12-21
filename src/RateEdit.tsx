// After an automatic edit: a quiet thumbs up / down, and on a down, what was wrong (one tap). This is how the studio
// learns when people are happy with what it made. Shown only to people who agreed to measuring (src/analytics.ts);
// the answer is a feature name and a reason id, never the video.
import { ThumbsDown, ThumbsUp, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { consent, track } from './analytics';
import { useT } from './i18n';

/** Ask for a rating of a feature's result (call it when the result is ready). */
export const askRating = (feature: string) => window.dispatchEvent(new CustomEvent('studio:rate', { detail: feature }));

const REASONS: [string, string, string][] = [
  ['pace', 'הקצב', 'The pace'],
  ['cuts', 'החיתוכים', 'The cuts'],
  ['missing', 'חסר משהו חשוב', 'Something important is missing'],
  ['hook', 'הפתיחה', 'The opening'],
  ['captions', 'הכתוביות', 'The captions'],
  ['framing', 'המסגור / הפנים', 'Framing / the face'],
  ['music', 'המוזיקה', 'The music'],
  ['look', 'העיצוב', 'The look'],
  ['slow', 'לקח יותר מדי זמן', 'It took too long'],
  ['other', 'משהו אחר', 'Something else'],
];

export function RateEdit() {
  const { isHe: H } = useT();
  const [feature, setFeature] = useState('');
  const [step, setStep] = useState<'ask' | 'why' | 'thanks'>('ask');
  useEffect(() => {
    const on = (e: Event) => {
      if (consent() !== 'yes') return;
      setFeature(String((e as CustomEvent).detail || 'auto_edit'));
      setStep('ask');
    };
    window.addEventListener('studio:rate', on);
    return () => window.removeEventListener('studio:rate', on);
  }, []);
  useEffect(() => {
    if (step !== 'thanks') return;
    const t = setTimeout(() => setFeature(''), 1800);
    return () => clearTimeout(t);
  }, [step]);
  if (!feature) return null;
  const rate = (value: 'up' | 'down', reason?: string) => {
    track('rating', { feature, value, ...(reason ? { reason } : {}) });
    setStep(value === 'down' && !reason ? 'why' : 'thanks');
  };
  return (
    <div className="rate-edit" role="dialog" aria-label={H ? 'דירוג העריכה' : 'Rate the edit'} dir={H ? 'rtl' : 'ltr'}>
      {step === 'ask' && (
        <>
          <span>{H ? 'איך יצאה העריכה האוטומטית?' : 'How did the automatic edit come out?'}</span>
          <button className="icon-btn" data-track="rating.up" onClick={() => rate('up')} aria-label={H ? 'טוב' : 'Good'}>
            <ThumbsUp size={18} />
          </button>
          <button className="icon-btn" data-track="rating.down" onClick={() => rate('down')} aria-label={H ? 'לא טוב' : 'Not good'}>
            <ThumbsDown size={18} />
          </button>
        </>
      )}
      {step === 'why' && (
        <div className="rate-why">
          <span>{H ? 'מה לא עבד?' : 'What did not work?'}</span>
          <div>
            {REASONS.map(([id, he, en]) => (
              <button key={id} className="chip" data-track={`rating.reason.${id}`} onClick={() => rate('down', id)}>
                {H ? he : en}
              </button>
            ))}
          </div>
        </div>
      )}
      {step === 'thanks' && <span>{H ? 'תודה, זה עוזר לנו לשפר.' : 'Thanks, that helps us improve.'}</span>}
      {step !== 'thanks' && (
        <button className="mini" onClick={() => setFeature('')} aria-label={H ? 'סגירה' : 'Close'}>
          <X size={14} />
        </button>
      )}
    </div>
  );
}
