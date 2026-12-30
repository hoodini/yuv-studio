// Connecting a service, wherever the need came up: one small window with the service, where its key is made, and one
// field. It checks the key before it says "connected". Opened by openSetup() (src/me.ts).
import { Check, ExternalLink, Loader2, Plug, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { useT } from '../i18n';
import { useMe, useReady } from '../me';
import { useStore } from '../store';
import { ErrorNote } from './ErrorNote';
import { VaultPick } from './VaultPick';

type What = 'ai' | 'transcription';
interface Provider {
  id: string;
  label: string;
  local: boolean;
  keyless: boolean;
  defaultModel: string;
  keyUrl: string;
  hasKey: boolean;
}

const STT = [
  { id: 'groq', label: 'Groq', keyUrl: 'https://console.groq.com/keys' },
  { id: 'openai', label: 'OpenAI', keyUrl: 'https://platform.openai.com/api-keys' },
  { id: 'elevenlabs', label: 'ElevenLabs', keyUrl: 'https://elevenlabs.io/app/settings/api-keys' },
];

export function Setup() {
  const [what, setWhat] = useState<What | null>(null);
  useEffect(() => {
    const on = (e: Event) => {
      const w = (e as CustomEvent<string>).detail;
      if (w === 'ai' || w === 'transcription') setWhat(w);
    };
    window.addEventListener('studio:setup', on);
    return () => window.removeEventListener('studio:setup', on);
  }, []);
  // A customer connects nothing: their studio's owner does.
  if (!what || !useMe.getState().owner) return null;
  return <SetupDialog key={what} what={what} onClose={() => setWhat(null)} />;
}

function SetupDialog({ what, onClose }: { what: What; onClose: () => void }) {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const [list, setList] = useState<Provider[]>([]);
  const [provider, setProvider] = useState(what === 'ai' ? 'anthropic' : 'groq');
  const [models, setModels] = useState<string[]>([]);
  const [model, setModel] = useState('');
  const [key, setKey] = useState('');
  const [state, setState] = useState<'' | 'busy' | 'model' | 'done'>('');
  const [error, setError] = useState('');
  const taken = async (p: string) => {
    if (p) setProvider(p);
    if (p && what === 'ai' && !list.find((x) => x.id === p)?.defaultModel) await pickModel();
    else await done();
  };
  useEffect(() => {
    if (what === 'ai')
      void fetch('/api/agent/settings')
        .then((r) => r.json())
        .then((s) => {
          setList((s.providers as Provider[]).filter((p) => !p.keyless && !p.local && p.keyUrl));
          if (s.providers.some((p: Provider) => p.id === s.provider && !p.keyless && !p.local && p.keyUrl)) setProvider(s.provider);
        })
        .catch((e) => setError(String(e.message || e)));
  }, [what]);
  const opts = what === 'ai' ? list : STT;
  const cur = opts.find((p) => p.id === provider);
  const saved = !!list.find((p) => p.id === provider)?.hasKey;

  const done = async () => {
    await useReady.getState().refresh();
    window.dispatchEvent(new Event('studio:connected'));
    setState('done');
  };
  const put = async (body: Record<string, unknown>) => {
    const r = await fetch('/api/agent/settings', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || r.statusText);
    return d;
  };
  const pickModel = async () => {
    const r = await fetch('/api/agent/models');
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || r.statusText);
    setModels(d);
    setModel(d[0] || '');
    setState('model');
  };
  const connect = async () => {
    setError('');
    setState('busy');
    try {
      if (what === 'transcription') {
        // "Automatic" stays automatic: this computer when it can, and the service otherwise.
        await api.saveSettings({ transcription: { engine: 'auto', provider, model: '', ...(key.trim() ? { apiKey: key.trim() } : {}) } });
        return await done();
      }
      await put({ provider, model: '', ...(key.trim() ? { key: key.trim() } : {}) });
      // The list of models is the check: it is answered only to a key that works.
      const r = await fetch('/api/agent/models');
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || r.statusText);
      if (list.find((p) => p.id === provider)?.defaultModel) return await done();
      setModels(d);
      setModel(d[0] || '');
      setState('model');
    } catch (e: any) {
      setState('');
      setError(String(e.message || e));
    }
  };
  const chooseModel = async () => {
    setState('busy');
    try {
      await put({ model });
      await done();
    } catch (e: any) {
      setState('model');
      setError(String(e.message || e));
    }
  };

  const title = what === 'ai' ? L('לחבר AI לסטודיו', 'Connect an AI to the studio') : L('לחבר תמלול', 'Connect transcription');
  return (
    <div className="scrim top" onPointerDown={(e) => e.target === e.currentTarget && state !== 'busy' && onClose()}>
      <div className="dialog setup" role="dialog" aria-modal="true" aria-label={title}>
        <header>
          <h2>
            <Plug size={20} /> {title}
          </h2>
          <button className="icon-btn sm" onClick={onClose} aria-label={L('סגירה', 'Close')}>
            <X size={18} />
          </button>
        </header>
        {state === 'done' ? (
          <>
            <p className="setup-ok">
              <Check size={22} /> {L('מחובר. אפשר להמשיך מאיפה שעצרת.', 'Connected. Carry on from where you stopped.')}
            </p>
            <button className="pill strong" onClick={onClose}>
              {L('להמשיך', 'Continue')}
            </button>
          </>
        ) : (
          <>
            <p className="hint">{what === 'ai' ? L('ה-AI קורא את מה שנאמר בסרטון ומחליט איך לערוך. התשלום על השימוש הוא ישירות אצל השירות שתבחרו.', 'The AI reads what is said in the video and decides how to edit. Its use is paid directly to the service you choose.') : L('תמלול הופך את הדיבור לטקסט: ממנו נעשים הכתוביות והקליפים. השמע נשלח לשירות שתבחרו.', 'Transcription turns speech into text: captions and clips are made from it. The sound is sent to the service you choose.')}</p>
            {state !== 'model' && <VaultPick what={what} onConnected={taken} />}
            <div className="setup-step">
              <b>{L('1. באיזה שירות?', '1. Which service?')}</b>
              <div className="chip-row wrap" role="radiogroup" aria-label={L('שירות', 'Service')}>
                {opts.map((p) => (
                  <button key={p.id} role="radio" aria-checked={provider === p.id} className={`chip-btn${provider === p.id ? ' active' : ''}`} onClick={() => (setProvider(p.id), setState(''), setError(''))}>
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
            <label className="setup-step">
              <b>{L('2. מפתח: סיסמה ארוכה שהשירות נותן לכם', '2. The key: a long password the service gives you')}</b>
              {cur?.keyUrl && (
                <a className="link-btn" href={cur.keyUrl} target="_blank" rel="noreferrer">
                  {L(`לפתוח את הדף של ${cur.label} שבו יוצרים אותו`, `Open the ${cur.label} page where it is made`)} <ExternalLink size={14} />
                </a>
              )}
              <input className="text-input" type="password" dir="ltr" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder={saved ? L('כבר שמור. אפשר להחליף', 'Already saved. You can replace it') : L('להדביק כאן', 'Paste it here')} />
            </label>
            {state === 'model' && (
              <label className="setup-step">
                <b>{L('3. איזה מודל', '3. Which model')}</b>
                <select value={model} onChange={(e) => setModel(e.target.value)}>
                  {models.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </label>
            )}
            {error && <ErrorNote error={error} />}
            <button className="pill strong" disabled={state === 'busy' || (state === 'model' ? !model : !key.trim() && !saved)} onClick={() => void (state === 'model' ? chooseModel() : connect())}>
              {state === 'busy' ? <Loader2 className="spin" size={16} /> : <Check size={16} />} {state === 'busy' ? L('בודק…', 'Checking…') : L('לחבר', 'Connect')}
            </button>
            <p className="hint">{L('המפתח נשמר במחשב שמריץ את הסטודיו, ולא מוצג שוב.', 'The key is kept on the computer that runs the studio and is not shown again.')}</p>
          </>
        )}
      </div>
    </div>
  );
}

/** Before any work: what is missing for the studio to work, with the way to connect it. Nothing when all is well. */
export function ReadyNote({ need = ['transcription', 'ai'] }: { need?: ('ai' | 'transcription')[] }) {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const { ready, refresh } = useReady();
  const { owner, loaded } = useMe();
  useEffect(() => void refresh(), []);
  if (!ready || !loaded) return null;
  const missing = need.filter((n) => !ready[n] && !(n === 'transcription' && ready.checking));
  if (!missing.length) return null;
  return (
    <div className="ready-note" role="status">
      <Plug size={20} aria-hidden="true" />
      <div>
        <b>{owner ? L('עוד צעד אחד לפני שמתחילים', 'One step before you start') : L('הסטודיו שלכם עוד בהכנה', 'Your studio is still being prepared')}</b>
        <p>
          {!owner
            ? L('אפשר להעלות ולחתוך כבר עכשיו. לעריכה האוטומטית כתבו למי שפתח לכם את הסטודיו.', 'You can upload and cut already. For automatic editing, write to whoever opened the studio for you.')
            : missing.length === 2
              ? L('הסטודיו עוד לא מחובר לתמלול ול-AI, ולכן עוד לא יכול לערוך לבד. אפשר להעלות ולחתוך ידנית.', 'The studio is not connected to transcription and AI yet, so it cannot edit on its own. You can upload and cut by hand.')
              : missing[0] === 'ai'
                ? L('הסטודיו עוד לא מחובר ל-AI, ולכן לא עורך לבד. יש לכם Claude, Codex או סוכן אחר? מעתיקים לו את הבקשה והוא עורך כאן, בלי מפתח.', 'The studio is not connected to an AI yet, so it does not edit on its own. You have Claude, Codex or another agent? Copy the request to it and it edits here, no key needed.')
                : L('הסטודיו עוד לא מחובר לתמלול, ולכן עוד לא יכול להכין כתוביות וקליפים.', 'The studio is not connected to transcription yet, so it cannot make captions and clips.')}
        </p>
        {owner && (
          <div className="err-do">
            {missing.map((m) => (
              <button key={m} className={m === 'ai' ? 'pill' : 'pill strong'} onClick={() => window.dispatchEvent(new CustomEvent('studio:setup', { detail: m }))}>
                {m === 'ai' ? L('לחבר AI', 'Connect an AI') : L('לחבר תמלול', 'Connect transcription')}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
