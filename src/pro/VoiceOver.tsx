// PRO (private edition only): record your own voice-over over the video, with a teleprompter.
// What it stores is ordinary: an audio asset, an audio clip on an audio track named "Voice over", muted
// narration clips, and ordinary caption clips. Manual editing, undo and the AI agent treat them like anything else.
import { Captions, Check, ChevronDown, ChevronUp, Loader2, Mic, Minus, Pause, Play, Plus, RotateCcw, Square, Timer, X } from 'lucide-react';
import { type CSSProperties, memo, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import { addMediaClip, addTrack, buildCaptions, deleteClips, findClip, setClipSpeed, splitClip } from '../../shared/ops';
import type { Clip, Job, Project, Track, Word } from '../../shared/types';
import { clamp, clipEnd, projectDuration } from '../../shared/types';
import { clientId, uploadChunked } from '../api';
import { useT } from '../i18n';
import { monitor, playback, usePlayhead } from '../playback';
import { flushSave, useStore } from '../store';
import { Reader, VoiceGate, fitSpeed, linesOf } from './pace';
import './voiceover.css';

/** The audio track recordings go on. */
export const VO_TRACK = 'Voice over';
/** The hidden caption track the auto reel writes the narration script to (one caption per line). */
export const SCRIPT_TRACK = 'Script';
/** The auto reel's text-to-speech track: its clips under a recording are muted (not deleted). */
const NARRATION = /^(narration|קריינות)$/i;
const EPS = 1e-4;

/** open: the recorder panel; phase: where the take is (for the transport's mic button); quick: a request from that
 *  button: 'start' a take from the playhead now, or 'stop' it and save it to the timeline. */
const useVO = create<{ open: boolean; phase: string; quick: '' | 'start' | 'stop' }>(() => ({ open: false, phase: 'setup', quick: '' }));

// ---------------------------------------------------------------- timeline edits (pure, run inside store.edit)

/** Take the range [a, b) off one track: clips are split at the edges and the inside parts removed. */
function clearRange(p: Project, trackId: string, a: number, b: number) {
  const track = p.tracks.find((t) => t.id === trackId);
  if (!track) return;
  for (const c of [...track.clips]) {
    if (clipEnd(c) <= a + EPS || c.start >= b - EPS) continue;
    let mid: Clip | null = c;
    // splitClip keeps the id on the left part and returns the right part
    if (c.start < a - EPS) mid = splitClip(p, c.id, a);
    if (!mid) continue;
    if (clipEnd(mid) > b + EPS) splitClip(p, mid.id, b);
    deleteClips(p, [mid.id]);
  }
}

/**
 * Put a recording on the "Voice over" track at `start` (made if missing). Voice-over clips already in that range
 * are cut away, and narration clips under it are muted. Returns the new clip's id.
 */
export function placeVoiceOver(p: Project, assetId: string, start: number, duration: number): { clipId: string; muted: number } {
  const fps = p.fps || 30;
  const a = Math.max(0, Math.round(start * fps) / fps);
  const asset = p.assets.find((x) => x.id === assetId);
  const d = Math.max(1 / fps, Math.min(duration, asset && asset.duration > 0 ? asset.duration : Infinity));
  // rounded up to a frame, so no sliver of an old take is left under the end of the new one
  const b = Math.ceil((a + d) * fps - 1e-6) / fps;
  const track = p.tracks.find((t) => t.kind === 'audio' && t.name === VO_TRACK) || addTrack(p, 'audio', VO_TRACK);
  clearRange(p, track.id, a, b);
  const clip = addMediaClip(p, assetId, { trackId: track.id, start: a, duration: d });
  let muted = 0;
  for (const t of p.tracks)
    if (t.kind === 'audio' && NARRATION.test(t.name.trim()))
      for (const c of t.clips)
        if (!c.muted && c.start < b - EPS && clipEnd(c) > a + EPS) {
          c.muted = true;
          muted++;
        }
  return { clipId: clip.id, muted };
}

/** The caption track captions are shown on: the first visible caption track that is not the script. */
const visibleCaptions = (p: Project) => p.tracks.find((t) => t.kind === 'caption' && !t.hidden && t.name !== SCRIPT_TRACK);

/**
 * Captions for one recording, grouped exactly as the studio's own captions (buildCaptions), on a scratch copy that
 * holds only this clip. Returns caption clips with timeline times, inside the clip's range.
 */
function captionsFor(p: Project, clip: Clip, words: Word[]): Clip[] {
  const scratch: Project = JSON.parse(JSON.stringify({ ...p, tracks: [] }));
  const cap = addTrack(scratch, 'caption');
  const voice: Track = { id: 'vo', kind: 'audio', name: VO_TRACK, muted: false, hidden: false, clips: [{ ...JSON.parse(JSON.stringify(clip)), muted: false }] };
  scratch.tracks.push(voice);
  buildCaptions(scratch, { [clip.assetId!]: words }, { trackId: cap.id });
  const end = clipEnd(clip);
  return cap.clips
    .filter((c) => c.start >= clip.start - EPS && c.start < end - EPS)
    .map((c) => {
      const duration = Math.min(c.duration, end - c.start);
      return { ...c, duration, words: c.words?.map((w) => ({ ...w, t1: Math.min(w.t1, duration) })) };
    });
}

/** Replace the captions in the recording's range with `clips` (on the visible caption track, made if missing). */
function replaceCaptions(p: Project, a: number, b: number, clips: Clip[]) {
  const track = visibleCaptions(p) || addTrack(p, 'caption');
  clearRange(p, track.id, a, b);
  track.clips.push(...clips);
  track.clips.sort((x, y) => x.start - y.start);
  return clips.length;
}

// ---------------------------------------------------------------- browser helpers

/** The recording as 16-bit mono WAV: exact length and instant seeking (MediaRecorder's WebM has neither). */
async function toWav(blob: Blob, name: string): Promise<File> {
  const AC: typeof AudioContext = window.AudioContext || (window as any).webkitAudioContext;
  const ctx = new AC();
  try {
    const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
    const n = buf.length;
    const ch = buf.numberOfChannels;
    const mono = new Float32Array(n);
    for (let c = 0; c < ch; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < n; i++) mono[i] += d[i] / ch;
    }
    const v = new DataView(new ArrayBuffer(44 + n * 2));
    const str = (o: number, s: string) => [...s].forEach((x, i) => v.setUint8(o + i, x.charCodeAt(0)));
    str(0, 'RIFF');
    v.setUint32(4, 36 + n * 2, true);
    str(8, 'WAVE');
    str(12, 'fmt ');
    v.setUint32(16, 16, true);
    v.setUint16(20, 1, true);
    v.setUint16(22, 1, true);
    v.setUint32(24, buf.sampleRate, true);
    v.setUint32(28, buf.sampleRate * 2, true);
    v.setUint16(32, 2, true);
    v.setUint16(34, 16, true);
    str(36, 'data');
    v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) {
      const s = clamp(mono[i], -1, 1);
      v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return new File([v.buffer], `${name}.wav`, { type: 'audio/wav' });
  } finally {
    void ctx.close().catch(() => {});
  }
}

