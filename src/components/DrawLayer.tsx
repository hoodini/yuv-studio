// Draw on the frame for the AI agent, with a note on each stroke, like comments on a document: circle what you mean
// (or draw a line to where it should go), a small box opens next to it, write what to do there, ✓ or Enter saves.
// Draw as many as you like, at as many moments as you like; they all go to the agent with the next message, each
// numbered, each moment with its own picture of the frame. Strokes are kept in fractions of the frame.
import { Check, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useT } from '../i18n';
import { playback } from '../playback';
import { type Note, useStore } from '../store';

/** Keep a stroke light: drop points closer than ~0.4% of the frame to the last kept one, at most 200 points. */
function simplify(pts: { x: number; y: number }[]) {
  const out: { x: number; y: number }[] = [];
  for (const p of pts) {
    const q = out[out.length - 1];
    if (!q || Math.hypot(p.x - q.x, p.y - q.y) > 0.004) out.push(p);
  }
  const last = pts[pts.length - 1];
  if (last && out[out.length - 1] !== last) out.push(last);
  if (out.length <= 200) return out;
  const k = out.length / 200;
  return Array.from({ length: 200 }, (_, i) => out[Math.min(out.length - 1, Math.round(i * k))]);
}

const path = (s: { x: number; y: number }[], W: number, H: number) => s.map((p, i) => `${i ? 'L' : 'M'}${(p.x * W).toFixed(1)} ${(p.y * H).toFixed(1)}`).join(' ');
const sameMoment = (a: number, b: number) => Math.abs(a - b) < 1e-3;
const MAX_NOTES = 24;

/** The note's text box, next to its stroke. */
function NoteBox({ note, n, x, y, he }: { note: Note; n: number; x: number; y: number; he: boolean }) {
  const [text, setText] = useState(note.text);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const L = (h: string, e: string) => (he ? h : e);
  const save = () => {
    const { marks } = useStore.getState();
    useStore.setState({ marks: marks && { notes: marks.notes.map((x) => (x.id === note.id ? { ...x, text: text.trim() } : x)) }, noteEdit: null });
  };
  const remove = () => {
    const { marks } = useStore.getState();
    const notes = (marks?.notes || []).filter((x) => x.id !== note.id);
    useStore.setState({ marks: notes.length ? { notes } : null, noteEdit: null });
  };
  return (
    <div className="note-box" style={{ left: x, top: y }} onPointerDown={(e) => e.stopPropagation()} dir="auto">
      <span className="note-num">{n}</span>
      <textarea
        ref={ref}
        rows={2}
        dir="auto"
        value={text}
        maxLength={400}
        placeholder={L('מה לעשות כאן? (למשל: להגדיל, להזיז לכאן, למחוק)', 'What to do here? (e.g. bigger, move it here, delete)')}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter' && !e.shiftKey) (e.preventDefault(), save());
          if (e.key === 'Escape') (e.preventDefault(), save());
        }}
      />
      <div className="note-actions">
        <button className="note-ok" onClick={save} title={L('שמירה (Enter)', 'Save (Enter)')} aria-label={L('שמירת ההערה', 'Save the note')}>
          <Check size={15} strokeWidth={3} />
        </button>
        <button className="mini" onClick={remove} title={L('מחיקת הסימון וההערה', 'Delete the mark and its note')} aria-label={L('מחיקה', 'Delete')}>
          <Trash2 size={14} />
        </button>
      </div>
    </div>
  );
}

/** The strokes over the stage; while the pen is on, it takes the pointer (no selecting or moving clips). */
export function DrawLayer({ W, H, fit }: { W: number; H: number; fit: number }) {
  const drawing = useStore((s) => s.drawing);
  const marks = useStore((s) => s.marks);
  const noteEdit = useStore((s) => s.noteEdit);
  const { isHe } = useT();
  const [, tick] = useState(0);
  const live = useRef<{ x: number; y: number }[] | null>(null);
  const liveEl = useRef<SVGPathElement>(null);
  // Notes belong to a moment: only the ones drawn at the frame on screen are shown on it.
  useEffect(() => playback.subscribe(() => tick((x) => x + 1)), []);
  if (!drawing && !marks) return null;

  const all = marks?.notes || [];
  const t = playback.time;
  const here = all.filter((x) => sameMoment(x.t, t));
  // Numbered in video order (then drawing order), the same numbers the agent gets.
  const ordered = all.map((n, i) => ({ n, i })).sort((a, b) => a.n.t - b.n.t || a.i - b.i);
  const number = (id: string) => ordered.findIndex((x) => x.n.id === id) + 1;

  const at = (e: React.PointerEvent) => {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };
  const down = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!drawing) return;
    e.stopPropagation();
    e.preventDefault();
    playback.pause();
    // A note still open is saved as it is before the next stroke starts.
    if (useStore.getState().noteEdit) useStore.setState({ noteEdit: null });
    try {
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
    } catch {}
    live.current = [at(e)];
  };
  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!live.current) return;
    live.current.push(at(e));
    liveEl.current?.setAttribute('d', path(live.current, W * fit, H * fit));
  };
  const up = () => {
    const s = live.current;
    live.current = null;
    liveEl.current?.setAttribute('d', '');
    if (!s || s.length < 2) return;
    const cur = useStore.getState().marks?.notes || [];
    const note: Note = { id: Math.random().toString(36).slice(2, 10), t: playback.time, stroke: simplify(s), text: '' };
    // A new stroke opens its note box at once.
    useStore.setState({ marks: { notes: [...cur, note].slice(-MAX_NOTES) }, noteEdit: note.id });
  };

  const w = W * fit;
  const h = H * fit;
  const editing = here.find((x) => x.id === noteEdit);
  // The box sits by the stroke's end, kept inside the frame.
  const boxAt = (n: Note) => {
    const p = n.stroke[n.stroke.length - 1];
    return { x: Math.min(Math.max(8, p.x * w + 12), w - 250), y: Math.min(Math.max(8, p.y * h + 12), h - 130) };
  };
  return (
    <div className="draw-wrap" style={{ width: w, height: h }}>
      <svg
        className={`draw-layer${drawing ? ' on' : ''}`}
        width={w}
        height={h}
        viewBox={`0 0 ${w} ${h}`}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        aria-hidden={!drawing}
        aria-label={drawing ? 'Draw on the frame' : undefined}
      >
        {here.map((n) => (
          <g key={n.id}>
            <path d={path(n.stroke, w, h)} className="draw-shadow" />
            <path d={path(n.stroke, w, h)} className="draw-stroke" />
          </g>
        ))}
        <path ref={liveEl} className="draw-stroke" />
      </svg>
      {/* A numbered badge at the start of each stroke: its note, and a click opens it again. */}
      {here.map((n) => (
        <button
          key={n.id}
          className={`note-badge${n.text ? ' has' : ''}`}
          style={{ left: n.stroke[0].x * w - 11, top: n.stroke[0].y * h - 11 }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => useStore.setState({ noteEdit: n.id })}
          title={n.text || (isHe ? 'להוסיף הערה' : 'Add a note')}
        >
          {number(n.id)}
        </button>
      ))}
      {editing && <NoteBox key={editing.id} note={editing} n={number(editing.id)} {...boxAt(editing)} he={isHe} />}
    </div>
  );
}
