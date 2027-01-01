// PRO: "edit it for me". One window for any upload: it says what it found and what it will make (a fast story from
// many clips, clips ready to post from a long talk, one polished clip from a short one), asks only whose video it is
// when there are several customers, and starts. Everything else waits under "change before starting". It runs the right automatic edit in the creator's taste, and opens the result. "My taste" edits that taste:
// the name for the closing line, the voice and its pace, music, effects, logo, the standing notes and how words are said.
import { Captions, Check, ChevronDown, ImagePlus, Loader2, Plus, Sparkles, Trash2, UserPlus, Wand2, X } from 'lucide-react';
import { Onboarding } from './Onboarding';
import { useEffect, useRef, useState } from 'react';
import { track } from '../analytics';
import { api, uploadChunked } from '../api';
import { askRating } from '../RateEdit';
import { shapeFromText } from '../../shared/shape';
import { CopyForAgent } from '../components/CopyForAgent';
import { type Choice, choiceBody, choiceWords, DestPick, keepChoice, lastChoice, typedChoice, usual } from '../components/DestPick';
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
  anims?: boolean;
  logo: boolean;
  notes: string[];
  pronounce: { word: string; say: string; why?: string }[];
}
interface Plan {
  kind: 'reel' | 'clips' | 'polish' | 'prompt';
  media: { videos: number; images: number; seconds: number };
  main?: { assetId: string; name: string; duration: number; wide?: boolean };
  why: { he: string; en: string };
  /** Many clips, and someone talks in them. */
  speaks?: boolean;
}
/** A house style: a brand kit and how automatic edits treat it (server/pro/house.ts). */
interface Style {
  id: string;
  name: string;
  isDefault: boolean;
  logoUrl: string | null;
  house: { follow?: string; endCard: boolean; style: string; fx?: 'full' | 'light' | 'off'; broll?: string };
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
  /** What the edit wants them to know (nothing fitting was found, credits to give). */
  notes?: string[];
  /** The same video in the other shape. */
  also?: { projectId: string }[];
}

