// The owner's side of customer logins (server/members.ts): give a customer their own private entrance, send them the
// link, renew it or close it. A customer sees their own projects and nothing else.
import { Check, Copy, KeyRound, Loader2, RotateCcw, Trash2, UserPlus, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useT } from '../i18n';
import { ErrorNote } from './ErrorNote';

export interface MemberRow {
  id: string;
  name: string;
  brandId?: string;
  email: string;
  projects: number;
  lastSeen: string | null;
}
export const membersApi = async <T,>(method: string, url: string, body?: unknown): Promise<T> => {
  const r = await fetch(url, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j as T;
};

export function Members() {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const [list, setList] = useState<MemberRow[] | null>(null);
  const [brands, setBrands] = useState<{ id: string; name: string }[]>([]);
  const [form, setForm] = useState<{ name: string; email: string; brandId: string } | null>(null);
  const [link, setLink] = useState<{ name: string; url: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = () =>
    membersApi<MemberRow[]>('GET', '/api/members')
      .then(setList)
      .catch((e) => setError(e.message));
  useEffect(() => {
    void load();
    void membersApi<{ id: string; name: string }[]>('GET', '/api/brands').then(setBrands, () => {});
  }, []);
  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      await load();
    } catch (e: any) {
      setError(String(e.message || e));
    } finally {
      setBusy(false);
    }
  };
  // After the # so the code never travels in a request line or lands in a log.
  const show = (m: { name: string; code: string }) => (setCopied(false), setLink({ name: m.name, url: `${location.origin}/login#${m.code}` }));
  const local = /^(localhost|127\.|\[::1\])/.test(location.host);
  return (
    <section className="members">
      <div className="db-head">
        <h3>
          <KeyRound size={18} /> {L('כניסה פרטית ללקוח', "A customer's private entrance")}
        </h3>
        {!form && (
          <button className="pill" onClick={() => (setForm({ name: '', email: '', brandId: '' }), setLink(null))}>
            <UserPlus size={16} /> {L('לפתוח כניסה', 'Open one')}
          </button>
        )}
      </div>
      <p className="hint">{L('כל לקוח נכנס בקישור משלו ורואה רק את הסרטונים שלו. את שלך ושל לקוחות אחרים הוא לא רואה.', 'Each customer enters with their own link and sees only their videos, never yours or another customer’s.')}</p>
      {error && <ErrorNote error={error} />}
      {link && (
        <div className="member-link" role="status">
          <b>{L(`הקישור של ${link.name}. הוא מוצג פעם אחת, אז העתיקו עכשיו:`, `${link.name}'s link. It is shown once, so copy it now:`)}</b>
          <div className="replace-row">
            <input className="text-input" dir="ltr" readOnly value={link.url} onFocus={(e) => e.currentTarget.select()} aria-label={L('הקישור האישי', 'The personal link')} />
            <button
              className="pill strong"
              onClick={() =>
                void navigator.clipboard?.writeText(link.url).then(
                  () => setCopied(true),
                  () => {},
                )
              }
            >
              {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? L('הועתק', 'Copied') : L('העתקה', 'Copy')}
            </button>
          </div>
          <p className="hint">{L('מי שהקישור אצלו נכנס בתור הלקוח. שולחים אותו רק אליו.', 'Whoever holds the link enters as this customer. Send it only to them.')}</p>
          {local && <p className="hint warn">{L('הסטודיו פתוח עכשיו מהמחשב הזה. כדי שהקישור יעבוד מבחוץ, פותחים כניסה מהכתובת של הסטודיו באינטרנט.', 'The studio is open from this computer now. For a link that works outside, open the entrance from the studio’s internet address.')}</p>}
        </div>
      )}
      {form && (
        <form
          className="member-form"
          onSubmit={(e) => {
            e.preventDefault();
            void act(async () => {
              show(await membersApi('POST', '/api/members', form));
              setForm(null);
            });
          }}
        >
          <label>
            <span>{L('שם הלקוח', "The customer's name")}</span>
            <input className="text-input" dir="auto" required autoFocus maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </label>
          <label>
            <span>{L('העיצוב שלו (לא חובה)', 'Their look (optional)')}</span>
            <select value={form.brandId} onChange={(e) => setForm({ ...form, brandId: e.target.value, name: form.name || brands.find((b) => b.id === e.target.value)?.name || '' })}>
              <option value="">{L('בלי', 'None')}</option>
              {brands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>{L('מייל, אם הוא נכנס דרך Cloudflare Access (לא חובה)', 'Email, if they sign in through Cloudflare Access (optional)')}</span>
            <input className="text-input" dir="ltr" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </label>
          <div className="err-do">
            <button className="pill strong" disabled={busy || !form.name.trim()}>
              {busy && <Loader2 className="spin" size={15} />} {L('ליצור קישור', 'Make the link')}
            </button>
            <button type="button" className="pill" onClick={() => setForm(null)}>
              <X size={15} /> {L('ביטול', 'Cancel')}
            </button>
          </div>
        </form>
      )}
      {list && list.length > 0 && (
        <ul className="member-list">
          {list.map((m) => (
            <li key={m.id}>
              <span>
                <b dir="auto">{m.name}</b>
                <small>
                  {L(`${m.projects} סרטונים`, `${m.projects} videos`)} · {m.lastSeen ? L(`נכנס לאחרונה ${new Date(m.lastSeen).toLocaleDateString('he-IL')}`, `last in ${new Date(m.lastSeen).toLocaleDateString('en-GB')}`) : L('עוד לא נכנס', 'not in yet')}
                  {m.email ? ` · ${m.email}` : ''}
                </small>
              </span>
              <button
                className="pill sm"
                disabled={busy}
                onClick={() => confirm(L(`ליצור קישור חדש ל${m.name}? הקישור הקודם יפסיק לעבוד.`, `Make a new link for ${m.name}? The old one stops working.`)) && void act(async () => show(await membersApi('POST', `/api/members/${m.id}/renew`)))}
              >
                <RotateCcw size={14} /> {L('קישור חדש', 'New link')}
              </button>
              <button
                className="icon-btn sm"
                disabled={busy}
                aria-label={L(`לסגור את הכניסה של ${m.name}`, `Close ${m.name}'s entrance`)}
                title={L('לסגור את הכניסה', 'Close the entrance')}
                onClick={() => confirm(L(`לסגור את הכניסה של ${m.name}? הסרטונים שלו נשארים אצלך.`, `Close ${m.name}'s entrance? Their videos stay with you.`)) && void act(async () => void (await membersApi('DELETE', `/api/members/${m.id}`)))}
              >
                <Trash2 size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The window of its own, for the edition without the dashboard. */
export function MembersDialog({ onClose }: { onClose: () => void }) {
  const { isHe } = useT();
  return (
    <div className="scrim" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog wide" role="dialog" aria-modal="true" aria-label={isHe ? 'לקוחות' : 'Customers'}>
        <header>
          <h2>{isHe ? 'לקוחות' : 'Customers'}</h2>
          <button className="icon-btn sm" onClick={onClose} aria-label={isHe ? 'סגירה' : 'Close'}>
            <X size={18} />
          </button>
        </header>
        <Members />
      </div>
    </div>
  );
}
