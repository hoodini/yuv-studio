// PRO: the publishing center. Connect the networks (directly, with your own developer apps), set what happens after
// you approve a clip (the default accounts and timing: the anchor), pair the Telegram bot, and follow the queue.
// Nothing is ever published without approval.
import { Bot, Check, Clock, Download, ExternalLink, Link2, Loader2, Plus, RotateCcw, Send, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { projectDuration } from '../../shared/types';
import { PostLinks } from '../components/PostLinks';
import { ErrorNote } from '../components/ErrorNote';
import { useT } from '../i18n';
import { useStore } from '../store';
import { ApproveBox } from './ApproveBox';
import { type BotState, botState, call, DAYS_EN, DAYS_HE, type PublishState, publishState, type Rules, when } from './publishApi';
import './publish.css';

const STATUS_HE: Record<string, string> = { 'awaiting-approval': 'מחכה לאישור', 'needs-targets': 'צריך לבחור לאן ומתי', approved: 'מאושר, בתור', done: 'פורסם', partly: 'פורסם חלקית', failed: 'נכשל', cancelled: 'בוטל', pending: 'בתור', running: 'מתפרסם עכשיו', scheduled: 'מתוזמן ברשת' };
const STATUS_EN: Record<string, string> = { 'awaiting-approval': 'Awaiting approval', 'needs-targets': 'Choose where and when', approved: 'Approved, queued', done: 'Published', partly: 'Partly published', failed: 'Failed', cancelled: 'Cancelled', pending: 'Queued', running: 'Publishing now', scheduled: 'Scheduled on the network' };

function AppSetup({ network, he, onSaved }: { network: string; he: boolean; onSaved: () => void }) {
  const L = (h: string, e: string) => (he ? h : e);
  const [id, setId] = useState('');
  const [secret, setSecret] = useState('');
  const [uri, setUri] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => void call<{ redirectUri: string }>('GET', `/api/pro/publish/redirect-uri/${network}`).then((r) => setUri(r.redirectUri)).catch(() => {}), [network]);
  const save = async () => {
    setErr('');
    try {
      await call('POST', `/api/pro/publish/app/${network}`, { clientId: id, clientSecret: secret });
      setSecret('');
      onSaved();
    } catch (e: any) {
      setErr(String(e.message || e));
    }
  };
  return (
    <div className="pc-setup">
      <p className="hint">
        {network === 'youtube'
          ? L('האפליקציה שלך ב-Google Cloud (אפשר את זו של גוגל פוטוס): מדליקים "YouTube Data API v3", ומוסיפים את כתובת החזרה הזו ל-Authorized redirect URIs:', 'Your Google Cloud app (the Google Photos one works): enable "YouTube Data API v3" and add this address to Authorized redirect URIs:')
          : L('האפליקציה שלך ב-X Developer Console: OAuth 2.0, סוג Web App (confidential client), הרשאות Read and write, וכתובת החזרה:', 'Your app in the X Developer Console: OAuth 2.0, Web App (confidential client), Read and write, and this callback:')}
      </p>
      {uri && (
        <code className="gp-uri" dir="ltr">
          {uri}
        </code>
      )}
      <input className="text-input" dir="ltr" value={id} onChange={(e) => setId(e.target.value)} placeholder="Client ID" autoComplete="off" spellCheck={false} />
      <input className="text-input" dir="ltr" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder="Client secret" autoComplete="off" />
      <button className="pill strong" onClick={() => void save()} disabled={!id || !secret}>
        <Check size={15} /> {L('שמירה (מוצפן במחשב שלך)', 'Save (encrypted on your computer)')}
      </button>
      {err && <ErrorNote error={err} />}
    </div>
  );
}

