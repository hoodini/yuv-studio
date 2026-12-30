// "Find a key in my vault": looks in the owner's Infisical, shows what was found and whether it works, and connects
// the one they approve (server/vault.ts). Only names reach this screen, never a key. Nothing shows without a vault.
import { Check, KeyRound, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useT } from '../i18n';
import { useMe } from '../me';
import { ErrorNote } from './ErrorNote';

interface Found {
  id: string;
  provider: string;
  label: string;
  name: string;
  where: string;
  test: 'works' | 'rejected' | 'no-credit' | 'unknown';
}

export function VaultPick({ what, onConnected }: { what: 'ai' | 'transcription' | 'voice'; onConnected: (provider: string) => unknown }) {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const owner = useMe((s) => s.owner);
  const [ready, setReady] = useState(false);
  const [found, setFound] = useState<Found[] | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (owner)
      void fetch('/api/vault')
        .then((r) => r.json())
        .then((d) => setReady(!!d.ready))
        .catch(() => {});
  }, [owner]);
  if (!ready || !owner) return null;
  const post = async (url: string, body: unknown) => {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || r.statusText);
    return d;
  };
  const run = async (id: string, fn: () => Promise<unknown>) => {
    setError('');
    setBusy(id);
    try {
      await fn();
    } catch (e: any) {
      setError(String(e.message || e));
    }
    setBusy('');
  };
  const look = () => run('find', async () => setFound((await post('/api/vault/find', { what })).found));
  const take = (f: Found) => run(f.id, async () => onConnected((await post('/api/vault/connect', { id: f.id, what })).provider));
  return (
    <div className="setup-vault">
      {!found && (
        <>
          <button className="pill strong" disabled={!!busy} onClick={() => void look()}>
            {busy ? <Loader2 className="spin" size={16} /> : <KeyRound size={16} />} {busy ? L('מחפש ובודק…', 'Looking and checking…') : L('למצוא לי מפתח בכספת Infisical', 'Find a key in my Infisical vault')}
          </button>
          <p className="hint">{L('הסטודיו יחפש לפי שמות, ישאל כל שירות אם המפתח שלו עובד, ויחבר רק את מה שתאשרו. המפתחות לא מוצגים ולא נשמרים בקובץ.', 'The studio looks by name, asks each service whether its key works, and connects only what you approve. Keys are not shown and not saved to a file.')}</p>
        </>
      )}
      {!!found?.length && (
        <>
          <b>{found.some((f) => f.test === 'works') ? L('נמצאו בכספת. במה להשתמש?', 'Found in the vault. Which one to use?') : L('נמצאו מפתחות, אבל אף אחד מהם לא עובד כרגע', 'Keys were found, but none of them works right now')}</b>
          <ul>
            {found.map((f) => (
              <li key={f.id}>
                <span>
                  <b>{f.label}</b>
                  <small dir="ltr">
                    {f.name} · {f.where}
                  </small>
                </span>
                {f.test === 'works' || f.test === 'unknown' ? (
                  <button className={`pill sm${f.test === 'works' ? ' strong' : ''}`} disabled={!!busy} onClick={() => void take(f)}>
                    {busy === f.id ? <Loader2 className="spin" size={14} /> : <Check size={14} />} {f.test === 'works' ? L('עובד. לחבר', 'Works. Connect') : L('לא ידוע. לנסות', 'Not sure. Try')}
                  </button>
                ) : (
                  <em>{f.test === 'rejected' ? L('לא עובד', 'Refused') : L('נגמר התקציב', 'No credit')}</em>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {found && !found.length && <p className="hint">{L('אין בכספת מפתח שמתאים לכאן.', 'There is no fitting key in the vault.')}</p>}
      {found && what === 'ai' && !found.some((f) => f.test === 'works') && <WithoutKey onConnected={() => onConnected('')} />}
      {error && <ErrorNote error={error} />}
      <p className="setup-or">{L('או להדביק מפתח בעצמכם', 'or paste a key yourself')}</p>
    </div>
  );
}

/** No key anywhere: a program the owner is already signed in to on this computer can do the thinking. */
function WithoutKey({ onConnected }: { onConnected: () => unknown }) {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const [s, setS] = useState<{ think: string; thinkers: { id: string; label: string }[] } | null>(null);
  useEffect(() => {
    void fetch('/api/agent/settings')
      .then((r) => r.json())
      .then(setS)
      .catch(() => {});
  }, []);
  if (!s?.thinkers?.length) return null;
  const now = s.thinkers.find((t) => t.id === s.think);
  if (now) return <p className="hint">{L(`העריכה האוטומטית, התרגום והבדיקות כבר עובדים דרך ${now.label}, בלי מפתח. מפתח נחוץ רק לצ׳אט עם הסוכן.`, `Automatic edits, translation and checks already work through ${now.label}, without a key. Only the chat with the agent needs one.`)}</p>;
  const use = async (id: string) => {
    const r = await fetch('/api/agent/settings', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ think: id }) });
    if (r.ok) onConnected();
  };
  return (
    <>
      <p className="hint">{L('אפשר גם בלי מפתח: תוכנה שכבר מחוברת במחשב הזה תעשה את העריכה האוטומטית.', 'It also works without a key: a program already signed in on this computer can do the automatic edits.')}</p>
      <div className="chip-row wrap">
        {s.thinkers.map((t) => (
          <button key={t.id} className="pill" onClick={() => void use(t.id)}>
            {L(`לעבוד דרך ${t.label}`, `Work through ${t.label}`)}
          </button>
        ))}
      </div>
    </>
  );
}
