// The same request, ready to paste into an AI agent the person already has (Claude, Codex, Copilot...). It needs no
// API key, and nothing is typed twice (Yuval, 30.12.2026: the key failed and there was no way to pass the request on).
import { Check, Copy, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { copyText } from '../clipboard';
import { useT } from '../i18n';
import { useMe } from '../me';
import { playback } from '../playback';
import { flushSave, useStore } from '../store';
import { ErrorNote } from './ErrorNote';

export function CopyForAgent({ projectId, request, main, onCopied }: { projectId: string | (() => Promise<string>); request: string; /** The way to go on, not a side option. */ main?: boolean; onCopied?: () => void }) {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const owner = useMe((s) => s.owner);
  const [state, setState] = useState<'' | 'busy' | 'done' | 'byhand'>('');
  const [prompt, setPrompt] = useState('');
  const [error, setError] = useState('');
  // Other words need copying again.
  useEffect(() => setState((s) => (s === 'busy' ? s : '')), [request]);
  // Sending work to an agent belongs to whoever runs the studio.
  if (!owner) return null;
  const copy = async () => {
    setState('busy');
    setError('');
    try {
      const id = typeof projectId === 'string' ? projectId : await projectId();
      const here = useStore.getState().project?.id === id;
      if (here) await flushSave();
      const r = await fetch(`/api/projects/${id}/handoff`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ agent: 'any', how: 'copy', request, ...(here ? { playhead: playback.time, selection: useStore.getState().selection } : {}) }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || r.statusText);
      setPrompt(d.prompt);
      setState((await copyText(d.prompt)) ? 'done' : 'byhand');
      window.dispatchEvent(new Event('studio-handoff'));
      onCopied?.();
    } catch (e: any) {
      setState('');
      setError(String(e?.message || e));
    }
  };
  return (
    <div className={`copy-agent${main ? ' main' : ''}`}>
      <button type="button" className={main ? 'pill strong' : 'pill'} data-track="agent.copy" disabled={!request.trim() || state === 'busy'} onClick={() => void copy()}>
        {state === 'busy' ? <Loader2 className="spin" size={18} /> : state === 'done' ? <Check size={18} /> : <Copy size={18} />}
        {state === 'done' ? L('הועתק', 'Copied') : L('להעתיק ל-Claude או לסוכן אחר', 'Copy for Claude or another agent')}
      </button>
      {main && !state && <small>{L('בלי מפתח ובלי לכתוב שוב. מדביקים אצל הסוכן, והוא עורך את הסרטון הזה כאן.', 'No key, and nothing to type again. Paste it to your agent, and it edits this video here.')}</small>}
      {(state === 'done' || state === 'byhand') && (
        <>
          <small role="status">{state === 'done' ? L('עכשיו מדביקים ב-Claude, Codex, Copilot או סוכן אחר ושולחים. השינויים יופיעו כאן.', 'Now paste it in Claude, Codex, Copilot or another agent and send. The changes show up here.') : L('הדפדפן לא נתן להעתיק. מסמנים את הטקסט ומעתיקים:', 'The browser did not allow copying. Select the text and copy it:')}</small>
          {state === 'byhand' && <textarea readOnly dir="auto" rows={4} value={prompt} onFocus={(e) => e.currentTarget.select()} aria-label={L('ההנחיה להעתקה', 'The prompt to copy')} />}
        </>
      )}
      {error && <ErrorNote error={error} />}
    </div>
  );
}
