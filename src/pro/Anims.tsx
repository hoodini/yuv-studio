// Ready animations, beside the video: choose a look and one of eight, write the words, see it move on a frame of this
// very video, press once. The
// drawing is shared/anim.ts, the same as in the video; server: server/pro/anim.ts.
import { Check, ChevronLeft, ChevronRight, Loader2, Pencil, Plus, Shapes, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ANIM_KINDS, ANIM_LOOKS, ANIM_MAX, ANIM_MIN, animBox, animColors, animLayout, animSeconds, animTitle, cleanAnim, drawAnim, hotWord, type AnimColors, type AnimInfo, type AnimKind, type AnimLook, type AnimPlace, type AnimSpec } from '../../shared/anim';
import { clipEnd, projectDuration, type Clip, type Job, type Project } from '../../shared/types';
import { actions } from '../actions';
import { thumbUrl } from '../api';
import { loadAnimFonts } from '../fonts';
import { useT } from '../i18n';
import { playback, usePlayhead } from '../playback';
import { captureFrame } from '../stageCapture';
import { useStore } from '../store';
import { animStart } from '../tools';
import { cutoutAt, speakerClipAt } from './depthCore';
import { post, waitJob } from './ReelMedia';
import './wordeffect.css';
import './anims.css';

/** What is being typed: like the drawing's own fields, but a bar's number is still text. */
type Draft = { kind: AnimKind; value: string; label: string; title: string; unit: string; bars: { label: string; value: string }[]; list: string[]; times?: number[]; a: { name: string; text: string }; b: { name: string; text: string }; win: '' | 'a' | 'b'; name: string; role: string; text: string; by: string; n: string; of: string; hot?: number };
const EMPTY = (kind: AnimKind): Draft => ({ kind, value: '', label: '', title: '', unit: '', bars: [{ label: '', value: '' }, { label: '', value: '' }], list: ['', '', ''], a: { name: '', text: '' }, b: { name: '', text: '' }, win: '', name: '', role: '', text: '', by: '', n: '', of: '10' });
const toSpec = (d: Draft): AnimSpec => cleanAnim({ ...d, items: d.kind === 'bars' ? d.bars : d.list });
const toDraft = (s: AnimSpec): Draft => {
  const d = EMPTY(s.kind);
  if (s.kind === 'bars') return { ...d, title: s.title, unit: s.unit, bars: s.items.map((x) => ({ label: x.label, value: String(x.value) })) };
  if (s.kind === 'checklist') return { ...d, title: s.title, list: [...s.items], times: s.times };
  if (s.kind === 'part') return { ...d, n: String(s.n), of: String(s.of), label: s.label };
  return { ...d, ...s } as Draft;
};
/** What was typed stays when another tool is opened in between. */
const kept = new Map<string, Draft>();
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** The look chosen last stays the choice: one video, one look. */
const LOOK_KEY = 'studio.animLook';
const lastLook = (p: Project): AnimLook => {
  const used = p.assets.findLast((a) => a.anim?.look)?.anim?.look;
  const saved = localStorage.getItem(LOOK_KEY) as AnimLook;
  return used || (ANIM_LOOKS.includes(saved) ? saved : 'giant');
};
/** A frame of the speaker's video near a moment: what the animation will really lie on. */
function frameAt(p: Project, t: number) {
  const clips = p.tracks.filter((x) => x.kind === 'video' && !x.hidden).flatMap((x) => x.clips).filter((c) => !p.assets.find((a) => a.id === c.assetId)?.anim);
  const c = clips.findLast((x) => t >= x.start && t < clipEnd(x)) || clips[0];
  const a = c && p.assets.find((x) => x.id === c.assetId);
  if (!c || !a) return undefined;
  const n = Math.max(1, (a as any).thumbs || 1);
  const at = c.in + Math.max(0, Math.min(c.duration, t - c.start)) * c.speed;
  return thumbUrl(p.id, a.id, a.kind === 'image' ? 0 : Math.min(n - 1, Math.floor((at / Math.max(0.01, a.duration)) * n)));
}

