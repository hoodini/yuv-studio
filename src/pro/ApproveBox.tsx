// PRO: approve one clip for publishing. "Approve" alone lets the saved defaults decide (the anchor); when there are
// none it asks here, in place: which accounts, and now / the next free slot / a time.
import { ErrorNote } from '../components/ErrorNote';
import { Check, Loader2, Send } from 'lucide-react';
import { useState } from 'react';
import { type Account, type ApproveResult, approveClip, publishState, when } from './publishApi';
import './publish.css';

export interface ClipToPost {
  projectId: string;
  sourceId?: string;
  title: string;
  caption: string;
  hashtags: string[];
  cover?: string;
}

export function ApproveBox({ clip, he, onOpenCenter, chooseFirst }: { clip: ClipToPost; he: boolean; onOpenCenter?: () => void; chooseFirst?: boolean }) {
  const L = (h: string, e: string) => (he ? h : e);
  const [state, setState] = useState<'idle' | 'busy' | 'ask' | 'done' | 'error'>('idle');
  const [msg, setMsg] = useState('');
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [pick, setPick] = useState<string[]>([]);
  const [at, setAt] = useState<'now' | 'slot' | 'time'>('now');
  const [time, setTime] = useState('');
  const [slot, setSlot] = useState<string | null>(null);

  const show = (r: ApproveResult) => {
    if (r.ok) {
      setState('done');
      const soon = Date.parse(r.publishAt) - Date.now() < 120_000;
      setMsg(L(`אושר. יפורסם ${soon ? 'עכשיו' : when(r.publishAt, true)} ב: ${r.accounts.map((a) => a.label).join(', ')}${r.by === 'rules' ? ' (לפי ברירת המחדל)' : ''}`, `Approved. Posting ${soon ? 'now' : when(r.publishAt, false)} to: ${r.accounts.map((a) => a.label).join(', ')}${r.by === 'rules' ? ' (by your defaults)' : ''}`));
      return true;
    }
    return false;
  };
  const go = async (choice?: { accounts?: string[]; at?: string }) => {
    setState('busy');
    try {
      // chooseFirst: the person asked to pick where and when, so nothing is approved by the defaults before that.
      if (choice || !chooseFirst) {
        const { result } = await approveClip(clip, choice);
        if (show(result)) return;
      }
      const s = await publishState();
      const usable = s.accounts.filter((a) => !a.broken);
      setAccounts(usable);
      setPick((p) => (p.length ? p : usable.map((a) => a.id)));
      setSlot(s.nextSlot);
      setState('ask');
      setMsg(usable.length ? '' : L('עוד אין חשבון מחובר. מחברים במרכז הפרסום.', 'No account is connected yet. Connect one in the publishing center.'));
    } catch (e: any) {
      setState('error');
      setMsg(String(e.message || e));
    }
  };

  if (state === 'done')
    return (
      <p className="ap-box">
        <span className="ok">
          <Check size={14} /> {msg}
        </span>
      </p>
    );
  if (state === 'ask')
    return (
      <div className="ap-box">
        {msg ? (
          <>
            <span>{msg}</span>
            {onOpenCenter && (
              <button className="pill-ghost" onClick={onOpenCenter}>
                {L('למרכז הפרסום', 'Publishing center')}
              </button>
            )}
          </>
        ) : (
          <>
            <span>{L('לאן לפרסם?', 'Where to post?')}</span>
            <div className="row">
              {accounts.map((a) => (
                <label key={a.id} className="reel-check">
                  <input type="checkbox" checked={pick.includes(a.id)} onChange={(e) => setPick(e.target.checked ? [...pick, a.id] : pick.filter((x) => x !== a.id))} /> <span dir="auto">{a.label}</span>
                </label>
              ))}
            </div>
            <div className="row">
              <label className="reel-check">
                <input type="radio" checked={at === 'now'} onChange={() => setAt('now')} /> {L('עכשיו', 'Now')}
              </label>
              {slot && (
                <label className="reel-check">
                  <input type="radio" checked={at === 'slot'} onChange={() => setAt('slot')} /> {L(`בחלון הבא (${when(slot, true)})`, `Next slot (${when(slot, false)})`)}
                </label>
              )}
              <label className="reel-check">
                <input type="radio" checked={at === 'time'} onChange={() => setAt('time')} /> {L('בזמן אחר:', 'At:')}
              </label>
              {at === 'time' && <input type="datetime-local" value={time} onChange={(e) => setTime(e.target.value)} />}
            </div>
            <button className="pill-white" disabled={!pick.length || (at === 'time' && !time)} onClick={() => void go({ accounts: pick, at: at === 'now' ? 'now' : at === 'slot' ? slot! : new Date(time).toISOString() })}>
              <Send size={14} /> {L('לאשר ולפרסם', 'Approve and post')}
            </button>
          </>
        )}
      </div>
    );
  return (
    <>
      <button className="pill-white" onClick={() => void go()} disabled={state === 'busy'}>
        {state === 'busy' ? <Loader2 size={14} className="spin" /> : <Send size={14} />} {chooseFirst ? L('לבחור לאן ומתי', 'Choose where and when') : L('לאשר לפרסום', 'Approve to post')}
      </button>
      {state === 'error' && <ErrorNote error={msg} />}
    </>
  );
}
