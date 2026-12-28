// PRO results: the facts of an edit, read from the project the video came from. These are the choices a creator can
// make again next time, so they are what the results are compared by (insights.ts). Kept with the result, because the
// project can change or be deleted later. Facts only: nothing here is a judgement.
import { clipEnd, projectDuration, type Project } from '../../../shared/types';

export interface EditFacts {
  duration: number;
  /** The first words on screen or spoken (captions), up to about 3 seconds. */
  opening?: string;
  opensWithQuestion?: boolean;
  /** Cuts a minute in the main picture. */
  cutsPerMinute: number;
  captions: boolean;
  /** Pictures or clips laid over the speaker. */
  broll: number;
  /** Clips whose picture moves (keyframes). */
  zooms: number;
  music: boolean;
  sounds: number;
  /** The speaker was sped up. */
  faster: boolean;
  titles: number;
  shape: string;
  brandId?: string;
}

/** A question: it ends with a question mark, or starts with a question word (Hebrew or English). */
export function isQuestion(text: string): boolean {
  const first = text.trim().split(/(?<=[.!?\n])/)[0]?.trim() || '';
  return /\?\s*$/.test(first) || /^(האם|למה|מה|איך|מי|מתי|איפה|כמה|לאן|מדוע|why|what|how|who|when|where|which|did|do|does|is|are|can|should)\s/i.test(first);
}

export function editFacts(p: Project): EditFacts {
  const duration = projectDuration(p);
  const vids = p.tracks.filter((t) => t.kind === 'video' && !t.hidden);
  // The main picture: the video layer that covers the most time. Everything on the other layers is laid over it.
  const covered = (t: (typeof vids)[number]) => t.clips.reduce((s, c) => s + c.duration, 0);
  const main = [...vids].sort((a, b) => covered(b) - covered(a))[0];
  const over = vids.filter((t) => t !== main).flatMap((t) => t.clips);
  const caps = p.tracks.filter((t) => t.kind === 'caption' && !t.hidden).flatMap((t) => t.clips);
  const texts = p.tracks.filter((t) => t.kind === 'text' && !t.hidden).flatMap((t) => t.clips);
  const audio = p.tracks.filter((t) => t.kind === 'audio' && !t.muted).flatMap((t) => t.clips.filter((c) => !c.muted && c.volume > 0));
  const words = (list: typeof caps) =>
    [...list]
      .filter((c) => c.start < 3.2 && c.text)
      .sort((a, b) => a.start - b.start)
      .map((c) => c.text!.trim())
      .join(' ')
      .slice(0, 160);
  const opening = words(caps) || words(texts);
  const mainClips = main?.clips || [];
  return {
    duration: Math.round(duration * 10) / 10,
    ...(opening ? { opening, opensWithQuestion: isQuestion(opening) } : {}),
    cutsPerMinute: duration > 0 ? Math.round((Math.max(0, mainClips.length - 1) / (duration / 60)) * 10) / 10 : 0,
    captions: caps.length > 0,
    broll: over.filter((c) => c.duration < duration * 0.8 && clipEnd(c) > 0.5).length,
    zooms: mainClips.filter((c) => (c.keyframes?.length || 0) > 1).length,
    music: audio.some((c) => c.duration > duration * 0.5),
    sounds: audio.filter((c) => c.duration < 4).length,
    faster: mainClips.some((c) => c.speed > 1.02),
    titles: texts.length,
    shape: p.width > p.height ? '16:9' : p.width === p.height ? '1:1' : '9:16',
    ...(p.brand?.id ? { brandId: p.brand.id } : {}),
  };
}