/** The animation itself: playing in a loop, or one still moment of it. */
function Player({ spec, look, colors, seconds, play, label, width = 540 }: { spec: AnimSpec; look: AnimLook; colors: AnimColors; seconds: number; play: boolean; label?: string; width?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const key = JSON.stringify([spec, look, colors, seconds]);
  const box = animBox(spec, look);
  const height = Math.round((width * box.h) / box.w);
  useEffect(() => {
    let raf = 0;
    let live = true;
    const still = !play || matchMedia('(prefers-reduced-motion: reduce)').matches;
    void loadAnimFonts().then(() => {
      const g = live && ref.current?.getContext('2d');
      if (!g) return;
      const t0 = performance.now();
      const lay = animLayout(spec, look);
      const frame = () => {
        const t = still ? Math.max(0, seconds - 0.6) : ((performance.now() - t0) / 1000) % (seconds + 0.4);
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.clearRect(0, 0, width, height);
        if (t < seconds) drawAnim(g, t, seconds, spec, look, colors, width, lay);
        if (live && !still) raf = requestAnimationFrame(frame);
      };
      frame();
    });
    return () => {
      live = false;
      cancelAnimationFrame(raf);
    };
  }, [key, play, width, height]);
  return <canvas ref={ref} width={width} height={height} role={label ? 'img' : undefined} aria-hidden={label ? undefined : true} aria-label={label} />;
}

/** Some move while the others stand, one after the other: the whole list moving at once is noise. */
function useTurn(n: number, ms: number) {
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    const id = setInterval(() => document.hidden || setTurn((x) => (x + 1) % n), ms);
    return () => clearInterval(id);
  }, [n, ms]);
  return turn;
}
function Choice({ spec, look, name, colors, back, turn, pressed, onPick }: { spec: AnimSpec; look: AnimLook; name: string; colors: AnimColors; back?: string; turn: boolean; pressed?: boolean; onPick: () => void }) {
  const [over, setOver] = useState(false);
  return (
    <button className="anm-choice" aria-pressed={pressed} onClick={onPick} onPointerEnter={(e) => e.pointerType === 'mouse' && setOver(true)} onPointerLeave={() => setOver(false)} onFocus={() => setOver(true)} onBlur={() => setOver(false)}>
      <span style={back ? { backgroundImage: `url("${back}")` } : undefined}>
        <Player spec={spec} look={look} colors={colors} seconds={spec.kind === 'quote' ? 4 : 3.4} play={over || turn} width={360} />
      </span>
      <b>{name}</b>
    </button>
  );
}

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="anm-field">
    <span>{label}</span>
    {children}
  </label>
);

