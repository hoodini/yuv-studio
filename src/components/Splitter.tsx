import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, MoveDiagonal, MoveDiagonal2 } from 'lucide-react';
import { useRef } from 'react';
import { useT } from '../i18n';
import { LIMITS, TL_LEAVES, clampTo, sizeOf, useLayout } from '../layout';

const COLLAPSE_AT = 170;
const TL_COLLAPSE_AT = 90;

/**
 * The bar between a side panel and the stage: drag to resize, click the round button to collapse or bring back the
 * panel, double-click for the size that suits the window. `side` is the panel's side in reading order: 'start' is the
 * library, 'end' the inspector, 'dock' the panel of the simple view, so it works the same in Hebrew and English.
 */
export function SideSplitter({ side }: { side: 'start' | 'end' | 'dock' }) {
  const { isHe, t } = useT();
  const keyW = side === 'start' ? 'leftW' : side === 'end' ? 'rightW' : 'dockW';
  const keyOpen = side === 'start' ? 'leftOpen' : 'rightOpen';
  const open = useLayout((s) => (side === 'dock' ? true : s[keyOpen]));
  const setLayout = useLayout((s) => s.setLayout);
  const dragging = useRef(false);
  const toggle = () => side !== 'dock' && setLayout({ [keyOpen]: !open } as any);
  // The dock stands after the video, like the inspector.
  const panelOnLeft = (side === 'start') !== isHe;
  const widthAt = (x: number, ws: DOMRect) => (panelOnLeft ? x - ws.left - 6 : ws.right - x - 6);
  const Arrow = open === panelOnLeft ? ChevronLeft : ChevronRight;
  const label = open ? (side === 'start' ? t('hideLibrary') : t('hideInspector')) : side === 'start' ? t('showLibrary') : t('showInspector');
  return (
    <div
      className={`splitter splitter-v${open ? '' : ' closed'}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={t('dragToResize')}
      tabIndex={0}
      title={t('dragToResize')}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('button')) return;
        dragging.current = true;
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        document.body.classList.add('resizing-x');
      }}
      onPointerMove={(e) => {
        if (!dragging.current) return;
        const w = widthAt(e.clientX, (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect());
        if (side !== 'dock' && w < COLLAPSE_AT) setLayout({ [keyOpen]: false } as any);
        else setLayout({ ...(side !== 'dock' ? { [keyOpen]: true } : {}), [keyW]: clampTo(w, LIMITS[keyW]) } as any);
      }}
      onPointerUp={() => {
        dragging.current = false;
        document.body.classList.remove('resizing-x');
      }}
      onDoubleClick={() => setLayout({ [keyW]: 0 } as any)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 64 : 16;
        const cur = sizeOf(useLayout.getState(), keyW);
        const grow = (e.key === 'ArrowRight') === panelOnLeft ? 1 : -1;
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') (e.preventDefault(), setLayout({ ...(side !== 'dock' ? { [keyOpen]: true } : {}), [keyW]: clampTo(cur + grow * step, LIMITS[keyW]) } as any));
        if (e.key === 'Enter' || e.key === ' ') (e.preventDefault(), toggle());
      }}
    >
      <span className="splitter-grip" aria-hidden />
      {side !== 'dock' && (
        <button className="splitter-btn" onClick={toggle} title={label} aria-label={label} aria-expanded={open}>
          <Arrow size={14} />
        </button>
      )}
    </div>
  );
}

/** The bar under the video: drag up or down to share the height with the timeline (or the strip of scenes). */
export function TimelineSplitter({ strip }: { strip?: boolean }) {
  const { t, isHe } = useT();
  const keyH = strip ? 'stripH' : 'tlH';
  const keyOpen = strip ? 'stripOpen' : 'tlOpen';
  const open = useLayout((s) => s[keyOpen]);
  const setLayout = useLayout((s) => s.setLayout);
  const dragging = useRef(false);
  const toggle = () => setLayout({ [keyOpen]: !open } as any);
  const name = strip ? (isHe ? 'הסצנות' : 'Scenes') : t('timeline');
  const label = strip ? (open ? (isHe ? 'להסתיר את הסצנות' : 'Hide the scenes') : isHe ? 'להציג את הסצנות' : 'Show the scenes') : open ? t('hideTimeline') : t('showTimeline');
  return (
    <div
      className={`splitter splitter-h${open ? '' : ' closed'}`}
      role="separator"
      aria-orientation="horizontal"
      aria-label={t('dragToResize')}
      tabIndex={0}
      title={t('dragToResize')}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('button')) return;
        dragging.current = true;
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        document.body.classList.add('resizing-y');
      }}
      onPointerMove={(e) => {
        if (!dragging.current) return;
        const app = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
        const h = app.bottom - 16 - e.clientY - 6;
        if (h < TL_COLLAPSE_AT) setLayout({ [keyOpen]: false } as any);
        else setLayout({ [keyOpen]: true, [keyH]: clampTo(Math.min(h, innerHeight - (strip ? 380 : TL_LEAVES)), LIMITS[keyH]) } as any);
      }}
      onPointerUp={() => {
        dragging.current = false;
        document.body.classList.remove('resizing-y');
      }}
      onDoubleClick={() => setLayout({ [keyH]: 0 } as any)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 64 : 16;
        const cur = sizeOf(useLayout.getState(), keyH);
        if (e.key === 'ArrowUp') (e.preventDefault(), setLayout({ [keyOpen]: true, [keyH]: clampTo(Math.min(cur + step, innerHeight - (strip ? 380 : TL_LEAVES)), LIMITS[keyH]) } as any));
        if (e.key === 'ArrowDown') (e.preventDefault(), setLayout({ [keyH]: clampTo(cur - step, LIMITS[keyH]) } as any));
        if (e.key === 'Enter' || e.key === ' ') (e.preventDefault(), toggle());
      }}
    >
      <span className="splitter-grip" aria-hidden />
      <button className="splitter-btn" onClick={toggle} title={label} aria-label={label} aria-expanded={open}>
        {open ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
        {!open && <span>{name}</span>}
      </button>
    </div>
  );
}

/** The edge of the main menu. */
export function NavSplitter() {
  const { isHe, t } = useT();
  const setLayout = useLayout((s) => s.setLayout);
  const dragging = useRef(false);
  return (
    <div
      className="nav-splitter"
      role="separator"
      aria-orientation="vertical"
      aria-label={t('dragToResize')}
      title={t('dragToResize')}
      onPointerDown={(e) => {
        dragging.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        document.body.classList.add('resizing-x');
      }}
      onPointerMove={(e) => dragging.current && setLayout({ navW: clampTo(isHe ? innerWidth - e.clientX : e.clientX, LIMITS.navW) })}
      onPointerUp={() => {
        dragging.current = false;
        document.body.classList.remove('resizing-x');
      }}
      onDoubleClick={() => setLayout({ navW: 0 })}
    />
  );
}

/**
 * The corner of the picture: pull it to make the video larger or smaller. What is around it gives way: the height
 * comes from the timeline or the scenes, the width from the panels beside it.
 */
export function StageCorner() {
  const { isHe } = useT();
  const from = useRef<{ y: number; h: number; ratio: number; stageW: number; l: { leftW: number; rightW: number; dockW: number; tlH: number; stripH: number } } | null>(null);
  const label = isHe ? 'לגרור כדי להגדיל או להקטין את הסרטון' : 'Drag to make the video larger or smaller';
  const apply = (dy: number) => {
    const f = from.current;
    if (!f) return;
    const { setLayout, leftOpen, rightOpen } = useLayout.getState();
    const simple = !!document.querySelector('.app.simple');
    const out: Record<string, number | boolean> = {};
    const [keyH, keyOpen] = simple ? (['stripH', 'stripOpen'] as const) : (['tlH', 'tlOpen'] as const);
    const h = f.l[keyH] - dy;
    if (h < 40) out[keyOpen] = false;
    else (out[keyOpen] = true), (out[keyH] = clampTo(h, LIMITS[keyH]));
    // A wide video needs width too: the panels give it, evenly.
    const over = (f.h + dy) * f.ratio + 24 - f.stageW;
    if (over > 0) {
      if (simple) out.dockW = clampTo(f.l.dockW - over, LIMITS.dockW);
      else {
        const share = over / (Number(leftOpen) + Number(rightOpen) || 1);
        if (leftOpen) out.leftW = clampTo(f.l.leftW - share, LIMITS.leftW);
        if (rightOpen) out.rightW = clampTo(f.l.rightW - share, LIMITS.rightW);
      }
    }
    setLayout(out as any);
  };
  const begin = (el: HTMLElement, y: number) => {
    const wrap = el.closest('.stage-frame-wrap')!.getBoundingClientRect();
    const stage = el.closest('.stage-panel')!.getBoundingClientRect();
    const s = useLayout.getState();
    from.current = { y, h: wrap.height, ratio: wrap.width / wrap.height, stageW: stage.width, l: { leftW: sizeOf(s, 'leftW'), rightW: sizeOf(s, 'rightW'), dockW: sizeOf(s, 'dockW'), tlH: sizeOf(s, 'tlH'), stripH: sizeOf(s, 'stripH') } };
  };
  const Icon = isHe ? MoveDiagonal : MoveDiagonal2;
  return (
    <button
      className="stage-corner"
      aria-label={label}
      title={label}
      onPointerDown={(e) => {
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        begin(e.currentTarget, e.clientY);
        document.body.classList.add('resizing-y');
      }}
      onPointerMove={(e) => from.current && apply(e.clientY - from.current.y)}
      onPointerUp={() => {
        from.current = null;
        document.body.classList.remove('resizing-y');
      }}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        e.stopPropagation();
        begin(e.currentTarget, 0);
        apply(e.key === 'ArrowDown' ? 40 : -40);
        from.current = null;
      }}
    >
      <Icon size={16} />
    </button>
  );
}
