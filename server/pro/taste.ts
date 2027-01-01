// PRO: the creator's taste, kept once and read by every automatic edit (the auto reel, clips from a talk, the bot).
// What a creator taught the studio about how they like their videos (the hook, the pace, the music, the effects, the
// logo, the closing line, how names are said) lives here, so the next edit starts from it instead of from scratch.
// Each note the creator gives can be added (by the editor UI or the AI agent, with the creator's approval), and the
// planners read the notes as standing rules.
import fs from 'node:fs';
import path from 'node:path';
import { DATA } from '../store';
import { currentMember } from '../who';

export interface Taste {
  /** The creator's name, for "follow NAME for more" at the end (empty: no closing line). */
  creator: string;
  /** End every edit with "follow the creator for more". */
  follow: boolean;
  /** Narration of an auto reel: the creator's cloned voice, none (text on screen), or a script to record. */
  narration: 'mine' | 'none' | 'record';
  /** How much faster than the speech engine's pace the narration plays (1 = as spoken; pitch kept). */
  tempo: number;
  /** Music under an edit that has none: composed for it, the studio's beat, or none. */
  music: 'compose' | 'beat' | 'none';
  /** Flash cuts, animated stickers, swishes and clicks: all of it, a light touch (calm content), or none. */
  fx: 'full' | 'light' | 'off';
  /** Words that land (server/pro/landing.ts) on the strongest build-up of a video, when it has one. */
  landing: boolean;
  /** Ready animations (server/pro/animPick.ts) where a number, a list or a comparison is said. */
  anims: boolean;
  /** The default brand kit's logo on every edit. */
  logo: boolean;
  /** Short rules the creator gave about their edits, read by every planner (newest last). */
  notes: string[];
  /** How the speech engine must say (or avoid) words: `say` replaces `word` in narration; empty `say` = never say it. */
  pronounce: { word: string; say: string; why?: string }[];
  updatedAt?: string;
}

/**
 * The defaults: what makes a short-form edit work, learned from the creator who built the studio (see
 * docs/auto-edit-taste.md). Every creator starts here and changes what they like.
 */
export const DEFAULT_TASTE: Taste = {
  creator: '',
  follow: true,
  narration: 'mine',
  tempo: 1.18,
  music: 'compose',
  fx: 'full',
  landing: true,
  anims: true,
  logo: true,
  notes: [
    'The hook hits people in the gut: a pattern interrupt, a real feeling (missing out, being left behind, disbelief, money, status), a true number, one line on why it hurts, and an open loop closed near the end. Never open by announcing a topic ("X announced Y", "I was at Z").',
    'Keep curiosity to the last second: weave the information through the experience, a payoff every 20-30 seconds, never all of it at the end.',
    'Make people feel the experience: the energy in the air, the scale, the luxury, the distances, the crowds.',
    'Every fact is true and said by the right person; never put words someone else said in the creator\'s mouth.',
    'Do not name people in the narration unless everyone there is named; show them instead.',
    'Fast pace: short punchy lines, a new shot every 1-2 seconds, every cut shows something new.',
  ],
  pronounce: [
    { word: 'וגאס', say: '', why: 'The Hebrew engine stresses it ve-GAS; the creator says VEgas. Say "the city" or "the Strip" and show the name.' },
    { word: 'של AWS', say: 'של אמזון', why: 'AWS after "של" blurs into "IWS".' },
  ],
};

const FILE = path.join(DATA, 'pro-taste.json');

export function getTaste(): Taste {
  // A customer's videos start from the plain defaults: never the owner's name, voice, logo or private notes.
  const me = currentMember();
  if (me) return { ...DEFAULT_TASTE, creator: '', follow: false, narration: 'none', logo: !!me.brandId };
  try {
    const t = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    return cleanTaste({ ...DEFAULT_TASTE, ...t });
  } catch {
    return { ...DEFAULT_TASTE };
  }
}

export function cleanTaste(b: any): Taste {
  const str = (v: any, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
  const pick = <T extends string>(v: any, ok: readonly T[], d: T): T => (ok.includes(v) ? v : d);
  return {
    creator: str(b?.creator, 60),
    follow: b?.follow !== false,
    narration: pick(b?.narration, ['mine', 'none', 'record'] as const, DEFAULT_TASTE.narration),
    tempo: Math.max(1, Math.min(1.4, Number(b?.tempo) || DEFAULT_TASTE.tempo)),
    music: pick(b?.music, ['compose', 'beat', 'none'] as const, DEFAULT_TASTE.music),
    fx: pick(b?.fx, ['full', 'light', 'off'] as const, DEFAULT_TASTE.fx),
    landing: b?.landing !== false,
    anims: b?.anims !== false,
    logo: b?.logo !== false,
    notes: (Array.isArray(b?.notes) ? b.notes : DEFAULT_TASTE.notes).map((x: any) => str(x, 400)).filter(Boolean).slice(-40),
    pronounce: (Array.isArray(b?.pronounce) ? b.pronounce : DEFAULT_TASTE.pronounce)
      .map((x: any) => ({ word: str(x?.word, 40), say: str(x?.say, 60), ...(x?.why ? { why: str(x.why, 200) } : {}) }))
      .filter((x: any) => x.word)
      .slice(0, 80),
    updatedAt: b?.updatedAt,
  };
}

export function saveTaste(b: any): Taste {
  const t = { ...cleanTaste({ ...getTaste(), ...b }), updatedAt: new Date().toISOString() };
  fs.writeFileSync(FILE, JSON.stringify(t, null, 1));
  return t;
}

/** Add one note (a rule in the creator's words, or the lesson of a correction). Duplicates are not added twice. */
export function addTasteNote(note: string): Taste {
  const t = getTaste();
  const n = note.replace(/\s+/g, ' ').trim().slice(0, 400);
  if (!n || t.notes.some((x) => x.toLowerCase() === n.toLowerCase())) return t;
  return saveTaste({ notes: [...t.notes, n] });
}

/** The taste as standing rules for a planner's system prompt. */
export function tasteRules(t = getTaste()) {
  const lines = [
    t.notes.length ? `THE CREATOR'S STANDING TASTE (learned from their own notes on earlier edits; follow every one):\n${t.notes.map((n, i) => `${i + 1}. ${n}`).join('\n')}` : '',
    t.pronounce.length
      ? `Words in spoken narration: ${t.pronounce.map((p) => (p.say ? `say "${p.say}" instead of "${p.word}"` : `never say "${p.word}" (${p.why || 'it is mispronounced'}); show it on screen instead`)).join('; ')}.`
      : '',
  ];
  return lines.filter(Boolean).join('\n');
}

/** Apply the pronunciation dictionary to a line about to be spoken (a last guard after the planner). */
export function sayable(text: string, t = getTaste()) {
  let out = text;
  for (const p of t.pronounce) if (p.say) out = out.split(p.word).join(p.say);
  return out;
}
