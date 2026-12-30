import { moveTrack } from '../../shared/ops';
import { AudioLines, Captions, ClipboardPaste, Copy, CopyPlus, Link2, Diamond, Eye, EyeOff, Film, FoldHorizontal, Gauge, Magnet, Plus, Redo2, Scissors, ScissorsLineDashed, SquareSplitHorizontal, Trash2, Type, Undo2, Unlink, Volume2, VolumeX, X, ZoomIn, ZoomOut } from 'lucide-react';
import { Fragment, memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { addMediaClip, addTrack, closeGap, findClip, moveClipToNewTrack, moveKeyframes, removeTrack, sharedGaps, updateClip } from '../../shared/ops';
import { companions, moveLinked, restorePoint, trimLinked, withLinked } from '../../shared/linked';
import type { Asset, Clip, Project, Track } from '../../shared/types';
import { audioFades, clamp, clipEnd, projectDuration } from '../../shared/types';
import { actions } from '../actions';
import { useTouched } from '../agentFx';
import { api, thumbUrl } from '../api';
import { useT } from '../i18n';
import { playback } from '../playback';
import { useReviewChanges } from '../review';
import { pickedKfs, sameKf, useStore } from '../store';
import { ExactSpeed } from './ExactSpeed';

const ROW_H: Record<string, number> = {
  video: 64,
  audio: 48,
  text: 38,
  caption: 38,
};
const HEAD_W = 200;
const STEPS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];

const peakCache = new Map<string, Promise<{ rate: number; peaks: number[] }>>();
const loadPeaks = (projectId: string, assetId: string) => {
  if (!peakCache.has(assetId)) {
    const job = api.peaks(projectId, assetId);
    job.catch(() => peakCache.delete(assetId));
    peakCache.set(assetId, job);
  }
  return peakCache.get(assetId)!;
};

function Waveform({ projectId, clip, width, height }: { projectId: string; clip: Clip; width: number; height: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let live = true;
    const w = Math.round(Math.min(width, 4000));
    loadPeaks(projectId, clip.assetId!)
      .then((pk) => {
        const c = ref.current;
        if (!live || !c) return;
        c.width = w;
        c.height = height;
        const g = c.getContext('2d')!;
        g.clearRect(0, 0, w, height);
        g.fillStyle = 'rgba(185,185,201,.75)';
        const srcLen = clip.duration * clip.speed;
        for (let x = 0; x < w; x += 2) {
          const a = Math.floor((clip.in + (x / w) * srcLen) * pk.rate);
          const b = Math.max(a + 1, Math.floor((clip.in + ((x + 2) / w) * srcLen) * pk.rate));
          let m = 0;
          for (let i = a; i < b; i++) m = Math.max(m, pk.peaks[i] || 0);
          const h = Math.max(1, Math.sqrt(m) * height * clip.volume);
          g.fillRect(x, (height - Math.min(height, h)) / 2, 1.4, Math.min(height, h));
        }
      })
      .catch(() => {});
    return () => void (live = false);
  }, [projectId, clip.assetId, clip.in, clip.duration, clip.speed, clip.volume, Math.round(Math.min(width, 4000)), height]);
  return <canvas ref={ref} className="clip-wave" style={{ height }} />;
}

interface ClipProps {
  clip: Clip;
  track: Track;
  asset?: Asset;
  projectId: string;
  zoom: number;
  selected: boolean;
  /** How the AI agent changed this clip, while its edits await review. */
  mark?: string;
  view: [number, number];
  /** Where the clip is held while it is dragged, seconds (its place on the layer is already the settled one). */
  held?: number;
  onDown: (e: React.PointerEvent, clip: Clip, mode: DragMode) => void;
  onMenu: (e: React.MouseEvent, clip: Clip) => void;
  /** The picked keyframes on this clip (seconds from the clip's start), if any. */
  kfSel?: number[];
  onKfDown: (e: React.PointerEvent, clip: Clip, t: number) => void;
}
type DragMode = 'move' | 'start' | 'end' | 'fadeIn' | 'fadeOut' | 'volume';
export const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];

/** Forget a fade set by hand, so the sound fades as long as the clip's transition. */
const followTransition = (clip: Clip, side: 'fadeIn' | 'fadeOut') => {
  if (clip[side] != null) useStore.getState().edit((p) => updateClip(p, clip.id, { [side]: null } as any));
};

