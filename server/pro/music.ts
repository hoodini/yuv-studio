// PRO: the auto edit's music, composed for the video. When the user gave no music, the edit gets an original
// instrumental from Eleven Music (ElevenLabs), in the mood of the story and at 120 BPM so the cuts land on its beat.
// The key is ELEVENLABS_MUSIC_API_KEY (Music needs a paid ElevenLabs plan). Without it, or when it fails, the edit
// falls back to the studio's own beat (server/pro/beat.ts). Tracks are cached by their prompt and length.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DIRS } from '../store';
import { recordUsage } from './usage';

export const musicKey = () => (process.env.ELEVENLABS_MUSIC_API_KEY || '').trim();
export const MUSIC_BPM = 120;

/**
 * The brief for the composer: what makes a fast social edit carry. The mood comes from the story. `calm` is for a
 * Torah class or a lecture: warm and inspiring, low under a voice that talks all the way.
 */
export function musicPrompt(mood: string, feel: 'hype' | 'calm' = 'hype') {
  if (feel === 'calm')
    return [
      `Original instrumental background track for a short inspiring video of a teacher speaking${mood ? `, about ${mood}` : ''}.`,
      `${MUSIC_BPM} BPM, gentle and warm: soft piano, light strings and pads, a subtle pulse, no heavy drums.`,
      'Uplifting and heartfelt, never sad, never dramatic; it stays in the background under a voice that speaks the whole time.',
      'No vocals. A clean ending.',
    ].join(' ');
  return [
    `Original instrumental background track for a fast-paced, high-energy social media video${mood ? ` about ${mood}` : ''}.`,
    `${MUSIC_BPM} BPM, a steady four-on-the-floor pulse so video cuts land on the beat.`,
    'Punchy modern drums, a driving bass, bright catchy synth hooks, a feeling of excitement, hype and momentum.',
    'Small builds and drops every 20 to 30 seconds to keep attention, a big lift in the last third, a clean ending.',
    'No vocals. Mixed to sit under a spoken voice-over without fighting it.',
  ].join(' ');
}

/** Compose (or reuse) a track of about `seconds`. Returns the file path. Throws when there is no key or it fails. */
export async function makeMusic(mood: string, seconds: number, feel: 'hype' | 'calm' = 'hype'): Promise<string> {
  const key = musicKey();
  if (!key) throw new Error('No ELEVENLABS_MUSIC_API_KEY');
  const ms = Math.round(Math.max(15, Math.min(300, seconds)) * 1000);
  const prompt = musicPrompt(mood.slice(0, 300), feel);
  const hash = crypto.createHash('sha1').update(`${prompt}|${ms}`).digest('hex').slice(0, 16);
  const out = path.join(DIRS.sfx, `reel-music-${hash}.mp3`);
  if (fs.existsSync(out)) return out;
  const res = await fetch('https://api.elevenlabs.io/v1/music?output_format=mp3_44100_192', {
    method: 'POST',
    headers: { 'xi-api-key': key, 'content-type': 'application/json' },
    body: JSON.stringify({ prompt, music_length_ms: ms, force_instrumental: true }),
    signal: AbortSignal.timeout(300_000),
  });
  const buf = Buffer.from(await res.arrayBuffer());
  if (!res.ok) {
    let msg = buf.toString().slice(0, 300);
    try {
      msg = JSON.parse(buf.toString())?.detail?.message || msg;
    } catch {}
    throw new Error(`Eleven Music ${res.status}: ${msg}`);
  }
  if (buf.length < 20_000) throw new Error('Eleven Music returned no audio');
  recordUsage({ service: 'elevenlabs-music', units: ms / 1000, unit: 'seconds' });
  const tmp = `${out}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, out);
  return out;
}