const MIMES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
const pickMime = () => (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported ? MIMES.find((m) => MediaRecorder.isTypeSupported(m)) : undefined);

async function req<T>(method: string, url: string, body?: any): Promise<T> {
  const res = await fetch(url, { method, headers: { 'x-client-id': clientId, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `${res.status}`);
  return data as T;
}

const mmss = (s: number) => {
  const t = Math.max(0, Math.floor(s));
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};
const RTL = /[֐-ࣿ]/;

// ---------------------------------------------------------------- teleprompter

/** The script track, else the first visible caption track with text. Read live from the store. */
function prompterSource(p: Project): { track: Track | undefined; script: boolean } {
  const script = p.tracks.find((t) => t.kind === 'caption' && t.name === SCRIPT_TRACK && t.clips.length);
  if (script) return { track: script, script: true };
  return { track: p.tracks.find((t) => t.kind === 'caption' && !t.hidden && t.clips.some((c) => c.text?.trim())), script: false };
}

/** The line's words, marked done / being read / still to come by how far into the line the playhead is. */
function Words({ clip, local }: { clip: Clip; local: number }) {
  const tokens = (clip.text || '').split(/\s+/).filter(Boolean);
  const timed = clip.words?.length === tokens.length ? clip.words : null;
  const total = tokens.reduce((n, w) => n + w.length + 1, 0) || 1;
  const frac = clip.duration > 0 ? local / clip.duration : 0;
  let at = 0;
  return (
    <>
      {tokens.map((w, i) => {
        let t0: number, t1: number;
        if (timed) [t0, t1] = [timed[i].t0, timed[i].t1];
        else {
          t0 = (at / total) * clip.duration;
          at += w.length + 1;
          t1 = (at / total) * clip.duration;
        }
        const state = local >= t1 || frac >= 1 ? 'done' : local >= t0 ? 'now' : '';
        return (
          <span key={i} className={`vo-w ${state}`}>
            {w}{' '}
          </span>
        );
      })}
    </>
  );
}

function Teleprompter({ L }: { L: (h: string, e: string) => string }) {
  const t = usePlayhead();
  const project = useStore((s) => s.project);
  if (!project) return null;
  const { track, script } = prompterSource(project);
  const clips = track ? [...track.clips].filter((c) => c.text?.trim()).sort((a, b) => a.start - b.start) : [];
  if (!clips.length)
    return (
      <div className="vo-prompter vo-empty" dir="auto">
        {L('אין תסריט ואין כתוביות לסרטון הזה. אפשר להקליט חופשי.', 'This video has no script and no captions. You can record freely.')}
      </div>
    );
  let i = clips.findIndex((c) => t >= c.start - EPS && t < clipEnd(c));
  const between = i < 0;
  if (between) i = clips.findIndex((c) => c.start > t);
  if (i < 0)
    return (
      <div className="vo-prompter vo-empty" dir="auto">
        {L('סוף התסריט', 'End of the script')}
      </div>
    );
  const cur = clips[i];
  const next = clips[i + 1];
  const local = between ? 0 : t - cur.start;
  const frac = between ? 0 : clamp(local / cur.duration, 0, 1);
  const rtl = RTL.test(cur.text || '');
  return (
    <div className="vo-prompter">
      <div className="vo-src">
        <span>{script ? L('תסריט', 'Script') : L('מהכתוביות', 'From the captions')}</span>
        <span dir="ltr">
          {i + 1}/{clips.length}
        </span>
        {between && <span className="vo-soon">{L(`השורה הבאה בעוד ${(cur.start - t).toFixed(1)} שנ׳`, `Next line in ${(cur.start - t).toFixed(1)}s`)}</span>}
      </div>
      <p className={`vo-line${between ? ' waiting' : ''}`} dir={rtl ? 'rtl' : 'auto'}>
        <Words clip={cur} local={local} />
      </p>
      <div className="vo-bar" dir={rtl ? 'rtl' : 'ltr'} aria-hidden>
        <i style={{ transform: `scaleX(${frac})` }} />
      </div>
      {next && (
        <p className="vo-next" dir="auto">
          {next.text}
        </p>
      )}
    </div>
  );
}

/** Who sets the pace: the person reading (the words follow the voice), or the video (the words keep its timing). */
type Pace = 'me' | 'video';
const stored = (k: string, d: string) => {
  try {
    return localStorage.getItem(k) || d;
  } catch {
    return d;
  }
};
const store = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {}
};

/** The script at the reader's own pace. `reader` lives in the recorder, which moves it with the voice. */
function MyPace({ L, reader, live, onChange }: { L: (h: string, e: string) => string; reader: Reader; live: boolean; onChange: () => void }) {
  const [, redraw] = useState(0);
  useEffect(() => {
    let raf = 0;
    let seen = '';
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const key = `${reader.line} ${Math.floor(reader.at)} ${reader.speed}`;
      if (key !== seen) ((seen = key), redraw((n) => n + 1));
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [reader]);
  if (!reader.lines.length)
    return (
      <div className="vo-prompter vo-empty" dir="auto">
        {L('אין תסריט ואין כתוביות מכאן והלאה. אפשר להקליט חופשי.', 'There is no script and there are no captions from here on. You can record freely.')}
      </div>
    );
  const cur = reader.lines[reader.line];
  const act = (fn: () => void) => () => (fn(), onChange(), redraw((n) => n + 1));
  let at = 0;
  const rtl = RTL.test((cur || reader.lines[0]).text);
  return (
    <div className="vo-prompter">
      <div className="vo-src">
        <span dir="ltr">
          {Math.min(reader.line + 1, reader.lines.length)}/{reader.lines.length}
        </span>
        <span>{live ? L('המילים מחכות כשאתם שותקים', 'The words wait while you are silent') : L('הקצב שלי', 'My pace')}</span>
        <span className="vo-grow" />
        {live && (
          <>
            <button className="pill sm" onClick={act(() => reader.back())}>
              <ChevronUp size={17} /> {L('שורה אחורה', 'Line back')}
            </button>
            <button className="pill sm" onClick={act(() => reader.next())} disabled={reader.done}>
              <ChevronDown size={17} /> {L('לשורה הבאה', 'Next line')}
            </button>
          </>
        )}
        <span className="vo-speed">
          <button className="icon-btn sm" onClick={act(() => reader.faster(-0.1))} aria-label={L('מילים לאט יותר', 'Slower words')} title={L('לאט יותר', 'Slower')}>
            <Minus size={18} />
          </button>
          <b dir="ltr">{reader.speed.toFixed(2).replace(/0$/, '')}×</b>
          <button className="icon-btn sm" onClick={act(() => reader.faster(0.1))} aria-label={L('מילים מהר יותר', 'Faster words')} title={L('מהר יותר', 'Faster')}>
            <Plus size={18} />
          </button>
        </span>
      </div>
      {cur ? (
        <p className="vo-line" dir={rtl ? 'rtl' : 'auto'}>
          {cur.text.split(' ').map((w, i) => {
            const a = at;
            at += w.length + 1;
            return (
              <span key={i} className={`vo-w ${reader.at >= at ? 'done' : reader.at >= a && (live || reader.at > 0) ? 'now' : ''}`}>
                {w}{' '}
              </span>
            );
          })}
        </p>
      ) : (
        <p className="vo-line" dir="auto">
          {L('זהו, סיימתם. אפשר לעצור ולשמור.', 'That is all of it. Stop and save.')}
        </p>
      )}
      {reader.lines.slice(reader.line + 1, reader.line + (live ? 3 : 1)).map((l, i) => (
        <button key={reader.line + i} className="vo-next" dir="auto" onClick={act(() => (i ? reader.jump(reader.line + 2) : reader.next()))}>
          {l.text}
        </button>
      ))}
    </div>
  );
}

function RecTimer({ seconds }: { seconds: () => number }) {
  const [t, setT] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setT(seconds()), 200);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <span className="vo-time" dir="ltr">
      {mmss(t)}
    </span>
  );
}