const ClipView = memo(function ClipView({ clip, track, asset, projectId, zoom, selected, mark, view, held, onDown, onMenu, kfSel, onKfDown }: ClipProps) {
  const touched = useTouched(clip.id);
  const { isHe } = useT();
  const fadeTip = isHe ? 'עמעום הקול. לחיצה כפולה: לפי המעבר של הקליפ' : "Sound fade. Double-click: follow the clip's transition";
  const left = (held ?? clip.start) * zoom;
  const width = Math.max(4, clip.duration * zoom);
  const h = ROW_H[track.kind] - 8;
  const tiles: React.ReactNode[] = [];
  if (asset && (clip.type === 'video' || clip.type === 'image')) {
    const tileW = Math.round((h * (asset.width || 16)) / (asset.height || 9));
    const first = Math.max(0, Math.floor((view[0] - left) / tileW));
    const last = Math.min(Math.ceil(width / tileW), Math.ceil((view[1] - left) / tileW));
    for (let i = first; i < last; i++) {
      const src = clip.in + (((i + 0.5) * tileW) / zoom) * clip.speed;
      const idx = asset.kind === 'image' ? 0 : clamp(Math.floor((src / Math.max(0.01, asset.duration)) * asset.thumbs), 0, asset.thumbs - 1);
      tiles.push(<img key={i} src={thumbUrl(projectId, asset.id, idx)} style={{ left: i * tileW, width: tileW, height: h }} draggable={false} loading="lazy" alt="" />);
    }
  }
  const hasWave = asset?.hasAudio && !clip.muted && width > 24;
  // Sound you can shape right on the clip (when it is selected): fade handles in the corners, a volume line across.
  const audible = (clip.type === 'audio' || (clip.type === 'video' && asset?.hasAudio)) && !clip.muted;
  const [fin, fout] = audioFades(clip);
  const volY = h * (1 - clamp(clip.volume, 0, 2) / 2);
  return (
    <div
      className={`clip clip-${clip.type}${selected ? ' selected' : ''}${clip.muted ? ' is-muted' : ''}${mark ? ` rv-mark rv-mark-${mark}` : ''}${touched ? ' agent-touched' : ''}${held != null ? ' held' : ''}`}
      data-clip-id={clip.id}
      style={{ left, width, height: h }}
      onPointerDown={(e) => onDown(e, clip, 'move')}
      onContextMenu={(e) => onMenu(e, clip)}
      title={clip.name}
    >
      {tiles.length > 0 && <div className="clip-thumbs">{tiles}</div>}
      {hasWave && <Waveform projectId={projectId} clip={clip} width={width} height={clip.type === 'audio' ? h - 4 : Math.round(h * 0.42)} />}
      <span className="clip-label" dir="auto">
        {clip.type === 'text' || clip.type === 'caption' ? clip.text : clip.name}
        {clip.speed !== 1 && <em> {clip.speed}×</em>}
      </span>
      {clip.tin.type !== 'none' && <i className="clip-tr clip-tr-in" style={{ width: Math.min(width / 2, clip.tin.duration * zoom) }} />}
      {clip.tout.type !== 'none' && <i className="clip-tr clip-tr-out" style={{ width: Math.min(width / 2, clip.tout.duration * zoom) }} />}
      {selected && audible && width > 40 && (
        <>
          <svg className="fade-shape" width={width} height={h} aria-hidden>
            {fin > 0 && <polygon points={`0,0 ${fin * zoom},0 0,${h}`} />}
            {fout > 0 && <polygon points={`${width},0 ${width - fout * zoom},0 ${width},${h}`} />}
          </svg>
          <span className="vol-line" style={{ top: volY }} onPointerDown={(e) => onDown(e, clip, 'volume')} title="Volume">
            <b>{Math.round(clip.volume * 100)}%</b>
          </span>
          <span className="fade-h" style={{ left: fin * zoom }} onPointerDown={(e) => onDown(e, clip, 'fadeIn')} onDoubleClick={() => followTransition(clip, 'fadeIn')} title={fadeTip} />
          <span className="fade-h" style={{ left: width - fout * zoom }} onPointerDown={(e) => onDown(e, clip, 'fadeOut')} onDoubleClick={() => followTransition(clip, 'fadeOut')} title={fadeTip} />
        </>
      )}
      {clip.keyframes?.map((k, i) => (
        <i
          key={i}
          className={`kf${kfSel?.some((x) => Math.abs(x - k.t) < 1e-3) ? ' on' : ''}`}
          style={{ left: k.t * zoom }}
          title={isHe ? 'נקודת תנועה: לחיצה בוחרת, Shift ולחיצה מוסיפה עוד, גרירה מזיזה את כל מה שנבחר, Delete מוחק' : 'Keyframe: click to pick, Shift+click to pick more, drag to move all that are picked, Delete removes them'}
          onPointerDown={(e) => onKfDown(e, clip, k.t)}
        />
      ))}
      {/* On a sliver of a clip the edges would cover all of it, and nothing would be left to pick or drag it by. */}
      {width >= 30 && (
        <>
          <span className="trim trim-start" onPointerDown={(e) => onDown(e, clip, 'start')} />
          <span className="trim trim-end" onPointerDown={(e) => onDown(e, clip, 'end')} />
        </>
      )}
    </div>
  );
});

const KIND_ICON = {
  video: Film,
  audio: AudioLines,
  text: Type,
  caption: Captions,
};

