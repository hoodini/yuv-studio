// The simple view's strip under the video: the video as a row of scenes, each with what is said in it. A scene is
// what a person thinks in ("the bit about the keynote"), where the full timeline shows 80 clips on 9 tracks.
// Clicking a scene jumps to it; the tools of the chosen scene hand a request, already scoped to its seconds, to the
// assistant beside the video, who edits the timeline. The full timeline is one button away.
import { nameDir } from '../../shared/names';
import { useMemo, useState } from 'react';
import { Layers, Pencil, Replace, Scissors, Trash2 } from 'lucide-react';
import { cutRange, updateClip } from '../../shared/ops';
import type { Project } from '../../shared/types';
import { projectDuration } from '../../shared/types';
import { useT } from '../i18n';
import { playback, usePlayhead } from '../playback';
import { useStore } from '../store';

export interface Scene {
  start: number;
  end: number;
  text: string;
  /** The captions shown during the scene (their clip ids), for editing its words in place. */
  caps: string[];
}

/** Put text in the assistant's box (and focus it); `send` sends it at once. */
export function askAssistant(text: string, send = false) {
  window.dispatchEvent(new CustomEvent('studio-ask', { detail: { text, send } }));
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/**
 * The scenes of a project: the narration lines when it has narration (an auto edit), else its captions grouped into
 * sentences, else the clips of its main video track (merged so none is a blink).
 */
export function scenesOf(p: Project): Scene[] {
  const clips = p.tracks.flatMap((t) => t.clips);
  const caps = clips.filter((c) => c.type === 'caption').sort((a, b) => a.start - b.start);
  // A caption belongs to the scene its middle falls in: by overlap, the word on a boundary showed in both cards.
  const within = (c: { start: number; duration: number }, a: number, b: number) => c.start + c.duration / 2 >= a && c.start + c.duration / 2 < b;
  const said = (a: number, b: number) =>
    caps
      .filter((c) => within(c, a, b))
      .map((c) => (c as any).text || '')
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  const name = new Map(p.assets.map((a) => [a.id, a.name]));
  const out: Omit<Scene, 'caps'>[] = [];
  const vo = clips.filter((c) => c.assetId && (name.get(c.assetId) || '').startsWith('VO · ')).sort((a, b) => a.start - b.start);
  if (vo.length >= 3) {
    let at = 0;
    for (const c of vo) {
      // What plays between two narration lines (a soundbite, a title) is a scene too.
      if (c.start - at > 1.5) out.push({ start: at, end: c.start, text: said(at, c.start) });
      out.push({ start: c.start, end: c.start + c.duration, text: said(c.start, c.start + c.duration) });
      at = c.start + c.duration;
    }
  } else if (caps.length >= 3) {
    let cur = null as Omit<Scene, 'caps'> | null;
    for (const c of caps) {
      const t = String((c as any).text || '').trim();
      if (cur && (c.start - cur.end > 0.7 || cur.end - cur.start > 8)) {
        out.push(cur);
        cur = null;
      }
      cur = cur ? { start: cur.start, end: c.start + c.duration, text: `${cur.text} ${t}` } : { start: c.start, end: c.start + c.duration, text: t };
      if (/[.?!]$/.test(t)) {
        out.push(cur);
        cur = null;
      }
    }
    if (cur) out.push(cur);
  } else {
    const main = [...p.tracks].filter((t) => t.kind === 'video').sort((a, b) => b.clips.reduce((s, c) => s + c.duration, 0) - a.clips.reduce((s, c) => s + c.duration, 0))[0];
    let cur = null as Omit<Scene, 'caps'> | null;
    for (const c of [...(main?.clips || [])].sort((a, b) => a.start - b.start)) {
      const label = c.name || (c.assetId && name.get(c.assetId)) || '';
      if (cur && cur.end - cur.start < 4) cur = { start: cur.start, end: c.start + c.duration, text: cur.text };
      else {
        if (cur) out.push(cur);
        cur = { start: c.start, end: c.start + c.duration, text: label };
      }
    }
    if (cur) out.push(cur);
  }
  return out
    .filter((s) => s.end - s.start > 0.2)
    .slice(0, 80)
    .map((s) => ({ ...s, caps: caps.filter((c) => within(c, s.start, s.end + 0.001)).map((c) => c.id) }));
}

export function ScenesStrip({ onFull }: { onFull: () => void }) {
  const project = useStore((s) => s.project)!;
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const scenes = useMemo(() => scenesOf(project), [project]);
  const now = usePlayhead();
  const total = projectDuration(project);
  const playing = scenes.findIndex((s) => now >= s.start - 0.01 && now < s.end);
  const [picked, setPicked] = useState(-1);
  /** The chosen scene's words are open for editing, right here. */
  const [editing, setEditing] = useState(false);
  const sel = scenes[picked] ? picked : -1;
  const s = scenes[sel];
  const where = s ? L(`בסצנה שבין ${clock(s.start)} ל-${clock(s.end)}${s.text ? ` ("${s.text.slice(0, 60)}")` : ''}: `, `In the scene from ${clock(s.start)} to ${clock(s.end)}${s.text ? ` ("${s.text.slice(0, 60)}")` : ''}: `) : '';

  return (
    <section className="scenes" aria-label={L('הסצנות של הסרטון', 'The scenes of the video')}>
      <div className="scenes-bar">
        {s ? (
          <>
            <b>{L('הסצנה שנבחרה:', 'The chosen scene:')}</b>
            <button className="pill" aria-expanded={editing} onClick={() => (s.caps.length ? setEditing(!editing) : askAssistant(where + L('שנה את הטקסט ל', 'change the text to ')))}>
              <Pencil size={16} /> {L('שינוי הטקסט', 'Change the text')}
            </button>
            <button
              className="pill"
              onClick={() => {
                // Done at once, with no AI: the scene's seconds are cut from every layer and the gap closes.
                useStore.getState().edit((p) => void cutRange(p, s.start, s.end));
                useStore.getState().notify(L('הסצנה נמחקה. Ctrl+Z מחזיר אותה.', 'The scene was deleted. Ctrl+Z brings it back.'));
                setPicked(-1);
                setEditing(false);
              }}
            >
              <Trash2 size={16} /> {L('מחיקה', 'Delete')}
            </button>
            <span className="scenes-ask">{L('בקשה מהעוזר:', 'Ask the assistant:')}</span>
            <button className="pill" title={L('נכתבת בקשה בתיבה של העוזר, ואתם שולחים אותה', 'Writes a request in the assistant box for you to send')} onClick={() => askAssistant(where + L('החלף את הצילום ב', 'replace the footage with '))}>
              <Replace size={16} /> {L('החלפת הצילום', 'Replace the footage')}
            </button>
            <button className="pill" title={L('נכתבת בקשה בתיבה של העוזר, ואתם שולחים אותה', 'Writes a request in the assistant box for you to send')} onClick={() => askAssistant(where + L('קצר אותה בלי לחתוך משפט באמצע.', 'make it shorter without cutting a sentence in the middle.'))}>
              <Scissors size={16} /> {L('קיצור', 'Shorten')}
            </button>
          </>
        ) : (
          <span className="hint">{scenes.length ? L('לחצו על סצנה כדי לקפוץ אליה ולערוך אותה.', 'Click a scene to jump to it and edit it.') : L('עוד אין סצנות: העלו חומרים או כתבו לעוזר מה ליצור.', 'No scenes yet: upload footage or tell the assistant what to make.')}</span>
        )}
        <span className="tool-spacer" />
        <button className="pill" onClick={onFull} title={L('כל השכבות, הקליפים והכלים', 'Every track, clip and tool')}>
          <Layers size={16} /> {L('ציר זמן מלא', 'Full timeline')}
        </button>
      </div>
      {s && editing && (
        // The scene's own words, each caption in its box: typing changes the video at once (Ctrl+Z undoes it).
        <div className="scenes-edit">
          {s.caps.map((id) => {
            const cap = project.tracks.flatMap((t) => t.clips).find((c) => c.id === id);
            return cap ? <input key={id} className="text-input" dir={nameDir(cap.text || '')} aria-label={L('טקסט הכתובית', 'Caption text')} value={cap.text || ''} onFocus={() => useStore.getState().checkpoint()} onChange={(e) => useStore.getState().edit((p) => void updateClip(p, id, { text: e.target.value }), true)} /> : null;
          })}
          <button className="pill" onClick={() => setEditing(false)}>
            {L('סיום', 'Done')}
          </button>
        </div>
      )}
      {total > 0 && (
        // Where we are in the video, and a way to move there: the simple view had no bar to drag.
        <label className="scenes-seek" dir="ltr">
          <span>{clock(now)}</span>
          <input type="range" min={0} max={total} step={0.05} value={Math.min(now, total)} onChange={(e) => (playback.pause(), playback.seek(Number(e.target.value)))} aria-label={L('המיקום בסרטון', 'Position in the video')} aria-valuetext={`${clock(now)} / ${clock(total)}`} />
          <span>{clock(total)}</span>
        </label>
      )}
      {/* Time runs left to right in Hebrew too (media timelines are not mirrored); the text inside stays right to left. */}
      <div className="scenes-row" dir="ltr" role="listbox" aria-label={L('סצנות לפי סדר הזמן', 'Scenes in time order')}>
        {scenes.map((x, i) => (
          <button
            key={`${x.start}-${i}`}
            role="option"
            aria-selected={i === sel}
            className={`scene${i === sel ? ' sel' : ''}${i === playing ? ' playing' : ''}`}
            dir={isHe ? 'rtl' : 'ltr'}
            onClick={() => {
              setPicked(i);
              setEditing(false);
              playback.seek(x.start + 0.05);
            }}
          >
            <b dir="ltr">
              {clock(x.start)} · {Math.max(1, Math.round(x.end - x.start))}
              {L(' ש׳', 's')}
            </b>
            <span dir={nameDir(x.text || L('(בלי דיבור)', ''))}>{x.text || L('(בלי דיבור)', '(no speech)')}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
