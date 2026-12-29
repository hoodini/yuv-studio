// The editor's layout: how wide the side panels are, how tall the timeline is, and which of them are collapsed.
// A size the person never touched follows the window (a panel fixed at 340 px was a sliver on a large screen, and a
// drag past a quarter of the window did nothing). A size they dragged is kept in this browser.
import { create } from 'zustand';

export interface Layout {
  /** 0 = follows the window. */
  leftW: number;
  rightW: number;
  tlH: number;
  /** The simple view: the panel beside the video, and the strip of scenes under it. */
  dockW: number;
  stripH: number;
  /** The main menu. */
  navW: number;
  leftOpen: boolean;
  rightOpen: boolean;
  tlOpen: boolean;
  stripOpen: boolean;
  /** "Enlarge": everything around the video stepped aside. */
  big: boolean;
}
export type SizeKey = 'leftW' | 'rightW' | 'tlH' | 'dockW' | 'stripH' | 'navW';
// A new key: the old one stored every default as if it had been chosen.
const KEY = 'studio.layout.2';
const DEFAULTS: Layout = { leftW: 0, rightW: 0, tlH: 0, dockW: 0, stripH: 0, navW: 0, leftOpen: true, rightOpen: true, tlOpen: true, stripOpen: true, big: false };

function load(): Layout {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

export const LIMITS: Record<SizeKey, readonly [number, number]> = { leftW: [260, 900], rightW: [260, 900], dockW: [320, 1100], tlH: [150, 2000], stripH: [120, 700], navW: [190, 420] };
/** What the timeline leaves for the top bar and the video, however tall it is pulled. */
export const TL_LEAVES = 270;
export const clampTo = (v: number, [a, b]: readonly [number, number]) => Math.max(a, Math.min(b, v));

/** The size now: the one chosen, or what suits this window. */
export function sizeOf(l: Layout, k: SizeKey, vw = innerWidth, vh = innerHeight): number {
  if (l[k]) return l[k];
  if (k === 'leftW') return clampTo(vw * 0.22, [310, 520]);
  if (k === 'rightW') return clampTo(vw * 0.2, [290, 480]);
  if (k === 'dockW') return clampTo(vw * 0.29, [400, 640]);
  if (k === 'tlH') return clampTo(vh * 0.29, [210, 420]);
  if (k === 'stripH') return clampTo(vh * 0.19, [176, 240]);
  return 228;
}

export const useLayout = create<Layout & { setLayout: (p: Partial<Layout>) => void; reset: () => void }>((set, get) => ({
  ...load(),
  setLayout: (p) => {
    set(p);
    const { setLayout: _a, reset: _b, ...rest } = get();
    try {
      localStorage.setItem(KEY, JSON.stringify(rest));
    } catch {}
  },
  reset: () => get().setLayout({ ...DEFAULTS }),
}));