export function Timeline() {
  const project = useStore((s) => s.project)!;
  const selection = useStore((s) => s.selection);
  // The agent's edits awaiting review: added and changed clips get an outline, removed ones a ghost where they were.
  const changes = useReviewChanges();
  const hoverChange = useStore((s) => s.hoverChange);
  const reviewBefore = useStore((s) => s.review?.before);
  const marks = new Map<string, string>();
  const ghosts = new Map<string, Clip[]>();
  for (const c of changes) {
    const hot = c.key === hoverChange ? ' hot' : '';
    if (c.kind === 'remove') {
      for (const t of reviewBefore?.tracks || []) for (const clip of t.clips) if (c.clipIds.includes(clip.id)) ghosts.set(t.id, [...(ghosts.get(t.id) || []), { ...clip, name: hot }]);
    } else for (const id of c.clipIds) marks.set(id, c.kind + hot);
  }
  const zoom = useStore((s) => s.zoom);
  const ripple = useStore((s) => s.ripple);
  const linked = useStore((s) => s.linked);
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const { edit, checkpoint, select, set, undo, redo, notify } = useStore.getState();
  const { t } = useT();
  const scrollRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<[number, number]>([0, 3000]);
  const total = projectDuration(project);
  const [busy, setBusy] = useState(false);
  const [speedOpen, setSpeedOpen] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => setSpeedOpen(null), [selection[0]]);
  useEffect(() => {
    if (!speedOpen) return;
    const close = (ev: Event) => !(ev.target as HTMLElement)?.closest?.('.speed-wrap, .speed-pop') && setSpeedOpen(null);
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [speedOpen]);

  // One scroll area for both directions, as tall as the panel: the left-right scrollbar stays at the bottom of what
  // is visible (it used to sit under the last layer, so you had to scroll down to reach it). The layer names follow
  // the up-down scroll, and the ruler stays on top.
  const headsRef = useRef<HTMLDivElement>(null);
  const updateView = () => {
    const el = scrollRef.current;
    if (!el) return;
    if (headsRef.current && headsRef.current.scrollTop !== el.scrollTop) headsRef.current.scrollTop = el.scrollTop;
    setView((v) => {
      const next: [number, number] = [el.scrollLeft - 600, el.scrollLeft + el.clientWidth + 600];
      return v[0] === next[0] && v[1] === next[1] ? v : next;
    });
  };
  useEffect(updateView, [zoom]);
  const contentW = Math.max(total + 8, (scrollRef.current?.clientWidth || 1200) / zoom) * zoom;

  // The playhead line moves without re-rendering the timeline.
  useEffect(() => {
    const place = () => {
      const x = playback.time * useStore.getState().zoom;
      const el = scrollRef.current;
      if (headRef.current) headRef.current.style.transform = `translateX(${x}px)`;
      if (el && playback.playing && (x > el.scrollLeft + el.clientWidth - 40 || x < el.scrollLeft)) el.scrollLeft = x - 80;
    };
    const edge = () => {
      const el = scrollRef.current;
      if (el) el.scrollLeft = playback.time <= 0 ? 0 : playback.time * useStore.getState().zoom - el.clientWidth + 80;
    };
    place();
    const off = playback.subscribe(place);
    window.addEventListener('studio:edge', edge);
    return () => (off(), window.removeEventListener('studio:edge', edge));
  }, [zoom]);

  const timeAt = (clientX: number) => {
    const el = scrollRef.current!;
    return Math.max(0, (clientX - el.getBoundingClientRect().left + el.scrollLeft) / zoom);
  };
  const trackAt = (clientY: number) => {
    for (const row of scrollRef.current!.querySelectorAll<HTMLElement>('[data-track]')) {
      const r = row.getBoundingClientRect();
      if (clientY >= r.top && clientY < r.bottom) return row.dataset.track!;
    }
  };
  /**
   * While the start of a clip is pulled, what comes after it stays still on the screen and the edge follows the hand,
   * also for the first clip, where the timeline has nowhere to scroll to. It holds the place the view should be at.
   */
  const { isHe } = useT();
  const [hold, setHold] = useState<number | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || !contentRef.current) return;
    if (hold != null) el.scrollLeft = Math.max(0, hold);
    contentRef.current.style.transform = hold != null && hold < 0 ? `translateX(${-hold}px)` : '';
  }, [hold, project]);
  /** What an edge that is being pulled has added or taken off. */
  const [pulled, setPulled] = useState<{ clipId: string; edge: 'start' | 'end'; by: number; end: boolean } | null>(null);
  /** Where the pointer is on the timeline's own surface: it changes with the scroll too, not only with the hand. */
  const surfaceX = (e: { clientX: number }) => e.clientX + scrollRef.current!.scrollLeft;
  /**
   * Follow the pointer until it is let go. Near an edge of the timeline (or past it) the timeline scrolls along, faster
   * the further out the pointer is, and `move` runs again for the new place.
   */
  const dragWindow = (move: (e: PointerEvent) => void, done?: () => void, follow = true, roll2?: (px: number) => void) => {
    let last: PointerEvent | null = null;
    let first: [number, number] | null = null;
    let raf = 0;
    let since = 0;
    const roll = () => {
      raf = requestAnimationFrame(roll);
      const el = scrollRef.current;
      if (!el || !last || !first || Math.abs(last.clientX - first[0]) + Math.abs(last.clientY - first[1]) < 5) return;
      const r = el.getBoundingClientRect();
      const pull = (v: number, a: number, b: number, zone: number) => (v < a + zone ? -Math.min(1.6, (a + zone - v) / zone) : v > b - zone ? Math.min(1.6, (v - b + zone) / zone) : 0);
      // Only the way the hand has gone: pulling right from a place near the left edge must not roll to the left.
      const toward = (v: number, went: number) => (v * went > 0 ? v : 0);
      const px = toward(pull(last.clientX, r.left, r.right, Math.min(80, r.width / 5)), last.clientX - first[0]);
      const py = r.height < el.scrollHeight ? toward(pull(last.clientY, r.top + 24, r.bottom, 22), last.clientY - first[1]) : 0;
      since = px ? since + 1 : 0;
      const x0 = el.scrollLeft;
      const y0 = el.scrollTop;
      const step = px * 16 * Math.min(3, 1 + since / 60);
      if (roll2) return void (px && (roll2(step), move(last)));
      if (px) el.scrollLeft += step;
      if (py) el.scrollTop += py * 6;
      if (el.scrollLeft !== x0 || el.scrollTop !== y0) move(last);
    };
    const onMove = (e: PointerEvent) => {
      first ??= [e.clientX - e.movementX, e.clientY - e.movementY];
      last = e;
      move(e);
    };
    const up = () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      done?.();
    };
    if (follow) raf = requestAnimationFrame(roll);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const scrub = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    playback.pause();
    playback.seek(timeAt(e.clientX));
    dragWindow((ev) => playback.seek(timeAt(ev.clientX)));
  };

  /** On an empty part of the timeline: a click moves the playhead there, a drag draws a box around clips to pick them. */
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const onEmptyDown = (e: React.PointerEvent, click?: () => void) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const el = scrollRef.current!;
    const top = () => el.getBoundingClientRect().top - el.scrollTop;
    const x0 = surfaceX(e);
    const y0 = e.clientY - top();
    const keep = e.shiftKey || e.ctrlKey || e.metaKey ? useStore.getState().selection : [];
    const at = timeAt(e.clientX);
    (document.activeElement as HTMLElement | null)?.blur?.();
    const edge = el.getBoundingClientRect().left;
    let drawn = false;
    dragWindow(
      (ev) => {
        const x1 = surfaceX(ev);
        const y1 = ev.clientY - top();
        if (!drawn && Math.abs(x1 - x0) < 4 && Math.abs(y1 - y0) < 4) return;
        drawn = true;
        const b = { x: Math.max(0, Math.min(x0, x1) - edge), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) };
        setBox(b);
        const rows = [...el.querySelectorAll<HTMLElement>('[data-track]')].filter((r) => r.offsetTop < b.y + b.h && r.offsetTop + r.offsetHeight > b.y).map((r) => r.dataset.track);
        const hit = project.tracks.filter((tr) => rows.includes(tr.id)).flatMap((tr) => tr.clips.filter((c) => c.start * zoom < b.x + b.w && clipEnd(c) * zoom > b.x).map((c) => c.id));
        select([...new Set([...keep, ...hit])]);
      },
      () => {
        setBox(null);
        if (drawn) return;
        if (click) return click();
        playback.pause();
        playback.seek(at);
        select(keep);
      },
    );
  };

  /** Edges of other clips and the playhead pull a dragged clip to them. */
  const snapPoints = (ignore: string[]) => {
    const pts = [0, playback.time];
    for (const tr of project.tracks) for (const c of tr.clips) if (!ignore.includes(c.id)) pts.push(c.start, clipEnd(c));
    return pts;
  };
  const snap = (v: number, pts: number[]) => {
    let best = v;
    let dist = 8 / zoom;
    for (const p of pts) if (Math.abs(p - v) < dist) ((best = p), (dist = Math.abs(p - v)));
    return best;
  };

  /** Drag a track head up or down to put that layer above or below the others. */
  const [dragTrack, setDragTrack] = useState('');
  const onHeadDown = (e: React.PointerEvent, trackId: string) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
    const y0 = e.clientY;
    let started = false;
    dragWindow(
      (ev) => {
        if (!started && Math.abs(ev.clientY - y0) < 4) return;
        if (!started) ((started = true), checkpoint(), setDragTrack(trackId));
        // the new position = how many of the other layers sit above the pointer
        const others = [...document.querySelectorAll<HTMLElement>('[data-head]')].filter((h) => h.dataset.head !== trackId);
        const index = others.filter((h) => {
          const r = h.getBoundingClientRect();
          return ev.clientY > r.top + r.height / 2;
        }).length;
        const from = useStore.getState().project!.tracks.findIndex((x) => x.id === trackId);
        if (index !== from) edit((p) => void moveTrack(p, trackId, index), true);
      },
      () => setDragTrack(''),
      false,
    );
  };

  /** While a clip is dragged above or below every layer: a new layer will be made there. */
  const [newLayer, setNewLayer] = useState<{
    where: 'above' | 'below';
    kind: string;
  } | null>(null);
  /** The clips in the hand, and where they are held. The project already shows where everything will be on letting go. */
  const [held, setHeld] = useState<Map<string, number> | null>(null);
  /** Drag one clip or many. The others make room while it moves: letting go changes nothing more. */
  const dragClips = (e: React.PointerEvent, clip: Clip, ids: string[], click: () => void) => {
    const orig = useStore.getState().project!;
    const picked = ids.flatMap((id) => {
      const f = findClip(orig, id);
      return f ? [{ clip: f.clip, trackId: f.track.id }] : [];
    });
    if (!picked.length) return;
    const link = useStore.getState().linked;
    const close = useStore.getState().ripple;
    const withThem = link ? companions(orig, ids).map((id) => findClip(orig, id)!.clip) : [];
    const first = Math.min(...picked.map((x) => x.clip.start));
    const oneLayer = picked.every((x) => x.trackId === picked[0].trackId);
    const kind = clip.type === 'image' ? 'video' : clip.type;
    const pts = snapPoints([...ids, ...withThem.map((c) => c.id)]);
    const x0 = surfaceX(e);
    const y0 = e.clientY;
    let started = false;
    let where: 'above' | 'below' | null = null;
    let by = 0;
    let settled = '';
    dragWindow(
      (ev) => {
        const dx = surfaceX(ev) - x0;
        if (!started && Math.abs(dx) < 3 && Math.abs(ev.clientY - y0) < 3) return;
        if (!started) ((started = true), checkpoint(), set({ selectedKf: null, selectedKfs: [] }));
        // Any edge of any of them can catch: the closest one wins.
        const want = dx / zoom;
        let pull = Infinity;
        for (const { clip: c } of picked)
          for (const v of [c.start + want, clipEnd(c) + want]) {
            const d = snap(v, pts) - v;
            if (d && Math.abs(d) < Math.abs(pull)) pull = d;
            else if (pts.includes(v)) pull = 0;
          }
        by = Math.max(-first, want + (pull === Infinity ? 0 : pull));
        // Past the top or bottom of the layers of this kind: a new layer, for one clip.
        const rows = picked.length === 1 ? [...scrollRef.current!.querySelectorAll<HTMLElement>(`.tl-row-${kind === 'video' || kind === 'audio' ? kind : '__none'}`)] : [];
        const top = rows[0]?.getBoundingClientRect();
        const bottom = rows[rows.length - 1]?.getBoundingClientRect();
        const next = !top || !bottom ? null : ev.clientY < top.top - 4 ? 'above' : ev.clientY > bottom.bottom + 4 ? 'below' : null;
        if (next !== where) ((where = next), setNewLayer(next ? { where: next, kind } : null));
        // Clips from one layer can go to another; clips from several layers keep theirs.
        const over = oneLayer && !where ? orig.tracks.find((tr) => tr.id === trackAt(ev.clientY)) : undefined;
        const trackId = over?.kind === kind && over.id !== picked[0].trackId ? over.id : undefined;
        setHeld(new Map([...picked.map((x) => x.clip), ...withThem].map((c) => [c.id, Math.max(0, c.start + by)])));
        const key = `${where} ${trackId} ${Math.round(by * orig.fps)}`;
        if (key === settled) return;
        settled = key;
        // Always from how things were before the drag, so what moved aside comes back when the clip moves on.
        edit((p) => void (where || moveLinked(p, ids, by, { trackId, ripple: close, link })), true, orig);
      },
      () => {
        setHeld(null);
        setNewLayer(null);
        if (!started) return click();
        if (where) edit((p) => withLinked(p, link, () => void moveClipToNewTrack(p, clip.id, where!, Math.max(0, clip.start + by))), true, orig);
      },
    );
  };
  /** Everything from the last clip that was picked to this one: along one layer, or in the block between two layers. */
  const rangeTo = (picks: string[], id: string) => {
    const from = findClip(project, picks[picks.length - 1]);
    const to = findClip(project, id);
    if (!from || !to) return [...new Set([...picks, id])];
    const [i, j] = [from, to].map((f) => project.tracks.indexOf(f.track)).sort((a, b) => a - b);
    const [a, b] = [Math.min(from.clip.start, to.clip.start), Math.max(clipEnd(from.clip), clipEnd(to.clip))];
    const all = project.tracks.slice(i, j + 1).flatMap((tr) => tr.clips.filter((c) => c.start < b - 1e-3 && clipEnd(c) > a + 1e-3).map((c) => c.id));
    // The one the range starts from stays last, so another Shift+click measures from it again.
    return [...new Set([...picks, ...all])].filter((x) => x !== from.clip.id).concat(from.clip.id);
  };
  /**
   * Pull an edge in or out. Out brings back what was cut from the file, and what follows makes room as it happens.
   * The picture shows the moment at the edge, so it is clear what comes back.
   */
  const pullEdge = (e: React.PointerEvent, clip: Clip, side: 'start' | 'end') => {
    const orig = useStore.getState().project!;
    const { linked: link, ripple } = useStore.getState();
    const x0 = side === 'end' ? surfaceX(e) : e.clientX;
    const scroll0 = scrollRef.current!.scrollLeft;
    const from = side === 'end' ? clipEnd(clip) : clip.start;
    const head = playback.time;
    const back = restorePoint(orig, clip.id, side);
    // What comes after moves along with the edge, so only what stays in place can catch it.
    const pushes = clip.type !== 'caption' && clip.type !== 'text';
    const pts = [...(pushes ? [head, from] : snapPoints([clip.id])), ...(back == null ? [] : [back])];
    let started = false;
    let rolled = 0;
    let at = NaN;
    let view = scroll0;
    dragWindow(
      (ev) => {
        const dx = (side === 'end' ? surfaceX(ev) : ev.clientX) - x0 + rolled;
        if (!started && Math.abs(dx) < 3) return;
        if (!started) ((started = true), checkpoint(), playback.pause());
        const time = snap(from + dx / zoom, pts);
        const f = Math.round(time * orig.fps);
        if (f === at) return;
        at = f;
        edit((p) => trimLinked(p, clip.id, side, time, { ripple, link }), true, orig);
        const now = findClip(useStore.getState().project!, clip.id)!.clip;
        const by = now.duration - clip.duration;
        const wanted = side === 'end' ? time - from : from - time;
        setPulled({ clipId: clip.id, edge: side, by, end: wanted > by + 2 / orig.fps });
        if (side === 'start') setHold((view = scroll0 + (clipEnd(now) - clipEnd(clip)) * zoom));
        playback.seek(side === 'end' ? Math.max(now.start, clipEnd(now) - 1 / orig.fps) : now.start + 1e-3);
      },
      () => {
        if (!started) return;
        setPulled(null);
        setHold(null);
        if (side === 'start') scrollRef.current!.scrollLeft = Math.max(0, view);
        playback.seek(head);
      },
      true,
      side === 'start' ? (px) => void (rolled += px) : undefined,
    );
  };
  const onClipDown = (e: React.PointerEvent, clip: Clip, mode: DragMode) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const add = e.shiftKey || e.ctrlKey || e.metaKey;
    const picks = useStore.getState().selection;
    const had = picks.includes(clip.id);
    // Ctrl adds one clip to what is picked, or takes it out. Shift picks all the way from the last one picked to here.
    const toggle = () => select(had ? picks.filter((id) => id !== clip.id) : [...picks, clip.id]);
    // With either key down a drag draws a box, also when it starts on a clip: a full layer has no empty place to start on.
    if (add) return onEmptyDown(e, () => (e.shiftKey && picks.length ? select(rangeTo(picks, clip.id)) : toggle()));
    if (mode === 'move') {
      const ids = had ? picks : [clip.id];
      select(ids);
      return dragClips(e, clip, ids, () => select([clip.id]));
    }
    select([clip.id]);
    if (mode === 'start' || mode === 'end') return pullEdge(e, clip, mode);
    const x0 = surfaceX(e);
    const y0 = e.clientY;
    let started = false;
    const fromTrack = project.tracks.find((tr) => tr.clips.some((c) => c.id === clip.id))!;
    const [fin0, fout0] = audioFades(clip);
    const rowH = ROW_H[fromTrack.kind] - 8;
    dragWindow(
      (ev) => {
        const dx = surfaceX(ev) - x0;
        if (!started && Math.abs(dx) < 3 && Math.abs(ev.clientY - y0) < 3) return;
        if (!started) ((started = true), checkpoint(), select([clip.id]));
        const dt = dx / zoom;
        if (mode === 'fadeIn' || mode === 'fadeOut') {
          const v = clamp(mode === 'fadeIn' ? fin0 + dt : fout0 - dt, 0, Math.min(10, clip.duration / 2));
          const sec = Math.round(v * 20) / 20;
          // A sound that follows the clip's transition: the handle changes the transition, and the two stay one length.
          const side = mode === 'fadeIn' ? 'tin' : 'tout';
          const follows = clip[mode] == null && clip[side].type !== 'none';
          edit((p) => updateClip(p, clip.id, (follows ? { [side]: { duration: Math.max(0.1, sec) } } : { [mode]: sec }) as any), true);
          return;
        }
        if (mode === 'volume') {
          let v = clamp(clip.volume - ((ev.clientY - y0) / rowH) * 2, 0, 2);
          if (Math.abs(v - 1) < 0.04) v = 1;
          edit((p) => updateClip(p, clip.id, { volume: Math.round(v * 100) / 100 }), true);
          return;
        }
      },
    );
  };

  /** Pick keyframes (Shift+click for more, on any clip) and drag them sideways: all that are picked move together. */
  const kfs = useStore((s) => s.selectedKfs);
  const selectedKf = useStore((s) => s.selectedKf);
  const picks = pickedKfs({ selectedKf, selectedKfs: kfs });
  const pick = (list: { clipId: string; time: number }[], main = list[list.length - 1]) => {
    select([...new Set(list.map((k) => k.clipId))]);
    set({ selectedKf: main || null, selectedKfs: list });
  };
  const onKfDown = (e: React.PointerEvent, clip: Clip, t: number) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const fps = project.fps;
    const add = e.shiftKey || e.ctrlKey || e.metaKey;
    const me = { clipId: clip.id, time: clip.start + t };
    const had = picks.some((k) => sameKf(k, me));
    const list = had ? picks.map((k) => (sameKf(k, me) ? me : k)) : add ? [...picks, me] : [me];
    pick(list, me);
    playback.pause();
    playback.seek(me.time);
    const x0 = surfaceX(e);
    let started = false;
    let moved = 0;
    dragWindow(
      (ev) => {
        const dx = surfaceX(ev) - x0;
        if (!started && Math.abs(dx) < 3) return;
        if (!started) ((started = true), checkpoint());
        const want = Math.round((dx / zoom) * fps) / fps;
        if (Math.abs(want - moved) < 0.5 / fps) return;
        let step = 0;
        edit((p) => void (step = moveKeyframes(p, list.map((k) => ({ clipId: k.clipId, time: k.time + moved })), want - moved)), true);
        if (!step) return;
        moved += step;
        const now = list.map((k) => ({ clipId: k.clipId, time: k.time + moved }));
        set({ selectedKf: now[list.indexOf(me)], selectedKfs: now });
        playback.seek(me.time + moved);
      },
      () => {
        // A click without a drag: only this one, or with Shift one less.
        if (!started && had && list.length > 1) pick(add ? list.filter((k) => k !== me) : [me]);
      },
    );
  };

  const gaps = useMemo(() => sharedGaps(project), [project]);

  const [menu, setMenu] = useState<{ x: number; y: number; clipId?: string; time?: number } | null>(null);
  const onMenu = (e: React.MouseEvent, clip: Clip) => {
    e.preventDefault();
    e.stopPropagation();
    // On one of several picked clips the menu is for all of them.
    if (!useStore.getState().selection.includes(clip.id)) select([clip.id]);
    setMenu({ x: Math.min(e.clientX, innerWidth - 250), y: Math.max(8, Math.min(e.clientY, innerHeight - 440)), clipId: clip.id });
  };
  /** On an empty place: paste right there. */
  const onEmptyMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    setMenu({ x: Math.min(e.clientX, innerWidth - 250), y: Math.min(e.clientY, innerHeight - 70), time: timeAt(e.clientX) });
  };
  useEffect(() => {
    if (!menu) return;
    const close = (ev: Event) => !(ev.target as HTMLElement)?.closest?.('.ctx-menu') && setMenu(null);
    const esc = (ev: KeyboardEvent) => ev.key === 'Escape' && setMenu(null);
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', esc);
    return () => (window.removeEventListener('pointerdown', close), window.removeEventListener('keydown', esc));
  }, [menu]);

  const onDrop = (e: React.DragEvent) => {
    const assetId = e.dataTransfer.getData('application/x-asset');
    if (e.dataTransfer.files.length) {
      e.preventDefault();
      return void actions.upload([...e.dataTransfer.files]);
    }
    if (!assetId) return;
    e.preventDefault();
    const start = timeAt(e.clientX);
    const trackId = trackAt(e.clientY);
    const asset = project.assets.find((a) => a.id === assetId);
    const track = project.tracks.find((x) => x.id === trackId);
    const ok = track && asset && track.kind === (asset.kind === 'audio' ? 'audio' : 'video');
    let id = '';
    edit(
      (p) =>
        void (id = addMediaClip(p, assetId, {
          start,
          trackId: ok ? trackId : undefined,
          broll: !ok && asset?.kind !== 'audio',
        }).id),
    );
    if (id) select([id]);
  };

  const onWheel = (e: React.WheelEvent) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    const el = scrollRef.current!;
    const at = timeAt(e.clientX);
    const next = clamp(zoom * (e.deltaY < 0 ? 1.2 : 1 / 1.2), 4, 600);
    set({ zoom: next });
    requestAnimationFrame(() => (el.scrollLeft = at * next - (e.clientX - el.getBoundingClientRect().left)));
  };
  useEffect(() => {
    // React registers wheel listeners as passive; block the browser's own Ctrl+wheel page zoom here.
    const el = scrollRef.current!;
    const stop = (e: WheelEvent) => (e.ctrlKey || e.metaKey) && e.preventDefault();
    el.addEventListener('wheel', stop, { passive: false });
    return () => el.removeEventListener('wheel', stop);
  }, []);

  const silence = async () => {
    setBusy(true);
    const r = await actions.server((id) => api.silences(id, {}));
    setBusy(false);
    if (r) notify(r.cuts ? t('silenceDone', { n: r.cuts, s: r.removed.toFixed(1) }) : t('silenceNone'));
  };

  const step = STEPS.find((s) => s * zoom >= 70) || 600;
  const ticks: number[] = [];
  for (let i = Math.max(0, Math.floor(view[0] / zoom / step)); i * step * zoom < view[1] && i * step * zoom < contentW; i++) ticks.push(i * step);
  const label = (s: number) => (step < 1 ? `${Math.floor(s / 60)}:${(s % 60).toFixed(step < 0.25 ? 1 : 2).padStart(step < 0.25 ? 4 : 5, '0')}` : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`);
  const hasRange = project.markIn != null && project.markOut != null;
  const sel = selection.length === 1 ? project.tracks.flatMap((tr) => tr.clips).find((c) => c.id === selection[0]) : undefined;
  const selAsset = sel && project.assets.find((a) => a.id === sel.assetId);
  const many = selection.length > 1;
  const menuClip = menu && project.tracks.flatMap((tr) => tr.clips).find((c) => c.id === menu.clipId);
  const menuAsset = menuClip && project.assets.find((a) => a.id === menuClip.assetId);
  const act = (fn: () => void) => () => (fn(), setMenu(null));
  const Tool = ({ icon: Icon, text, onClick, disabled, active, kbd, hint }: any) => (
    <button className={`tool${active ? ' active' : ''}`} onClick={onClick} disabled={disabled} aria-pressed={active == null ? undefined : !!active} title={hint || (kbd ? `${text} (${kbd})` : text)}>
      <Icon size={17} />
      <span>{text}</span>
    </button>
  );

  return (
    <section className="timeline">
      {menu && !menu.clipId && (
        <div className="ctx-menu" role="menu" style={{ left: menu.x, top: menu.y }}>
          <button role="menuitem" disabled={!actions.canPaste()} onClick={act(() => actions.paste(menu.time))}>
            <ClipboardPaste size={14} /> {t('pasteHere')} <kbd>Ctrl+V</kbd>
          </button>
        </div>
      )}
      {menu && menuClip && (
        <div className="ctx-menu" role="menu" style={{ left: menu.x, top: menu.y }}>
          {many && <p className="ctx-count">{t('nPicked', { n: selection.length })}</p>}
          <button role="menuitem" onClick={act(actions.copy)}>
            <Copy size={14} /> {t('copy')} <kbd>Ctrl+C</kbd>
          </button>
          <button role="menuitem" onClick={act(actions.cut)}>
            <Scissors size={14} /> {t('cutClip')} <kbd>Ctrl+X</kbd>
          </button>
          <button role="menuitem" disabled={!actions.canPaste()} onClick={act(() => actions.paste())}>
            <ClipboardPaste size={14} /> {t('paste')} <kbd>Ctrl+V</kbd>
          </button>
          <button role="menuitem" className="danger" onClick={act(actions.remove)}>
            <Trash2 size={14} /> {t('delete')} <kbd>Del</kbd>
          </button>
          <hr />
          <button role="menuitem" onClick={act(actions.split)}>
            <SquareSplitHorizontal size={14} /> {t('split')} <kbd>S</kbd>
          </button>
          {!many && menuClip.type !== 'audio' && menuClip.type !== 'caption' && (
            <button role="menuitem" onClick={act(actions.toggleKeyframe)}>
              <Diamond size={14} /> {t('keyframe')} <kbd>K</kbd>
            </button>
          )}
          {!many && (menuClip.type === 'video' || menuClip.type === 'audio') && (
            <div className="ctx-speed">
              <span>
                <Gauge size={14} /> {t('speed')}
              </span>
              <div>
                {SPEEDS.map((v) => (
                  <button key={v} className={`chip-btn${Math.abs(menuClip.speed - v) < 1e-3 ? ' active' : ''}`} onClick={act(() => actions.setSpeed(v))}>
                    {v}×
                  </button>
                ))}
                <ExactSpeed speed={menuClip.speed} onSet={actions.setSpeed} />
              </div>
            </div>
          )}
          {!many && menuClip.type === 'video' && menuAsset?.hasAudio && !menuClip.muted && (
            <button role="menuitem" onClick={act(actions.detachAudio)}>
              <Unlink size={14} /> {t('detachAudio')}
            </button>
          )}
          {!many && (menuClip.type === 'video' || menuClip.type === 'audio') && (
            <button role="menuitem" onClick={act(() => edit((p) => updateClip(p, menuClip.id, { muted: !menuClip.muted })))}>
              {menuClip.muted ? <Volume2 size={14} /> : <VolumeX size={14} />} {menuClip.muted ? t('unmute') : t('mute')}
            </button>
          )}
          <button role="menuitem" onClick={act(actions.duplicate)}>
            <CopyPlus size={14} /> {t('duplicate')} <kbd>Ctrl+D</kbd>
          </button>
        </div>
      )}
      <div className="tl-toolbar">
        <div className="tool-group icons-only">
          <Tool icon={Undo2} text={t('undo')} onClick={undo} disabled={!canUndo} kbd="Ctrl+Z" />
          <Tool icon={Redo2} text={t('redo')} onClick={redo} disabled={!canRedo} kbd="Ctrl+Y" />
        </div>
        <div className="tool-group">
          <Tool icon={Scissors} text={t('split')} onClick={actions.split} kbd="S" />
          <Tool icon={Trash2} text={t('delete')} onClick={actions.remove} disabled={!selection.length} kbd="Del" />
          <Tool icon={CopyPlus} text={t('duplicate')} onClick={actions.duplicate} disabled={!selection.length} kbd="Ctrl+D" />
          <Tool icon={Magnet} text={t('ripple')} onClick={() => set({ ripple: !ripple })} active={ripple} />
          <Tool icon={Link2} text={t('linked')} onClick={actions.toggleLinked} active={linked} hint={t('linkedHint')} />
        </div>
        <div className="tool-group">
          <Tool icon={() => <b className="mark-ico">[</b>} text={t('markIn')} onClick={() => actions.mark('in')} kbd="I / [" />
          <Tool icon={() => <b className="mark-ico">]</b>} text={t('markOut')} onClick={() => actions.mark('out')} kbd="O / ]" />
          <Tool icon={ScissorsLineDashed} text={t('cutRange')} onClick={actions.cutMarked} disabled={!hasRange} kbd="X" />
          {(project.markIn != null || project.markOut != null) && <Tool icon={X} text={t('clearMarks')} onClick={actions.clearMarks} />}
        </div>
        <div className="tool-group">
          <Tool icon={VolumeX} text={busy ? '…' : t('removeSilence')} onClick={silence} disabled={busy || !total} />
        </div>
        {sel && (
          <div className="tool-group clip-tools">
            {(sel.type === 'video' || sel.type === 'audio') && (
              <div className="speed-wrap">
                <Tool
                  icon={Gauge}
                  text={`${t('speed')} ${sel.speed}×`}
                  onClick={(e: React.MouseEvent) => {
                    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                    setSpeedOpen(speedOpen ? null : { x: Math.min(r.left, innerWidth - 226), y: r.bottom + 6 });
                  }}
                  active={!!speedOpen || sel.speed !== 1}
                />
                {speedOpen && (
                  <div className="speed-pop" style={{ left: speedOpen.x, top: speedOpen.y }} onPointerDown={(e) => e.stopPropagation()}>
                    {SPEEDS.map((v) => (
                      <button key={v} className={`chip-btn${Math.abs(sel.speed - v) < 1e-3 ? ' active' : ''}`} onClick={() => (actions.setSpeed(v), setSpeedOpen(null))}>
                        {v}×
                      </button>
                    ))}
                    <ExactSpeed speed={sel.speed} onSet={actions.setSpeed} />
                  </div>
                )}
              </div>
            )}
            {sel.type === 'video' && selAsset?.hasAudio && !sel.muted && <Tool icon={Unlink} text={t('detachAudio')} onClick={actions.detachAudio} />}
            {sel.type !== 'audio' && sel.type !== 'caption' && <Tool icon={Diamond} text={t('keyframe')} onClick={actions.toggleKeyframe} kbd="K" />}
          </div>
        )}
        <div className="tool-spacer" />
        <div className="tool-group">
          <Tool icon={Plus} text={t('video')} onClick={() => edit((p) => void addTrack(p, 'video'))} />
          <Tool icon={Plus} text={t('audio')} onClick={() => edit((p) => void addTrack(p, 'audio'))} />
          <Tool icon={Plus} text={t('text')} onClick={() => edit((p) => void addTrack(p, 'text'))} />
        </div>
        <div className="tool-group zoom-group" dir="ltr">
          <button className="icon-btn sm" onClick={() => set({ zoom: clamp(zoom / 1.4, 4, 600) })} aria-label={document.documentElement.lang === 'he' ? 'הקטנת ציר הזמן' : 'Zoom out'}>
            <ZoomOut size={16} />
          </button>
          <input type="range" min={1.4} max={6.4} step={0.01} value={Math.log(zoom)} onChange={(e) => set({ zoom: Math.exp(Number(e.target.value)) })} aria-label={t('zoom')} />
          <button className="icon-btn sm" onClick={() => set({ zoom: clamp(zoom * 1.4, 4, 600) })} aria-label={document.documentElement.lang === 'he' ? 'הגדלת ציר הזמן' : 'Zoom in'}>
            <ZoomIn size={16} />
          </button>
        </div>
      </div>
      <div className="tl-body" dir="ltr">
        <div className="tl-heads" ref={headsRef} style={{ width: HEAD_W }} onWheel={(e) => !(e.ctrlKey || e.metaKey) && scrollRef.current && (scrollRef.current.scrollTop += e.deltaY)}>
          <div className="tl-ruler-spacer" />
          {project.tracks.map((track) => {
            const Icon = KIND_ICON[track.kind];
            const visual = track.kind !== 'audio';
            return (
              <div key={track.id} data-head={track.id} className={`tl-head${dragTrack === track.id ? ' dragging' : ''}`} style={{ height: ROW_H[track.kind] }} onPointerDown={(e) => onHeadDown(e, track.id)} title={t('dragLayer')}>
                <Icon size={15} />
                <span className="tl-head-name" dir="auto">
                  {track.name}
                </span>
                {track.kind !== 'text' && track.kind !== 'caption' && (
                  <button className="mini" onClick={() => edit((p) => void (p.tracks.find((x) => x.id === track.id)!.muted = !track.muted))} aria-label={t('mute')} title={t('mute')}>
                    {track.muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                  </button>
                )}
                {visual && (
                  <button className="mini" onClick={() => edit((p) => void (p.tracks.find((x) => x.id === track.id)!.hidden = !track.hidden))} aria-label="Hide" title="Hide">
                    {track.hidden ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                )}
                <button className="mini" onClick={() => edit((p) => removeTrack(p, track.id))} aria-label={t('remove')} title={t('remove')}>
                  <X size={14} />
                </button>
              </div>
            );
          })}
        </div>
        <div className="tl-scroll" ref={scrollRef} onScroll={updateView} onWheel={onWheel} onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
          <div ref={contentRef} className={`tl-content${held ? ' dragging' : ''}`} style={{ width: contentW }} onPointerDown={(e) => e.target === e.currentTarget && onEmptyDown(e)} onContextMenu={onEmptyMenu}>
            <div className="tl-ruler" onPointerDown={scrub}>
              {ticks.map((s) => (
                <span key={s} className="tick" style={{ left: s * zoom }}>
                  {label(s)}
                </span>
              ))}
              {/* A time that is empty on every layer: one click closes it, on all of them together. */}
              {gaps.map(([a, b]) =>
                b * zoom < view[0] || a * zoom > view[1] ? null : (
                  <button key={a} className="tl-gap-btn" style={{ left: ((a + b) / 2) * zoom }} onPointerDown={(e) => e.stopPropagation()} onClick={() => edit((p) => void closeGap(p, (a + b) / 2))} title={t('closeGap', { s: (b - a).toFixed(1) })} aria-label={t('closeGap', { s: (b - a).toFixed(1) })}>
                    <FoldHorizontal size={14} />
                  </button>
                ),
              )}
            </div>
            {gaps.map(([a, b]) => (
              <i key={a} className="tl-gap" style={{ left: a * zoom, width: (b - a) * zoom }} aria-hidden />
            ))}
            {project.tracks.map((track) => {
              const same = project.tracks.filter((x) => x.kind === track.kind);
              const drop = newLayer && newLayer.kind === track.kind ? (newLayer.where === 'above' && same[0] === track ? 'above' : newLayer.where === 'below' && same[same.length - 1] === track ? 'below' : '') : '';
              return (
                <div
                  key={track.id}
                  data-track={track.id}
                  className={`tl-row tl-row-${track.kind}${track.hidden ? ' is-hidden' : ''}${track.muted ? ' is-muted' : ''}`}
                  style={{ height: ROW_H[track.kind] }}
                  onPointerDown={(e) => onEmptyDown(e)}
                >
                  {drop && (
                    <div className={`tl-newlayer tl-newlayer-${drop}`}>
                      <span>{t('newLayerHere')}</span>
                    </div>
                  )}
                  {track.clips.map((clip) =>
                    !held?.has(clip.id) && (clipEnd(clip) * zoom < view[0] || clip.start * zoom > view[1]) ? null : (
                      <ClipView
                        key={clip.id}
                        clip={clip}
                        track={track}
                        asset={project.assets.find((a) => a.id === clip.assetId)}
                        projectId={project.id}
                        zoom={zoom}
                        selected={selection.includes(clip.id)}
                        mark={marks.get(clip.id)}
                        view={view}
                        held={held?.get(clip.id)}
                        onDown={onClipDown}
                        onMenu={onMenu}
                        kfSel={picks.some((k) => k.clipId === clip.id) ? picks.filter((k) => k.clipId === clip.id).map((k) => k.time - clip.start) : undefined}
                        onKfDown={onKfDown}
                      />
                    ),
                  )}
                  {/* A sliver that is picked: its edges are held from outside it. */}
                  {!held &&
                    selection.length === 1 &&
                    track.clips
                      .filter((c) => c.id === selection[0] && c.duration * zoom < 30)
                      .map((c) => (
                        <Fragment key={c.id}>
                          <span className="trim trim-out" style={{ left: c.start * zoom - 11, height: ROW_H[track.kind] - 8 }} onPointerDown={(e) => onClipDown(e, c, 'start')} />
                          <span className="trim trim-out" style={{ left: c.start * zoom + Math.max(4, c.duration * zoom), height: ROW_H[track.kind] - 8 }} onPointerDown={(e) => onClipDown(e, c, 'end')} />
                        </Fragment>
                      ))}
                  {pulled &&
                    track.clips
                      .filter((c) => c.id === pulled.clipId)
                      .map((c) => (
                        <b key={c.id} className="tl-pulled" dir={isHe ? 'rtl' : 'ltr'} style={pulled.edge === 'end' ? { left: clipEnd(c) * zoom + 8 } : { left: c.start * zoom + 14 }}>
                          <bdi dir="ltr">
                            {pulled.by < 0 ? '−' : '+'}
                            {Math.abs(pulled.by).toFixed(1)}
                          </bdi>{' '}
                          {isHe ? 'שנ׳' : 's'}
                          {pulled.end && (isHe ? ' · אין עוד בקובץ' : ' · no more in the file')}
                        </b>
                      ))}
                  {/* The place that opened for what is in the hand. */}
                  {held && track.clips.filter((c) => held.has(c.id)).map((c) => <i key={c.id} className="tl-place" style={{ left: c.start * zoom, width: Math.max(4, c.duration * zoom), height: ROW_H[track.kind] - 8 }} aria-hidden />)}
                  {ghosts.get(track.id)?.map((g) => (
                    <i
                      key={g.id}
                      className={`rv-ghost${g.name}`}
                      style={{
                        left: g.start * zoom,
                        width: Math.max(4, g.duration * zoom),
                        height: ROW_H[track.kind] - 8,
                      }}
                      aria-hidden
                    />
                  ))}
                </div>
              );
            })}
            {project.markIn != null && (
              <span className="tl-flag tl-flag-in" style={{ left: project.markIn * zoom }}>
                IN
              </span>
            )}
            {project.markOut != null && (
              <span className="tl-flag tl-flag-out" style={{ left: project.markOut * zoom }}>
                OUT
              </span>
            )}
            {(project.markIn != null || project.markOut != null) && (
              <div
                className="tl-range"
                style={{
                  left: (project.markIn ?? project.markOut!) * zoom,
                  width: hasRange ? (project.markOut! - project.markIn!) * zoom : 2,
                }}
              >
                {/* With both marks set, the cut is one click away, right on the range. */}
                {hasRange && (
                  <div className="range-actions">
                    <button onClick={actions.cutMarked} title={`${t('cutRange')} (X)`}>
                      <ScissorsLineDashed size={13} /> {t('cutRange')} <kbd>X</kbd>
                    </button>
                    <button onClick={actions.clearMarks} title={`${t('clearMarks')} (Alt+X)`} aria-label={t('clearMarks')}>
                      <X size={13} />
                    </button>
                  </div>
                )}
              </div>
            )}
            {box && <i className="tl-box" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} aria-hidden />}
            <div className="playhead" ref={headRef}>
              <i />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
