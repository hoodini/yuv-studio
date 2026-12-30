import { produce } from 'immer';
import { create } from 'zustand';
import { type Change, syncChanges } from '../shared/diff';
import type { Job, Project } from '../shared/types';
import { projectDuration } from '../shared/types';
import { friendly } from '../shared/errors';
import { api, clientId } from './api';
import { useMe } from './me';
import { type Activity, agentFx } from './agentFx';
import { track } from './analytics';
import { playback } from './playback';

/** One stroke drawn on the frame at a moment of the video, with the user's note on it (what to do there). */
export interface Note {
  id: string;
  t: number;
  stroke: { x: number; y: number }[];
  text: string;
}
/** Everything drawn for the agent, at any number of moments; sent together with the next message. */
export interface Marks {
  notes: Note[];
}
/** The notes of one moment, in the shape a frame capture and the server take. */
export interface Moment {
  t: number;
  strokes: { x: number; y: number }[][];
  notes: string[];
}
/** The drawings grouped by moment (in time order), numbered as the user sees them. */
export function momentsOf(m: Marks | null): Moment[] {
  const by = new Map<string, Moment>();
  const notes = (m?.notes || []).map((n, i) => ({ n, i })).sort((a, b) => a.n.t - b.n.t || a.i - b.i).map((x) => x.n);
  for (const n of notes) {
    const k = n.t.toFixed(3);
    const g = by.get(k) || { t: n.t, strokes: [], notes: [] };
    g.strokes.push(n.stroke);
    g.notes.push(n.text);
    by.set(k, g);
  }
  return [...by.values()].sort((a, b) => a.t - b.t);
}

interface State {
  project: Project | null;
  selection: string[];
  zoom: number;
  ripple: boolean;
  /** What sits on a piece of footage (captions, sounds, titles) goes with it. */
  linked: boolean;
  lang: 'he' | 'en';
  jobs: Record<string, Job>;
  past: string[];
  future: string[];
  toast: string;
  saving: boolean;
  /** The AI agent's changes awaiting review: `before` is the project as it was before the agent's turn(s). */
  review: { snapshot: string; before: Project } | null;
  /** The review row under the pointer, highlighted on the timeline. */
  hoverChange: string | null;
  /** A keyframe picked on the timeline (its clip and its time on the timeline): Delete removes it. */
  selectedKf: { clipId: string; time: number } | null;
  /** Several keyframes picked together; read it with pickedKfs, which knows when it is out of date. */
  selectedKfs: { clipId: string; time: number }[];
  /** Files going up from this browser: what, how far, and how to stop it. */
  upload: { name: string; index: number; count: number; sent: number; total: number; startedAt: number; cancel: () => void } | null;
  /** The library tab open on the side (media, stock, agent...). */
  leftTab: string;
  /** Drawing on the frame for the AI agent: the pen is on. */
  drawing: boolean;
  /** What was drawn, at which moments, with a note on each stroke (points in fractions of the frame). Sent with the next message. */
  marks: Marks | null;
  /** The note whose text box is open on the stage. */
  noteEdit: string | null;
  startReview: (snapshot: string) => Promise<void>;
  /** Keep these changes: the baseline moves forward so they stop showing. */
  acceptChanges: (changes: Change[]) => void;
  /** Take these changes back (one undo step). */
  rejectChanges: (changes: Change[]) => void;
  open: (id: string) => Promise<void>;
  /** Apply an edit. `transient` edits (while dragging) do not add undo steps; call `checkpoint` first. */
  edit: (fn: (p: Project) => void, transient?: boolean, /** Start from this state of the project (how it was before a drag) and not from the current one. */ from?: Project) => void;
  checkpoint: () => void;
  undo: () => void;
  redo: () => void;
  select: (ids: string[]) => void;
  set: (s: Partial<State>) => void;
  reload: () => Promise<void>;
  notify: (msg: string) => void;
}

