// The reader's own pace: the script moves only while a voice is heard, waits in a pause, and learns how fast this
// person reads from the moments they ask for the next line themselves. Nothing is recognised or sent anywhere: only
// the loudness of the microphone is used.
import type { Clip } from '../../shared/types';
import { clipEnd } from '../../shared/types';

export interface Line {
  text: string;
  /** When these words are on the video, seconds. */
  start: number;
  end: number;
}

/** Captions are cut short for the eye; for reading aloud they are joined back to sentences, about two rows each. */
export function linesOf(clips: Clip[], from: number, max = 64): Line[] {
  const out: Line[] = [];
  for (const c of [...clips].sort((a, b) => a.start - b.start)) {
    const text = (c.text || '').replace(/\s+/g, ' ').trim();
    if (!text || clipEnd(c) <= from + 0.05) continue;
    const last = out[out.length - 1];
    if (last && !/[.?!…]["'״]?$/.test(last.text) && last.text.length + text.length < max && c.start - last.end < 1.2) {
      last.text += ` ${text}`;
      last.end = clipEnd(c);
    } else out.push({ text, start: c.start, end: clipEnd(c) });
  }
  return out;
}

/** Letters a second at speed 1: a calm reading in Hebrew or English. */
export const LETTERS = 13;
export const MIN_SPEED = 0.5;
export const MAX_SPEED = 2.2;
const clampSpeed = (v: number) => Math.max(MIN_SPEED, Math.min(MAX_SPEED, Math.round(v * 20) / 20));

export class Reader {
  line = 0;
  /** Letters read in the current line. */
  at = 0;
  /** Seconds of voice heard in the current line. */
  private voiced = 0;
  /** Any voice since the last step the person took: pressing back twice in a row slows down once. */
  private moved = false;
  constructor(
    public lines: Line[],
    public speed = 1,
  ) {}
  get done() {
    return this.line >= this.lines.length;
  }
  /** `dt` seconds passed, with a voice or in silence. */
  tick(dt: number, voice: boolean) {
    if (!voice || this.done) return;
    this.voiced += dt;
    this.moved = true;
    this.at += dt * LETTERS * this.speed;
    const n = this.lines[this.line].text.length;
    if (this.at >= n) this.go(this.line + 1, this.at - n);
  }
  private go(i: number, at = 0) {
    this.line = Math.max(0, Math.min(this.lines.length, i));
    this.at = this.done ? 0 : at;
    this.voiced = 0;
  }
  /** The person is ahead of the words: next line, and faster from here by what this line showed. */
  next() {
    if (this.done) return;
    if (this.voiced > 0.6) this.speed = clampSpeed((this.speed + this.lines[this.line].text.length / this.voiced / LETTERS) / 2);
    this.go(this.line + 1);
  }
  /** The words ran ahead: back to the start of the line (or to the one before), and slower. */
  back() {
    if (this.moved) this.speed = clampSpeed(this.speed * 0.9);
    this.moved = false;
    this.go(this.at > 4 ? this.line : this.line - 1);
  }
  jump(i: number) {
    this.go(i);
  }
  faster(by: number) {
    this.speed = clampSpeed(this.speed + by);
  }
  /** Where the video says the words read so far end: what a take is measured against. */
  target(): number | null {
    if (this.done) return this.lines.length ? this.lines[this.lines.length - 1].end : null;
    const l = this.lines[this.line];
    if (this.at > 4) return l.start + (l.end - l.start) * Math.min(1, this.at / l.text.length);
    return this.line ? this.lines[this.line - 1].end : null;
  }
}

/** Is someone speaking? Louder than the room by a margin, and for a moment after, so words are not chopped. */
export class VoiceGate {
  private floor = -60;
  private until = 0;
  heard(db: number, now: number) {
    // The room's own level: follows quiet at once, and rises slowly.
    this.floor = db < this.floor ? db * 0.3 + this.floor * 0.7 : Math.min(-38, this.floor + 0.015);
    if (db > Math.max(-52, this.floor + 9)) this.until = now + 280;
    return now < this.until;
  }
}

/** How much faster (above 1) or slower a take has to play to fill the time its words have on the video. */
export function fitSpeed(recorded: number, target: number): { speed: number; exact: boolean } | null {
  if (!(recorded > 0.5) || !(target > 0.5)) return null;
  const want = recorded / target;
  if (Math.abs(want - 1) < 0.03) return null;
  const speed = Math.max(0.8, Math.min(1.35, want));
  return { speed: Math.round(speed * 1000) / 1000, exact: Math.abs(speed - want) < 1e-6 };
}
