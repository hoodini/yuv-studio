// A failure as a person should meet it: what happened and what to do in one sentence, the button that does it, and
// the technical text folded under "details" (shared/errors.ts).
import { CircleAlert, ExternalLink } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { friendly } from '../../shared/errors';
import { useT } from '../i18n';
import { openSetup, useMe } from '../me';

export function ErrorNote({ error, onRetry, jump }: { error: unknown; onRetry?: () => void; /** Bring it into view when it appears (a phone screen hides what is below). */ jump?: boolean }) {
  const { isHe } = useT();
  const member = !useMe((s) => s.owner);
  const ref = useRef<HTMLDivElement>(null);
  const f = friendly(error, isHe, member);
  useEffect(() => {
    if (jump) ref.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [f.text, jump]);
  const fix = f.fix;
  return (
    <div className="err-note" role="alert" ref={ref}>
      <CircleAlert size={20} aria-hidden="true" />
      <div>
        <p dir="auto">{f.text}</p>
        {(fix && fix !== 'retry') || onRetry || f.page ? (
          <div className="err-do">
            {fix && fix !== 'retry' && (
              <button className="pill strong" onClick={() => openSetup(fix)}>
                {fix === 'ai' ? (isHe ? 'לחבר AI' : 'Connect an AI') : fix === 'transcription' ? (isHe ? 'לחבר תמלול' : 'Connect transcription') : isHe ? 'לבחור קול' : 'Choose a voice'}
              </button>
            )}
            {f.page && (
              <a className="pill" href={f.page.url} target="_blank" rel="noreferrer">
                {f.page.kind === 'credit' ? (isHe ? `לחשבון ב-${f.page.label}` : `Open the ${f.page.label} account`) : isHe ? `למפתחות של ${f.page.label}` : `Open ${f.page.label} keys`} <ExternalLink size={16} />
              </a>
            )}
            {onRetry && (
              <button className="pill" onClick={onRetry}>
                {isHe ? 'לנסות שוב' : 'Try again'}
              </button>
            )}
          </div>
        ) : null}
        {f.details && !member && (
          <details>
            <summary>{isHe ? 'פרטים' : 'Details'}</summary>
            <pre dir="ltr">{f.details}</pre>
          </details>
        )}
      </div>
    </div>
  );
}