/** The language chosen before, or on a first visit the browser's own: Hebrew for a Hebrew browser, English for others. */
function firstLang(): 'he' | 'en' {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem('studio.lang');
  } catch {}
  if (saved === 'he' || saved === 'en') return saved;
  return (navigator.languages?.length ? navigator.languages : [navigator.language || 'he']).some((l) => /^(he|iw)\b/i.test(l)) ? 'he' : 'en';
}

let saveTimer: any;
let toastTimer: any;
function scheduleSave() {
  clearTimeout(saveTimer);
  useStore.setState({ saving: true });
  saveTimer = setTimeout(async () => {
    const p = useStore.getState().project;
    if (!p) return;
    try {
      await api.save(p);
    } catch (e: any) {
      useStore.getState().notify(String(e.message));
    }
    useStore.setState({ saving: false });
  }, 350);
}
/** Push pending edits to the server now. Call before asking the server to edit the project itself. */
export async function flushSave() {
  clearTimeout(saveTimer);
  const p = useStore.getState().project;
  if (p) await api.save(p);
  useStore.setState({ saving: false });
}
/** The last history step was a change made on the server (see reload): later ones in the same burst join it. */
let serverStep = false;
let serverStepAt = 0;
const afterChange = (p: Project) => playback.setDuration(projectDuration(p));

export const useStore = create<State>((set, get) => ({
  project: null,
  selection: [],
  zoom: 80,
  ripple: true,
  linked: localStorage.getItem('studio.linked') !== '0',
  lang: firstLang(),
  jobs: {},
  past: [],
  future: [],
  toast: '',
  saving: false,
  review: null,
  hoverChange: null,
  selectedKf: null,
  selectedKfs: [],
  upload: null,
  leftTab: localStorage.getItem('studio.leftTab') || 'media',
  drawing: false,
  marks: null,
  noteEdit: null,
  startReview: async (snapshot) => {
    const p = get().project;
    if (!p || get().review) return;
    const before = await api.snapshot(p.id, snapshot);
    if (get().project?.id === p.id && !get().review) set({ review: { snapshot, before } });
  },
  acceptChanges: (changes) => {
    const { review, project } = get();
    if (!review || !project) return;
    set({ review: { ...review, before: produce(review.before, (d) => syncChanges(d, project, changes)) } });
  },
  rejectChanges: (changes) => {
    const review = get().review;
    if (review) get().edit((p) => syncChanges(p, review.before, changes));
  },
  open: async (id) => {
    const project = await api.load(id);
    localStorage.setItem('studio.project', id);
    history.replaceState(null, '', `?project=${id}`);
    set({ project, selection: [], past: [], future: [], review: null, hoverChange: null, drawing: false, marks: null, noteEdit: null });
    playback.pause();
    afterChange(project);
    playback.seek(0);
  },
  reload: async () => {
    const cur = get().project;
    if (!cur) return;
    const project = await api.load(cur.id);
    // A change made on the server (the assistant, a tool, an agent over MCP) is one step of undo of its own.
    // It used to add nothing to the history, so Ctrl+Z after an AI change went back to before the person's own
    // last edit and took that with it. A burst of changes (one request, many tool calls) is one step.
    const now = get().project;
    if (now && now.id === project.id && JSON.stringify(now.tracks) !== JSON.stringify(project.tracks)) {
      if (!(serverStep && Date.now() - serverStepAt < 30_000)) set({ past: [...get().past.slice(-80), JSON.stringify(now)], future: [] });
      serverStep = true;
      serverStepAt = Date.now();
    }
    agentFx.diff(get().project, project);
    set({ project, selection: get().selection.filter((id) => project.tracks.some((t) => t.clips.some((c) => c.id === id))) });
    afterChange(project);
  },
  checkpoint: () => {
    const p = get().project;
    if (p) set({ past: [...get().past.slice(-80), JSON.stringify(p)], future: [] });
    serverStep = false;
  },
  edit: (fn, transient, from) => {
    const p = get().project;
    if (!p) return;
    if (!transient) get().checkpoint();
    const next = produce(from ? { ...from, assets: p.assets } : p, fn);
    set({ project: next });
    afterChange(next);
    scheduleSave();
  },
  undo: () => {
    const { past, project, future } = get();
    if (!past.length || !project) return;
    track('undo');
    const prev: Project = { ...JSON.parse(past[past.length - 1]), assets: project.assets };
    set({ project: prev, past: past.slice(0, -1), future: [JSON.stringify(project), ...future] });
    afterChange(prev);
    scheduleSave();
  },
  redo: () => {
    const { past, project, future } = get();
    if (!future.length || !project) return;
    const next: Project = { ...JSON.parse(future[0]), assets: project.assets };
    set({ project: next, future: future.slice(1), past: [...past, JSON.stringify(project)] });
    afterChange(next);
    scheduleSave();
  },
  select: (ids) => set({ selection: ids, selectedKf: get().selectedKf && ids.includes(get().selectedKf!.clipId) ? get().selectedKf : null }),
  set: (s) => set(s),
  notify: (raw) => {
    // Errors reach here in the server's English: a Hebrew screen says them in Hebrew, and nobody gets a log line.
    const he = get().lang === 'he';
    const ours = /[\u0590-\u05ff]/.test(raw) || (!he && raw.length < 160 && !/[\n{}]/.test(raw));
    const msg = ours ? raw : friendly(raw, he, !useMe.getState().owner).text;
    set({ toast: msg });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => set({ toast: '' }), Math.max(4000, msg.length * 70));
  },
}));