export function Anims({ onDone }: { onDone?: () => void }) {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const project = useStore((s) => s.project)!;
  const brand = project.brand?.colors;
  const now = usePlayhead();
  const [draft, setDraft] = useState<Draft | null>(() => kept.get(project.id) || null);
  const [editing, setEditing] = useState<string | null>(null);
  const [look, pickLook] = useState<AnimLook>(() => lastLook(project));
  const setLook = (x: AnimLook) => (pickLook(x), localStorage.setItem(LOOK_KEY, x));
  const [behind, setBehind] = useState(false);
  const [color, setColor] = useState('');
  const [place, setPlace] = useState<AnimPlace>('auto');
  const [sounds, setSounds] = useState(true);
  const [secs, setSecs] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [polled, setJob] = useState<Job | null>(null);
  const live = useStore((s) => (polled ? s.jobs[polled.id] : undefined));
  const job = live && (live.progress || 0) >= (polled?.progress || 0) ? live : polled;
  const ctrl = useRef<AbortController | null>(null);
  useEffect(() => () => ctrl.current?.abort(), []);

  const LOOKS: Record<AnimLook, string> = { giant: L('ענק', 'Giant'), paper: L('נייר גזור', 'Cut paper'), blocks: L('קוביות', 'Blocks'), sport: L('ספורט', 'Sport'), hand: L('ציור ביד', 'By hand') };
  const NAMES: Record<AnimKind, string> = { title: L('כותרת', 'A title'), part: L('כמה מתוך כמה', 'So many out of'), counter: L('מספר שרץ', 'A number that counts'), bars: L('גרף שגדל', 'A growing chart'), versus: L('השוואה', 'Side by side'), checklist: L('רשימה עם ✓', 'A ticked list'), name: L('שם ותפקיד', 'Name and role'), quote: L('ציטוט', 'A quote') };
  const SAMPLES: Record<AnimKind, AnimSpec> = useMemo(
    () => ({
      title: { kind: 'title', text: L('הרגע ששינה הכול', 'This changed everything') },
      part: { kind: 'part', n: 7, of: 10, label: L('חזרו שוב', 'came back') },
      counter: { kind: 'counter', value: '87%', label: L('מהצופים נשארו', 'of viewers stayed') },
      bars: { kind: 'bars', title: '', unit: '', items: [{ label: L('ינואר', 'January'), value: 40 }, { label: L('פברואר', 'February'), value: 65 }, { label: L('מרץ', 'March'), value: 100 }] },
      versus: { kind: 'versus', title: '', a: { name: L('לפני', 'Before'), text: L('שלוש שעות', 'Three hours') }, b: { name: L('אחרי', 'After'), text: L('עשר דקות', 'Ten minutes') }, win: 'b' },
      checklist: { kind: 'checklist', title: '', items: [L('מצלמים', 'Film'), L('עורכים', 'Edit'), L('מפרסמים', 'Publish')] },
      name: { kind: 'name', name: L('דנה כהן', 'Dana Cohen'), role: L('מעצבת מוצר', 'Product designer') },
      quote: { kind: 'quote', text: L('מתחילים קטן, אבל מתחילים היום', 'Start small, but start today'), by: '' },
    }),
    [isHe],
  );

  const set = (x: Partial<Draft>) =>
    setDraft((d) => {
      const next = d && { ...d, ...x };
      if (next && !editing) kept.set(project.id, next);
      return next;
    });
  const close = () => (kept.delete(project.id), setDraft(null), setEditing(null), setSecs(null), setColor(''), setPlace('auto'), setSounds(true), setBehind(false));
  const first = useRef(project.id);
  useEffect(() => {
    if (first.current === project.id) return;
    first.current = project.id;
    setEditing(null);
    setDraft(kept.get(project.id) || null);
  }, [project.id]);

  const mine = useMemo(
    () =>
      project.tracks
        .flatMap((t) => t.clips)
        .map((clip) => ({ clip, info: clip.assetId ? project.assets.find((a) => a.id === clip.assetId)?.anim : undefined }))
        .filter((x): x is { clip: Clip; info: AnimInfo } => !!x.info)
        .sort((a, b) => a.clip.start - b.clip.start),
    [project],
  );
  const change = ({ clip, info }: { clip: Clip; info: AnimInfo }) => {
    setEditing(clip.id);
    setDraft(toDraft(info.spec));
    pickLook(info.look || 'giant');
    setBehind(!!info.behind);
    setColor(info.color);
    setPlace(info.place);
    setSounds(info.sounds);
    setSecs(Math.min(ANIM_MAX, Math.max(ANIM_MIN, Math.round(clip.duration * 10) / 10)));
    playback.seek(Math.min(clip.start + 1.6, clip.start + clip.duration - 0.5));
  };
  useEffect(() => {
    const open = () => {
      const x = mine.find((m) => m.clip.id === animStart.edit);
      animStart.edit = null;
      if (x) change(x);
    };
    open();
    window.addEventListener('studio:edit-anim', open);
    return () => window.removeEventListener('studio:edit-anim', open);
  }, [mine]);
  // Deleted on the timeline while it was open here: what was typed stays, as a new one.
  useEffect(() => {
    if (editing && !busy && !mine.some((m) => m.clip.id === editing)) setEditing(null);
  }, [mine, editing, busy]);

  // The form opens from its top, wherever the list was scrolled to.
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    if (draft) for (let e = box.current?.parentElement; e && e !== document.body; e = e.parentElement) e.scrollTop = 0;
  }, [draft?.kind, editing]);

  const colors = animColors(color, brand, look);
  const turn = useTurn(ANIM_KINDS.length, 3400);
  const spec = useMemo(() => {
    try {
      return draft && toSpec(draft);
    } catch {
      return null;
    }
  }, [draft]);
  const seconds = secs ?? (spec ? animSeconds(spec) : 4);
  const end = projectDuration(project);
  const hasVideo = project.tracks.some((t) => t.kind === 'video' && t.clips.length);
  const was = mine.find((m) => m.clip.id === editing);
  // At the very end there is no room left: it goes in as late as it still can be read.
  const start = was ? was.clip.start : Math.max(0, Math.min(now, end - Math.min(seconds, 3)));

  // What is on the stage right now, sharp; until it is drawn, and where there is no stage, the small thumbnail.
  const [shot, setShot] = useState<string | null>(null);
  useEffect(() => {
    const id = setTimeout(() => void captureFrame({ strokes: [] } as any, 900).then((r) => r.image && setShot(r.image)), 500);
    return () => clearTimeout(id);
  }, [Math.round(now * 2), project.id]);
  const back = shot || frameAt(project, was ? was.clip.start : now);
  const canHide = !!(cutoutAt(project, start + seconds / 2) || speakerClipAt(project, start + seconds / 2));
  const willCut = canHide && !cutoutAt(project, start + seconds / 2);

  const make = async () => {
    if (!draft || !spec) return;
    const c = new AbortController();
    ctrl.current = c;
    setBusy(true);
    setJob(null);
    playback.pause();
    try {
      const r = await actions.server(async (id) => {
        const j = await post<Job>(`/api/projects/${id}/pro/anim`, { spec, look, behind: behind && canHide, start, seconds, color, place, sounds, replace: editing || undefined });
        setJob(j);
        const done = await waitJob(j.id, setJob, c.signal);
        if (done.status === 'error') throw new Error(done.error || 'failed');
        return done.result as { clipId: string; start: number; end: number };
      });
      if (r) {
        close();
        playback.seek(Math.min(r.start + 1.6, r.end - 0.5));
        useStore.getState().notify(L('האנימציה בסרטון. אפשר לגרור אותה על התמונה, או ללחוץ על נגן.', 'The animation is on the video. Drag it on the picture, or press play.'));
        onDone?.();
      }
    } finally {
      setBusy(false);
    }
  };
  const remove = (clipId: string) =>
    void actions.server(async (id) => {
      const res = await fetch(`/api/projects/${id}/pro/anim/${clipId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || String(res.status));
      if (editing === clipId) close();
    });

  const input = (value: string, on: (v: string) => void, max: number, o: { label?: string; hint?: string; num?: boolean } = {}) => <input className="text-input" dir="auto" inputMode={o.num ? 'decimal' : undefined} value={value} maxLength={max} placeholder={o.hint} aria-label={o.label} disabled={busy} onChange={(e) => on(e.target.value)} />;
  const d = draft;
  const Back = isHe ? ChevronRight : ChevronLeft;
  const swatches = [...new Set(['#17BCCF', '#7A6BFF', '#F5B83D', '#46A758'])];

  const looks = (
    <div className="anm-looks" role="group" aria-label={L('סגנון', 'Look')}>
      {ANIM_LOOKS.map((k) => (
        <button key={k} aria-pressed={look === k} disabled={busy} onClick={() => setLook(k)}>
          <span className={`look-${k}`} style={back ? { backgroundImage: `url("${back}")` } : undefined}>
            <Player spec={{ kind: 'title', text: L('וואו', 'WOW') }} look={k} colors={animColors(color, brand, k)} seconds={2.6} play={false} width={320} />
          </span>
          {LOOKS[k]}
        </button>
      ))}
    </div>
  );

  if (!d)
    return (
      <section className="anm">
        <p className="hint">{L('בוחרים סגנון ואנימציה, כותבים את המילים, והיא נכנסת איפה שהסרטון עומד.', 'Choose a look and an animation, write the words, and it goes in where the video stands.')}</p>
        {looks}
        <div className="anm-grid">
          {ANIM_KINDS.map((k, i) => (
            <Choice key={k} look={look} back={back} turn={turn === i} spec={SAMPLES[k]} name={NAMES[k]} colors={colors} onPick={() => setDraft(EMPTY(k))} />
          ))}
        </div>
        {mine.length > 0 && (
          <>
            <h4>{L('בסרטון הזה', 'In this video')}</h4>
            <ul className="wfx-list">
              {mine.map((e) => (
                <li key={e.clip.id}>
                  <button className="wfx-go" onClick={() => playback.seek(Math.min(e.clip.start + 1.6, e.clip.start + e.clip.duration - 0.5))}>
                    <b dir="auto">{animTitle(e.info.spec)}</b>
                    <span dir="ltr">{mmss(e.clip.start)}</span>
                  </button>
                  <button className="mini" title={L('לשנות', 'Change')} aria-label={L(`לשנות: ${animTitle(e.info.spec)}`, `Change: ${animTitle(e.info.spec)}`)} onClick={() => change(e)}>
                    <Pencil size={15} />
                  </button>
                  <button className="mini" title={L('להסיר', 'Remove')} aria-label={L(`להסיר: ${animTitle(e.info.spec)}`, `Remove: ${animTitle(e.info.spec)}`)} onClick={() => remove(e.clip.id)}>
                    <Trash2 size={15} />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    );

  return (
    <section className="anm" ref={box}>
      <div className="anm-head">
        <button className="pill sm" onClick={close} disabled={busy}>
          <Back size={17} /> {editing ? L('בלי לשנות', 'Keep as it was') : L('לכל האנימציות', 'All animations')}
        </button>
        <b>{NAMES[d.kind]}</b>
      </div>
      <div className={`anm-stage${spec ? '' : ' sample'}`} style={back ? { backgroundImage: `url("${back}")` } : undefined}>
        <Player spec={spec || SAMPLES[d.kind]} look={look} colors={colors} seconds={spec ? seconds : 4} play label={spec ? animTitle(spec) : L('דוגמה', 'An example')} />
        {!spec && <small>{L('דוגמה. מה שכותבים למטה יופיע כאן.', 'An example. What you write below appears here.')}</small>}
      </div>

      {looks}
      {d.kind === 'title' && <Field label={L('הכותרת', 'The title')}>{input(d.text, (text) => set({ text, hot: undefined }), 90, { hint: L('הטעות הכי יקרה של יוצרים', 'The most expensive mistake') })}</Field>}
      {d.kind === 'part' && (
        <>
          <div className="anm-part">
            <Field label={L('כמה', 'How many')}>{input(d.n, (n) => set({ n }), 2, { hint: '7', num: true })}</Field>
            <Field label={L('מתוך', 'Out of')}>{input(d.of, (of) => set({ of }), 2, { hint: '10', num: true })}</Field>
          </div>
          <Field label={L('מה הם או מה הם עשו', 'What they are, or did')}>{input(d.label, (label) => set({ label }), 50, { hint: L('לקוחות חזרו לקנות', 'customers came back') })}</Field>
        </>
      )}
      {d.kind === 'counter' && (
        <>
          <Field label={L('המספר', 'The number')}>{input(d.value, (value) => set({ value }), 16, { hint: '12,500 / 87% / ₪3.5M' })}</Field>
          <Field label={L('מה הוא סופר', 'What it counts')}>{input(d.label, (label) => set({ label }), 60, { hint: L('צפיות ביממה הראשונה', 'views on the first day') })}</Field>
        </>
      )}
      {(d.kind === 'bars' || d.kind === 'versus' || d.kind === 'checklist') && <Field label={L('כותרת (לא חובה)', 'Heading (optional)')}>{input(d.title, (title) => set({ title }), 60)}</Field>}
      {d.kind === 'bars' && (
        <>
          <div className="anm-rows" role="group" aria-label={L('העמודות', 'The bars')}>
            {d.bars.map((x, i) => {
              const put = (y: Partial<typeof x>) => set({ bars: d.bars.map((z, k) => (k === i ? { ...z, ...y } : z)) });
              return (
                <div key={i}>
                  {input(x.label, (label) => put({ label }), 40, { label: L(`שם ${i + 1}`, `Name ${i + 1}`), hint: L('שם', 'Name') })}
                  {input(x.value, (value) => put({ value }), 12, { label: L(`מספר ${i + 1}`, `Number ${i + 1}`), hint: L('מספר', 'Number'), num: true })}
                  <button className="mini" disabled={busy || d.bars.length <= 2} aria-label={L(`להוריד שורה ${i + 1}`, `Remove row ${i + 1}`)} onClick={() => set({ bars: d.bars.filter((_, k) => k !== i) })}>
                    <X size={15} />
                  </button>
                </div>
              );
            })}
          </div>
          {d.bars.length < 6 && (
            <button className="pill sm" disabled={busy} onClick={() => set({ bars: [...d.bars, { label: '', value: '' }] })}>
              <Plus size={16} /> {L('עוד שורה', 'Another row')}
            </button>
          )}
          <Field label={L('יחידה (לא חובה)', 'Unit (optional)')}>{input(d.unit, (unit) => set({ unit }), 8, { hint: L('% / דקות / ₪', '% / min / $') })}</Field>
        </>
      )}
      {d.kind === 'versus' && (
        <>
          {(['a', 'b'] as const).map((k) => (
            <div key={k} className="anm-side" role="group" aria-label={k === 'a' ? L('צד ראשון', 'First side') : L('צד שני', 'Second side')}>
              {input(d[k].name, (name) => set({ [k]: { ...d[k], name } }), 30, { label: L('שם', 'Name'), hint: k === 'a' ? L('לפני', 'Before') : L('אחרי', 'After') })}
              {input(d[k].text, (text) => set({ [k]: { ...d[k], text } }), 90, { label: L('מה כתוב תחתיו', 'The words under it'), hint: L('מה כתוב תחתיו', 'The words under it') })}
              <button className="anm-win" aria-pressed={d.win === k} disabled={busy} onClick={() => set({ win: d.win === k ? '' : k })}>
                <Check size={16} /> {L('זה המנצח', 'This one wins')}
              </button>
            </div>
          ))}
        </>
      )}
      {d.kind === 'checklist' && (
        <>
          <div className="anm-rows" role="group" aria-label={L('השורות', 'The lines')}>
            {d.list.map((x, i) => (
              <div key={i}>
                {input(x, (v) => set({ list: d.list.map((z, k) => (k === i ? v : z)) }), 70, { label: L(`שורה ${i + 1}`, `Line ${i + 1}`), hint: L(`שורה ${i + 1}`, `Line ${i + 1}`) })}
                <button className="mini" disabled={busy || d.list.length <= 1} aria-label={L(`להוריד שורה ${i + 1}`, `Remove line ${i + 1}`)} onClick={() => set({ list: d.list.filter((_, k) => k !== i), times: undefined })}>
                  <X size={15} />
                </button>
              </div>
            ))}
          </div>
          {d.list.length < 6 && (
            <button className="pill sm" disabled={busy} onClick={() => set({ list: [...d.list, ''], times: undefined })}>
              <Plus size={16} /> {L('עוד שורה', 'Another line')}
            </button>
          )}
        </>
      )}
      {d.kind === 'name' && (
        <>
          <Field label={L('שם', 'Name')}>{input(d.name, (name) => set({ name }), 40)}</Field>
          <Field label={L('תפקיד (לא חובה)', 'Role (optional)')}>{input(d.role, (role) => set({ role }), 60)}</Field>
        </>
      )}
      {d.kind === 'quote' && (
        <>
          <Field label={L('הציטוט', 'The quote')}>
            <textarea className="text-input" dir="auto" rows={3} maxLength={180} value={d.text} disabled={busy} onChange={(e) => set({ text: e.target.value, hot: undefined })} />
          </Field>
          <Field label={L('מי אמר (לא חובה)', 'Who said it (optional)')}>{input(d.by, (by) => set({ by }), 50)}</Field>
        </>
      )}

      {spec && (spec.kind === 'title' || (spec.kind === 'quote' && look !== 'paper')) && spec.text.includes(' ') && (
        <div className="anm-hot" role="group" aria-label={L('המילה שבולטת', 'The word that stands out')}>
          <span>{L('המילה שבולטת', 'The word that stands out')}</span>
          <div dir="auto">
            {spec.text.split(' ').map((w, i) => (
              <button key={i} aria-pressed={(spec.hot ?? hotWord(spec.text)) === i} disabled={busy} onClick={() => set({ hot: i })}>
                {w}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="wfx-row">
        <span>{L('צבע', 'Colour')}</span>
        <div className="wfx-colors">
          <button title={brand ? L('צבעי המותג', 'Brand colours') : L('צבעי הסגנון', "The look's colours")} aria-label={brand ? L('צבעי המותג', 'Brand colours') : L('צבעי הסגנון', "The look's colours")} aria-pressed={!color} disabled={busy} onClick={() => setColor('')} style={{ background: (({ accent, primary }) => `linear-gradient(135deg, ${accent}, ${primary})`)(animColors('', brand, look)) }} />
          {swatches.map((c) => (
            <button key={c} title={c} aria-label={c} aria-pressed={color.toLowerCase() === c.toLowerCase()} disabled={busy} onClick={() => setColor(c)} style={{ background: c }} />
          ))}
          <input type="color" value={color || colors.primary} title={L('צבע אחר', 'Another colour')} aria-label={L('צבע אחר', 'Another colour')} disabled={busy} onChange={(e) => setColor(e.target.value)} />
        </div>
      </div>
      <label className="wfx-row">
        <span>{L('מקום', 'Place')}</span>
        <select value={place} disabled={busy} onChange={(e) => setPlace(e.target.value as AnimPlace)}>
          <option value="auto">{L('איפה שלא מסתיר', 'Where it hides nothing')}</option>
          <option value="top">{L('למעלה', 'Top')}</option>
          <option value="middle">{L('באמצע', 'Middle')}</option>
          <option value="bottom">{L('למטה', 'Bottom')}</option>
        </select>
      </label>
      {canHide && (
        <label className="wfx-check">
          <input type="checkbox" checked={behind} disabled={busy} onChange={(e) => setBehind(e.target.checked)} />
          <span>
            {L('מאחורי הדובר', 'Behind the speaker')}
            {behind && willCut && <small>{L('קודם גוזרים את הדובר מהרקע. זה לוקח כמה דקות.', 'The speaker is cut out first. It takes a few minutes.')}</small>}
          </span>
        </label>
      )}
      <label className="anm-secs">
        <span>{L('כמה זמן על המסך', 'Time on the screen')}</span>
        <input type="range" min={ANIM_MIN} max={ANIM_MAX} step={0.5} value={seconds} disabled={busy} onChange={(e) => setSecs(Number(e.target.value))} />
        <b dir="ltr">{seconds}s</b>
      </label>
      <label className="wfx-check">
        <input type="checkbox" checked={sounds} disabled={busy} onChange={(e) => setSounds(e.target.checked)} />
        <span>{L('עם צלילים', 'With sounds')}</span>
      </label>
      <button className="pill wide strong" onClick={() => void make()} disabled={busy || !spec || !hasVideo}>
        {busy ? <Loader2 size={17} className="spin" /> : <Shapes size={17} />} {busy ? `${Math.round((job?.progress || 0) * 100)}%` : editing ? L('לעדכן בסרטון', 'Update the video') : L(`להוסיף ב-${mmss(start)}`, `Add at ${mmss(start)}`)}
      </button>
      {!hasVideo && <p className="hint">{L('קודם מוסיפים סרטון.', 'Add a video first.')}</p>}
      {busy && (
        <div className="progress">
          <i style={{ width: `${Math.max(3, (job?.progress || 0) * 100)}%` }} />
        </div>
      )}
    </section>
  );
}
