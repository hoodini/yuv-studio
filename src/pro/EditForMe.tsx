// PRO: "edit it for me". One window for any upload: it says what it found and what it will make (a fast story from
// many clips, clips ready to post from a long talk, one polished clip from a short one), takes an optional line of
// context, runs the right automatic edit in the creator's taste, and opens the result. "My taste" edits that taste:
// the name for the closing line, the voice and its pace, music, effects, logo, the standing notes and how words are said.
import { Loader2, Plus, Sparkles, Trash2, UserPlus, Wand2, X } from 'lucide-react';
import { Onboarding } from './Onboarding';
import { useEffect, useRef, useState } from 'react';
import { track } from '../analytics';
import { askRating } from '../RateEdit';
import { ErrorNote } from '../components/ErrorNote';
import { ReadyNote } from '../components/Setup';
import { useT } from '../i18n';
import { useMe, useReady } from '../me';
import { useStore } from '../store';
import './editforme.css';

interface Taste {
  creator: string;
  follow: boolean;
  narration: 'mine' | 'none' | 'record';
  tempo: number;
  music: 'compose' | 'beat' | 'none';
  fx: 'full' | 'light' | 'off';
  landing?: boolean;
  logo: boolean;
  notes: string[];
  pronounce: { word: string; say: string; why?: string }[];
}
interface Plan {
  kind: 'reel' | 'clips' | 'polish' | 'prompt';
  media: { videos: number; images: number; seconds: number };
  main?: { name: string; duration: number };
  why: { he: string; en: string };
}
/** A house style: a brand kit and how automatic edits treat it (server/pro/house.ts). */
interface Style {
  id: string;
  name: string;
  isDefault: boolean;
  logoUrl: string | null;
  house: { follow?: string; endCard: boolean; style: string; fx?: 'full' | 'light' | 'off' };
  /** The style's own end slide (an image or a short video), added after every video in this style. */
  outroUrl: string | null;
  outroKind: 'image' | 'video' | null;
  /** The project whose look the style keeps (captions, opening credit, hook, beats, logo, end slide), if any. */
  lookFrom: string | null;
}
export interface EditDone {
  kind: 'reel' | 'clips' | 'polish';
  projectId: string;
  /** For clips: the clip projects, in order. */
  clips?: string[];
}

