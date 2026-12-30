// A new video, from the file to the result, on one screen of its own (0.17.0). The same on a phone and on a computer:
//   1. the file goes up (or comes from the media library), and nothing else is on the screen
//   2. meanwhile one choice: only captions, or an advanced edit with a plain switch for each thing it may add
//   3. whose look: shown only to people who have a brand, with theirs already on; several brands, a choice
//   4. it works, says what it is doing, and opens the finished video
// Before, the studio stood behind the upload and one of two different windows opened after it, each asking about
// kinds of videos and not about what the person wanted (Yuval, 30.12.2026: "I only wanted to upload it and get captions").
import { AudioLines, Captions, Check, Film, ImagePlus, Loader2, Music, Palette, Scissors, Sparkles, SlidersHorizontal, Wand2, X } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { CAPTION_LANGS } from '../../shared/presets';
import { shapeOfFootage } from '../../shared/shape';
import type { Job } from '../../shared/types';
import { dayName, isFileName } from '../../shared/names';
import { askRating } from '../RateEdit';
import { guardLeave } from '../actions';
import { track } from '../analytics';
import { type LibraryItem, api, uploadChunked } from '../api';
import { CopyForAgent } from '../components/CopyForAgent';
import { ErrorNote } from '../components/ErrorNote';
import { ReadyNote } from '../components/Setup';
import { type Choice, choiceBody, choiceWords, DestPick, keepChoice, lastChoice, typedChoice, usual } from '../components/DestPick';
import { useT } from '../i18n';
import { useMe, useReady } from '../me';
import { pro } from '../proSlot';
import { Library } from './Library';
import './flow.css';

export interface FlowStart {
  files?: File[];
  items?: LibraryItem[];
  /** Footage that is already in a project: only the choice is left, or work that is still running. */
  projectId?: string;
  /** Open on the advanced edit. */
  advanced?: boolean;
}
export interface FlowDone {
  kind: 'captions' | 'reel' | 'clips' | 'polish' | 'free';
  /** The finished video. */
  projectId: string;
  /** All of them, when it made several. */
  clips: string[];
  /** The footage they were made from. */
  from: string;
  notes: string[];
  /** The same video in the other shape, a project of its own. */
  also?: { projectId: string; shape: string }[];
}
interface Brand {
  id: string;
  name: string;
  isDefault: boolean;
  logoUrl: string | null;
}
interface Footage {
  videos: number;
  images: number;
  duration: number;
  /** All of it was filmed wide. One tall video among them makes the usual result a tall one. */
  wide: boolean;
}
interface Picks {
  silences: boolean;
  shorten: boolean;
  broll: boolean;
  music: boolean;
  effects: boolean;
}

const made = (name: string) => /^(VO|SFX|FX|Music|Credit|Logo|Card|B-roll) · /.test(name);
const isKind = (f: File, k: 'video' | 'image') => f.type.startsWith(`${k}/`) || (k === 'video' ? /\.(mov|mp4|m4v|mkv|webm|avi)$/i : /\.(jpe?g|png|webp|heic|gif)$/i).test(f.name);

/** What a file on this device holds, before it goes up. */
const measure = (f: File) =>
  new Promise<{ duration: number; wide: boolean }>((resolve) => {
    const v = document.createElement('video');
    const url = URL.createObjectURL(f);
    const end = (x: { duration: number; wide: boolean }) => (URL.revokeObjectURL(url), resolve(x));
    v.preload = 'metadata';
    v.muted = true;
    v.onloadedmetadata = () => end({ duration: Number.isFinite(v.duration) ? v.duration : 0, wide: v.videoWidth > v.videoHeight });
    v.onerror = () => end({ duration: 0, wide: false });
    setTimeout(() => end({ duration: 0, wide: false }), 6000);
    v.src = url;
  });

const saved = (): Partial<Picks> => {
  try {
    return JSON.parse(localStorage.getItem('studio.flow') || '{}');
  } catch {
    return {};
  }
};

