// PRO: a customer's onboarding, once. Who they are (the name and title for the opening credit, what they film), their
// logo and where it sits, their colours and captions, their social accounts, and their end slide. A live 9:16 preview
// shows the result as they choose. After it, every video uploaded for them comes out in this look
// (server/pro/clients.ts). Also edits an existing customer.
import { ErrorNote } from '../components/ErrorNote';
import { Check, ChevronLeft, ChevronRight, ImagePlus, Loader2, UserPlus, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { track } from '../analytics';
import { useT } from '../i18n';
import { useStore } from '../store';
import './onboarding.css';

export interface ClientView {
  id: string;
  name: string;
  isDefault: boolean;
  colors: { primary: string; accent: string; light: string; dark: string };
  logoUrl: string | null;
  logoCorner: 'tl' | 'tr' | 'bl' | 'br';
  house?: { broll?: 'auto' | 'on' | 'off' };
  profile: { credit: { name: string; title: string }; social: Record<string, string>; kind: 'calm' | 'lively' | 'auto'; captions: { preset: string; highlight: string; text: string } } | null;
  look: { from: string; at: string; parts: string[] } | null;
  outroUrl: string | null;
  outroKind: 'image' | 'video' | null;
  projects: number;
  lastActivity: string | null;
}

const send = async (method: string, url: string, body?: any) => {
  const r = await fetch(url, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
};
const upload = async (url: string, f: File) => {
  const r = await fetch(url, { method: 'PUT', headers: { 'content-type': f.type || 'application/octet-stream' }, body: f });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
};

const CAPTIONS: [string, string, string][] = [
  ['marker', 'מרקר', 'Marker'],
  ['bold', 'מודגש', 'Bold'],
  ['clean', 'נקי', 'Clean'],
  ['glass', 'זכוכית', 'Glass'],
  ['night', 'קופסה כהה', 'Night box'],
];
const SWATCHES = ['#D4AF37', '#C9A04A', '#17BCCF', '#7A6BFF', '#E11D48', '#16A34A', '#F97316', '#FFFFFF'];

export function Onboarding({ client, onClose, onDone }: { client?: ClientView | null; onClose: () => void; onDone: (c: ClientView) => void }) {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const editing = !!client;
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [name, setName] = useState(client?.name || '');
  const [credit, setCredit] = useState(client?.profile?.credit || { name: '', title: '' });
  const [kind, setKind] = useState<'calm' | 'lively' | 'auto'>(client?.profile?.kind || 'auto');
  /** Official footage and logos of what they name: auto = on for lively talks, off for calm ones. */
  const [broll, setBroll] = useState<'auto' | 'on' | 'off'>(client?.house?.broll || 'auto');
  const [primary, setPrimary] = useState(client?.colors.primary || '#D4AF37');
  const [dark, setDark] = useState(client?.colors.dark || '#0E1530');
  const [caption, setCaption] = useState(client?.profile?.captions || { preset: 'marker', highlight: '#FFFFFF', text: '#0400D6' });
  const [corner, setCorner] = useState<'tl' | 'tr' | 'bl' | 'br'>(client?.logoCorner || 'tl');
  const [social, setSocial] = useState<Record<string, string>>(client?.profile?.social || {});
  const [logo, setLogo] = useState<File | null>(null);
  const [outro, setOutro] = useState<File | null>(null);
  const logoUrl = useMemo(() => (logo ? URL.createObjectURL(logo) : client?.logoUrl || null), [logo, client?.logoUrl]);
  const outroUrl = useMemo(() => (outro ? URL.createObjectURL(outro) : client?.outroUrl || null), [outro, client?.outroUrl]);
  const outroIsVideo = outro ? outro.type.startsWith('video/') : client?.outroKind === 'video';
  useEffect(() => () => void (logo && URL.revokeObjectURL(logoUrl || '')), [logo]);

  const steps = [L('מי זה', 'Who'), L('לוגו', 'Logo'), L('צבעים וכתוביות', 'Colours and captions'), L('רשתות', 'Social'), L('שקף סיום', 'End slide')];
  const canNext = step !== 0 || name.trim().length > 0;

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      const body = { name: name.trim(), credit, kind, broll, colors: { primary, accent: primary, light: '#FFFFFF', dark }, captions: caption, logoCorner: corner, social };
      let c: ClientView = editing ? await send('PUT', `/api/pro/clients/${client!.id}`, body) : await send('POST', '/api/pro/clients', body);
      if (logo) await upload(`/api/brands/${c.id}/logo`, logo);
      if (outro) await upload(`/api/pro/styles/${c.id}/outro`, outro);
      if (logo || outro) c = await send('POST', `/api/pro/clients/${c.id}/refresh`);
      track(editing ? 'client_updated' : 'client_created', { logo: !!logo, outro: !!outro, kind });
      useStore.getState().notify(editing ? L('הלקוח עודכן', 'Customer updated') : L(`${c.name} מוכן: כל סרטון שיעלה בשבילו ייערך בעיצוב הזה`, `${c.name} is ready: every video uploaded for them comes out in this look`));
      onDone(c);
    } catch (e: any) {
      setError(String(e.message || e));
    } finally {
      setBusy(false);
    }
  };

  const field = (k: string, he: string, en: string, ph: string) => (
    <label className="ob-field" key={k}>
      <span>{L(he, en)}</span>
      <input className="text-input" dir="ltr" value={social[k] || ''} maxLength={120} placeholder={ph} onChange={(e) => setSocial({ ...social, [k]: e.target.value })} />
    </label>
  );

  return (
    <div className="scrim" onPointerDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="dialog wide onboarding" role="dialog" aria-modal="true" aria-label={editing ? L('עריכת לקוח', 'Edit customer') : L('לקוח חדש', 'New customer')}>
        <header>
          <h2>
            <UserPlus size={20} /> {editing ? L(`עריכת ${client!.name}`, `Edit ${client!.name}`) : L('לקוח חדש', 'New customer')}
          </h2>
          <button className="icon-btn sm" onClick={onClose} disabled={busy} aria-label={L('סגירה', 'Close')}>
            <X size={18} />
          </button>
        </header>
        <ol className="ob-steps">
          {steps.map((s, i) => (
            <li key={s} className={i === step ? 'on' : i < step ? 'done' : ''}>
              <button onClick={() => (i <= step || name.trim()) && setStep(i)} aria-label={s} aria-current={i === step ? 'step' : undefined}>
                <b>{i < step ? <Check size={12} /> : i + 1}</b> <span>{s}</span>
              </button>
            </li>
          ))}
        </ol>

        <div className="ob-body">
          <div className="ob-form">
            {step === 0 && (
              <>
                <p className="hint">{L('פעם אחת, וזהו: מכאן כל סרטון שיעלה בשביל הלקוח ייצא ערוך בעיצוב שלו.', 'Once, and that is it: every video uploaded for this customer comes out edited in their look.')}</p>
                <label className="ob-field">
                  <span>{L('שם הלקוח או המותג', 'Customer or brand name')}</span>
                  <input className="text-input" dir="auto" value={name} maxLength={60} autoFocus onChange={(e) => setName(e.target.value)} placeholder={L('למשל: סטודיו נגה', 'e.g. Acme Studio')} />
                </label>
                <label className="ob-field">
                  <span>{L('שם לקרדיט בפתיח (מי מדבר)', 'Name for the opening credit (who speaks)')}</span>
                  <input className="text-input" dir="auto" value={credit.name} maxLength={60} onChange={(e) => setCredit({ ...credit, name: e.target.value })} placeholder={L('למשל: דנה לוי', 'e.g. Dana Levi')} />
                </label>
                <label className="ob-field">
                  <span>{L('תואר או תפקיד (לא חובה, אפשר שתי שורות)', 'Title or role (optional, up to two lines)')}</span>
                  <textarea className="text-input" dir="auto" rows={2} value={credit.title} maxLength={160} onChange={(e) => setCredit({ ...credit, title: e.target.value })} placeholder={L('למשל: דיין ומנכ"ל בית הדין', 'e.g. Founder and CEO')} />
                </label>
                <div className="ob-field">
                  <span>{L('איזה סרטונים', 'What kind of videos')}</span>
                  <div className="chip-row" role="radiogroup">
                    {(
                      [
                        ['calm', 'שיעור, הרצאה, דיבור רגוע', 'A class, a talk, calm'],
                        ['lively', 'אנרגטי, קצבי', 'Lively, fast'],
                        ['auto', 'שהסטודיו יחליט לפי הסרטון', 'Let the studio decide'],
                      ] as const
                    ).map(([v, he, en]) => (
                      <button key={v} role="radio" aria-checked={kind === v} className={`chip-btn${kind === v ? ' active' : ''}`} onClick={() => setKind(v)}>
                        {L(he, en)}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="ob-field">
                  <span>{L('B-roll: צילומים רשמיים ולוגואים של מה שמוזכר (מוצר, חברה, אירוע)', 'B-roll: official footage and logos of what is named (a product, a company, an event)')}</span>
                  <div className="chip-row" role="radiogroup">
                    {(
                      [
                        ['auto', 'אוטומטי (בסרטון קצבי כן, בשיעור לא)', 'Auto (yes when lively, no in a class)'],
                        ['on', 'תמיד', 'Always'],
                        ['off', 'אף פעם', 'Never'],
                      ] as const
                    ).map(([v, he, en]) => (
                      <button key={v} role="radio" aria-checked={broll === v} className={`chip-btn${broll === v ? ' active' : ''}`} onClick={() => setBroll(v)}>
                        {L(he, en)}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
            {step === 1 && (
              <>
                <p className="hint">{L('PNG עם רקע שקוף נראה הכי טוב. אפשר לדלג.', 'A PNG with a transparent background looks best. You can skip this.')}</p>
                <label className="ob-drop">
                  {logoUrl ? <img src={logoUrl} alt="" /> : <ImagePlus size={28} />}
                  <span>{logoUrl ? L('להחליף לוגו', 'Replace the logo') : L('להעלות לוגו', 'Upload a logo')}</span>
                  <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => setLogo(e.target.files?.[0] || null)} />
                </label>
                <div className="ob-field">
                  <span>{L('איפה הלוגו בסרטון', 'Where the logo sits')}</span>
                  <div className="chip-row" role="radiogroup">
                    {(
                      [
                        ['tl', 'למעלה שמאל', 'Top left'],
                        ['tr', 'למעלה ימין', 'Top right'],
                        ['bl', 'למטה שמאל', 'Bottom left'],
                        ['br', 'למטה ימין', 'Bottom right'],
                      ] as const
                    ).map(([v, he, en]) => (
                      <button key={v} role="radio" aria-checked={corner === v} className={`chip-btn${corner === v ? ' active' : ''}`} onClick={() => setCorner(v)}>
                        {L(he, en)}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
            {step === 2 && (
              <>
                <div className="ob-field">
                  <span>{L('צבע המותג (השם בפתיח, הכותרת)', 'Brand colour (the name, the hook)')}</span>
                  <div className="ob-swatches">
                    {SWATCHES.map((c) => (
                      <button key={c} className={primary.toUpperCase() === c ? 'on' : ''} style={{ background: c }} onClick={() => setPrimary(c)} aria-label={c} />
                    ))}
                    <input type="color" value={primary} onChange={(e) => setPrimary(e.target.value)} aria-label={L('צבע אחר', 'Another colour')} />
                  </div>
                </div>
                <div className="ob-field">
                  <span>{L('צבע כהה (רקע הבועות)', 'Dark colour (bubbles)')}</span>
                  <div className="ob-swatches">
                    {['#0E1530', '#08080C', '#1C1A4B', '#14281D'].map((c) => (
                      <button key={c} className={dark.toUpperCase() === c ? 'on' : ''} style={{ background: c }} onClick={() => setDark(c)} aria-label={c} />
                    ))}
                    <input type="color" value={dark} onChange={(e) => setDark(e.target.value)} aria-label={L('צבע אחר', 'Another colour')} />
                  </div>
                </div>
                <div className="ob-field">
                  <span>{L('סגנון כתוביות', 'Caption style')}</span>
                  <div className="chip-row" role="radiogroup">
                    {CAPTIONS.map(([v, he, en]) => (
                      <button key={v} role="radio" aria-checked={caption.preset === v} className={`chip-btn${caption.preset === v ? ' active' : ''}`} onClick={() => setCaption({ ...caption, preset: v })}>
                        {L(he, en)}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="ob-row">
                  <label className="ob-field">
                    <span>{L('המילה שנאמרת: רקע', 'Spoken word: box')}</span>
                    <input type="color" value={caption.highlight} onChange={(e) => setCaption({ ...caption, highlight: e.target.value })} />
                  </label>
                  <label className="ob-field">
                    <span>{L('המילה שנאמרת: טקסט', 'Spoken word: text')}</span>
                    <input type="color" value={caption.text} onChange={(e) => setCaption({ ...caption, text: e.target.value })} />
                  </label>
                </div>
              </>
            )}
            {step === 3 && (
              <>
                <p className="hint">{L('לא חובה. החשבון הראשון שמולא (או הטלפון) יופיע בשקף הסיום כשאין שקף מעוצב.', 'Optional. The first one filled in (or the phone) shows on the end card when there is no designed slide.')}</p>
                {field('instagram', 'אינסטגרם', 'Instagram', '@handle')}
                {field('tiktok', 'טיקטוק', 'TikTok', '@handle')}
                {field('youtube', 'יוטיוב', 'YouTube', '@channel')}
                {field('facebook', 'פייסבוק', 'Facebook', 'facebook.com/…')}
                {field('website', 'אתר', 'Website', 'example.com')}
                {field('phone', 'טלפון', 'Phone', '050-0000000')}
              </>
            )}
            {step === 4 && (
              <>
                <p className="hint">{L('שקף שמופיע בסוף כל סרטון: תמונה (עדיף אנכית, 1080×1920) או סרטון קצר. בלי שקף, ייווצר שקף מהלוגו והצבעים.', 'A slide at the end of every video: an image (best vertical, 1080×1920) or a short video. Without one, a card is made from the logo and colours.')}</p>
                <label className="ob-drop tall">
                  {outroUrl ? outroIsVideo ? <video src={outroUrl} muted playsInline autoPlay loop /> : <img src={outroUrl} alt="" /> : <ImagePlus size={28} />}
                  <span>{outroUrl ? L('להחליף', 'Replace') : L('להעלות שקף סיום', 'Upload an end slide')}</span>
                  <input type="file" accept="image/png,image/jpeg,image/webp,video/mp4,video/quicktime,video/webm" hidden onChange={(e) => setOutro(e.target.files?.[0] || null)} />
                </label>
                {client?.look && client.look.from !== 'onboarding' && <p className="hint">{L('ללקוח יש עיצוב ששמרת מפרויקט, והוא נשאר. השינויים כאן חלים על הלוגו, הצבעים ושקף הסיום.', 'This customer has a look you saved from a project, and it stays. Changes here apply to the logo, colours and end slide.')}</p>}
              </>
            )}
            {error && <ErrorNote error={error} />}
          </div>

          <div className="ob-preview" aria-hidden="true" style={{ ['--ob-primary' as any]: primary, ['--ob-dark' as any]: dark, ['--ob-hl' as any]: caption.highlight, ['--ob-hlt' as any]: caption.text }}>
            <div className="ob-phone">
              {logoUrl && <img className={`ob-logo ${corner}`} src={logoUrl} alt="" />}
              <span className="ob-hook" dir="auto">
                {L('הכותרת החזקה כאן', 'The strong hook here')}
              </span>
              <span className="ob-bubble" dir="auto">
                ⚖️ {L('בועה על רגע חשוב', 'A bubble on a key beat')}
              </span>
              <span className={`ob-cap p-${caption.preset}`} dir="auto">
                {L('ככה נראות ', 'this is how ')}
                <b>{L('הכתוביות', 'captions')}</b>
              </span>
              {credit.name && (
                <span className="ob-credit" dir="auto">
                  <b>{credit.name}</b>
                  <i />
                  {credit.title && <small>{credit.title}</small>}
                </span>
              )}
            </div>
            <span className="hint">{L('תצוגה מקדימה', 'Preview')}</span>
          </div>
        </div>

        <div className="ob-actions">
          {step > 0 && (
            <button className="pill" onClick={() => setStep(step - 1)} disabled={busy}>
              {isHe ? <ChevronRight size={16} /> : <ChevronLeft size={16} />} {L('הקודם', 'Back')}
            </button>
          )}
          <span className="ob-gap" />
          {step < steps.length - 1 ? (
            <button className="pill strong" onClick={() => setStep(step + 1)} disabled={!canNext}>
              {L('הבא', 'Next')} {isHe ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
            </button>
          ) : (
            <button className="pill strong" onClick={() => void save()} disabled={busy || !name.trim()}>
              {busy ? <Loader2 className="spin" size={16} /> : <Check size={16} />} {editing ? L('לשמור', 'Save') : L('לסיים וליצור לקוח', 'Finish and create')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