/** Live updates: edits made through the API or MCP, and job progress. */
export function connectEvents() {
  const es = new EventSource('/api/events');
  es.addEventListener('project', (e) => {
    const d = JSON.parse((e as MessageEvent).data);
    const s = useStore.getState();
    if (d.id === s.project?.id && d.origin !== clientId) void s.reload();
  });
  // The studio goes down for a moment to update: every open page says so and comes back by itself (UpdateBanner.tsx).
  es.addEventListener('updating', () => window.dispatchEvent(new Event('studio:updating')));
  es.addEventListener('activity', (e) => {
    const a: Activity = JSON.parse((e as MessageEvent).data);
    if (a.projectId === useStore.getState().project?.id) agentFx.onActivity(a);
  });
  es.addEventListener('job', (e) => {
    const job: Job = JSON.parse((e as MessageEvent).data);
    const before = useStore.getState().jobs[job.id];
    // A finished export or automatic edit this tab saw running: a step on the way to a finished video.
    if (before && before.status !== job.status && (job.status === 'done' || job.status === 'error')) track(job.kind === 'export' ? (job.status === 'done' ? 'export_done' : 'export_failed') : `job_${job.status}`, { kind: String(job.kind) });
    useStore.setState((s) => ({ jobs: { ...s.jobs, [job.id]: job } }));
  });
  return () => es.close();
}

export const sameKf = (a: { clipId: string; time: number }, b: { clipId: string; time: number }) => a.clipId === b.clipId && Math.abs(a.time - b.time) < 1e-3;
/** Every keyframe picked now. The list counts only while it holds the main one: picking one elsewhere replaces it. */
export function pickedKfs(s: Pick<State, 'selectedKf' | 'selectedKfs'>) {
  if (!s.selectedKf) return [];
  return s.selectedKfs.some((k) => sameKf(k, s.selectedKf!)) ? s.selectedKfs : [s.selectedKf];
}

export function getSelected(s: Pick<State, 'project' | 'selection'>) {
  if (s.selection.length !== 1 || !s.project) return null;
  for (const track of s.project.tracks) {
    const clip = track.clips.find((c) => c.id === s.selection[0]);
    if (clip) return { track, clip };
  }
  return null;
}
