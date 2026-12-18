// One behaviour for every modal dialog (role="dialog" aria-modal="true"), in one place: focus moves into it when it
// opens, Tab stays inside it, Escape closes it, and focus goes back to where it was. A person on a keyboard used to
// find the "Close" button 30 to 108 Tab presses away, behind the whole editor.

/** Was the last thing the person did a key press (and not a click or a touch)? */
export const input = { keyboard: false };

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const CLOSE = 'button[aria-label="סגירה"], button[aria-label="Close"]';

/** The dialog on top, if one is open. */
export function modal(): HTMLElement | null {
  const all = document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]');
  return all.length ? all[all.length - 1] : null;
}

const inside = (d: HTMLElement) => [...d.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);

export function installDialogs() {
  let current: HTMLElement | null = null;
  /** What had focus (or was clicked) last outside any dialog: where focus returns. */
  let last: HTMLElement | null = null;
  let opener: HTMLElement | null = null;
  let queued = false;

  const sync = () => {
    queued = false;
    const d = modal();
    if (d === current) return;
    const was = current;
    current = d;
    if (d) {
      if (!was) opener = last;
      if (!d.contains(document.activeElement)) {
        if (!d.hasAttribute('tabindex')) d.tabIndex = -1;
        d.focus({ preventScroll: true });
      }
    } else if (input.keyboard && opener?.isConnected) {
      // Only for a person on the keyboard: after a click, a focused button would take the next Space (play).
      opener.focus({ preventScroll: true });
      opener = null;
    }
  };
  const queue = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(sync);
  };
  const watch = new MutationObserver(queue);
  watch.observe(document.body, { childList: true, subtree: true });

  const note = (el: EventTarget | null) => {
    const hit = (el as HTMLElement | null)?.closest?.<HTMLElement>(FOCUSABLE);
    if (hit && !hit.closest('[role="dialog"][aria-modal="true"]')) last = hit;
  };
  const onFocus = (e: FocusEvent) => note(e.target);
  const onDown = (e: PointerEvent) => ((input.keyboard = false), note(e.target));
  const onKey = (e: KeyboardEvent) => {
    input.keyboard = true;
    const d = modal();
    if (!d) return;
    if (e.key === 'Escape' && !e.defaultPrevented) {
      const close = d.querySelector<HTMLButtonElement>(CLOSE);
      if (close && !close.disabled) (e.preventDefault(), close.click());
      return;
    }
    if (e.key !== 'Tab') return;
    const els = inside(d);
    if (!els.length) return void e.preventDefault();
    const first = els[0];
    const end = els[els.length - 1];
    const at = document.activeElement as HTMLElement | null;
    if (!at || !d.contains(at) || at === d) (e.preventDefault(), (e.shiftKey ? end : first).focus());
    else if (e.shiftKey && at === first) (e.preventDefault(), end.focus());
    else if (!e.shiftKey && at === end) (e.preventDefault(), first.focus());
  };
  window.addEventListener('focusin', onFocus);
  window.addEventListener('pointerdown', onDown, true);
  window.addEventListener('keydown', onKey);
  return () => {
    watch.disconnect();
    window.removeEventListener('focusin', onFocus);
    window.removeEventListener('pointerdown', onDown, true);
    window.removeEventListener('keydown', onKey);
  };
}