const req = async (method: string, url: string, body?: any) => {
  const r = await fetch(url, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
};

export function EditForMe({ projectId, initialContext, initialShape, autoStart, canLeave, onClose, onDone }: { projectId: string; /** Written on the home screen. */ initialContext?: string; initialShape?: '9:16' | '16:9'; /** Run at once when the project has no media (a video from the prompt alone). */ autoStart?: boolean; /** The edit can be left running: the screen behind shows it again. */ canLeave?: boolean; onClose: () => void; onDone: (r: EditDone) => void }) {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [taste, setTaste] = useState<Taste | null>(null);
  const [error, setError] = useState('');
  const [context, setContext] = useState(initialContext || '');
  const [goal, setGoal] = useState<Choice>(() => {
    const base = lastChoice() || usual(initialShape === '16:9' ? 'youtube' : 'reel');
    return typedChoice(initialShape && base.shapes !== initialShape ? { ...usual(initialShape === '16:9' ? 'youtube' : 'reel', base.cover) } : base, '', initialContext || '');
  });
  /** Chosen by hand, in words or last time: the footage no longer decides. */
  const shaped = useRef(!!(initialShape || shapeFromText(initialContext || '') || lastChoice()));
  const choose = (c: Choice) => ((shaped.current = true), setGoal(c));
  const write = (v: string) => {
    const c = typedChoice(goal, context, v);
    if (c !== goal) (keepChoice(c), choose(c));
    setContext(v);
  };
  const started = useRef(false);
  /** What it would make if nobody chose otherwise: the way back after trying another choice. */
  const [natural, setNatural] = useState<Plan['kind'] | null>(null);
  const [open, setOpen] = useState(false);
  /** The closing "follow NAME", for this video: the taste's creator by default; empty = none (someone else speaks). */
  const [follow, setFollow] = useState<string | null>(null);
  /** Whose look: a brand kit with its logo, colours, captions and end card. Offered: the project's, the last used, the default. */
  const [styles, setStyles] = useState<Style[]>([]);
  const [styleId, setStyleId] = useState<string | null>(null);
  const style = styles.find((s) => s.id === styleId);
  const followName = follow ?? (typeof style?.house.follow === 'string' ? style.house.follow : taste?.follow ? taste.creator : '');
  /** What to make, when the person chooses it rather than taking the suggestion. */
  const [want, setWant] = useState<'one' | 'reel' | 'clips' | undefined>();
  /** Pictures over the talk: none, what the studio finds, or the person's own. Unset = the suggestion. */
  const [picked, setPicked] = useState<'none' | 'find' | 'own' | null>(null);
  /** Their own videos and photos in this project, beside the talk. */
  const [extras, setExtras] = useState(0);
  const [adding, setAdding] = useState<number | null>(null);
  /** Over many clips: who tells the story. Unset = the suggestion. */
  const [tells, setTells] = useState<'none' | 'mine' | 'record' | null>(null);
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
      .then((r) => (setPlan(r.plan), setNatural((x) => x || r.plan.kind), !shaped.current && r.plan.kind === 'polish' && r.plan.main?.wide && setGoal((c) => usual('youtube', c.cover)), setTaste(r.taste), setVoiceReady(!!r.voiceReady), setNarrator(!!r.narrator), setStyles(r.styles || []), setStyleId((x) => x || r.styleId || null)))
      .catch((e) => setError(String(e.message || e)));
    return () => void (live.current = false);
  }, [projectId, want]);

  const talkId = plan?.main?.assetId;
  const countExtras = async () => {
    if (!talkId) return;
    const p = await api.load(projectId);
    if (live.current) setExtras(p.assets.filter((a) => a.id !== talkId && (a.kind === 'video' || a.kind === 'image') && !a.broll && !a.alpha && !a.source && !/^(VO|SFX|FX|Music|Credit|Logo|Card|B-roll) · /.test(a.name)).length);
  };
  useEffect(() => void countExtras().catch(() => {}), [projectId, talkId]);
  /** Their own pictures go into the project and not onto the timeline: the edit decides where each one fits. */
  const addOwn = async (files: File[]) => {
    if (!files.length) return;
    setError('');
    const all = files.reduce((n, f) => n + f.size, 0) || 1;
    let before = 0;
    try {
      setAdding(0);
      for (const f of files) {
        await uploadChunked(projectId, f, (sent) => live.current && setAdding(Math.min(1, (before + sent) / all)));
        before += f.size;
      }
    } catch (e: any) {
      if (live.current) setError(String(e.message || e));
    } finally {
      await countExtras().catch(() => {});
      if (useStore.getState().project?.id === projectId) await useStore.getState().reload().catch(() => {});
      if (live.current) setAdding(null);
    }
  };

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

  /** Follow a running edit to its end. The phone may sleep or lose its signal on the way: it asks again until it knows. */
  const watch = async (id: string, t0: number) => {
    for (;;) {
      const res = await fetch(`/api/jobs/${id}?wait=1`).catch(() => null);
      if (!live.current) return;
      if (!res || res.status >= 500) {
        await new Promise((r) => setTimeout(r, 2000));
        continue;
      }
      const j = await res.json();
      if (!live.current) return;
      if (!res.ok) throw new Error(j.error || res.statusText);
      if (j.status === 'done') {
        const r = j.result || {};
        track('auto_edit_done', { plan: String(r.kind || ''), sec: Math.round((Date.now() - t0) / 1000), clips: (r.run?.clips || []).length });
        // Asked a little later, once they had a look at it.
        setTimeout(() => askRating(`auto_${r.kind || 'edit'}`), 25_000);
        if (r.kind === 'reel') onDone({ kind: 'reel', projectId: r.projectId, notes: r.notes, also: r.also });
        else onDone({ kind: r.kind, projectId, clips: (r.run?.clips || []).map((c: any) => c.projectId), notes: r.run?.notes });
        return;
      }
      if (j.status === 'error') throw new Error(j.error || 'Failed');
      setRun({ progress: j.progress || 0, message: j.message || '' });
    }
  };
  const failed = (e: any, t0: number) => {
    track('auto_edit_failed', { plan: String(plan?.kind || ''), sec: Math.round((Date.now() - t0) / 1000) });
    if (live.current) (setRun(null), setError(String(e.message || e)));
  };
  // This project is being edited already (they left and came back): show that edit, and never start a second one.
  useEffect(() => {
    void req('GET', '/api/jobs')
      .then((js: any[]) => {
        const j = js.find((x) => x.auto === projectId && x.status === 'running');
        if (!j || !live.current || started.current) return;
        started.current = true;
        setRun({ progress: j.progress || 0, message: j.message || '' });
        const t0 = Date.parse(j.createdAt) || Date.now();
        watch(j.id, t0).catch((e) => failed(e, t0));
      })
      .catch(() => {});
  }, [projectId]);

  const go = async () => {
    started.current = true;
    setError('');
    setRun({ progress: 0.01, message: L('מתחיל', 'Starting') });
    const t0 = Date.now();
    track('auto_edit_start', { plan: String(plan?.kind || ''), styled: !!styleId, dest: goal.dest, shapes: goal.shapes });
    try {
      const job = await req('POST', `/api/projects/${projectId}/pro/auto`, { context: context.trim(), ...choiceBody(goal), ui: isHe ? 'he' : 'en', follow: followName.trim(), ...(want ? { want } : isTalk ? { want: plan!.kind === 'polish' ? 'one' : 'clips' } : {}), ...(isTalk ? { broll: pics === 'find', own: pics !== 'none' } : {}), ...(plan?.kind === 'reel' ? { narration } : {}), ...(styleId ? { brandId: styleId } : {}), ...(initialContext !== undefined ? { inPlace: true } : {}) });
      await watch(job.id, t0);
    } catch (e: any) {
      failed(e, t0);
    }
  };

  const fromPrompt = plan?.kind === 'prompt';
  const isTalk = plan?.kind === 'polish' || plan?.kind === 'clips';
  const pics = picked ?? (extras ? 'own' : style?.house.broll === 'off' || style?.house.style === 'respectful' ? 'none' : 'find');
  const narration = tells ?? (plan?.speaks || !taste || (taste.narration === 'mine' && !voiceReady) ? 'none' : taste.narration);
  /** It cannot work yet: the note above the button says what to connect, before the wait and not after it. */
  const missing = !!ready && (!ready.ai || (!ready.transcription && !ready.checking && (plan?.kind === 'clips' || plan?.kind === 'polish')));
  // From the home screen with only a prompt: nothing to choose, so it starts as soon as the plan says "from a prompt".
  useEffect(() => {
    if (autoStart && !started.current && plan?.kind === 'prompt' && ready?.ai && context.trim().length >= 12) {
      started.current = true;
      void go();
    }
  }, [plan, ready]);

  const what = fromPrompt ? L('סרטון מהרעיון שלך', 'A video from your idea') : plan?.kind === 'reel' ? L('סרטון אחד מכל הצילומים', 'One video from all the footage') : plan?.kind === 'clips' ? L('כמה סרטונים קצרים', 'Several short videos') : L('הסרטון שלך, ערוך', 'Your video, edited');
  const music = taste?.music !== 'none';
  const fx = (style?.house.fx || taste?.fx) !== 'off';
  const spoken = plan?.kind === 'reel' ? narration !== 'none' : !!taste && (taste.narration === 'mine' ? voiceReady || (fromPrompt && narrator) : taste.narration === 'record');
  /** What will happen, one plain line each. */
  const steps = !plan
    ? []
    : ([
        isTalk && L('הקול שלך נשאר, בלי קריינות', 'Your own voice stays, with no narration'),
        plan.kind === 'polish' && L('חותכים שתיקות, גמגומים וחזרות', 'Silences, stumbles and repetitions are cut'),
        plan.kind === 'clips' && L('בוחרים את הרגעים הכי חזקים, וכל אחד הופך לסרטון קצר', 'The strongest moments are chosen, and each becomes a short video'),
        plan.kind === 'reel' && L('בוחרים את הרגעים הטובים ומחברים אותם לסיפור', 'The good moments are chosen and joined into a story'),
        fromPrompt && L('קוראים על הנושא, כותבים תסריט ומביאים צילומים', 'The studio reads about it, writes a script and brings footage'),
        (plan.kind === 'reel' || fromPrompt) && spoken && ((plan.kind === 'reel' ? narration : taste?.narration) === 'record' ? L('מקבלים טקסט, ומקליטים אותו בעצמכם', 'You get a script and record it yourself') : L('מוסיפים קריינות', 'Narration is added')),
        L('מוסיפים כתוביות', 'Captions are added'),
        isTalk && pics === 'find' && L('מציגים תמונות של מה שמוזכר, כשיש מתאימות', 'Pictures of what is mentioned are shown, when fitting ones exist'),
        isTalk && pics === 'own' && L('מציגים את התמונות והסרטונים שהוספת', 'The pictures and videos you added are shown'),
        (music || fx) && (music && fx ? L('מוסיפים מוזיקה וצלילים', 'Music and sounds are added') : music ? L('מוסיפים מוזיקה', 'Music is added') : L('מוסיפים צלילים', 'Sounds are added')),
        style ? L(`הלוגו והצבעים של ${style.name}`, `${style.name}'s logo and colours`) : taste?.logo && L('מוסיפים את הלוגו', 'Your logo is added'),
      ].filter(Boolean) as string[]);
  /** What can be made of this footage. One video from all of it needs more than one. */
  const talks = !!plan?.main || !!plan?.speaks || natural === 'polish' || natural === 'clips';
  const kinds: [Plan['kind'], 'one' | 'reel' | 'clips', string][] = [
    ...(talks ? ([['polish', 'one', L('הסרטון שלי, ערוך', 'My video, edited')], ['clips', 'clips', L('כמה סרטונים קצרים', 'Several short videos')]] as [Plan['kind'], 'one' | 'clips', string][]) : []),
    ...((plan?.media.videos || 0) + (plan?.media.images || 0) > 1 ? ([['reel', 'reel', L('סרטון אחד מכל הצילומים', 'One video from all the footage')]] as [Plan['kind'], 'reel', string][]) : []),
  ];
  /** Asked in the open when nothing was chosen on the way in; under "change something" when it was. */
  const whatBox = plan && kinds.length > 1 && (
      <div className="efm-context">
        <span className="efm-q">{L('מה להכין?', 'What to make?')}</span>
        <div className="chip-row wrap" role="radiogroup" aria-label={L('מה להכין?', 'What to make?')}>
          {kinds.map(([k, w, label]) => (
            <button key={k} role="radio" aria-checked={plan.kind === k} className={`chip-btn${plan.kind === k ? ' active' : ''}`} onClick={() => setWant(w)}>
              {label}
            </button>
          ))}
        </div>
        <p className="hint">{isHe ? plan.why.he : plan.why.en}</p>
      </div>
    );
  const contextBox = (
    <label className="efm-context">
      <span className="efm-q">{fromPrompt ? L('על מה הסרטון?', 'What is the video about?') : L('משהו שחשוב שנדע? (לא חובה)', 'Anything we should know? (optional)')}</span>
      <textarea dir="auto" rows={fromPrompt ? 5 : 3} maxLength={4000} value={context} onChange={(e) => write(e.target.value)} placeholder={fromPrompt ? L('למשל: סרטון על האייפון החדש: מה חדש בו, למי הוא מתאים, והאם שווה לשדרג', 'e.g. a video about the new iPhone: what is new, who it is for, and whether to upgrade') : L('למשל: מדברת דנה לוי. הכי חשוב הסיפור על הלקוח הראשון', 'e.g. Dana Levi speaks. The story about the first customer matters most')} />
    </label>
  );
  return (
    <div className="scrim" onPointerDown={(e) => e.target === e.currentTarget && !run && onClose()}>
      <div className="dialog efm" role="dialog" aria-modal="true" aria-label={L('לערוך לי את הסרטון', 'Edit it for me')}>
        <header>
          <h2>
            <Wand2 size={20} /> {tasteOpen ? L('ההעדפות הקבועות שלי', 'My usual preferences') : run ? L('עורכים את הסרטון', 'Editing your video') : what}
          </h2>
          {(!run || canLeave) && (
            <button className="icon-btn sm" onClick={onClose} aria-label={L('סגירה', 'Close')}>
              <X size={18} />
            </button>
          )}
        </header>
        {!plan && !run && !error && <Loader2 className="spin" />}
        {plan && !run && !tasteOpen && (
          <>
            {fromPrompt && contextBox}
            {whatBox}
            <div className="efm-context">
              <span className="efm-q">{L('לאן הסרטון?', 'Where does it go?')}</span>
              <DestPick value={goal} onChange={choose} />
            </div>
            {!fromPrompt && contextBox}
            <ul className="efm-steps">
              {steps.map((s) => (
                <li key={s}>
                  <Check size={17} aria-hidden="true" /> <span dir="auto">{s}</span>
                </li>
              ))}
            </ul>
            {isTalk && (
              <div className="efm-context">
                <span className="efm-q">{L('להציג תמונות וסרטונים בזמן הדיבור?', 'Show pictures and videos while you talk?')}</span>
                <div className="chip-row wrap" role="radiogroup" aria-label={L('להציג תמונות וסרטונים בזמן הדיבור?', 'Show pictures and videos while you talk?')}>
                  {(
                    [
                      ['none', L('בלי', 'No')],
                      ['find', L('שהסטודיו ימצא', 'Let the studio find them')],
                      ['own', L('אוסיף משלי', 'I will add my own')],
                    ] as const
                  ).map(([v, label]) => (
                    <button key={v} role="radio" aria-checked={pics === v} className={`chip-btn${pics === v ? ' active' : ''}`} disabled={adding !== null} onClick={() => setPicked(v)}>
                      {label}
                    </button>
                  ))}
                </div>
                {pics === 'own' && (
                  <div className="efm-own">
                    <label className="pill">
                      {adding === null ? <ImagePlus size={18} /> : <Loader2 className="spin" size={18} />}
                      {adding !== null ? `${L('מעלה', 'Uploading')} ${Math.round(adding * 100)}%` : extras ? L('להוסיף עוד', 'Add more') : L('לבחור תמונות וסרטונים', 'Choose pictures and videos')}
                      <input
                        type="file"
                        accept="image/*,video/*"
                        multiple
                        hidden
                        disabled={adding !== null}
                        onChange={(e) => {
                          const f = [...(e.target.files || [])];
                          e.target.value = '';
                          void addOwn(f);
                        }}
                      />
                    </label>
                    {extras > 0 && <span role="status">{extras === 1 ? L('נוסף אחד. הסטודיו ישים אותו במקום המתאים.', 'One added. The studio puts it where it fits.') : L(`נוספו ${extras}. הסטודיו ישים כל אחד במקום המתאים.`, `${extras} added. The studio puts each where it fits.`)}</span>}
                  </div>
                )}
              </div>
            )}
            {plan.kind === 'reel' && (
              <div className="efm-context">
                <span className="efm-q">{L('להוסיף קריינות?', 'Add a narration?')}</span>
                <div className="chip-row wrap" role="radiogroup" aria-label={L('להוסיף קריינות?', 'Add a narration?')}>
                  {(
                    [
                      ['none', L('בלי קריינות', 'No narration')],
                      ...(voiceReady ? [['mine', L('בקול שלי', 'In my voice')]] : []),
                      ['record', L('אקליט בעצמי', 'I will record it')],
                    ] as ['none' | 'mine' | 'record', string][]
                  ).map(([v, label]) => (
                    <button key={v} role="radio" aria-checked={narration === v} className={`chip-btn${narration === v ? ' active' : ''}`} onClick={() => setTells(v)}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {styles.length > 1 && (
              <div className="efm-context">
                <span className="efm-q">{L('של מי הסרטון?', 'Whose video is it?')}</span>
                <div className="chip-row wrap efm-styles" role="radiogroup" aria-label={L('של מי הסרטון?', 'Whose video is it?')}>
                  {styles.map((s) => (
                    <button key={s.id} role="radio" aria-checked={styleId === s.id} className={`chip-btn${styleId === s.id ? ' active' : ''}`} onClick={() => (setStyleId(s.id), setFollow(null))}>
                      {s.logoUrl && <img src={s.logoUrl} alt="" />}
                      <span dir="auto">{s.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            <button className="efm-more" aria-expanded={open} onClick={() => setOpen(!open)}>
              {L('לשנות משהו לפני שמתחילים', 'Change something before starting')} <ChevronDown size={18} className={`nav-more${open ? ' open' : ''}`} />
            </button>
            {open && (
              <div className="efm-fold">
                <label className="efm-context">
                  <span className="efm-q">{L('את מי לבקש לעקוב בסוף? (ריק = בלי)', 'Who to follow, at the end? (empty = nobody)')}</span>
                  <input className="text-input" dir="auto" value={followName} maxLength={60} onChange={(e) => setFollow(e.target.value)} placeholder={L('שם', 'A name')} />
                </label>
                {style && owner && (
                  <div className="efm-outro">
                    {style.outroUrl ? style.outroKind === 'video' ? <video src={style.outroUrl} muted playsInline /> : <img src={style.outroUrl} alt="" /> : null}
                    <span>{style.outroUrl ? L(`תמונת הסיום של ${style.name}`, `${style.name}'s closing picture`) : L(`תמונה או סרטון קצר לסוף כל סרטון של ${style.name}`, `A picture or a short video to end every ${style.name} video`)}</span>
                    <label className="pill sm">
                      {style.outroUrl ? L('להחליף', 'Replace') : L('להוסיף', 'Add')}
                      <input type="file" accept="image/png,image/jpeg,image/webp,video/mp4,video/quicktime,video/webm" hidden onChange={(e) => void uploadOutro(e.target.files?.[0])} />
                    </label>
                  </div>
                )}
                {style && owner && style.lookFrom !== projectId && (
                  <div className="efm-outro">
                    <span>{L(`שכל סרטון של ${style.name} ייראה כמו הסרטון הזה`, `Make every ${style.name} video look like this one`)}</span>
                    <button className="pill sm" onClick={() => void saveLook()}>
                      {L('לשמור עיצוב', 'Save the look')}
                    </button>
                  </div>
                )}
                {owner && (
                  <div className="efm-links">
                    {taste && (
                      <button className="linkish" onClick={() => setTasteOpen(true)}>
                        {L('ההעדפות הקבועות שלי', 'My usual preferences')}
                      </button>
                    )}
                    <button className="linkish" onClick={() => setOnboard(true)}>
                      <UserPlus size={15} /> {L('לקוח חדש', 'New customer')}
                    </button>
                  </div>
                )}
              </div>
            )}
            {error ? <ErrorNote error={error} onRetry={() => void go()} jump /> : <ReadyNote need={plan.kind === 'reel' || fromPrompt ? ['ai'] : ['transcription', 'ai']} />}
            {(missing || error) && !(fromPrompt && context.trim().length < 12) && (
              <CopyForAgent
                projectId={projectId}
                main
                request={[`${what}. ${choiceWords(goal, isHe)}`, context.trim(), ...steps.map((x) => `- ${x}`)].filter(Boolean).join('\n')}
              />
            )}
            <div className="cta-wrap" hidden={owner && !!ready && !ready.ai}>
              <button className="cta" disabled={(fromPrompt && context.trim().length < 12) || missing || adding !== null || (isTalk && pics === 'own' && !extras)} onClick={() => void go()}>
                <Sparkles size={20} /> {L('להתחיל', 'Start')}
              </button>
            </div>
          </>
        )}
        {run && (
          <div className="efm-run neon-progress" style={{ ['--p' as any]: `${Math.round(run.progress * 1000) / 10}%` }}>
            <Loader2 className="spin" size={22} />
            <strong>{Math.round(run.progress * 100)}%</strong>
            <span dir="auto">{run.message}</span>
            <p className="hint">{L('זה לוקח כמה דקות. אפשר לצאת ולחזור, העריכה ממשיכה לבד.', 'This takes a few minutes. You can leave and come back, the edit goes on by itself.')}</p>
          </div>
        )}
        {tasteOpen && taste && <TasteEditor taste={taste} onSaved={(t) => (setTaste(t), setTasteOpen(false))} onCancel={() => setTasteOpen(false)} />}
        {!plan && !run && error && <ErrorNote error={error} />}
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
      useStore.getState().notify(L('נשמר, לכל הסרטונים הבאים', 'Your taste is saved for every automatic edit'));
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
        <span>{L('השם שלך, לבקשה לעקוב בסוף', 'Your name (for the closing "follow")')}</span>
        <input className="text-input" dir="auto" value={t.creator} maxLength={60} onChange={(e) => set({ creator: e.target.value })} />
      </label>
      <label className="efm-check">
        <input type="checkbox" checked={t.follow} onChange={(e) => set({ follow: e.target.checked })} /> {L('לבקש לעקוב בסוף כל סרטון', 'End every video with "follow for more"')}
      </label>
      <label className="efm-check">
        <input type="checkbox" checked={t.logo} onChange={(e) => set({ logo: e.target.checked })} /> {L('הלוגו שלי על כל סרטון', 'The brand kit logo on every video')}
      </label>
      <div className="efm-field">
        <span>{L('קריינות, בסרטון מכמה צילומים', 'Narration of a story from many clips')}</span>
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
          ['compose', L('מוזיקה מיוחדת לסרטון', 'Composed for it')],
          ['beat', L('קצב תופים', 'A beat')],
          ['none', L('בלי', 'None')],
        ])}
      </div>
      <div className="efm-field">
        <span>{L('אפקטים: ציורים, הדגשות וצלילים', 'Effects: stickers, highlights and sounds')}</span>
        {seg('fx', [
          ['full', L('מלא', 'Full')],
          ['light', L('עדין', 'Light')],
          ['off', L('בלי', 'None')],
        ])}
      </div>
      <label className="efm-check">
        <input type="checkbox" checked={t.landing !== false} disabled={t.fx === 'off'} onChange={(e) => set({ landing: e.target.checked })} /> {L('מילים גדולות שנוחתות על המסך ברגע הכי חזק', 'Words that land, on the strongest moment, when there is one')}
      </label>
      <label className="efm-check">
        <input type="checkbox" checked={t.anims !== false} disabled={t.fx === 'off'} onChange={(e) => set({ anims: e.target.checked })} /> {L('אנימציה כשנאמרים מספר, רשימה או השוואה', 'An animation when a number, a list or a comparison is said')}
      </label>
      <div className="efm-field">
        <span>{L('בקשות קבועות, לכל סרטון', 'My rules (every edit reads them)')}</span>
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
        <span>{L('איך לומר מילים (ריק = לא לומר בכלל)', 'Pronunciation: a word, and how to say it (empty = never say it)')}</span>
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
          {busy ? <Loader2 className="spin" size={15} /> : null} {L('שמירה', 'Save my taste')}
        </button>
      </div>
    </div>
  );
}
