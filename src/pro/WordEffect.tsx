// PRO: words that land, at the top of the title panel. Pick words from what is being said, see the effect move right
// here, press once. The drawing is shared/wordEffect.ts, the same as in the video; server: server/pro/wordEffect.ts.
import { ChevronLeft, ChevronRight, Loader2, Pencil, Sparkles, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { clipEnd, type Clip, type Job, type WordEffectInfo } from '../../shared/types';
import { cleanWord, drawWordEffect, FX_MAX_SECONDS, FX_MAX_WORDS, metal, planWords, type SpokenWord, type WordSpec } from '../../shared/wordEffect';
import { actions } from '../actions';
import { loadFonts } from '../fonts';
import { useT } from '../i18n';
import { playback, usePlayhead } from '../playback';
import { useStore } from '../store';
import { openTool } from '../tools';
import { post, waitJob } from './ReelMedia';
import './wordeffect.css';

interface Chosen extends SpokenWord {
  key: string;
}
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** The effect, playing in a loop on a light and dark ground (words must read on both). */
function Preview({ spec, label }: { spec: WordSpec; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const key = JSON.stringify(spec);
  useEffect(() => {
    let raf = 0;
    let live = true;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    void loadFonts().then(() => {
      const c = ref.current;
      if (!live || !c) return;
      const g = c.getContext('2d')!;
      const t0 = performance.now();
      const frame = () => {
        const t = still ? spec.words[spec.words.length - 1].t + 0.6 : ((performance.now() - t0) / 1000) % (spec.dur + 0.5);
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.clearRect(0, 0, c.width, c.height);
        drawWordEffect(g, t, spec, c.width, c.height);
        if (live && !still) raf = requestAnimationFrame(frame);
      };
      frame();
    });
    return () => {
      live = false;
      cancelAnimationFrame(raf);
    };
  }, [key]);
  return <canvas ref={ref} width={540} height={320} className="wfx-preview" role="img" aria-label={label} />;
}

export function WordEffect() {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const project = useStore((s) => s.project)!;
  const brand = project.brand;
  const now = usePlayhead();
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<Chosen[]>([]);
  const [color, setColor] = useState('');
  const [place, setPlace] = useState<WordEffectInfo['place']>('auto');
  const [hideCaptions, setHide] = useState(true);
  const [sounds, setSounds] = useState(true);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [polled, setJob] = useState<Job | null>(null);
  const live = useStore((s) => (polled ? s.jobs[polled.id] : undefined));
  const job = live && (live.progress || 0) >= (polled?.progress || 0) ? live : polled;
  const ctrl = useRef<AbortController | null>(null);
  useEffect(() => () => ctrl.current?.abort(), []);
  // Another project: nothing chosen belongs to it.
  useEffect(() => (setChosen([]), setEditing(null), setColor('')), [project.id]);

  const paint = color || brand?.colors.primary || 'gold';
  const swatches = [...new Set([brand?.colors.primary, brand?.colors.accent, 'gold', 'silver'].filter(Boolean) as string[])];

  const effects = useMemo(() => {
    const out: { clip: Clip; info: WordEffectInfo }[] = [];
    for (const t of project.tracks)
      for (const clip of t.clips) {
        const info = clip.assetId ? project.assets.find((a) => a.id === clip.assetId)?.words : undefined;
        if (info) out.push({ clip, info });
      }
    return out.sort((a, b) => a.clip.start - b.clip.start);
  }, [project]);

  // The captions as sentences of words; while an effect is being changed, the ones it replaced are shown too.
  const lines = useMemo(() => {
    const caps = project.tracks.filter((t) => t.kind === 'caption' && !t.hidden).flatMap((t) => t.clips);
    const ed = effects.find((e) => e.clip.id === editing);
    const back = (ed?.info.captions || []).map(({ clip }) => ({ ...clip, start: ed!.clip.start + clip.start }));
    const ids = new Set(back.map((c) => c.id));
    return [...caps.filter((c) => !ids.has(c.id)), ...back]
      .sort((a, b) => a.start - b.start)
      .map((c) => ({ id: c.id, start: c.start, end: clipEnd(c), words: (c.words || []).map((w, i) => ({ key: `${c.id}.${i}`, text: cleanWord(w.text), t0: c.start + w.t0, t1: c.start + w.t1 })).filter((w) => w.text) }))
      .filter((l) => l.words.length);
  }, [project, effects, editing]);

  let at = lines.findIndex((l) => l.end > now);
  if (at < 0) at = lines.length - 1;
  // While words are chosen the list stays around them, so it does not run away under the finger.
  const focus = chosen.length ? Math.max(0, lines.findIndex((l) => l.end > chosen[0].t0)) : at;
  const shown = lines.slice(Math.max(0, focus - 1), focus + 9);

  const toggle = (w: Chosen) =>
    setChosen((list) => {
      if (list.some((x) => x.key === w.key)) return list.filter((x) => x.key !== w.key);
      const next = [...list, w].sort((a, b) => a.t0 - b.t0);
      if (next.length > FX_MAX_WORDS) return useStore.getState().notify(L(`עד ${FX_MAX_WORDS} מילים`, `Up to ${FX_MAX_WORDS} words`)), list;
      if (next[next.length - 1].t0 - next[0].t0 > FX_MAX_SECONDS) return useStore.getState().notify(L(`המילים צריכות להיאמר בתוך ${FX_MAX_SECONDS} שניות`, `The words must be said within ${FX_MAX_SECONDS} seconds`)), list;
      return next;
    });

  const spec = useMemo(() => {
    try {
      return chosen.length ? planWords(chosen, { color: paint }).spec : null;
    } catch {
      return null;
    }
  }, [chosen, paint]);

  const reset = () => (setChosen([]), setEditing(null));
  const make = async () => {
    const c = new AbortController();
    ctrl.current = c;
    setBusy(true);
    setJob(null);
    playback.pause();
    try {
      const r = await actions.server(async (id) => {
        const j = await post<Job>(`/api/projects/${id}/pro/words-effect`, { words: chosen.map(({ text, t0, t1 }) => ({ text, t0, t1 })), color: paint, place, hideCaptions, sounds, replace: editing || undefined });
        setJob(j);
        const end = await waitJob(j.id, setJob, c.signal);
        if (end.status === 'error') throw new Error(end.error || 'failed');
        return end.result as { clipId: string; start: number };
      });
      if (r) {
        reset();
        playback.seek(Math.max(0, r.start - 0.8));
        useStore.getState().notify(L('האפקט בסרטון. לחיצה על נגן מראה אותו.', 'The effect is on the video. Press play to see it.'));
      }
    } finally {
      setBusy(false);
    }
  };
  const change = ({ clip, info }: { clip: Clip; info: WordEffectInfo }) => {
    setEditing(clip.id);
    setColor(info.color);
    setPlace(info.place);
    setHide(info.hideCaptions);
    setSounds(info.sounds);
    // The same words in the captions carry the same keys, so they are marked in the list.
    const caps = info.captions.flatMap(({ clip: c }) => (c.words || []).map((w, i) => ({ key: `${c.id}.${i}`, t: clip.start + c.start + w.t0 })));
    setChosen(info.list.map((w, i) => ({ key: caps.find((x) => Math.abs(x.t - (clip.start + w.t0)) < 0.02)?.key || `old.${i}`, text: w.text, t0: clip.start + w.t0, t1: clip.start + w.t1 })));
    playback.seek(clip.start);
    setOpen(true);
  };
  const remove = (clipId: string) =>
    void actions.server(async (id) => {
      const res = await fetch(`/api/projects/${id}/pro/words-effect/${clipId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || String(res.status));
      if (editing === clipId) reset();
    });

  const hasVideo = project.tracks.some((t) => t.kind === 'video' && t.clips.length);
  const Back = isHe ? ChevronRight : ChevronLeft;
  const Next = isHe ? ChevronLeft : ChevronRight;
  return (
    <section className="wfx">
      <button className="cut-act" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Sparkles size={22} />
        <span>
          <b>{L('מילים שנוחתות', 'Words that land')}</b>
          <small>{L('בוחרים מילים מהסרטון, והן נוחתות כשהן נאמרות', 'Choose words from the video, and they land as they are said')}</small>
        </span>
      </button>

      {open && (
        <div className="wfx-body">
          {!lines.length ? (
            <>
              <p className="hint">{hasVideo ? L('המילים נלקחות מהכתוביות. קודם יוצרים כתוביות, ואז חוזרים לכאן.', 'The words come from the captions. Create captions first, then come back.') : L('קודם מוסיפים סרטון.', 'Add a video first.')}</p>
              {hasVideo && (
                <button className="pill wide" onClick={() => openTool('captions')}>
                  {L('ליצור כתוביות', 'Create captions')}
                </button>
              )}
            </>
          ) : (
            <>
              <div className="wfx-head">
                <b>{L('1. לוחצים על המילים', '1. Press the words')}</b>
                {!chosen.length && (
                  <span className="wfx-nav">
                    <button className="mini" disabled={at <= 0} title={L('המשפט הקודם', 'Previous sentence')} aria-label={L('המשפט הקודם', 'Previous sentence')} onClick={() => playback.seek(lines[at - 1].start)}>
                      <Back size={18} />
                    </button>
                    <button className="mini" disabled={at >= lines.length - 1} title={L('המשפט הבא', 'Next sentence')} aria-label={L('המשפט הבא', 'Next sentence')} onClick={() => playback.seek(lines[at + 1].start + 0.01)}>
                      <Next size={18} />
                    </button>
                  </span>
                )}
              </div>
              <p className="hint">{L('עד שש מילים. האחרונה היא השיא, והיא הגדולה.', 'Up to six. The last one is the peak, and the biggest.')}</p>
              <div className="wfx-lines" dir="auto">
                {shown.map((l) => (
                  <div key={l.id} className={now >= l.start && now < l.end ? 'now' : ''}>
                    <button className="wfx-time" dir="ltr" onClick={() => playback.seek(l.start)} aria-label={L(`לקפוץ ל-${mmss(l.start)}`, `Go to ${mmss(l.start)}`)}>
                      {mmss(l.start)}
                    </button>
                    {l.words.map((w) => (
                      <button key={w.key} className="wfx-word" aria-pressed={chosen.some((x) => x.key === w.key)} disabled={busy} onClick={() => toggle(w)}>
                        {w.text}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </>
          )}

          {chosen.length > 0 && (
            <>
              <div className="wfx-head">
                <b>{L('2. כך זה ייראה', '2. This is how it looks')}</b>
                <button className="pill sm" onClick={reset} disabled={busy}>
                  {editing ? L('לא לשנות', 'Keep as it was') : L('לבחור מחדש', 'Start over')}
                </button>
              </div>
              {spec && <Preview spec={spec} label={chosen.map((c) => c.text).join(', ')} />}
              <div className="wfx-chosen">
                {chosen.map((c, i) => (
                  <span key={c.key} className={i === chosen.length - 1 ? 'peak' : ''}>
                    {/* A word the transcription got wrong is corrected here. */}
                    <input dir="auto" value={c.text} maxLength={24} disabled={busy} size={Math.max(3, c.text.length)} aria-label={L(`מילה ${i + 1}`, `Word ${i + 1}`)} onChange={(e) => setChosen((list) => list.map((x) => (x.key === c.key ? { ...x, text: e.target.value } : x)))} />
                    <button aria-label={L(`להוריד את "${c.text}"`, `Remove "${c.text}"`)} disabled={busy} onClick={() => setChosen((list) => list.filter((x) => x.key !== c.key))}>
                      <X size={14} />
                    </button>
                  </span>
                ))}
              </div>
              <div className="wfx-row">
                <span>{L('צבע', 'Colour')}</span>
                <div className="wfx-colors">
                  {swatches.map((c) => {
                    const m = metal(c);
                    const name = c === 'gold' ? L('זהב', 'Gold') : c === 'silver' ? L('כסף', 'Silver') : c === brand?.colors.primary ? L('צבע המותג', 'Brand colour') : L('הצבע השני של המותג', "The brand's second colour");
                    return <button key={c} title={name} aria-label={name} aria-pressed={paint.toLowerCase() === c.toLowerCase()} disabled={busy} onClick={() => setColor(c)} style={{ background: `linear-gradient(160deg, ${m.pale}, ${m.bright} 40%, ${m.deep})` }} />;
                  })}
                  <input type="color" value={paint.startsWith('#') ? paint : metal(paint).mid} title={L('צבע אחר', 'Another colour')} aria-label={L('צבע אחר', 'Another colour')} disabled={busy} onChange={(e) => setColor(e.target.value)} />
                </div>
              </div>
              <label className="wfx-row">
                <span>{L('מקום', 'Place')}</span>
                <select value={place} disabled={busy} onChange={(e) => setPlace(e.target.value as WordEffectInfo['place'])}>
                  <option value="auto">{L('איפה שהכתוביות', 'Where the captions are')}</option>
                  <option value="top">{L('למעלה', 'Top')}</option>
                  <option value="middle">{L('באמצע', 'Middle')}</option>
                  <option value="bottom">{L('למטה', 'Bottom')}</option>
                </select>
              </label>
              <label className="wfx-check">
                <input type="checkbox" checked={hideCaptions} disabled={busy} onChange={(e) => setHide(e.target.checked)} />
                <span>{L('הכתוביות מפנות מקום בזמן האפקט', 'The captions step aside while it plays')}</span>
              </label>
              <label className="wfx-check">
                <input type="checkbox" checked={sounds} disabled={busy} onChange={(e) => setSounds(e.target.checked)} />
                <span>{L('עם צלילים', 'With sounds')}</span>
              </label>
              <button className="pill wide strong" onClick={() => void make()} disabled={busy || !spec || !hasVideo}>
                {busy ? <Loader2 size={17} className="spin" /> : <Sparkles size={17} />} {busy ? `${Math.round((job?.progress || 0) * 100)}%` : editing ? L('לעדכן בסרטון', 'Update the video') : L('להוסיף לסרטון', 'Add to the video')}
              </button>
              {busy && (
                <div className="progress">
                  <i style={{ width: `${Math.max(3, (job?.progress || 0) * 100)}%` }} />
                </div>
              )}
            </>
          )}
        </div>
      )}

      {effects.length > 0 && (
        <ul className="wfx-list" aria-label={L('האפקטים בסרטון', 'The effects in the video')}>
          {effects.map((e) => (
            <li key={e.clip.id}>
              <button className="wfx-go" onClick={() => playback.seek(e.clip.start)}>
                <b dir="auto">{e.info.list.map((w) => w.text).join(' · ')}</b>
                <span dir="ltr">{mmss(e.clip.start)}</span>
              </button>
              <button className="mini" disabled={busy} title={L('לשנות', 'Change')} aria-label={L('לשנות', 'Change')} onClick={() => change(e)}>
                <Pencil size={15} />
              </button>
              <button className="mini" disabled={busy} title={L('להסיר ולהחזיר את הכתוביות', 'Remove, and bring the captions back')} aria-label={L('להסיר ולהחזיר את הכתוביות', 'Remove, and bring the captions back')} onClick={() => remove(e.clip.id)}>
                <Trash2 size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