export function PublishCenter({ onClose, onDownload }: { onClose: () => void; /** Save the open video as a file. */ onDownload?: () => void }) {
  const { isHe } = useT();
  const L = (h: string, e: string) => (isHe ? h : e);
  const [s, setS] = useState<PublishState | null>(null);
  const [bot, setBot] = useState<BotState | null>(null);
  const [rules, setRules] = useState<Rules | null>(null);
  const [setup, setSetup] = useState('');
  const [token, setToken] = useState('');
  const [pair, setPair] = useState<{ code: string; username: string } | null>(null);
  const [err, setErr] = useState('');
  const [saved, setSaved] = useState(false);
  const open = useStore((x) => x.project);
  const [postText, setPostText] = useState('');

  const load = async () => {
    const [p, b] = await Promise.all([publishState(), botState()]);
    setS(p);
    setBot(b);
    setRules((r) => r || p.rules);
  };
  useEffect(() => {
    void load();
    const t = setInterval(() => void publishState().then(setS).catch(() => {}), 5000);
    const onMsg = (e: MessageEvent) => e.origin === location.origin && e.data?.publish && void load();
    window.addEventListener('message', onMsg);
    return () => (clearInterval(t), window.removeEventListener('message', onMsg));
  }, []);
  const act = async (fn: () => Promise<unknown>) => {
    setErr('');
    try {
      await fn();
      await load();
    } catch (e: any) {
      setErr(String(e.message || e));
    }
  };
  if (!s || !bot || !rules) return null;
  /** Somewhere real to post to, or posts already in the queue. */
  const connected = s.accounts.length > 0 || s.posts.length > 0;
  const ST = isHe ? STATUS_HE : STATUS_EN;
  const DAYS = isHe ? DAYS_HE : DAYS_EN;
  const label = (id: string) => s.accounts.find((a) => a.id === id)?.label || id;

  return (
    <div className="scrim" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog wide reel-wizard publish-center" role="dialog" aria-modal="true" aria-label={L('מרכז הפרסום', 'Publishing center')}>
        <header>
          <h2>
            <Send size={20} /> {L('מרכז הפרסום', 'Publishing center')} <span className="pro-badge">PRO</span>
          </h2>
          <button className="icon-btn sm" onClick={onClose} aria-label={L('סגירה', 'Close')}>
            <X size={18} />
          </button>
        </header>
        {!connected && (
          // Posting by itself needs an app of your own at each network: hours of a developer's work. Until then,
          // the way that works today comes first, and the setup waits below.
          <section className="pc-this">
            <h3>{L('להוריד ולהעלות לרשתות', 'Download it and upload it')}</h3>
            {onDownload && open && projectDuration(open) > 0 ? (
              <>
                <p className="hint" dir="auto">
                  {open.name}
                </p>
                <button className="pill strong" onClick={onDownload}>
                  <Download size={16} /> {L('להוריד את הסרטון', 'Download the video')}
                </button>
              </>
            ) : (
              <p className="hint">{L('פותחים סרטון, ושומרים אותו מהכפתור "ייצוא" (בטלפון: "שמירה ושיתוף").', 'Open a video and save it with "Export" (on a phone: "Save & share").')}</p>
            )}
            <PostLinks />
          </section>
        )}
        <details className="pc-auto" open={connected || undefined}>
          <summary>{connected ? L('פרסום ותזמון מהסטודיו', 'Posting and scheduling from the studio') : L('מתקדם: פרסום ותזמון ישר מהסטודיו (דורש הגדרה של מפתח)', 'Advanced: posting and scheduling straight from the studio (needs a developer to set up)')}</summary>
        <p className="pc-rule">
          <Check size={15} /> {L('שום דבר לא מתפרסם בלי האישור שלך. אחרי שאישרת, ברירת המחדל שלמטה מחליטה לאן ומתי. אם אין ברירת מחדל, תישאל.', 'Nothing is published without your approval. Once you approve, the defaults below decide where and when. Without defaults, you are asked.')}
        </p>
        {err && <ErrorNote error={err} />}

        {connected && open && projectDuration(open) > 0 && (
          // The video that is open: the center only had accounts, defaults and the queue, and no way to say "post
          // this one, on Thursday at nine". Approving here goes through the same approval as a ready clip.
          <section className="pc-this">
            <h3>{L('לפרסם את הסרטון הפתוח', 'Post the open video')}</h3>
            <p className="hint" dir="auto">
              {open.name}
            </p>
            <textarea className="text-input" dir="auto" rows={2} value={postText} onChange={(e) => setPostText(e.target.value)} placeholder={L('הטקסט של הפוסט (אפשר להשאיר ריק)', 'The post text (may stay empty)')} aria-label={L('הטקסט של הפוסט', 'The post text')} />
            <ApproveBox clip={{ projectId: open.id, title: open.name, caption: postText, hashtags: [] }} he={isHe} chooseFirst />
          </section>
        )}

        <section>
          <h3>{L('1. רשתות', '1. Networks')}</h3>
          <div className="pc-nets">
            {s.networks
              .filter((n) => n.network !== 'test')
              .map((n) => (
                <div key={n.network} className="pc-net">
                  <div className="pc-net-head">
                    <b>{isHe ? n.label.he : n.label.en}</b>
                    {n.ok ? (
                      <button className="pill-white" onClick={() => window.open(`/api/pro/publish/connect/${n.network}`, 'publish-connect', 'popup=yes,width=560,height=760')}>
                        <Link2 size={14} /> {L('חיבור חשבון', 'Connect an account')}
                      </button>
                    ) : (
                      <button className="pill-ghost" onClick={() => setSetup(setup === n.network ? '' : n.network)}>
                        {L('הגדרה ראשונה', 'First-time setup')}
                      </button>
                    )}
                  </div>
                  {!n.ok && setup !== n.network && n.why && <p className="hint">{isHe ? n.why.he : n.why.en}</p>}
                  {setup === n.network && <AppSetup network={n.network} he={isHe} onSaved={() => (setSetup(''), void load())} />}
                  {s.accounts
                    .filter((a) => a.network === n.network)
                    .map((a) => (
                      <div key={a.id} className={`pc-acc${a.broken ? ' broken' : ''}`}>
                        <span dir="auto">{a.label}</span>
                        {a.broken && <span className="hint warn">{L('צריך להתחבר שוב', 'Connect again')}</span>}
                        <button className="mini" onClick={() => void act(() => call('DELETE', `/api/pro/publish/accounts/${a.id}`))} aria-label={L('ניתוק', 'Disconnect')} title={L('ניתוק', 'Disconnect')}>
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                </div>
              ))}
            {s.coming.map((c) => (
              <div key={c.network} className="pc-net soon">
                <div className="pc-net-head">
                  <b>{isHe ? c.he : c.en}</b>
                  <span className="pc-soon">{L('בקרוב', 'Coming')}</span>
                </div>
                <p className="hint">{isHe ? c.gate.he : c.gate.en}</p>
              </div>
            ))}
          </div>
          <details className="pc-test">
            <summary>{L('חשבון בדיקה (מפרסם לתיקייה במחשב)', 'A test account (publishes to a folder on this computer)')}</summary>
            {s.accounts.some((a) => a.network === 'test') ? (
              <p className="hint">{L('מחובר. אפשר לבחור אותו בברירת המחדל כדי לנסות את כל הזרימה.', 'Connected. Pick it in the defaults to try the whole flow.')}</p>
            ) : (
              <button className="pill-ghost" onClick={() => window.open('/api/pro/publish/connect/test', 'publish-connect', 'popup=yes,width=480,height=360')}>
                {L('לחבר חשבון בדיקה', 'Connect a test account')}
              </button>
            )}
          </details>
        </section>

        <section>
          <h3>{L('2. מה קורה אחרי שאישרת', '2. What happens after you approve')}</h3>
          <p className="hint">{L('לאן:', 'Where:')}</p>
          <div className="pc-checks">
            {s.accounts.length === 0 && <p className="hint">{L('עוד אין חשבונות מחוברים.', 'No accounts connected yet.')}</p>}
            {s.accounts.map((a) => (
              <label key={a.id} className="reel-check">
                <input type="checkbox" checked={rules.accounts.includes(a.id)} onChange={(e) => setRules({ ...rules, accounts: e.target.checked ? [...rules.accounts, a.id] : rules.accounts.filter((x) => x !== a.id) })} /> <span dir="auto">{a.label}</span>
              </label>
            ))}
          </div>
          <p className="hint">{L('מתי:', 'When:')}</p>
          <div className="chip-row wrap" role="radiogroup">
            {(
              [
                ['ask', L('לשאול אותי בכל פעם', 'Ask me each time')],
                ['asap', L('מיד אחרי האישור', 'Right after I approve')],
                ['slots', L('בחלונות קבועים בשבוע', 'In fixed weekly slots')],
              ] as const
            ).map(([v, t]) => (
              <button key={v} role="radio" aria-checked={rules.timing === v} className={`chip-btn${rules.timing === v ? ' active' : ''}`} onClick={() => setRules({ ...rules, timing: v })}>
                {t}
              </button>
            ))}
          </div>
          {rules.timing === 'slots' && (
            <div className="pc-slots">
              {rules.slots.map((sl, i) => (
                <div key={i} className="pc-slot">
                  <select value={sl.day} onChange={(e) => setRules({ ...rules, slots: rules.slots.map((x, j) => (j === i ? { ...x, day: Number(e.target.value) } : x)) })}>
                    {DAYS.map((d, k) => (
                      <option key={k} value={k}>
                        {d}
                      </option>
                    ))}
                  </select>
                  <input type="time" value={sl.time} onChange={(e) => setRules({ ...rules, slots: rules.slots.map((x, j) => (j === i ? { ...x, time: e.target.value } : x)) })} />
                  <button className="mini" onClick={() => setRules({ ...rules, slots: rules.slots.filter((_, j) => j !== i) })} aria-label={L('הסרה', 'Remove')}>
                    <X size={13} />
                  </button>
                </div>
              ))}
              <button className="pill-ghost" onClick={() => setRules({ ...rules, slots: [...rules.slots, { day: 0, time: '19:00' }] })}>
                <Plus size={14} /> {L('חלון', 'A slot')}
              </button>
              <p className="hint">
                {L('אזור זמן:', 'Time zone:')} <span dir="ltr">{rules.tz}</span>
                {s.nextSlot ? ` · ${L('החלון הפנוי הבא:', 'Next free slot:')} ${when(s.nextSlot, isHe, rules.tz)}` : ''}
              </p>
            </div>
          )}
          <button className="pill strong" onClick={() => void act(async () => (await call('PUT', '/api/pro/publish/rules', rules), setSaved(true), setTimeout(() => setSaved(false), 1500)))}>
            <Check size={15} /> {saved ? L('נשמר', 'Saved') : L('שמירת ברירת המחדל', 'Save the defaults')}
          </button>
        </section>

        <section>
          <h3>
            <Bot size={17} /> {L('3. הבוט בטלגרם', '3. The Telegram bot')}
          </h3>
          <p className="hint">{L('שולחים לבוט סרטון, מקבלים קליפים מוכנים, ומאשרים או מתקנים בצ\'אט (גם בהודעה קולית).', 'Send the bot a video, get clips ready to post, and approve or fix them in the chat (voice notes too).')}</p>
          {!bot.configured || (!bot.running && bot.error) ? (
            <div className="pc-setup">
              <p className="hint">{L('יוצרים בוט אצל @BotFather בטלגרם (/newbot), ומדביקים כאן את הטוקן שהוא נותן. הוא נשמר מוצפן במחשב שלך.', 'Create a bot with @BotFather in Telegram (/newbot) and paste the token it gives. It is stored encrypted on your computer.')}</p>
              {bot.error && <p className="hint warn">{bot.error}</p>}
              <input className="text-input" dir="ltr" type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="123456789:AA…" autoComplete="off" />
              <button className="pill strong" disabled={!token} onClick={() => void act(async () => (await call('POST', '/api/pro/telegram/token', { token }), setToken('')))}>
                <Check size={15} /> {L('חיבור הבוט', 'Connect the bot')}
              </button>
            </div>
          ) : (
            <div className="pc-bot">
              <p>
                {bot.running ? <span className="pc-on">●</span> : <Loader2 size={14} className="spin" />} {L('הבוט פעיל:', 'The bot is running:')}{' '}
                <a href={`https://t.me/${bot.username}`} target="_blank" rel="noreferrer" dir="ltr">
                  @{bot.username}
                </a>
                {bot.local ? L(' · שרת מקומי (קבצים עד 2GB)', ' · local server (files up to 2 GB)') : L(' · קבצים עד 20MB (או קישור)', ' · files up to 20 MB (or a link)')}
              </p>
              {bot.chats.map((c) => (
                <div key={c.chatId} className="pc-acc">
                  <span dir="auto">{c.name}</span>
                  <button className="mini" onClick={() => void act(() => call('DELETE', `/api/pro/telegram/chats/${c.chatId}`))} aria-label={L('ניתוק', 'Unpair')}>
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
              {pair ? (
                <div className="pc-pair">
                  <a className="pill-white" href={`https://t.me/${pair.username}?start=${pair.code}`} target="_blank" rel="noreferrer">
                    <ExternalLink size={14} /> {L('פתיחה בטלגרם ולחיצה על Start', 'Open in Telegram and press Start')}
                  </a>
                  <span className="hint">{L('תקף ל-10 דקות ולשימוש אחד. בטלפון אחר: שולחים לבוט את השורה הזו:', 'Valid for 10 minutes, once. On another phone, send the bot this line:')}</span>
                  <code dir="ltr">/start {pair.code}</code>
                </div>
              ) : (
                <button className="pill-ghost" onClick={() => void act(async () => setPair(await call('POST', '/api/pro/telegram/pair')))}>
                  <Link2 size={14} /> {L('קוד חיבור לצ\'אט שלי', 'A pairing code for my chat')}
                </button>
              )}
              <div className="pc-defaults">
                <span>{L('בכל סרטון:', 'For each video:')}</span>
                <select value={bot.defaults.count} onChange={(e) => void act(() => call('PUT', '/api/pro/telegram/defaults', { ...bot.defaults, count: Number(e.target.value) }))}>
                  {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => (
                    <option key={n} value={n}>
                      {L(`${n} קליפים`, `${n} clips`)}
                    </option>
                  ))}
                </select>
                <select value={bot.defaults.maxSec} onChange={(e) => void act(() => call('PUT', '/api/pro/telegram/defaults', { ...bot.defaults, maxSec: Number(e.target.value) }))}>
                  {[30, 45, 60, 90].map((n) => (
                    <option key={n} value={n}>
                      {L(`עד ${n} שניות`, `up to ${n} s`)}
                    </option>
                  ))}
                </select>
                <select value={bot.defaults.aspect} onChange={(e) => void act(() => call('PUT', '/api/pro/telegram/defaults', { ...bot.defaults, aspect: e.target.value }))}>
                  <option value="9:16">9:16</option>
                  <option value="16:9">16:9</option>
                  <option value="1:1">1:1</option>
                </select>
                <select value={bot.defaults.style} onChange={(e) => void act(() => call('PUT', '/api/pro/telegram/defaults', { ...bot.defaults, style: e.target.value }))}>
                  <option value="auto">{L('סגנון אוטומטי לפי התוכן', 'Style chosen from the content')}</option>
                  <option value="respectful">{L('מכובד', 'Calm')}</option>
                  <option value="energetic">{L('אנרגטי', 'Energetic')}</option>
                </select>
              </div>
            </div>
          )}
        </section>

        <section>
          <h3>
            <Clock size={17} /> {L('4. תור הפרסום', '4. The queue')}
          </h3>
          {s.posts.length === 0 && <p className="hint">{L('עוד אין פוסטים. מאשרים קליף במסך הקליפים או בבוט.', 'No posts yet. Approve a clip in the clips screen or in the bot.')}</p>}
          <div className="pc-queue">
            {s.posts.map((p) => (
              <div key={p.id} className={`pc-post s-${p.status}`}>
                {p.cover ? <img src={p.cover} alt="" /> : <span className="pc-noimg" />}
                <div className="pc-post-body">
                  <b dir="auto">{p.title}</b>
                  <span className="pc-st">
                    {ST[p.status]}
                    {p.publishAt && p.status === 'approved' ? ` · ${when(p.publishAt, isHe, rules.tz)}` : ''}
                  </span>
                  {p.deliveries.map((d) => (
                    <div key={d.id} className={`pc-dlv d-${d.status}`}>
                      <span dir="auto">{label(d.accountId)}</span>
                      <span>{ST[d.status]}</span>
                      {d.url && (
                        <a href={d.url} target="_blank" rel="noreferrer">
                          <ExternalLink size={13} />
                        </a>
                      )}
                      {d.status === 'failed' && (
                        <button className="mini" onClick={() => void act(() => call('POST', `/api/pro/publish/deliveries/${d.id}/retry`))} title={L('לנסות שוב', 'Retry')} aria-label={L('לנסות שוב', 'Retry')}>
                          <RotateCcw size={13} />
                        </button>
                      )}
                      {d.error && (
                        <small className="hint" dir="auto" title={d.error}>
                          {d.error.slice(0, 120)}
                        </small>
                      )}
                    </div>
                  ))}
                </div>
                {(p.status === 'awaiting-approval' || p.status === 'needs-targets' || p.status === 'approved') && (
                  <button className="mini" onClick={() => void act(() => call('POST', `/api/pro/publish/posts/${p.id}/cancel`))} title={L('ביטול', 'Cancel')} aria-label={L('ביטול', 'Cancel')}>
                    <X size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
        </details>
      </div>
    </div>
  );
}