const req = async (method: string, url: string, body?: any) => {
  const r = await fetch(url, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
};

export function EditForMe({ projectId, initialContext, initialShape, autoStart, want: asked, onClose, onDone }: { projectId: string; /** Chosen on the home screen: one video, or clips from a talk. */ want?: 'reel' | 'clips'; /** Written on the home screen. */ initialContext?: string; initialShape?: '9:16' | '16:9'; /** Run at once when the project has no media (a video from the prompt alone). */ autoStart?: boolean; onClose: () => void; onDone: (r: EditDone) => void }) {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [taste, setTaste] = useState<Taste | null>(null);
  const [error, setError] = useState('');
  const [context, setContext] = useState(initialContext || '');
  const [aspect, setAspect] = useState<'9:16' | '16:9'>(initialShape || '9:16');
  const started = useRef(false);
  /** The closing "follow NAME", for this video: the taste's creator by default; empty = none (someone else speaks). */
  const [follow, setFollow] = useState<string | null>(null);
  /** Whose look: a brand kit with its logo, colours, captions and end card. Offered: the project's, the last used, the default. */
  const [styles, setStyles] = useState<Style[]>([]);
  const [styleId, setStyleId] = useState<string | null>(null);
  const style = styles.find((s) => s.id === styleId);
  const followName = follow ?? (typeof style?.house.follow === 'string' ? style.house.follow : taste?.follow ? taste.creator : '');
  /** What to make, when the person chooses it rather than taking the suggestion. */
  const [want, setWant] = useState<'reel' | 'clips' | undefined>(asked);
  const [voiceReady, setVoiceReady] = useState(false);
  const [narrator, setNarrator] = useState(false);
  const owner = useMe((s) => s.owner);
  const ready = useReady((s) => s.ready);
  const [tasteOpen, setTasteOpen] = useState(false);
  /** The onboarding of a new customer, opened from the customer row. */
  const [onboard, setOnboard] = useState(false);
  const [run, setRun] = useState<{ progress: number; message: string } | null>(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    req('GET', `/api/projects/${projectId}/pro/auto${want ? `?want=${want}` : ''}`)
      .then((r) => (setPlan(r.plan), setTaste(r.taste), setVoiceReady(!!r.voiceReady), setNarrator(!!r.narrator), setStyles(r.styles || []), setStyleId((x) => x || r.styleId || null)))
      .catch((e) => setError(String(e.message || e)));
    return () => void (live.current = false);
  }, [projectId, want]);

  /** Set the chosen style's end slide from a file; it is used from the next edit on. */
  const uploadOutro = async (f?: File) => {
    if (!f || !styleId) return;
    try {
      const r = await fetch(`/api/pro/styles/${styleId}/outro`, { method: 'PUT', headers: { 'content-type': f.type || 'application/octet-stream' }, body: f });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || r.statusText);
      setStyles(await req('GET', '/api/pro/styles'));
      useStore.getState().notify(L('שקף הסיום נשמר לסגנון', 'The end slide is saved to the style'));
    } catch (e: any) {
      setError(String(e.message || e));
    }
  };

  /** Keep this project's look (captions, opening credit, hook, beats, logo, end slide) as the chosen style's look. */
  const saveLook = async () => {
    if (!styleId) return;
    try {
      const r = await req('POST', `/api/pro/styles/${styleId}/look/from`, { projectId });
      setStyles(await req('GET', '/api/pro/styles'));
      useStore.getState().notify(L(`העיצוב נשמר לסגנון: ${(r.parts || []).length} חלקים`, `Saved to the style: ${(r.parts || []).join(', ')}`));
    } catch (e: any) {
      setError(String(e.message || e));
    }
  };

  const go = async () => {
    setError('');
    setRun({ progress: 0.01, message: L('מתחיל', 'Starting') });
    const t0 = Date.now();
    track('auto_edit_start', { plan: String(plan?.kind || ''), styled: !!styleId, aspect });
    try {
      const job = await req('POST', `/api/projects/${projectId}/pro/auto`, { context: context.trim(), aspect, ui: isHe ? 'he' : 'en', follow: followName.trim(), ...(want ? { want } : {}), ...(styleId ? { brandId: styleId } : {}), ...(initialContext !== undefined ? { inPlace: true } : {}) });
      for (;;) {
        const j = await req('GET', `/api/jobs/${job.id}?wait=1`);
        if (!live.current) return;
        if (j.status === 'done') {
          const r = j.result || {};
          track('auto_edit_done', { plan: String(r.kind || plan?.kind || ''), sec: Math.round((Date.now() - t0) / 1000), clips: (r.run?.clips || []).length });
          // Asked a little later, once they had a look at it.
          setTimeout(() => askRating(`auto_${r.kind || plan?.kind || 'edit'}`), 25_000);
          if (r.kind === 'reel') onDone({ kind: 'reel', projectId: r.projectId });
          else onDone({ kind: r.kind, projectId, clips: (r.run?.clips || []).map((c: any) => c.projectId) });
          return;
        }
        if (j.status === 'error') throw new Error(j.error || 'Failed');
        setRun({ progress: j.progress || 0, message: j.message || '' });
      }
    } catch (e: any) {
      track('auto_edit_failed', { plan: String(plan?.kind || ''), sec: Math.round((Date.now() - t0) / 1000) });
      if (live.current) (setRun(null), setError(String(e.message || e)));
    }
  };

  const fromPrompt = plan?.kind === 'prompt';
  /** It cannot work yet: the note above the button says what to connect, before the wait and not after it. */
  const missing = !!ready && (!ready.ai || (!ready.transcription && !ready.checking && (plan?.kind === 'clips' || plan?.kind === 'polish')));
  // From the home screen with only a prompt: nothing to choose, so it starts as soon as the plan says "from a prompt".
  useEffect(() => {
    if (autoStart && !started.current && plan?.kind === 'prompt' && ready?.ai && context.trim().length >= 12) {
      started.current = true;
      void go();
    }
  }, [plan, ready]);

  const what = fromPrompt ? L('סרטון מפרומפט', 'A video from a prompt') : plan?.kind === 'reel' ? L('סרטון אחד מהיר עם סיפור', 'One fast story video') : plan?.kind === 'clips' ? L('קליפים מוכנים לפרסום', 'Clips ready to post') : L('קליף אחד מלוטש', 'One polished clip');
  return (
    <div className="scrim" onPointerDown={(e) => e.target === e.currentTarget && !run && onClose()}>
      <div className="dialog efm" role="dialog" aria-modal="true" aria-label={L('ערוך לי', 'Edit it for me')}>
        <header>
          <h2>
            <Wand2 size={20} /> {L('ערוך לי', 'Edit it for me')}
          </h2>
          {!run && (
            <button className="icon-btn sm" onClick={onClose} aria-label={L('סגירה', 'Close')}>
              <X size={18} />
            </button>
          )}
        </header>
        {!plan && !error && <Loader2 className="spin" />}
        {plan && !run && !tasteOpen && (
          <>
            <div className="efm-plan">
              <strong>{what}</strong>
              <p>{isHe ? plan.why.he : plan.why.en}</p>
              {plan.media.videos > 0 && (
                <div className="chip-row wrap" role="radiogroup" aria-label={L('מה לעשות מזה', 'What to make of it')}>
                  <button role="radio" aria-checked={plan.kind === 'reel'} className={`chip-btn${plan.kind === 'reel' ? ' active' : ''}`} onClick={() => setWant('reel')}>
                    {L('סרטון אחד מהכול', 'One video of it all')}
                  </button>
                  <button role="radio" aria-checked={plan.kind !== 'reel'} className={`chip-btn${plan.kind !== 'reel' ? ' active' : ''}`} onClick={() => setWant('clips')}>
                    {L('קליפים מהדיבור', 'Clips from the talk')}
                  </button>
                </div>
              )}
              {taste && (
                <p className="hint">
                  {[
                    (plan.kind === 'reel' || fromPrompt) && (taste.narration === 'mine' && voiceReady ? L('בקול שלך', 'in your voice') : taste.narration === 'record' ? L('תסריט להקלטה שלך', 'a script for you to record') : taste.narration === 'mine' && fromPrompt && narrator ? L('עם קריין מוכן', 'with a stock narrator') : L('בלי קריינות', 'no narration')),
                    taste.music === 'compose' ? L('מוזיקה מולחנת', 'composed music') : taste.music === 'beat' ? L('ביט', 'a beat') : L('בלי מוזיקה', 'no music'),
                    (style?.house.fx || taste.fx) === 'full' ? L('אפקטים מלאים', 'full effects') : (style?.house.fx || taste.fx) === 'light' ? L('אפקטים עדינים', 'light effects') : L('בלי אפקטים', 'no effects'),
                    style ? L(`הלוגו והעיצוב של ${style.name}`, `${style.name}'s logo and look`) : taste.logo && L('לוגו', 'logo'),
                    style?.house.endCard && L('כרטיס סיום', 'end card'),
                    followName && L(`"עקבו אחרי ${followName}"`, `"follow ${followName}"`),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  {owner && ' · '}
                  {owner && (
                    <button className="linkish" onClick={() => setTasteOpen(true)}>
                      {L('הטעם שלי', 'My taste')}
                    </button>
                  )}
                </p>
              )}
            </div>
            {styles.length > 0 && (
              <div className="efm-context">
                <span>{L('בשביל מי (הלקוח והעיצוב שלו)', 'For whom (the customer and their look)')}</span>
                <div className="chip-row efm-styles" role="radiogroup" aria-label={L('לקוח', 'Customer')}>
                  {styles.map((s) => (
                    <button key={s.id} role="radio" aria-checked={styleId === s.id} className={`chip-btn${styleId === s.id ? ' active' : ''}`} onClick={() => (setStyleId(s.id), setFollow(null))}>
                      {s.logoUrl && <img src={s.logoUrl} alt="" />}
                      <span dir="auto">{s.name}</span>
                    </button>
                  ))}
                  {owner && (
                    <button className="chip-btn" onClick={() => setOnboard(true)}>
                      <UserPlus size={15} /> {L('לקוח חדש', 'New customer')}
                    </button>
                  )}
                </div>
                {style && owner && (
                  <div className="efm-outro">
                    {style.outroUrl ? style.outroKind === 'video' ? <video src={style.outroUrl} muted playsInline /> : <img src={style.outroUrl} alt="" /> : null}
                    <span>{style.outroUrl ? L('שקף הסיום הקבוע של הסגנון, נוסף לכל סרטון', "The style's fixed end slide, added to every video") : L('אין שקף סיום קבוע. אפשר להעלות תמונה או סרטון קצר, והוא יתווסף לכל סרטון בסגנון הזה', 'No fixed end slide. Upload an image or a short video and it is added to every video in this style')}</span>
                    <label className="pill sm">
                      {style.outroUrl ? L('להחליף', 'Replace') : L('להעלות', 'Upload')}
                      <input type="file" accept="image/png,image/jpeg,image/webp,video/mp4,video/quicktime,video/webm" hidden onChange={(e) => void uploadOutro(e.target.files?.[0])} />
                    </label>
                  </div>
                )}
                {style && owner && (
                  <div className="efm-outro">
                    <span>
                      {style.lookFrom
                        ? style.lookFrom === projectId
                          ? L('העיצוב של הפרויקט הזה הוא העיצוב של הסגנון', "This project's design is the style's design")
                          : L('לסגנון יש עיצוב שמור (כתוביות, פתיח עם שם ותואר, כותרת, בועות, לוגו, שקף סיום)', 'The style has a saved design (captions, opening credit, hook, beats, logo, end slide)')
                        : L('אהבתם את העיצוב של הפרויקט הזה? שמרו אותו, וכל סרטון בסגנון ייראה כך', 'Like how this project looks? Save it, and every video in this style looks like it')}
                    </span>
                    <button className="pill sm" onClick={() => void saveLook()}>
                      {L('לשמור את העיצוב של הפרויקט הזה', "Save this project's design")}
                    </button>
                  </div>
                )}
              </div>
            )}
            <label className="efm-context">
              <span>{fromPrompt ? L('על מה הסרטון? מה חשוב שיהיה בו', 'What is the video about? What must be in it') : L('הקשר (לא חובה): על מה זה, מי שם, מה חשוב. כשמזכירים משהו ציבורי (כנס, מוצר, חברה) הסטודיו מביא צילומים רשמיים ולוגואים שלו', 'Context (optional): what it is about, who is there, what matters. When it names something public (an event, a product, a company) the studio fetches official footage and logos of it')}</span>
              <textarea dir="auto" rows={fromPrompt ? 5 : 3} maxLength={4000} value={context} onChange={(e) => setContext(e.target.value)} placeholder={fromPrompt ? L('למשל: סרטון על האייפון החדש: מה חדש בו, למי הוא מתאים, והאם שווה לשדרג', 'e.g. a video about the new iPhone: what is new, who it is for, and whether to upgrade') : plan.kind === 'reel' ? L('למשל: כנס AI בלאס וגאס, טסתי עם משלחת, ההכרזות הכי חשובות היו...', 'e.g. an AI conference in Las Vegas, I flew with a delegation, the key announcements were...') : L('למשל: רק על שבת, או הסיפור על הרבי', 'e.g. only about Shabbat, or the story about the Rebbe')} />
            </label>
            <label className="efm-context">
              <span>{L('בסוף: "עקבו אחרי" (ריק = בלי, למשל כשמדבר מישהו אחר)', 'At the end: "follow" (empty = none, e.g. when someone else speaks)')}</span>
              <input className="text-input" dir="auto" value={followName} maxLength={60} onChange={(e) => setFollow(e.target.value)} placeholder={L('השם שיופיע בסוף', 'The name shown at the end')} />
            </label>
            <div className="chip-row" role="radiogroup" aria-label={L('צורה', 'Shape')}>
              <button role="radio" aria-checked={aspect === '9:16'} className={`chip-btn${aspect === '9:16' ? ' active' : ''}`} onClick={() => setAspect('9:16')}>
                9:16 · {L('רילס, טיקטוק', 'Reels, TikTok')}
              </button>
              <button role="radio" aria-checked={aspect === '16:9'} className={`chip-btn${aspect === '16:9' ? ' active' : ''}`} onClick={() => setAspect('16:9')}>
                16:9 · {L('יוטיוב', 'YouTube')}
              </button>
            </div>
            {error ? <ErrorNote error={error} onRetry={() => void go()} jump /> : <ReadyNote need={plan.kind === 'reel' || fromPrompt ? ['ai'] : ['transcription', 'ai']} />}
            <div className="cta-wrap">
              <button className="cta" disabled={(fromPrompt && context.trim().length < 12) || missing} onClick={() => void go()}>
                <Sparkles size={20} /> {L('לערוך', 'Edit it')}
              </button>
            </div>
          </>
        )}
        {run && (
          <div className="efm-run neon-progress" style={{ ['--p' as any]: `${Math.round(run.progress * 1000) / 10}%` }}>
            <Loader2 className="spin" size={22} />
            <strong>{Math.round(run.progress * 100)}%</strong>
            <span dir="auto">{run.message}</span>
            <p className="hint">{L('אפשר לסגור את החלון בטלפון ולחזור: העריכה ממשיכה בשרת.', 'You can leave and come back: the edit goes on on the server.')}</p>
          </div>
        )}
        {tasteOpen && taste && <TasteEditor taste={taste} onSaved={(t) => (setTaste(t), setTasteOpen(false))} onCancel={() => setTasteOpen(false)} />}
        {!plan && error && <ErrorNote error={error} />}
      </div>
      {onboard && (
        <Onboarding
          onClose={() => setOnboard(false)}
          onDone={async (c) => {
            setOnboard(false);
            setStyles(await req('GET', '/api/pro/styles'));
            setStyleId(c.id);
            setFollow(null);
          }}
        />
      )}
    </div>
  );
}

/** The creator's taste, as a form. Saved for every automatic edit from now on. */
export function TasteEditor({ taste, onSaved, onCancel }: { taste: Taste; onSaved: (t: Taste) => void; onCancel: () => void }) {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const [t, setT] = useState<Taste>(taste);
  const [note, setNote] = useState('');
  const [pw, setPw] = useState({ word: '', say: '' });
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<Taste>) => setT((x) => ({ ...x, ...p }));
  const save = async () => {
    setBusy(true);
    try {
      onSaved(await req('PUT', '/api/pro/taste', t));
      useStore.getState().notify(L('הטעם נשמר לכל העריכות האוטומטיות', 'Your taste is saved for every automatic edit'));
    } catch (e: any) {
      useStore.getState().notify(String(e.message || e));
    } finally {
      setBusy(false);
    }
  };
  const seg = <K extends keyof Taste>(k: K, opts: [Taste[K], string][]) => (
    <div className="chip-row" role="radiogroup">
      {opts.map(([v, label]) => (
        <button key={String(v)} role="radio" aria-checked={t[k] === v} className={`chip-btn${t[k] === v ? ' active' : ''}`} onClick={() => set({ [k]: v } as any)}>
          {label}
        </button>
      ))}
    </div>
  );
  return (
    <div className="efm-taste">
      <label className="efm-field">
        <span>{L('השם שלך (לסיום "עקבו אחרי")', 'Your name (for the closing "follow")')}</span>
        <input className="text-input" dir="auto" value={t.creator} maxLength={60} onChange={(e) => set({ creator: e.target.value })} />
      </label>
      <label className="efm-check">
        <input type="checkbox" checked={t.follow} onChange={(e) => set({ follow: e.target.checked })} /> {L('לסיים כל סרטון ב"עקבו לעוד"', 'End every video with "follow for more"')}
      </label>
      <label className="efm-check">
        <input type="checkbox" checked={t.logo} onChange={(e) => set({ logo: e.target.checked })} /> {L('הלוגו מערכת המותג על כל סרטון', 'The brand kit logo on every video')}
      </label>
      <div className="efm-field">
        <span>{L('קריינות בסרטון מכמה קליפים', 'Narration of a story from many clips')}</span>
        {seg('narration', [
          ['mine', L('בקול שלי', 'My voice')],
          ['record', L('אקליט בעצמי', 'I record it')],
          ['none', L('בלי, טקסט על המסך', 'None, text on screen')],
        ])}
      </div>
      <label className="efm-field">
        <span>
          {L('קצב הקריינות', 'Narration pace')}: ×{t.tempo.toFixed(2)}
        </span>
        <input type="range" min={1} max={1.35} step={0.01} value={t.tempo} onChange={(e) => set({ tempo: Number(e.target.value) })} />
      </label>
      <div className="efm-field">
        <span>{L('מוזיקה', 'Music')}</span>
        {seg('music', [
          ['compose', L('מולחנת לסרטון', 'Composed for it')],
          ['beat', L('ביט', 'A beat')],
          ['none', L('בלי', 'None')],
        ])}
      </div>
      <div className="efm-field">
        <span>{L('אפקטים: פלאש, אנימציות, סווישים וקליקים', 'Effects: flash, stickers, swishes and clicks')}</span>
        {seg('fx', [
          ['full', L('מלא', 'Full')],
          ['light', L('עדין', 'Light')],
          ['off', L('בלי', 'None')],
        ])}
      </div>
      <label className="efm-check">
        <input type="checkbox" checked={t.landing !== false} disabled={t.fx === 'off'} onChange={(e) => set({ landing: e.target.checked })} /> {L('מילים שנוחתות: ברגע הכי חזק, אם יש כזה', 'Words that land, on the strongest moment, when there is one')}
      </label>
      <div className="efm-field">
        <span>{L('הכללים שלי (כל עריכה קוראת אותם)', 'My rules (every edit reads them)')}</span>
        <ul className="efm-list">
          {t.notes.map((n, i) => (
            <li key={i}>
              <span dir="auto">{n}</span>
              <button className="mini" onClick={() => set({ notes: t.notes.filter((_, j) => j !== i) })} aria-label={L('למחוק', 'Delete')}>
                <Trash2 size={13} />
              </button>
            </li>
          ))}
        </ul>
        <div className="efm-add">
          <input className="text-input" dir="auto" value={note} onChange={(e) => setNote(e.target.value)} placeholder={L('למשל: לפתוח בשאלה ולא בהצהרה', 'e.g. open with a question, not a statement')} />
          <button className="pill sm" disabled={!note.trim()} onClick={() => (set({ notes: [...t.notes, note.trim()] }), setNote(''))}>
            <Plus size={14} /> {L('להוסיף', 'Add')}
          </button>
        </div>
      </div>
      <div className="efm-field">
        <span>{L('הגייה: מילה, ואיך לומר אותה (ריק = לא לומר בכלל)', 'Pronunciation: a word, and how to say it (empty = never say it)')}</span>
        <ul className="efm-list">
          {t.pronounce.map((p, i) => (
            <li key={i}>
              <span dir="auto">
                {p.word} → {p.say || L('(לא לומר)', '(never say)')}
              </span>
              <button className="mini" onClick={() => set({ pronounce: t.pronounce.filter((_, j) => j !== i) })} aria-label={L('למחוק', 'Delete')}>
                <Trash2 size={13} />
              </button>
            </li>
          ))}
        </ul>
        <div className="efm-add">
          <input className="text-input" dir="auto" value={pw.word} onChange={(e) => setPw({ ...pw, word: e.target.value })} placeholder={L('מילה', 'Word')} />
          <input className="text-input" dir="auto" value={pw.say} onChange={(e) => setPw({ ...pw, say: e.target.value })} placeholder={L('לומר כך', 'Say it as')} />
          <button className="pill sm" disabled={!pw.word.trim()} onClick={() => (set({ pronounce: [...t.pronounce, { word: pw.word.trim(), say: pw.say.trim() }] }), setPw({ word: '', say: '' }))}>
            <Plus size={14} />
          </button>
        </div>
      </div>
      <div className="efm-actions">
        <button className="pill" onClick={onCancel}>
          {L('ביטול', 'Cancel')}
        </button>
        <button className="pill strong" onClick={() => void save()} disabled={busy}>
          {busy ? <Loader2 className="spin" size={15} /> : null} {L('לשמור את הטעם', 'Save my taste')}
        </button>
      </div>
    </div>
  );
}
