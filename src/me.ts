// Who is using this browser: the owner of the studio, or a customer signed in to their own part of it. Asked once.
import { create } from 'zustand';

export interface Me {
  owner: boolean;
  name: string;
  remote: boolean;
  signedIn: boolean;
}
export const useMe = create<Me & { loaded: boolean }>(() => ({ owner: true, name: '', remote: false, signedIn: false, loaded: false }));

void fetch('/api/me')
  .then((r) => (r.ok ? r.json() : null))
  .then((m: Me | null) => useMe.setState({ ...(m || {}), loaded: true }))
  .catch(() => useMe.setState({ loaded: true }));

export interface Ready {
  ai: boolean;
  transcription: boolean;
  /** The local transcription engine is still being looked for. */
  checking: boolean;
  voice: boolean;
}
/** What is connected. While the engine check runs, it is asked again. */
export const useReady = create<{ ready: Ready | null; refresh: () => Promise<void> }>((set, get) => ({
  ready: null,
  refresh: async () => {
    const r = (await fetch('/api/ready').then((x) => (x.ok ? x.json() : null), () => null)) as Ready | null;
    if (r) set({ ready: r });
    if (r?.checking) setTimeout(() => void get().refresh(), 3000);
  },
}));

/** Open the window that connects a service (components/Setup.tsx). */
export const openSetup = (what: 'ai' | 'transcription' | 'voice') => window.dispatchEvent(new CustomEvent('studio:setup', { detail: what }));
