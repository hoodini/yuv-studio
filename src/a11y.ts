// Accessibility settings of this browser: text size, contrast, motion and target size. They are applied to <html>
// before the app renders (no flash of small text), kept in localStorage, and changed in the Accessibility panel.
// Text size works through one variable, --ts: every font size in the CSS is `calc(Npx * var(--ts, 1))`, with nothing
// under 13 px. Video content (titles and captions drawn on the stage) is not UI and never scales with it.

export interface A11y {
  /** Multiplier for all UI text. */
  text: number;
  /** Stronger borders, brighter secondary text, flat black panels. */
  contrast: boolean;
  /** No transitions or animations in the interface. */
  calm: boolean;
  /** Controls at least 44 px tall. */
  big: boolean;
}

/** The sizes offered: compact, regular (the default: 10% over the original design), large, very large. */
export const TEXT_SIZES = [1, 1.1, 1.25, 1.45] as const;
/** Any size between these: the slider in the panel. Under 1 text would go below 13 px. */
export const TEXT_RANGE = [1, 1.7] as const;
export const DEFAULT_A11Y: A11y = { text: 1.1, contrast: false, calm: false, big: false };
const KEY = 'studio.a11y';

export function loadA11y(): A11y {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '{}');
    return {
      text: v.text >= TEXT_RANGE[0] && v.text <= TEXT_RANGE[1] ? Number(v.text) : DEFAULT_A11Y.text,
      // The system's own settings are the starting point until the person chooses.
      contrast: typeof v.contrast === 'boolean' ? v.contrast : matchMedia('(prefers-contrast: more)').matches,
      calm: typeof v.calm === 'boolean' ? v.calm : matchMedia('(prefers-reduced-motion: reduce)').matches,
      big: v.big === true,
    };
  } catch {
    return { ...DEFAULT_A11Y };
  }
}

export function applyA11y(a: A11y) {
  const el = document.documentElement;
  el.style.setProperty('--ts', String(a.text));
  el.classList.toggle('a11y-contrast', a.contrast);
  el.classList.toggle('a11y-calm', a.calm);
  el.classList.toggle('a11y-big', a.big);
}

export function saveA11y(a: A11y) {
  applyA11y(a);
  try {
    localStorage.setItem(KEY, JSON.stringify(a));
  } catch {
    // private window: it still applies for this visit
  }
}
