// PRO: the auto edit's own music. When the user gave no music, a fast edit with silence under it goes flat, so the
// studio makes a beat itself: 120 BPM (a beat every 0.5 s, so 1-2 s shots land on it), kick on every beat, a clap
// on 2 and 4, off-beat hats, a pumping bass and a plucked arpeggio over Am-F-C-G. Pure ffmpeg synthesis: no
// service, no key, no licence to credit, the same file every time (made once, then cached).
import fs from 'node:fs';
import path from 'node:path';
import { FFMPEG, run } from '../media';
import { DIRS } from '../store';

export const BPM = 120;
export const BEAT = 60 / BPM;
/** Long enough for the longest reel; the edit trims it. */
const LENGTH = 300;
const VERSION = 1;

export const beatPath = () => path.join(DIRS.sfx, `reel-beat-${BPM}-v${VERSION}.m4a`);

/** The bar (2 s) of the four-chord loop: 0 Am, 1 F, 2 C, 3 G. */
const BAR = 'floor(mod(t,8)/2)';
const pick = (v: number[]) => v.map((f, i) => `${f}*eq(${BAR},${i})`).join('+');
// Roots and the three chord tones of each bar.
const ROOT = pick([55, 43.65, 65.41, 49]);
const TONES = [pick([220, 174.61, 261.63, 196]), pick([261.63, 220, 329.63, 246.94]), pick([329.63, 261.63, 392, 293.66])];
/** How far into the current beat (the kick); the music ducks under it and swells back (the "pump"). */
const KB = `mod(t,${BEAT})`;
const PUMP = `(1-exp(-${KB}*9))`;

export async function ensureBeat(): Promise<string> {
  const out = beatPath();
  if (fs.existsSync(out)) return out;
  const src = (expr: string, chain: string, label: string) => `aevalsrc='${expr}':s=44100:d=${LENGTH},${chain}[${label}]`;
  // The kick: a sine falling from ~135 to 45 Hz, with a short decay.
  const kick = `sin(2*PI*(45*${KB}+3.2*(1-exp(-${KB}*28))))*exp(-${KB}*6)*1.3`;
  // The clap on beats 2 and 4: a burst of noise, band-passed below.
  const cb = `mod(t-${BEAT},${BEAT * 2})`;
  const clap = `(random(0)*2-1)*(exp(-${cb}*24)+0.5*exp(-abs(${cb}-0.012)*60))*0.55`;
  // Hats on the off-beats, plus quieter sixteenths for drive.
  const hb = `mod(t-${BEAT / 2},${BEAT})`;
  const sb = `mod(t,${BEAT / 4})`;
  const hat = `(random(0)*2-1)*(exp(-${hb}*80)*0.22+exp(-${sb}*140)*0.06)`;
  // The bass: the root with a touch of its octave, pumping against the kick, in eighth-note pulses.
  const bass = `(sin(2*PI*(${ROOT})*t)+0.35*sin(4*PI*(${ROOT})*t))*${PUMP}*(0.55+0.45*exp(-mod(t,${BEAT / 2})*6))*0.5`;
  // A plucked arpeggio, one chord tone per sixteenth, an octave up every other beat.
  const step = `mod(floor(t/${BEAT / 4}),3)`;
  const tone = `((${TONES[0]})*eq(${step},0)+(${TONES[1]})*eq(${step},1)+(${TONES[2]})*eq(${step},2))*(1+eq(mod(floor(t/${BEAT}),2),1))`;
  const pluck = `(sin(2*PI*${tone}*t)+0.3*sin(4*PI*${tone}*t))*exp(-mod(t,${BEAT / 4})*16)*${PUMP}*0.16`;
  // A soft pad of the whole chord underneath.
  const pad = TONES.map((f) => `sin(2*PI*(${f})*t)`).join('+');
  const padExpr = `(${pad})*${PUMP}*0.07`;
  const graph = [
    src(kick, 'lowpass=f=180', 'k'),
    src(clap, 'bandpass=f=1600:width_type=o:w=1.4', 'c'),
    src(hat, 'highpass=f=7000', 'h'),
    src(bass, 'lowpass=f=220', 'b'),
    src(pluck, 'lowpass=f=3200', 'p'),
    src(padExpr, 'lowpass=f=1400,aecho=0.6:0.5:180:0.25', 'q'),
    '[k][c][h][b][p][q]amix=inputs=6:normalize=0,acompressor=threshold=-10dB:ratio=2:attack=12:release=120,loudnorm=I=-14:TP=-1.5:LRA=7,alimiter=limit=0.84,afade=t=in:d=0.3,aformat=channel_layouts=stereo:sample_rates=44100[out]',
  ].join(';');
  const tmp = out.replace(/\.m4a$/, `.${process.pid}.tmp.m4a`);
  await run(FFMPEG, ['-v', 'error', '-filter_complex', graph, '-map', '[out]', '-c:a', 'aac', '-b:a', '192k', '-y', tmp]);
  fs.renameSync(tmp, out);
  return out;
}
