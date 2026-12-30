// Covers: the picture people see before they press play. What the server and the screens share.
import type { Shape } from './shape';

export const COVER_TEMPLATES = [
  { id: 'bold', he: 'תמונה מלאה', en: 'Full picture' },
  { id: 'card', he: 'תמונה בכרטיס', en: 'Picture card' },
  { id: 'block', he: 'כותרת על צבע', en: 'Colour blocks' },
  { id: 'light', he: 'בהיר ונקי', en: 'Light and clean' },
] as const;
export type CoverTemplate = (typeof COVER_TEMPLATES)[number]['id'] | 'own';
export interface CoverTitle {
  /** The line that sets it up: 1-4 words. */
  pre: string;
  /** The payoff, big: 1-3 words. */
  main: string;
}

/** One line of text as a cover title: the last words are the payoff. */
export function splitTitle(text: string): CoverTitle {
  const w = String(text || '').replace(/["“”\n]+/g, ' ').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean).slice(0, 9);
  if (w.length <= 2) return { pre: '', main: w.join(' ') };
  // The payoff is the shorter end; small words stay with the line before them.
  const k = w.length >= 6 ? 3 : w.length >= 4 ? 2 : 1;
  return { pre: w.slice(0, -k).join(' '), main: w.slice(-k).join(' ') };
}

/** The request for an image model of the person's own (ChatGPT, Gemini, Midjourney...), ready to paste. */
export function coverPrompt(o: CoverTitle & { shape: Shape; about: string; colors?: string[] }): string {
  const tall = o.shape === '9:16';
  const he = /[֐-׿]/.test(o.pre + o.main);
  const lines = [o.pre, o.main].filter(Boolean);
  return [
    `Create a ${tall ? 'vertical 9:16 (1080x1920) cover for a Reel, TikTok or Short' : 'horizontal 16:9 (1920x1080) video thumbnail'}.`,
    o.about ? `The video is about: ${o.about}` : '',
    'I am attaching a photo of the person in the video, and a photo of the product if there is one. Keep the face exactly as in the photo: same age, same features, no beautifying. If nothing is attached, make the subject itself the hero, with no people.',
    tall ? 'Composition: the person or the product, large and sharp, fills the upper 55% of the frame. The lower part is calm and dark, and holds the title. Keep everything important inside the middle 1080x1440, because the profile grid crops the top and bottom.' : `Composition: the person or the product, large and sharp, stands on the ${he ? 'left' : 'right'} third. The ${he ? 'right' : 'left'} 60% is calm and dark, and holds the title.`,
    `Title, spelled exactly like this${he ? ', in Hebrew, right to left' : ''}:`,
    ...lines.map((l, i) => `Line ${i + 1}${lines.length > 1 ? (i ? ' (the biggest)' : ' (smaller)') : ''}: ${l}`),
    `Type: a tall, heavy, condensed display typeface, huge and readable at the size of a stamp. White${o.colors?.length ? `, with the biggest line in ${o.colors.slice(0, 2).join(' to ')}` : ', with one word in a strong colour'}. No other text anywhere.`,
    'Light: one soft key light on the face, a coloured rim light from behind, a dark background with a little depth. Sharp, natural skin, no plastic look. No arrows, no red circles, no emoji, no invented logos.',
  ]
    .filter(Boolean)
    .join('\n');
}