// ---------------------------------------------------------------- the button

/** Opens the recorder. `icon` is the phone header's round button. */
export function VoiceOverButton({ variant = 'panel' }: { variant?: 'panel' | 'icon' | 'menu' | 'transport' }) {
  const { isHe } = useT();
  const L = (h: string, e: string) => (isHe ? h : e);
  const ready = useStore((s) => !!s.project && projectDuration(s.project) > 0);
  const open = useVO((s) => s.open);
  const phase = useVO((s) => s.phase);
  const go = () => useVO.setState({ open: true });
  const label = L('הקלטת קריינות', 'Record voice-over');
  if (variant === 'transport') {
    // One button by the play button: record from the playhead (after a 3 s countdown), press again to stop and save.
    const live = open && (phase === 'recording' || phase === 'paused' || phase === 'countdown');
    const busy = open && phase === 'saving';
    const t = live ? L('עצירה ושמירה בציר הזמן', 'Stop and save to the timeline') : L('הקלטת קריינות מהסמן', 'Record a voice-over from the playhead');
    return (
      <button
        className={`icon-btn vo-transport${live ? ' rec' : ''}${phase === 'countdown' && open ? ' count' : ''}`}
        onClick={() => {
          if (live) return useVO.setState({ quick: 'stop' });
          // The first time, the choices and how it works come before the countdown.
          const first = !stored('studio.voSeen', '');
          store('studio.voSeen', '1');
          useVO.setState({ open: true, quick: first ? '' : 'start' });
        }}
        disabled={!ready || busy}
        aria-pressed={live}
        title={t}
        aria-label={t}
      >
        {busy ? <Loader2 className="spin" size={26} /> : live ? <Square size={20} fill="currentColor" /> : <Mic size={26} />}
      </button>
    );
  }
  if (variant === 'menu')
    return (
      <button role="menuitem" onClick={go} disabled={!ready || open}>
        <Mic size={20} /> {L('להקליט קריינות', 'Record a narration')}
      </button>
    );
  if (variant === 'icon')
    return (
      <button className={`m-icon vo-icon-btn${open ? ' on' : ''}`} onClick={go} disabled={!ready || open} aria-label={label} title={label}>
        <Mic size={20} />
      </button>
    );
  return (
    <div className="vo-entry">
      <button className="pill wide strong vo-big" onClick={go} disabled={!ready || open}>
        <Mic size={26} /> {label}
      </button>
      <p className="hint">{ready ? L('מקליטים את הקול שלכם על הווידאו, עם טלפרומפטר שמציג את התסריט או את הכתוביות.', 'Record your own voice over the video, with a teleprompter that shows the script or the captions.') : L('קודם מוסיפים וידאו לציר הזמן.', 'Add a video to the timeline first.')}</p>
    </div>
  );
}

// ---------------------------------------------------------------- the recorder

type Phase = 'setup' | 'countdown' | 'recording' | 'paused' | 'stopped' | 'saving' | 'saved';
interface Saved {
  clipId: string;
  start: number;
  end: number;
  muted: number;
  /** How to make the take as long as its words are on the video, when it came out longer or shorter. */
  fit?: { speed: number; exact: boolean } | null;
}

