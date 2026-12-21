// PRO: the check before an automatic edit is handed over. What a careful editor looks at before sending, done every
// time, so the creator never has to catch it:
//   - every narration line is transcribed back and compared with what it should say, word by word; a line that came
//     out wrong is spoken again once and the better take kept; what is still off is reported by line and word
//   - nothing runs past the end of the picture (a black ending), the picture has no holes, voices do not overlap
import type { Asset, Project } from '../../shared/types';
import { projectDuration } from '../../shared/types';
import { loadProject, mutate } from '../store';
import { transcribe } from '../transcribe';

// ---------- narration ----------

import { missingWords } from './qaWords';
export { missingWords };

const NIQQUD = /[֑-ׇ]/g;

export interface LineCheck {
  line: number;
  text: string;
  heard: string;
  miss: string[];
  retried: boolean;
}

/**
 * Hear every narration take back. `respeak` makes a new take of a line (spoken and paced like the first); a line with
 * words missing gets one new take, and the one with fewer misses is kept. Returns the takes to use and what is off.
 */
export async function checkNarration(
  takes: { line: number; text: string; shown?: string; asset: Asset }[],
  lang: 'he' | 'en',
  respeak: (line: number, text: string) => Promise<Asset>,
  progress: (done: number, total: number) => void = () => {},
) {
  const hear = async (a: Asset) => (await transcribe(a, lang, () => {}, { force: true })).words.map((w) => w.text.trim()).join(' ');
  const out: { line: number; asset: Asset }[] = [];
  const report: LineCheck[] = [];
  let done = 0;
  const queue = [...takes];
  const worker = async () => {
    for (let t = queue.shift(); t; t = queue.shift()) {
      let asset = t.asset;
      let heard = '';
      let miss: string[] = [];
      let retried = false;
      try {
        heard = await hear(asset);
        miss = missingWords(t.text, heard, t.shown).miss;
        if (miss.length) {
          retried = true;
          const again = await respeak(t.line, t.text);
          const heard2 = await hear(again);
          const miss2 = missingWords(t.text, heard2, t.shown).miss;
          if (miss2.length < miss.length) [asset, heard, miss] = [again, heard2, miss2];
        }
      } catch (e: any) {
        console.error('[qa narration]', t.line, e?.message || e);
      }
      out.push({ line: t.line, asset });
      report.push({ line: t.line, text: t.text.replace(NIQQUD, ''), heard, miss, retried });
      progress(++done, takes.length);
    }
  };
  await Promise.all([worker(), worker()]);
  report.sort((x, y) => x.line - y.line);
  return { takes: out, report };
}

// ---------- the timeline ----------

export interface TimelineCheck {
  /** Where the picture ends. */
  end: number;
  /** Clips trimmed because they ran past the picture (a black ending). */
  trimmed: number;
  /** Holes in the picture longer than a frame: [start, end]. */
  holes: [number, number][];
  /** Narration clips that overlap another. */
  overlaps: number;
}

/** Check (and where it is safe, fix) the timeline of a finished automatic edit. */
export function checkTimeline(projectId: string, origin = 'qa'): TimelineCheck {
  const p = loadProject(projectId);
  const full = (p: Project) => p.tracks.filter((t) => t.kind === 'video' && !t.hidden && !/^(FX|B-roll)$/.test(t.name || ''));
  const pieces = full(p).flatMap((t) => t.clips.map((c) => [c.start, c.start + c.duration] as [number, number])).sort((a, b) => a[0] - b[0]);
  const end = pieces.reduce((m, [, b]) => Math.max(m, b), 0);
  const holes: [number, number][] = [];
  let at = 0;
  const frame = 1 / (p.fps || 30);
  for (const [a, b] of pieces) {
    if (a - at > frame * 1.5) holes.push([Math.round(at * 100) / 100, Math.round(a * 100) / 100]);
    at = Math.max(at, b);
  }
  let trimmed = 0;
  let overlaps = 0;
  if (end > 0 && projectDuration(p) > end + 0.02)
    mutate(
      projectId,
      (d) => {
        for (const t of d.tracks)
          for (const c of t.clips) {
            if (c.start >= end - 0.05) {
              c.duration = 0;
              trimmed++;
            } else if (c.start + c.duration > end + 0.01) {
              c.duration = Math.round((end - c.start) * 1000) / 1000;
              trimmed++;
            }
          }
        for (const t of d.tracks) t.clips = t.clips.filter((c) => c.duration > 0.01);
      },
      origin,
    );
  for (const t of p.tracks.filter((x) => x.kind === 'audio' && /^(narration|voice over|קריינות)$/i.test(x.name || ''))) {
    const cs = [...t.clips].sort((a, b) => a.start - b.start);
    for (let i = 1; i < cs.length; i++) if (cs[i].start < cs[i - 1].start + cs[i - 1].duration - 0.02) overlaps++;
  }
  return { end: Math.round(end * 100) / 100, trimmed, holes, overlaps };
}

/** The check in the creator's language, as notes on the result (only what is worth saying). */
export function qaNotes(tl: TimelineCheck, lines: LineCheck[], M: (he: string, en: string) => string) {
  const notes: string[] = [];
  const fixedLines = lines.filter((l) => l.retried && !l.miss.length).length;
  const off = lines.filter((l) => l.miss.length);
  if (lines.length) notes.push(M(`בדיקת קריינות: ${lines.length} משפטים נשמעו בחזרה${fixedLines ? `, ${fixedLines} הוקלטו מחדש ותוקנו` : ''}${off.length ? '' : ', הכל נשמע נכון'}.`, `Narration check: ${lines.length} lines heard back${fixedLines ? `, ${fixedLines} re-spoken and fixed` : ''}${off.length ? '' : ', all said right'}.`));
  for (const l of off.slice(0, 6)) notes.push(M(`כדאי להקשיב למשפט ${l.line + 1}: נשמע "${l.heard.slice(0, 80)}" (חסר: ${l.miss.join(', ')}).`, `Listen to line ${l.line + 1}: it sounds like "${l.heard.slice(0, 80)}" (missing: ${l.miss.join(', ')}).`));
  if (tl.trimmed) notes.push(M(`${tl.trimmed} פריטים חרגו מסוף התמונה וקוצרו (בלי מסך שחור בסוף).`, `${tl.trimmed} items ran past the picture and were trimmed (no black ending).`));
  if (tl.holes.length) notes.push(M(`יש ${tl.holes.length} חורים בתמונה (${tl.holes.map(([a, b]) => `${a}-${b}`).join(', ')} שניות).`, `The picture has ${tl.holes.length} holes (${tl.holes.map(([a, b]) => `${a}-${b}`).join(', ')} s).`));
  if (tl.overlaps) notes.push(M(`${tl.overlaps} משפטי קריינות חופפים.`, `${tl.overlaps} narration lines overlap.`));
  return notes;
}