/** What a finished job made. */
export const doneOf = (r: any, from: string): FlowDone => {
  const clips = (r.run?.clips || []).map((c: any) => c.projectId as string);
  const kind = r.trackId ? 'captions' : r.kind;
  return { kind, projectId: kind === 'captions' ? from : r.kind === 'reel' ? r.projectId : clips[0] || from, clips, from, notes: r.run?.notes || r.notes || [], also: r.also || [] };
};

export function Switch({ icon, label, sub, on, onChange, children }: { icon: ReactNode; label: string; sub?: string; on: boolean; onChange: (v: boolean) => void; children?: ReactNode }) {
  return (
    <div className="fl-switch">
      <button role="switch" aria-checked={on} onClick={() => onChange(!on)}>
        {icon}
        <span>
          <b>{label}</b>
          {sub && <small>{sub}</small>}
        </span>
        <i aria-hidden="true" />
      </button>
      {on && children}
    </div>
  );
}

export function NewVideo({ start, onSettings, onClose, onDone }: { start: FlowStart; /** The standing taste of the automatic edits. */ onSettings?: () => void; /** `working`: it goes on without this screen. */ onClose: (working: boolean) => void; onDone: (r: FlowDone) => void }) {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const [phase, setPhase] = useState<'choose' | 'work'>('choose');
  const [mode, setMode] = useState<'captions' | 'edit'>(start.advanced ? 'edit' : 'captions');
  const [up, setUp] = useState<{ value: number; part: string } | null>({ value: 0, part: '' });
  const [error, setError] = useState('');
  const [failedUp, setFailedUp] = useState(false);
  const [foot, setFoot] = useState<Footage | null>(null);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [brandId, setBrandId] = useState('');
  const [voice, setVoice] = useState(false);
  const [picks, setPicks] = useState<Picks>({ silences: true, shorten: true, broll: true, music: true, effects: true, ...saved() });
  const [several, setSeveral] = useState(false);
  const [tells, setTells] = useState<'' | 'mine' | 'record'>('');
  const [own, setOwn] = useState<{ files: File[]; items: LibraryItem[] }>({ files: [], items: [] });
  const [wish, setWish] = useState('');
  /** Chosen here or last time; until then, what the footage suggests. */
  const [chosen, setChosen] = useState<Choice | null>(lastChoice);
  const goal: Choice = chosen || usual(foot?.wide ? 'youtube' : 'reel');
  const ai = useReady((s) => s.ready?.ai);
  const owner = useMe((s) => s.owner);
  /** No AI in the studio: the main button hands the same choices to an agent of theirs instead of failing. */
  const byAgent = pro && mode === 'edit' && ai === false && owner;
  const [speech, setSpeech] = useState<'he' | 'en' | 'auto'>(isHe ? 'he' : 'auto');
  const [to, setTo] = useState('');
  const [langs, setLangs] = useState(false);
  const [job, setJob] = useState<{ value: number; message: string } | null>(null);
  /** An edit of this footage that ended while they were away. */
  const [ended, setEnded] = useState<FlowDone | null>(null);
  const [library, setLibrary] = useState(false);
  const live = useRef(true);
  const abort = useRef<AbortController | null>(null);
  const project = useRef('');
  /** The project was made here: leaving with nothing chosen takes it away again (the file stays in the library). */
  const mine = useRef(false);
  /** It holds an edit already: another one is made beside it, never over it. */
  const edited = useRef(false);
  const ready = useRef<Promise<string>>(Promise.resolve(''));
  const picker = useRef<HTMLInputElement>(null);
  const set = (p: Partial<Picks>) =>
    setPicks((x) => {
      const n = { ...x, ...p };
      try {
        localStorage.setItem('studio.flow', JSON.stringify(n));
      } catch {}
      return n;
    });

  // ---------- 1. the file ----------

  const nameFor = async (own: string) => {
    const base = isFileName(own) ? dayName(new Date(), isHe) : own.slice(0, 60);
    const taken = new Set((await api.projects().catch(() => [])).map((x) => x.name));
    let name = base;
    for (let n = 2; taken.has(name); n++) name = `${base} (${n})`;
    return name;
  };
  const bring = async (): Promise<string> => {
    if (start.projectId) {
      const p = await api.load(start.projectId);
      edited.current = p.tracks.some((t) => (t.kind === 'text' || t.kind === 'caption') && t.clips.length);
      const used = new Set(p.tracks.flatMap((t) => (t.kind === 'video' ? t.clips.map((c) => c.assetId) : [])));
      const media = p.assets.filter((a) => (a.kind === 'video' || a.kind === 'image') && !a.broll && !a.alpha && !made(a.name));
      const videos = media.filter((a) => a.kind === 'video' && (used.has(a.id) || !used.size));
      setFoot({ videos: videos.length, images: media.filter((a) => a.kind === 'image').length, duration: Math.max(0, ...videos.map((a) => a.duration)), wide: shapeOfFootage(videos.length ? videos : media) === '16:9' });
      return p.id;
    }
    const files = start.files || [];
    const items = start.items || [];
    const first = files.length ? files[0].name : items[0]?.name || '';
    const id = project.current || (await api.create(await nameFor(first.replace(/\.[^.]+$/, '')))).id;
    project.current = id;
    mine.current = true;
    const got: { id: string; kind: string }[] = [];
    for (const it of items) got.push(await api.reuse(id, it));
    const all = files.reduce((n, f) => n + f.size, 0) || 1;
    let before = 0;
    for (const [i, f] of files.entries()) {
      const part = files.length > 1 ? L(` ${i + 1} מתוך ${files.length}`, ` ${i + 1} of ${files.length}`) : '';
      got.push(await uploadChunked(id, f, (sent) => live.current && setUp({ value: Math.min(0.99, (before + sent) / all), part }), abort.current!.signal, i === 0 && !items.length));
      before += f.size;
    }
    // One video with pictures beside it: the pictures are for showing over it, so only the video goes on the timeline.
    const videos = got.filter((a) => a.kind === 'video');
    for (const a of videos.length === 1 ? videos : got) await api.op(id, 'add_clip', { assetId: a.id });
    return id;
  };
  const prepare = () => {
    setError('');
    setFailedUp(false);
    setUp({ value: start.files?.length ? 0 : 1, part: '' });
    abort.current = new AbortController();
    const free = guardLeave();
    const p = bring();
    ready.current = p;
    p.then(
      (id) => {
        project.current = id;
        if (live.current) setUp(null);
      },
      (e) => {
        if (!live.current || e.message === 'Cancelled') return;
        (setUp(null), setFailedUp(true), setPhase('choose'), setError(String(e.message || e)));
      },
    ).finally(free);
  };
  useEffect(() => {
    live.current = true;
    prepare();
    const { files = [], items = [] } = start;
    if (files.length || items.length) {
      const videos = files.filter((f) => isKind(f, 'video'));
      const base: Footage = { videos: videos.length + items.filter((x) => x.kind === 'video').length, images: files.filter((f) => isKind(f, 'image')).length + items.filter((x) => x.kind === 'image').length, duration: Math.max(0, ...items.map((x) => (x.kind === 'video' ? x.duration : 0))), wide: items.some((x) => x.kind === 'video') && items.every((x) => x.kind !== 'video' || x.wide) };
      setFoot(base);
      if (videos.length) void Promise.all(videos.slice(0, 12).map(measure)).then((all) => live.current && setFoot({ ...base, duration: Math.max(base.duration, ...all.map((m) => m.duration)), wide: all.every((m) => m.wide) && items.every((x) => x.kind !== 'video' || x.wide) }));
    }
    if (pro) {
      void fetch('/api/pro/taste').then((r) => (r.ok ? r.json() : null)).then((t) => t && live.current && setPicks((x) => ({ ...x, music: t.music !== 'none', effects: t.fx !== 'off', ...saved() }))).catch(() => {});
      void ready.current
        .then((id) => fetch(`/api/projects/${id}/pro/auto`))
        .then((r) => (r.ok ? r.json() : null))
        .then((r) => r && live.current && setVoice(!!r.voiceReady))
        .catch(() => {});
    }
    void fetch('/api/brands')
      .then((r) => (r.ok ? r.json() : []))
      .then((list: Brand[]) => {
        if (!live.current || !Array.isArray(list)) return;
        setBrands(list);
        // Theirs is on unless they take it off; for someone with several, their own.
        setBrandId((x) => x || (list.find((b) => b.isDefault) || list[0])?.id || '');
      })
      .catch(() => {});
    // They left while it was working, or it ended since.
    if (start.projectId)
      void fetch('/api/jobs')
        .then((r) => r.json())
        .then((js: Job[]) => {
          if (!live.current) return;
          const id = start.projectId!;
          const j = js.find((x) => x.status === 'running' && (x.auto === id || (x.kind === 'captions' && x.projectId === id)));
          if (j) {
            setMode(j.auto ? 'edit' : 'captions');
            setPhase('work');
            setJob({ value: j.progress || 0, message: j.message || '' });
            void watch(j.id, Date.parse(j.createdAt) || Date.now()).catch(fail);
            return;
          }
          const last = js.filter((x) => x.auto === id && x.status === 'done').pop()?.result;
          if (last) setEnded(doneOf(last, id));
        })
        .catch(() => {});
    return () => void (live.current = false);
  }, []);

  // ---------- 2. the work ----------

  const fail = (e: any) => {
    if (!live.current) return;
    setJob(null);
    setPhase('choose');
    setError(String(e.message || e));
  };
  /** Follow the job to its end. A phone may sleep or lose its signal on the way: it asks again until it knows. */
  const watch = async (id: string, t0: number) => {
    for (;;) {
      const res = await fetch(`/api/jobs/${id}?wait=1`).catch(() => null);
      if (!live.current) return;
      if (!res || res.status >= 500) {
        await new Promise((r) => setTimeout(r, 2000));
        continue;
      }
      const j = await res.json().catch(() => ({}));
      if (!live.current) return;
      if (!res.ok) throw new Error(j.error || res.statusText);
      if (j.status === 'error') throw new Error(j.error || 'Failed');
      if (j.status === 'done') {
        const r = doneOf(j.result || {}, j.auto || j.projectId);
        track('auto_edit_done', { plan: r.kind, sec: Math.round((Date.now() - t0) / 1000), clips: r.clips.length });
        if (r.kind !== 'captions') setTimeout(() => askRating(`auto_${r.kind}`), 25_000);
        return onDone(r);
      }
      setJob({ value: j.progress || 0, message: j.message || '' });
    }
  };
  const talk = !!foot && foot.videos === 1;
  const go = async () => {
    setError('');
    setPhase('work');
    setJob(null);
    const t0 = Date.now();
    let uploaded = false;
    try {
      const id = await ready.current;
      uploaded = true;
      if (!live.current) return;
      const ui = isHe ? 'he' : 'en';
      const brand = brands.length && brandId ? { brandId } : {};
      if (mode === 'captions') {
        track('flow_start', { mode: 'captions', styled: !!brandId });
        setJob({ value: 0, message: '' });
        const j = await api.captions(id, { language: speech, proofread: true, ui, ...brand, ...(brandId && brands.length ? {} : { preset: 'glass' }), ...(to ? { translateTo: to } : {}) });
        return await watch(j.id, t0);
      }
      for (const it of own.items) await api.reuse(id, it);
      for (const [i, f] of own.files.entries()) {
        await uploadChunked(id, f, (sent) => live.current && setUp({ value: sent / Math.max(1, f.size), part: L(` תמונות ${i + 1} מתוך ${own.files.length}`, ` pictures ${i + 1} of ${own.files.length}`) }), abort.current?.signal);
      }
      setUp(null);
      setOwn({ files: [], items: [] });
      setJob({ value: 0, message: '' });
      track('flow_start', { mode: 'edit', styled: !!brandId, narrated: !!tells, clips: several });
      const body = {
        ui,
        inPlace: !edited.current,
        context: wish.trim(),
        ...choiceBody(goal),
        want: !talk || tells ? 'reel' : several ? 'clips' : 'one',
        broll: picks.broll,
        music: picks.music,
        effects: picks.effects,
        silences: picks.silences,
        shorten: picks.shorten,
        narration: tells || 'none',
        ...(tells ? { narrated: true } : {}),
        ...(brands.length && !brandId ? { brand: false } : brand),
      };
      const r = await fetch(`/api/projects/${id}/pro/auto`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || r.statusText);
      await watch(j.id, t0);
    } catch (e: any) {
      // A failed upload was already told, with its own way to try again.
      if (uploaded) (setUp(null), fail(e));
    }
  };
  /** The same choices in words, for an agent of theirs. */
  const asRequest = () =>
    [
      L('לערוך את הסרטון הזה מהצילומים שבפרויקט, ולהשתמש בכולם.', 'Edit this video from the footage in the project, and use all of it.'),
      choiceWords(goal, isHe),
      wish.trim(),
      `${L('להוסיף: ', 'Add: ')}${[L('כתוביות', 'captions'), picks.broll && L('תמונות של מה שנאמר', 'pictures of what is said'), picks.music && L('מוזיקת רקע שקטה', 'quiet background music'), picks.effects && L('אפקטים וצלילים', 'effects and sounds'), tells && L('קריינות', 'a narration')].filter(Boolean).join(', ')}.`,
      talk && !tells && [picks.silences && L('להסיר שתיקות וגמגומים.', 'Remove silences and fillers.'), several ? L('לחתוך לכמה סרטונים קצרים.', 'Cut it into several short videos.') : picks.shorten && L('לקצר לעיקר ולפתוח במשפט הכי חזק.', 'Cut to the essence and open with the strongest sentence.')].filter(Boolean).join(' '),
      brands.find((b) => b.id === brandId) && L(`עם המותג ${brands.find((b) => b.id === brandId)!.name}.`, `With the ${brands.find((b) => b.id === brandId)!.name} brand.`),
    ]
      .filter(Boolean)
      .join('\n');
  const close = async () => {
    if (up && start.files?.length) {
      if (!confirm(L('להפסיק את ההעלאה?', 'Stop the upload?'))) return;
      abort.current?.abort();
    }
    live.current = false;
    const id = project.current;
    if (id && mine.current && phase === 'choose') await api.remove(id).catch(() => {});
    onClose(phase === 'work' && !up);
  };
  const free = () => void ready.current.then((id) => live.current && onDone({ kind: 'free', projectId: id, clips: [], from: id, notes: [] })).catch(() => {});

  // ---------- the screen ----------

  const percent = (v: number) => `${Math.round(v * 100)}%`;
  const upText = up ? (up.value >= 1 || !start.files?.length ? L('מכין את הסרטון', 'Preparing the video') : `${L('מעלה', 'Uploading')}${up.part}`) : '';
  const owns = own.files.length + own.items.length;
  const doing = mode === 'captions' ? L('מתמלל ומוסיף כתוביות', 'Transcribing and adding captions') : L('עורך את הסרטון', 'Editing the video');
  const stage = up ? 0 : 1;

  return (
    <div className="fl" role="dialog" aria-modal="true" aria-label={L('סרטון חדש', 'A new video')}>
      <header className="fl-top">
        <h1>{L('סרטון חדש', 'New video')}</h1>
        <button className="fl-x" onClick={() => void close()} aria-label={L('סגירה', 'Close')}>
          <X size={22} />
        </button>
      </header>
      {phase === 'work' ? (
        <div className="fl-body fl-work">
          <div className="fl-ring" style={{ ['--v' as any]: up ? up.value : job?.value || 0 }}>
            <b dir="ltr">{percent(up ? up.value : job?.value || 0)}</b>
          </div>
          <h2>{up ? upText : doing}</h2>
          <p className="fl-msg" dir="auto" role="status">
            {up ? '' : job?.message || L('מתחיל', 'Starting')}
          </p>
          <ol className="fl-steps">
            {[start.files?.length ? L('העלאה', 'Upload') : L('הסרטון', 'The video'), mode === 'captions' ? L('תמלול', 'Captions') : L('עריכה', 'Edit'), L('מוכן', 'Ready')].map((s, i) => (
              <li key={s} aria-current={i === stage ? 'step' : undefined} className={i < stage ? 'done' : ''}>
                {i < stage ? <Check size={16} /> : <i>{i + 1}</i>} {s}
              </li>
            ))}
          </ol>
          <p className="fl-note">{up ? L('להשאיר את המסך הזה פתוח עד שההעלאה מסתיימת.', 'Keep this screen open until the upload ends.') : L('אפשר לסגור ולחזור אחר כך. העבודה ממשיכה, והסרטון יחכה ברשימה.', 'You can close this and come back. The work goes on, and the video will wait in the list.')}</p>
        </div>
      ) : (
        <>
          <div className="fl-body">
            {/* Always here, at the same height, so nothing below it moves when the upload ends. */}
            <div className={`fl-up${up || failedUp ? '' : ' done'}`} role="status">
              {up ? <Loader2 size={18} className="spin" /> : failedUp ? <X size={18} /> : <Check size={18} />}
              <span dir="auto">{up ? upText : failedUp ? L('הסרטון לא עלה', 'The video did not come up') : L('הסרטון כאן', 'The video is here')}</span>
              <b dir="ltr">{up && start.files?.length ? percent(up.value) : ''}</b>
              <i style={{ width: up ? percent(Math.max(0.02, up.value)) : '100%' }} />
            </div>
            {error && <ErrorNote error={error} onRetry={failedUp ? prepare : undefined} jump />}
            {ended && (
              <button className="fl-ended" onClick={() => onDone(ended)}>
                <Check size={20} /> {L('הסרטון הערוך כבר מוכן. לפתוח אותו', 'The edited video is ready. Open it')}
              </button>
            )}
            <h2>{L('מה לעשות עם הסרטון?', 'What should we do with it?')}</h2>
            <div className="fl-modes" role="radiogroup" aria-label={L('מה לעשות עם הסרטון?', 'What should we do with it?')}>
              <button role="radio" aria-checked={mode === 'captions'} onClick={() => setMode('captions')}>
                <Captions size={28} />
                <b>{L('תמלול וכתוביות', 'Captions')}</b>
                <small>{L('הסרטון נשאר כמו שצולם', 'The video stays as it was filmed')}</small>
              </button>
              {pro?.EditForMe && (!foot || foot.videos + foot.images > 0) && (
                <button role="radio" aria-checked={mode === 'edit'} onClick={() => setMode('edit')}>
                  <SlidersHorizontal size={28} />
                  <b>{L('עריכה מתקדמת', 'Advanced edit')}</b>
                  <small>{L('בוחרים מה להוסיף', 'You choose what to add')}</small>
                </button>
              )}
            </div>

            {mode === 'edit' && (
              <div className="fl-group">
                <h3>{L('לאן הסרטון?', 'Where does it go?')}</h3>
                <DestPick value={goal} onChange={setChosen} noLength={talk && !tells && !several && !picks.shorten} />
              </div>
            )}
            {pro && mode === 'edit' && <ReadyNote />}
            {mode === 'edit' && !failedUp && !byAgent && !!error && <CopyForAgent projectId={() => ready.current} request={asRequest()} main onCopied={() => void (mine.current = false)} />}
            {mode === 'captions' && (
              <div className="fl-group">
                <button className="fl-more" onClick={() => setLangs(!langs)} aria-expanded={langs}>
                  {to ? L(`כתוביות ב${CAPTION_LANGS[to].he}`, `Captions in ${CAPTION_LANGS[to].name}`) : speech === 'he' ? L('מדברים בעברית, כתוביות בעברית', 'Hebrew speech, Hebrew captions') : speech === 'en' ? L('מדברים באנגלית, כתוביות באנגלית', 'English speech, English captions') : L('השפה מזוהה לבד', 'The language is detected')}
                  <span>{L('לשנות שפה', 'Change')}</span>
                </button>
                {langs && (
                  <div className="fl-two">
                    <label>
                      <span>{L('מדברים ב', 'Spoken')}</span>
                      <select value={speech} onChange={(e) => setSpeech(e.target.value as any)}>
                        <option value="he">{L('עברית', 'Hebrew')}</option>
                        <option value="en">{L('אנגלית', 'English')}</option>
                        <option value="auto">{L('לזהות לבד', 'Detect it')}</option>
                      </select>
                    </label>
                    <label>
                      <span>{L('הכתוביות ב', 'Captions in')}</span>
                      <select value={to} onChange={(e) => setTo(e.target.value)}>
                        <option value="">{L('אותה שפה', 'The same language')}</option>
                        {Object.entries(CAPTION_LANGS).map(([id, l]) => (
                          <option key={id} value={id}>
                            {isHe ? l.he : l.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                )}
              </div>
            )}

            {mode === 'edit' && (
              <div className="fl-group">
                <h3>{L('מה להוסיף?', 'What to add?')}</h3>
                <p className="fl-fixed">
                  <Captions size={20} /> {L('כתוביות תמיד נכנסות', 'Captions are always added')}
                </p>
                {talk && !tells && (
                  <>
                    <Switch icon={<Scissors size={22} />} label={L('להסיר שתיקות וגמגומים', 'Remove silences and fillers')} on={picks.silences} onChange={(v) => set({ silences: v })} />
                    {!several && <Switch icon={<Wand2 size={22} />} label={L('לקצר לעיקר', 'Cut to the essence')} sub={L('נפתח במשפט הכי חזק. חלק מהדיבור יורד.', 'Opens with the strongest sentence. Part of the talk is left out.')} on={picks.shorten} onChange={(v) => set({ shorten: v })} />}
                  </>
                )}
                <Switch icon={<Film size={22} />} label={L('סרטוני ותמונות רקע (B-roll)', 'B-roll')} sub={L('הסטודיו מוצא תמונות של מה שנאמר', 'The studio finds pictures of what is said')} on={picks.broll} onChange={(v) => set({ broll: v })} />
                <Switch icon={<Music size={22} />} label={L('מוזיקת רקע', 'Background music')} on={picks.music} onChange={(v) => set({ music: v })} />
                <Switch icon={<Sparkles size={22} />} label={L('אפקטים וצלילים', 'Effects and sounds')} on={picks.effects} onChange={(v) => set({ effects: v })} />
                <Switch icon={<AudioLines size={22} />} label={L('קריינות', 'Narration')} sub={talk ? L('קול מספר את הסיפור במקום הקול שבסרטון', 'A voice tells the story instead of the voice in the video') : L('קול מספר את הסיפור', 'A voice tells the story')} on={!!tells} onChange={(v) => setTells(v ? (voice ? 'mine' : 'record') : '')}>
                  <div className="fl-chips" role="radiogroup" aria-label={L('מי מקריא?', 'Who reads it?')}>
                    {voice && (
                      <button role="radio" aria-checked={tells === 'mine'} onClick={() => setTells('mine')}>
                        {L('הקול שלי, מהמחשב', 'My voice, made by the computer')}
                      </button>
                    )}
                    <button role="radio" aria-checked={tells === 'record'} onClick={() => setTells('record')}>
                      {L('אני אקליט, הסטודיו יכתוב', 'I record, the studio writes')}
                    </button>
                  </div>
                </Switch>
                {talk && !tells && (foot?.duration || 0) >= 60 && <Switch icon={<Scissors size={22} />} label={L('לחתוך לכמה סרטונים קצרים', 'Cut it into several short videos')} on={several} onChange={setSeveral} />}
                <button className="fl-own" onClick={() => picker.current?.click()}>
                  <ImagePlus size={22} />
                  <span>{owns ? L(`נוספו ${owns} קבצים משלי`, `${owns} files of mine added`) : L('להוסיף תמונות וסרטונים משלי', 'Add my own pictures and clips')}</span>
                </button>
                <button className="fl-link" onClick={() => setLibrary(true)}>
                  {L('לבחור מהספרייה שלי', 'Choose from my library')}
                </button>
                <input ref={picker} type="file" hidden multiple accept="image/*,video/*" onChange={(e) => (setOwn((x) => ({ ...x, files: [...x.files, ...(e.target.files || [])] })), (e.target.value = ''))} />
                <label className="fl-wish">
                  <span>{L('משהו שחשוב שנדע? (לא חובה)', 'Anything we should know? (optional)')}</span>
                  <textarea dir="auto" rows={2} maxLength={2000} value={wish} onChange={(e) => {
                      const c = typedChoice(goal, wish, e.target.value);
                      if (c !== goal) (keepChoice(c), setChosen(c));
                      setWish(e.target.value);
                    }} placeholder={L('למשל: להדגיש את החלק על המחיר', 'e.g. stress the part about the price')} />
                </label>
                {onSettings && start.projectId && (
                  <button className="fl-link" onClick={onSettings}>
                    {L('ההגדרות הקבועות שלי', 'My standing settings')}
                  </button>
                )}
              </div>
            )}

            {brands.length > 0 && (
              <div className="fl-group">
                <h3>{L('עיצוב', 'Look')}</h3>
                {brands.length === 1 ? (
                  <Switch icon={brands[0].logoUrl ? <img src={brands[0].logoUrl} alt="" /> : <Palette size={22} />} label={L(`עם המותג ${brands[0].name}`, `With the ${brands[0].name} brand`)} sub={L('הלוגו, הצבעים והכתוביות של המותג', 'Its logo, colours and captions')} on={!!brandId} onChange={(v) => setBrandId(v ? brands[0].id : '')} />
                ) : (
                  <div className="fl-brands" role="radiogroup" aria-label={L('של איזה מותג הסרטון?', 'Whose video is it?')}>
                    {[...brands].sort((a, b) => Number(b.isDefault) - Number(a.isDefault)).map((b) => (
                      <button key={b.id} role="radio" aria-checked={brandId === b.id} onClick={() => setBrandId(b.id)}>
                        {b.logoUrl ? <img src={b.logoUrl} alt="" /> : <Palette size={22} />}
                        <span dir="auto">{b.name}</span>
                      </button>
                    ))}
                    <button role="radio" aria-checked={!brandId} onClick={() => setBrandId('')}>
                      <X size={22} />
                      <span>{L('בלי מותג', 'No brand')}</span>
                    </button>
                  </div>
                )}
              </div>
            )}
            {!failedUp && (
              <button className="fl-link" onClick={free} disabled={!!up}>
                {L('לערוך לבד', 'I will edit it myself')}
              </button>
            )}
          </div>
          <footer className="fl-foot">
            {byAgent ? (
              <CopyForAgent projectId={() => ready.current} request={asRequest()} main onCopied={() => void (mine.current = false)} />
            ) : (
              <button className="fl-go" onClick={() => void go()} disabled={failedUp}>
                {mode === 'captions' ? L('לתמלל', 'Add captions') : L('לערוך', 'Edit it')}
              </button>
            )}
            <small>{up ? L('אפשר ללחוץ כבר עכשיו. זה יתחיל כשההעלאה תסתיים.', 'You can press now. It starts when the upload ends.') : ' '}</small>
          </footer>
        </>
      )}
      {library && <Library useLabel={L('להוסיף', 'Add')} onClose={() => setLibrary(false)} onUse={(items) => (setOwn((x) => ({ ...x, items: [...x.items, ...items.filter((a) => a.kind !== 'audio' && !x.items.some((b) => b.id === a.id))] })), setLibrary(false))} />}
    </div>
  );
}
