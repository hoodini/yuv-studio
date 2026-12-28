// PRO: a narrator for a video made from an idea when the creator's own voice cannot speak (no credits, no key). A video
// with no footage of the creator and no voice is a slide show, so a ready-made voice of ElevenLabs reads it, and the
// result says so. Never a copy of anyone's voice: only the service's stock voices. Same key as the composed music.
import fs from 'node:fs';
import path from 'node:path';
import type { Asset } from '../../shared/types';
import { uid } from '../../shared/types';
import { importAsset } from '../media';
import { DIRS } from '../store';
import { currentMember } from '../who';
import { musicKey } from './music';
import { recordUsage } from './usage';

const MODEL = 'eleven_v4';
/** "Liam", an energetic creator's voice; another stock voice by its id in STUDIO_NARRATOR_VOICE. */
const voice = () => (process.env.STUDIO_NARRATOR_VOICE || 'TX3LPaxmHKxFdv7VOQHJ').replace(/[^\w]/g, '');
export const narratorReady = () => !!musicKey() && !currentMember();

export async function narrate(projectId: string, text: string, lang: 'he' | 'en', origin: string): Promise<{ asset: Asset }> {
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice()}?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': musicKey(), 'content-type': 'application/json' },
    body: JSON.stringify({ text, model_id: MODEL, language_code: lang }),
    signal: AbortSignal.timeout(120_000),
  });
  const body = Buffer.from(await res.arrayBuffer());
  if (!res.ok) throw Object.assign(new Error(`ElevenLabs answered ${res.status}: ${body.toString('utf8').slice(0, 300)}`), { status: 502 });
  if (body.length < 1000) throw new Error('ElevenLabs returned no audio for this text');
  recordUsage({ service: 'elevenlabs-tts', units: text.length, unit: 'chars', model: MODEL });
  const file = path.join(DIRS.media, `${uid('vo_')}.mp3`);
  fs.writeFileSync(file, body);
  return { asset: await importAsset(projectId, file, `VO · ${text.replace(/\s+/g, ' ').slice(0, 40)}`, origin) };
}