function Recorder() {
  const open = useVO((s) => s.open);
  const projectId = useStore((s) => s.project?.id);
  const { isHe } = useT();
  const L = (h: string, e: string) => (isHe ? h : e);
  const notify = (m: string) => useStore.getState().notify(m);

  const [phase, setPhaseState] = useState<Phase>('setup');
  const [from, setFrom] = useState<'playhead' | 'start'>('playhead');
  const [prompter, setPrompter] = useState(true);
  const [pace, setPaceState] = useState<Pace>(() => (stored('studio.voPace', 'me') === 'video' ? 'video' : 'me'));
  const setPace = (v: Pace) => (setPaceState(v), store('studio.voPace', v));
  const paceRef = useRef(pace);
  paceRef.current = pace;
  const reader = useRef(new Reader([], Number(stored('studio.voSpeed', '1')) || 1));
  const [readerKey, setReaderKey] = useState(0);
  const keepSpeed = () => store('studio.voSpeed', String(reader.current.speed));
  /** The lines from where the take starts, read from the first word. */
  const layScript = (t0: number) => {
    const p = useStore.getState().project;
    const track = p && prompterSource(p).track;
    reader.current = new Reader(linesOf(track?.clips || [], t0), reader.current.speed);
    setReaderKey((n) => n + 1);
  };
  const [mute, setMute] = useState(true);
  const [deviceId, setDeviceId] = useState('');
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [micError, setMicError] = useState('');
  const [count, setCount] = useState(3);
  const [progress, setProgress] = useState<{ label: string; value: number | null }>({ label: '', value: null });
  const [saved, setSaved] = useState<Saved | null>(null);
  const [capLang, setCapLang] = useState(() => {
    const v = localStorage.getItem('studio.capLang');
    return v === 'he' || v === 'en' ? v : isHe ? 'he' : 'auto';
  });
  const [capBusy, setCapBusy] = useState('');
  const [capDone, setCapDone] = useState('');

  const phaseRef = useRef<Phase | 'busy'>('setup');
  const setPhase = (p: Phase) => {
    phaseRef.current = p;
    setPhaseState(p);
    useVO.setState({ phase: p });
  };
  const stream = useRef<MediaStream | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const blob = useRef<Blob | null>(null);
  const startT = useRef(0);
  const took = useRef({ acc: 0, seg: 0 }); // seconds recorded so far, and when the running stretch began
  const timers = useRef<number[]>([]);
  const meterEl = useRef<HTMLDivElement>(null);
  const meter = useRef<{ ctx: AudioContext; raf: number } | null>(null);
  const monSaved = useRef<{ volume: number; muted: boolean } | null>(null);
  const opts = useRef({ mute });
  opts.current = { mute };
  const upload = useRef<AbortController | null>(null);
  /** The take was started from the transport's mic button: it saves to the timeline when it ends, without asking. */
  const quickTake = useRef(false);

  const recorded = () => took.current.acc + (phaseRef.current === 'recording' ? (performance.now() - took.current.seg) / 1000 : 0);

  // --- preview sound: off (or quiet) while recording, so the speakers do not leak into the microphone
  const quietPreview = () => {
    if (!monSaved.current) monSaved.current = { volume: monitor.volume, muted: monitor.muted };
    if (opts.current.mute) {
      if (!monitor.muted) monitor.toggleMute();
    } else {
      if (monitor.muted) monitor.toggleMute();
      monitor.setVolume(Math.min(monSaved.current.muted ? 0.2 : monSaved.current.volume, 0.2));
    }
  };
  const restorePreview = () => {
    const s = monSaved.current;
    if (!s) return;
    monSaved.current = null;
    if (monitor.muted !== s.muted) monitor.toggleMute();
    monitor.setVolume(s.volume);
  };

  // --- microphone and level meter
  const stopMeter = () => {
    if (!meter.current) return;
    cancelAnimationFrame(meter.current.raf);
    void meter.current.ctx.close().catch(() => {});
    meter.current = null;
  };
  const startMeter = (s: MediaStream) => {
    stopMeter();
    const AC: typeof AudioContext = window.AudioContext || (window as any).webkitAudioContext;
    const ctx = new AC();
    void ctx.resume().catch(() => {});
    const an = ctx.createAnalyser();
    an.fftSize = 1024;
    ctx.createMediaStreamSource(s).connect(an);
    const data = new Float32Array(an.fftSize);
    let peak = 0;
    const gate = new VoiceGate();
    let last = performance.now();
    const m = { ctx, raf: 0 };
    const loop = () => {
      an.getFloatTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
      const db = 20 * Math.log10(Math.sqrt(sum / data.length) + 1e-8);
      const now = performance.now();
      const voice = gate.heard(db, now);
      if (phaseRef.current === 'recording' && paceRef.current === 'me') reader.current.tick(Math.min(0.1, (now - last) / 1000), voice);
      last = now;
      const lvl = clamp((db + 58) / 55, 0, 1);
      peak = Math.max(lvl, peak - 0.012);
      const el = meterEl.current;
      if (el) {
        el.style.setProperty('--lvl', lvl.toFixed(3));
        el.style.setProperty('--peak', peak.toFixed(3));
      }
      m.raf = requestAnimationFrame(loop);
    };
    m.raf = requestAnimationFrame(loop);
    meter.current = m;
  };
  const releaseMic = () => {
    stopMeter();
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  };
  const acquire = async (id: string) => {
    releaseMic();
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicError(L('הדפדפן לא מאפשר מיקרופון כאן. צריך לפתוח את הסטודיו בכתובת מאובטחת (https) או ב-localhost.', 'The browser does not allow a microphone here. Open the studio over https or on localhost.'));
      return null;
    }
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        audio: { ...(id ? { deviceId: { exact: id } } : {}), echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (!useVO.getState().open) {
        s.getTracks().forEach((t) => t.stop());
        return null;
      }
      stream.current = s;
      setMicError('');
      startMeter(s);
      const list = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter((d) => d.kind === 'audioinput' && d.deviceId);
      setDevices(list);
      return s;
    } catch (e: any) {
      setMicError(
        e?.name === 'NotAllowedError'
          ? L('אין גישה למיקרופון. אשרו את המיקרופון לאתר הזה בדפדפן ונסו שוב.', 'No access to the microphone. Allow the microphone for this site in the browser and try again.')
          : e?.name === 'NotFoundError'
            ? L('לא נמצא מיקרופון.', 'No microphone found.')
            : String(e?.message || e),
      );
      return null;
    }
  };

  const clearTimers = () => {
    timers.current.forEach((t) => clearTimeout(t));
    timers.current = [];
  };
  /** Stop the MediaRecorder; resolves with what it recorded (or null when told to throw it away). */
  const stopRecorder = (keep: boolean) =>
    new Promise<Blob | null>((resolve) => {
      const r = rec.current;
      rec.current = null;
      if (!r || r.state === 'inactive') return resolve(keep && chunks.current.length ? new Blob(chunks.current, { type: r?.mimeType || 'audio/webm' }) : null);
      r.onstop = () => resolve(keep ? new Blob(chunks.current, { type: r.mimeType || 'audio/webm' }) : null);
      r.stop();
    });

  // --- the take
  const begin = async (startAt?: number) => {
    const p = useStore.getState().project;
    if (!p) return;
    const total = projectDuration(p);
    let t0 = startAt ?? (from === 'start' ? 0 : playback.time);
    if (t0 >= total - 0.5) {
      t0 = 0;
      notify(L('הסמן היה בסוף הסרטון, אז מקליטים מההתחלה', 'The playhead was at the end, so recording starts from the beginning'));
    }
    t0 = Math.round(t0 * p.fps) / p.fps;
    startT.current = t0;
    layScript(t0);
    blob.current = null;
    setSaved(null);
    setCapDone('');
    phaseRef.current = 'busy';
    playback.pause();
    playback.seek(t0);
    const s = stream.current?.active ? stream.current : await acquire(deviceId);
    if (!s) return setPhase('setup');
    quietPreview();
    setPhase('countdown');
    setCount(3);
    clearTimers();
    timers.current = [window.setTimeout(() => setCount(2), 1000), window.setTimeout(() => setCount(1), 2000), window.setTimeout(() => record(s), 3000)];
  };

  const record = (s: MediaStream) => {
    if (phaseRef.current !== 'countdown') return;
    let r: MediaRecorder;
    try {
      const mimeType = pickMime();
      r = new MediaRecorder(s, mimeType ? { mimeType, audioBitsPerSecond: 128000 } : undefined);
    } catch (e: any) {
      restorePreview();
      notify(String(e?.message || e));
      return setPhase('setup');
    }
    chunks.current = [];
    r.ondataavailable = (e) => void (e.data.size && chunks.current.push(e.data));
    r.onstart = () => {
      if (rec.current !== r) return;
      playback.seek(startT.current);
      took.current = { acc: 0, seg: performance.now() };
      setPhase('recording');
      playback.play();
    };
    rec.current = r;
    r.start(250);
  };

  const pauseTake = () => {
    if (phaseRef.current !== 'recording') return;
    took.current.acc = recorded();
    setPhase('paused');
    try {
      rec.current?.pause();
    } catch {}
    if (playback.playing) playback.pause();
  };
  const resumeTake = () => {
    if (phaseRef.current !== 'paused') return;
    phaseRef.current = 'busy';
    playback.seek(startT.current + took.current.acc);
    try {
      rec.current?.resume();
    } catch {}
    took.current.seg = performance.now();
    setPhase('recording');
    // At the end of the video the picture stays on its last frame while the reading goes on.
    const p = useStore.getState().project;
    if (!playback.playing && p && playback.time < projectDuration(p) - 0.05) playback.play();
  };
  /** End of the take: keep the audio. `save` uploads it now; otherwise it waits for Save / Re-record / Discard. */
  const endTake = async (save: boolean) => {
    took.current.acc = recorded();
    phaseRef.current = 'busy';
    if (playback.playing) playback.pause();
    const b = await stopRecorder(true);
    restorePreview();
    blob.current = b;
    if (!b || took.current.acc < 0.3) {
      notify(L('לא הוקלט כלום', 'Nothing was recorded'));
      return setPhase('setup');
    }
    if (save) void saveTake();
    else setPhase('stopped');
  };
  /** Throw the take away, back to the options. */
  const discard = async () => {
    clearTimers();
    upload.current?.abort();
    phaseRef.current = 'busy';
    if (playback.playing) playback.pause();
    await stopRecorder(false);
    restorePreview();
    blob.current = null;
    playback.seek(startT.current);
    setPhase('setup');
  };
  const rerecord = async () => {
    await discard();
    await begin(startT.current);
  };

  const saveTake = async () => {
    const b = blob.current;
    const p0 = useStore.getState().project;
    if (!b || !p0) return;
    setPhase('saving');
    const ctrl = new AbortController();
    upload.current = ctrl;
    const t0 = startT.current;
    const secs = took.current.acc;
    const name = `${VO_TRACK} ${mmss(t0).replace(':', '-')}`;
    try {
      setProgress({ label: L('מכינים את ההקלטה…', 'Preparing the recording…'), value: null });
      let file: File;
      try {
        file = await toWav(b, name);
      } catch {
        const ext = /mp4/.test(b.type) ? '.m4a' : /ogg/.test(b.type) ? '.ogg' : '.webm';
        file = new File([b], name + ext, { type: b.type });
      }
      await flushSave();
      setProgress({ label: L('מעלים…', 'Uploading…'), value: 0 });
      const asset = await uploadChunked(p0.id, file, (sent, total) => setProgress({ label: L('מעלים…', 'Uploading…'), value: total ? sent / total : 0 }), ctrl.signal);
      await flushSave();
      await useStore.getState().reload();
      if (useStore.getState().project?.id !== p0.id || ctrl.signal.aborted) return;
      let out = { clipId: '', muted: 0 };
      const dur = asset.duration > 0.05 ? asset.duration : secs;
      useStore.getState().edit((p) => void (out = placeVoiceOver(p, asset.id, t0, dur)));
      if (!out.clipId) throw new Error(L('לא הצלחתי לשים את ההקלטה בציר הזמן', 'Could not put the recording on the timeline'));
      useStore.getState().select([out.clipId]);
      const until = paceRef.current === 'me' ? reader.current.target() : null;
      keepSpeed();
      setSaved({ clipId: out.clipId, start: t0, end: t0 + dur, muted: out.muted, fit: until == null ? null : fitSpeed(dur, until - t0) });
      blob.current = null;
      setPhase('saved');
    } catch (e: any) {
      if (e?.message !== 'Cancelled') notify(String(e?.message || e));
      setPhase('stopped');
    } finally {
      upload.current = null;
    }
  };

  const fitTake = () => {
    if (!saved?.fit) return;
    let end = saved.end;
    useStore.getState().edit((p) => {
      if (!findClip(p, saved.clipId)) return;
      setClipSpeed(p, saved.clipId, saved.fit!.speed, false);
      end = clipEnd(findClip(p, saved.clipId)!.clip);
    });
    setSaved({ ...saved, end, fit: null });
    setCapDone(L('אורך ההקלטה הותאם לסרטון', 'The recording now fits the video'));
  };

  const updateCaptions = async () => {
    const s = useStore.getState();
    const p = s.project;
    const hit = p && saved ? findClip(p, saved.clipId) : null;
    if (!p || !hit?.clip.assetId) return void notify(L('ההקלטה כבר לא בציר הזמן', 'The recording is no longer on the timeline'));
    const clipNow = hit.clip;
    setCapBusy(L('מתמללים את ההקלטה…', 'Transcribing the recording…'));
    setCapDone('');
    try {
      localStorage.setItem('studio.capLang', capLang);
      await flushSave();
      let job = await req<Job>('POST', `/api/projects/${p.id}/transcribe`, { assetId: clipNow.assetId, language: capLang });
      while (job.status === 'running' || job.status === 'queued') {
        job = await req<Job>('GET', `/api/jobs/${job.id}?wait=1`);
        if (job.status === 'running' && job.progress) setCapBusy(`${L('מתמללים את ההקלטה…', 'Transcribing the recording…')} ${Math.round(job.progress * 100)}%`);
      }
      if (job.status === 'error') throw new Error(job.error || 'Transcription failed');
      const words: Word[] = job.result?.words || [];
      const cur = useStore.getState().project;
      const live = cur && findClip(cur, saved!.clipId)?.clip;
      if (!cur || cur.id !== p.id || !live) throw new Error(L('ההקלטה כבר לא בציר הזמן', 'The recording is no longer on the timeline'));
      const clips = captionsFor(cur, live, words);
      if (!clips.length) throw new Error(L('לא נמצא דיבור בהקלטה', 'No speech was found in the recording'));
      let n = 0;
      useStore.getState().edit((d) => void (n = replaceCaptions(d, live.start, clipEnd(live), clips)));
      setCapDone(L(`${n} כתוביות עודכנו לפי ההקלטה`, `${n} captions updated from the recording`));
    } catch (e: any) {
      notify(String(e?.message || e));
    }
    setCapBusy('');
  };

  const close = async () => {
    const live = ['countdown', 'recording', 'paused', 'stopped', 'saving'].includes(phaseRef.current);
    if (live) {
      if (!confirm(L('לזרוק את ההקלטה הזאת?', 'Throw this recording away?'))) return;
      await discard();
    }
    releaseMic();
    setSaved(null);
    setCapDone('');
    useVO.setState({ open: false });
  };

  // open: take the microphone (the meter shows it works before recording); closed: let it go
  useEffect(() => {
    if (!open) return;
    setPhase('setup');
    layScript(playback.time);
    void acquire(deviceId);
    return () => {
      clearTimers();
      upload.current?.abort();
      void stopRecorder(false);
      restorePreview();
      releaseMic();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // another project opened: drop everything
  const firstProject = useRef(projectId);
  useEffect(() => {
    if (firstProject.current !== projectId && useVO.getState().open) useVO.setState({ open: false });
    firstProject.current = projectId;
  }, [projectId]);

  // keep the video and the recording together: a pause anywhere pauses both; a jump of the playhead is undone
  useEffect(() => {
    if (!open) return;
    return playback.subscribe(() => {
      const ph = phaseRef.current;
      if (ph === 'recording') {
        if (!playback.playing) {
          const p = useStore.getState().project;
          // At the reader's own pace the reading may be longer than the video: it goes on until they stop it.
          if (p && paceRef.current === 'me' && playback.time >= projectDuration(p) - 0.05) return;
          // A take started from the transport's mic is saved straight away, also when it runs to the end of the video.
          if (p && playback.time >= projectDuration(p) - 0.05) void endTake(quickTake.current);
          else pauseTake();
          return;
        }
        const want = startT.current + recorded();
        if (Math.abs(playback.time - want) > 0.35) playback.seek(want);
      } else if (ph === 'paused' && playback.playing) resumeTake();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // while a take runs, the editor's keys are off (Space pauses and resumes the take)
  const active = phase === 'countdown' || phase === 'recording' || phase === 'paused';
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el?.closest?.('input:not([type=checkbox]):not([type=radio]), textarea, select, [contenteditable]')) return;
      e.stopImmediatePropagation();
      if (e.code === 'Space') {
        e.preventDefault();
        if (phaseRef.current === 'recording') pauseTake();
        else if (phaseRef.current === 'paused') resumeTake();
      } else if (paceRef.current === 'me' && ['ArrowDown', 'Enter', 'ArrowUp', 'Equal', 'NumpadAdd', 'Minus', 'NumpadSubtract'].includes(e.code)) {
        e.preventDefault();
        const r = reader.current;
        if (e.code === 'ArrowUp') r.back();
        else if (e.code === 'Equal' || e.code === 'NumpadAdd') r.faster(0.1);
        else if (e.code === 'Minus' || e.code === 'NumpadSubtract') r.faster(-0.1);
        else r.next();
        keepSpeed();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  // Where the panel goes: just under the stage (over the timeline, which is not needed while recording) so the
  // picture stays clear; inside the stage when it is full screen; a bottom sheet on the phone (CSS).
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [place, setPlace] = useState<CSSProperties | undefined>();
  useEffect(() => {
    if (!open) return;
    let raf = 0;
    const measure = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const fs = document.fullscreenElement as HTMLElement | null;
        setHost(fs || document.body);
        const stageEl = document.getElementById('stage-panel');
        if (fs || !stageEl || document.documentElement.classList.contains('m-mode')) return setPlace(undefined);
        const r = stageEl.getBoundingClientRect();
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const width = Math.min(vw - 24, Math.max(560, Math.min(1120, vw * 0.8)));
        const left = clamp(r.left + r.width / 2 - width / 2, 12, vw - width - 12);
        const top = Math.max(12, Math.min(r.bottom + 10, vh - 420));
        setPlace({ left, top, width, maxHeight: vh - top - 14 });
      });
    };
    measure();
    const ro = new ResizeObserver(measure);
    const stageEl = document.getElementById('stage-panel');
    if (stageEl) ro.observe(stageEl);
    window.addEventListener('resize', measure);
    document.addEventListener('fullscreenchange', measure);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('resize', measure);
      document.removeEventListener('fullscreenchange', measure);
    };
  }, [open]);

  // The transport's mic button: start a take from the playhead at once, or stop it and save it.
  const quick = useVO((s) => s.quick);
  useEffect(() => {
    if (!open || !quick) return;
    useVO.setState({ quick: '' });
    const ph = phaseRef.current;
    if (quick === 'start' && (ph === 'setup' || ph === 'saved' || ph === 'stopped')) {
      quickTake.current = true;
      void begin(playback.time);
    }
    if (quick === 'stop') {
      if (ph === 'recording' || ph === 'paused') void endTake(true);
      else if (ph === 'countdown') void discard();
    }
  }, [open, quick]);

  if (!open) return null;

  const status: Record<Phase, string> = {
    setup: L('הקלטת קריינות', 'Record voice-over'),
    countdown: L('מתכוננים…', 'Get ready…'),
    recording: L('מקליט', 'Recording'),
    paused: L('מושהה', 'Paused'),
    stopped: L('ההקלטה הסתיימה', 'Take finished'),
    saving: L('שומרים…', 'Saving…'),
    saved: L('נשמר', 'Saved'),
  };
  const showPrompter = prompter && phase !== 'saving' && phase !== 'saved';

  return (
    <>
      {phase === 'countdown' && (
        <div className="vo-count" aria-live="assertive">
          <div className="vo-count-ring" key={count}>
            <span>{count}</span>
          </div>
        </div>
      )}
      {host &&
        createPortal(
      <div className={`vo-panel ph-${phase}${place ? ' docked' : host !== document.body ? ' in-fs' : ''}`} style={place} role="dialog" aria-label={L('הקלטת קריינות', 'Record voice-over')}>
        <header className="vo-head">
          <span className={`vo-dot ${phase}`} aria-hidden />
          <strong>{status[phase]}</strong>
          {(phase === 'recording' || phase === 'paused') && <RecTimer seconds={recorded} />}
          <span className="vo-grow" />
          {stream.current && !micError && phase !== 'saving' && phase !== 'saved' && (
            <div className="vo-meter" ref={meterEl} dir="ltr" role="meter" aria-label={L('עוצמת המיקרופון', 'Microphone level')} />
          )}
          <button className="icon-btn sm vo-x" onClick={() => void close()} aria-label={L('סגירה', 'Close')} title={L('סגירה', 'Close')}>
            <X size={18} />
          </button>
        </header>

        {micError && <p className="vo-error" dir="auto">{micError}</p>}

        {showPrompter && (phase === 'setup' || phase === 'countdown') && (
          <div className="vo-pace">
            <div className="seg" role="radiogroup" aria-label={L('מי קובע את הקצב', 'Who sets the pace')}>
              <button role="radio" aria-checked={pace === 'me'} className={pace === 'me' ? 'active' : ''} onClick={() => setPace('me')}>
                <Mic size={17} /> {L('הקצב שלי', 'My pace')}
              </button>
              <button role="radio" aria-checked={pace === 'video'} className={pace === 'video' ? 'active' : ''} onClick={() => setPace('video')}>
                <Timer size={17} /> {L('לפי הסרטון', "Video's pace")}
              </button>
            </div>
            <p>
              {pace === 'me'
                ? L('דברו רגיל. המילים מתקדמות עם הקול שלכם ומחכות כשאתם עוצרים. לשינוי המהירות: + או −. בסוף אפשר להתאים בלחיצה את אורך ההקלטה לסרטון, ואת הכתוביות למה שאמרתם.', 'Speak as you normally do. The words move with your voice and wait when you stop. To change the speed press + or −. Afterwards, one press fits the take to the video, and the captions to what you said.')
                : L('כל מילה נדלקת ברגע שבו היא נאמרת בסרטון, ואתם מדברים יחד איתה. כך הקול יושב בדיוק על התמונה. מתאים לדיבוב מחדש.', 'Each word lights up at the moment it is said in the video, and you speak along with it, so your voice sits exactly on the picture. Good for dubbing over.')}
            </p>
          </div>
        )}

        {showPrompter && (pace === 'me' ? <MyPace key={readerKey} L={L} reader={reader.current} live={phase === 'recording'} onChange={keepSpeed} /> : <Teleprompter L={L} />)}

        {phase === 'setup' && (
          <div className="vo-options">
            <div className="seg" role="radiogroup" aria-label={L('מאיפה להקליט', 'Where to start')}>
              <button role="radio" aria-checked={from === 'playhead'} className={from === 'playhead' ? 'active' : ''} onClick={() => setFrom('playhead')}>
                {L('מהסמן', 'From the playhead')}
              </button>
              <button role="radio" aria-checked={from === 'start'} className={from === 'start' ? 'active' : ''} onClick={() => setFrom('start')}>
                {L('מההתחלה', 'From the start')}
              </button>
            </div>
            <label className="check-row">
              <input type="checkbox" checked={prompter} onChange={(e) => setPrompter(e.target.checked)} />
              <span>{L('טלפרומפטר', 'Teleprompter')}</span>
            </label>
            <label className="check-row" title={L('כשזה כבוי, הווידאו מתנגן בשקט', 'When off, the video plays quietly')}>
              <input type="checkbox" checked={mute} onChange={(e) => setMute(e.target.checked)} />
              <span>{L('השתקת הווידאו בזמן ההקלטה', 'Mute the video while recording')}</span>
            </label>
            {devices.length > 1 && (
              <label className="vo-mic">
                <Mic size={16} />
                <select
                  value={deviceId || stream.current?.getAudioTracks()[0]?.getSettings().deviceId || ''}
                  onChange={(e) => {
                    setDeviceId(e.target.value);
                    void acquire(e.target.value);
                  }}
                  aria-label={L('מיקרופון', 'Microphone')}
                >
                  {devices.map((d, i) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label || `${L('מיקרופון', 'Microphone')} ${i + 1}`}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {mute ? null : <p className="hint">{L('הווידאו יתנגן בשקט. כדאי אוזניות, כדי שהסאונד שלו לא ייכנס להקלטה.', 'The video plays quietly. Headphones help keep its sound out of the recording.')}</p>}
          </div>
        )}

        {phase === 'saving' && (
          <div className="vo-progress" role="status">
            <span>{progress.label}</span>
            <div className="vo-track">
              <i className={progress.value == null ? 'busy' : ''} style={progress.value == null ? undefined : { transform: `scaleX(${progress.value})` }} />
            </div>
          </div>
        )}

        {phase === 'saved' && saved && (
          <div className="vo-saved">
            <p>
              <Check size={17} /> {L('ההקלטה נשמרה בשכבה', 'Saved on the layer')} <bdi>“{VO_TRACK}”</bdi> · <bdi dir="ltr">{mmss(saved.start)}–{mmss(saved.end)}</bdi>
            </p>
            {saved.muted > 0 && (
              <p className="hint">
                {saved.muted === 1
                  ? L('קטע הקריינות שמתחתיה הושתק (לא נמחק).', 'The narration clip under it was muted (not deleted).')
                  : L(`${saved.muted} קטעי הקריינות שמתחתיה הושתקו (לא נמחקו).`, `${saved.muted} narration clips under it were muted (not deleted).`)}
              </p>
            )}
            {saved.fit && (
              <div className="vo-cap-row">
                <button className="pill" onClick={fitTake}>
                  <Timer size={17} /> {L('להתאים את האורך לסרטון', 'Fit its length to the video')}
                </button>
                <span className="hint">
                  {saved.fit.speed > 1
                    ? L(`ההקלטה ארוכה יותר. היא תתנגן מהר יותר ב-${Math.round((saved.fit.speed - 1) * 100)}%, בלי לשנות את גובה הקול.`, `The take is longer. It will play ${Math.round((saved.fit.speed - 1) * 100)}% faster, at the same pitch.`)
                    : L(`ההקלטה קצרה יותר. היא תתנגן לאט יותר ב-${Math.round((1 - saved.fit.speed) * 100)}%, בלי לשנות את גובה הקול.`, `The take is shorter. It will play ${Math.round((1 - saved.fit.speed) * 100)}% slower, at the same pitch.`)}
                  {!saved.fit.exact && ` ${L('מעבר לזה זה כבר נשמע לא טבעי, אז יישאר הפרש.', 'More than that sounds unnatural, so some difference stays.')}`}
                </span>
              </div>
            )}
            <div className="vo-cap-row">
              <button className="pill" onClick={() => void updateCaptions()} disabled={!!capBusy}>
                {capBusy ? <Loader2 size={17} className="spin" /> : <Captions size={17} />} {L('עדכון הכתוביות לפי ההקלטה', 'Update the captions from my recording')}
              </button>
              <select value={capLang} onChange={(e) => setCapLang(e.target.value)} disabled={!!capBusy} aria-label={L('שפת הדיבור', 'Spoken language')}>
                <option value="he">עברית</option>
                <option value="en">English</option>
                <option value="auto">{L('זיהוי אוטומטי', 'Detect')}</option>
              </select>
            </div>
            {capBusy && <p className="hint">{capBusy}</p>}
            {capDone && <p className="vo-ok">{capDone}</p>}
          </div>
        )}

        <div className="vo-actions">
          {phase === 'setup' && (
            <div className="vo-go-wrap">
              {micError && (
                <button className="pill" onClick={() => void acquire(deviceId)}>
                  {L('לנסות שוב', 'Try again')}
                </button>
              )}
              <button className="pill strong vo-go" onClick={() => ((quickTake.current = false), void begin())} disabled={!!micError && !stream.current}>
                <Mic size={26} /> {L('התחלת הקלטה', 'Start recording')}
              </button>
            </div>
          )}
          {phase === 'countdown' && (
            <button className="pill" onClick={() => void discard()}>
              <X size={17} /> {L('ביטול', 'Cancel')}
            </button>
          )}
          {(phase === 'recording' || phase === 'paused') && (
            <>
              {phase === 'recording' ? (
                <button className="pill" onClick={pauseTake} title={L('השהיה (רווח)', 'Pause (Space)')}>
                  <Pause size={17} /> {L('השהיה', 'Pause')}
                </button>
              ) : (
                <button className="pill" onClick={resumeTake} title={L('המשך (רווח)', 'Resume (Space)')}>
                  <Play size={17} /> {L('המשך', 'Resume')}
                </button>
              )}
              <button className="pill strong" onClick={() => void endTake(true)}>
                <Square size={15} fill="currentColor" /> {L('עצירה ושמירה', 'Stop & save')}
              </button>
              <button className="pill" onClick={() => void rerecord()}>
                <RotateCcw size={17} /> {L('הקלטה מחדש', 'Re-record')}
              </button>
              <button className="pill" onClick={() => void discard()}>
                <X size={17} /> {L('ביטול', 'Cancel')}
              </button>
            </>
          )}
          {phase === 'stopped' && (
            <>
              <button className="pill strong" onClick={() => void saveTake()}>
                <Check size={17} /> {L('שמירה', 'Save')}
              </button>
              <button className="pill" onClick={() => void rerecord()}>
                <RotateCcw size={17} /> {L('הקלטה מחדש', 'Re-record')}
              </button>
              <button className="pill" onClick={() => void discard()}>
                <X size={17} /> {L('מחיקת ההקלטה', 'Discard')}
              </button>
            </>
          )}
          {phase === 'saving' && (
            <button className="pill" onClick={() => upload.current?.abort()}>
              <X size={17} /> {L('ביטול', 'Cancel')}
            </button>
          )}
          {phase === 'saved' && (
            <>
              <button className="pill" onClick={() => setPhase('setup')}>
                <Mic size={17} /> {L('הקלטה נוספת', 'Record another take')}
              </button>
              <button className="pill strong" onClick={() => void close()}>
                {L('סיום', 'Done')}
              </button>
            </>
          )}
        </div>
      </div>,
          host,
        )}
    </>
  );
}

/** Mounted once inside the stage; shows nothing until the button opens it. */
export const VoiceOverRecorder = memo(Recorder);
