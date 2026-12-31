// Editing commands shared by the toolbar buttons and the keyboard shortcuts.
import { type Fragment, baseTrack, copyClips, deleteLinked, pasteClips } from '../shared/linked';
import { addMediaClip, addTextClip, cutRange, detachAudio, duplicateClip, findClip, removeKeyframes, setClipSpeed, setKeyframe, splitAt } from '../shared/ops';
import type { Clip, Track } from '../shared/types';
import { clipEnd, projectDuration } from '../shared/types';
import { friendly } from '../shared/errors';
import { api } from './api';
import { getDefaultFont } from './customFonts';
import { input, modal } from './dialogs';
import { monitor, playback, timecode } from './playback';
import { flushSave, pickedKfs, useStore } from './store';

const S = () => useStore.getState();

/** Files that were on their way up when the page closed. The browser cannot reopen them: the person picks them again. */
export interface PendingUpload {
  projectId: string;
  names: string[];
  done: number;
}
const PENDING = 'studio.pending';
export const pendingUpload = {
  get(): PendingUpload | null {
    try {
      const v = JSON.parse(localStorage.getItem(PENDING) || 'null');
      return v?.projectId && Array.isArray(v.names) && v.done < v.names.length ? v : null;
    } catch {
      return null;
    }
  },
  set(p: PendingUpload | null) {
    try {
      p ? localStorage.setItem(PENDING, JSON.stringify(p)) : localStorage.removeItem(PENDING);
    } catch {}
  },
};
/** The browser asks before leaving while something is on its way up. */
export function guardLeave() {
  const ask = (e: BeforeUnloadEvent) => (e.preventDefault(), (e.returnValue = ''));
  window.addEventListener('beforeunload', ask);
  return () => window.removeEventListener('beforeunload', ask);
}

/** A subtitle file, by its name: SubRip or WebVTT. */
export const isSubtitleFile = (f: File) => /\.(srt|vtt|sbv)$/i.test(f.name);

/** What was copied. It outlives the project it came from: a title or a caption can be pasted in another one. */
let copied: Fragment | null = null;
const he = () => S().lang === 'he';

export const actions = {
  /** The stage and its controls on the whole screen, or back. */
  toggleFullscreen() {
    if (document.fullscreenElement) return void document.exitFullscreen().catch(() => {});
    void document.getElementById('stage-panel')?.requestFullscreen().catch(() => {});
  },
  /** Delete the keyframes picked on the timeline (Delete / Backspace while one is picked). */
  removeSelectedKeyframe(): boolean {
    const { edit, notify } = S();
    const picked = pickedKfs(S());
    if (!picked.length) return false;
    try {
      edit((p) => picked.forEach((k) => removeKeyframes(p, k.clipId, k.time)));
    } catch (e: any) {
      notify(String(e.message || e));
    }
    S().set({ selectedKf: null, selectedKfs: [] });
    return true;
  },
  split() {
    const { selection, project, edit } = S();
    if (!project) return;
    const t = playback.time;
    const under = (id: string) => project.tracks.some((tr) => tr.clips.some((c) => c.id === id && t > c.start && t < clipEnd(c)));
    const ids = selection.filter(under);
    edit((p) => void splitAt(p, t, ids.length ? ids : undefined));
  },
  remove() {
    const { selection, ripple, linked, edit, select } = S();
    if (!selection.length) return;
    edit((p) => deleteLinked(p, selection, { ripple, link: linked }));
    select([]);
  },
  canPaste: () => !!copied?.pieces.length,
  copy(): boolean {
    const { selection, project, linked, notify } = S();
    if (!project || !selection.length) return false;
    const f = copyClips(project, selection, { link: linked });
    if (!f.pieces.length) return false;
    copied = f;
    const more = f.pieces.length - selection.length;
    notify(more > 0 ? (he() ? `הועתק, עם ${more} כתוביות ופריטים שיושבים עליו. Ctrl+V מדביק בסמן` : `Copied, with ${more} captions and items that sit on it. Ctrl+V pastes at the playhead`) : he() ? 'הועתק. Ctrl+V מדביק בסמן' : 'Copied. Ctrl+V pastes at the playhead');
    return true;
  },
  cut() {
    if (actions.copy()) actions.remove();
  },
  /** Paste at the playhead, or at a time. */
  paste(at?: number) {
    const { edit, select, linked, notify } = S();
    if (!copied) return void notify(he() ? 'עוד לא הועתק כלום. בוחרים קטע ולוחצים Ctrl+C' : 'Nothing was copied yet. Pick a clip and press Ctrl+C');
    const t = at ?? playback.time;
    let ids: string[] = [];
    // Footage goes in where the playhead is, and the playhead goes on to its end: another Ctrl+V continues from there.
    try {
      const f = copied;
      edit((p) => void (ids = pasteClips(p, f, t, { link: linked })));
    } catch (e: any) {
      return void notify(String(e.message || e));
    }
    const p = S().project!;
    const made = ids.flatMap((id) => findClip(p, id)?.clip || []);
    // What sits on the footage goes with it anyway: only the footage itself is picked.
    select(copied.footage && linked ? ids.filter((id) => baseTrack(p)?.clips.some((c) => c.id === id)) : ids);
    if (made.length) (playback.pause(), playback.seek(Math.min(...made.map((c) => c.start)) + copied.duration));
  },
  duplicate() {
    const { selection, project, linked, edit, select } = S();
    if (!project || !selection.length) return;
    const f = copyClips(project, selection, { link: linked });
    let ids: string[] = [];
    if (selection.length === 1 && !f.footage) edit((p) => void (ids = [duplicateClip(p, selection[0]).id]));
    else {
      const end = Math.max(...selection.flatMap((id) => findClip(project, id)?.clip || []).map(clipEnd));
      edit((p) => void (ids = pasteClips(p, f, end, { link: linked })));
    }
    const now = S().project!;
    select(f.footage && linked ? ids.filter((id) => baseTrack(now)?.clips.some((c) => c.id === id)) : ids);
  },
  selectAll() {
    const { project, select } = S();
    if (project) select(project.tracks.flatMap((t) => t.clips.map((c) => c.id)));
  },
  toggleLinked() {
    const linked = !S().linked;
    localStorage.setItem('studio.linked', linked ? '1' : '0');
    S().set({ linked });
    S().notify(linked ? (he() ? 'כתוביות, צלילים וכותרות זזים יחד עם קטע הווידאו שמתחתם' : 'Captions, sounds and titles move with the footage under them') : he() ? 'כל שכבה זזה לבד' : 'Each layer moves on its own');
  },
  mark(which: 'in' | 'out') {
    const t = playback.time;
    S().edit((p) => {
      if (which === 'in') p.markIn = t;
      else p.markOut = t;
      if (p.markIn != null && p.markOut != null && p.markIn > p.markOut) [p.markIn, p.markOut] = [p.markOut, p.markIn];
    });
    // Say what happened: a mark on its own is a thin line that is easy to miss.
    const p = S().project!;
    const he = S().lang === 'he';
    const tc = timecode(t, p.fps);
    const both = p.markIn != null && p.markOut != null;
    S().notify(
      both
        ? he
          ? `טווח מסומן ${timecode(p.markIn!, p.fps)} עד ${timecode(p.markOut!, p.fps)}. X חותך אותו`
          : `Range ${timecode(p.markIn!, p.fps)} to ${timecode(p.markOut!, p.fps)} marked. X cuts it`
        : which === 'in'
          ? he
            ? `התחלת טווח ב-${tc}. עכשיו O או ] בסוף`
            : `Range start at ${tc}. Now O or ] at the end`
          : he
            ? `סוף טווח ב-${tc}. עכשיו I או [ בהתחלה`
            : `Range end at ${tc}. Now I or [ at the start`,
    );
  },
  clearMarks() {
    S().edit((p) => {
      p.markIn = null;
      p.markOut = null;
    });
  },
  cutMarked() {
    const { project, edit, select, notify } = S();
    if (!project) return;
    if (project.markIn != null && project.markOut != null && project.markOut - project.markIn < 1 / project.fps) return void notify(S().lang === 'he' ? 'ההתחלה והסוף באותה נקודה. הזיזו את הסמן בין I ל-O' : 'Start and end are at the same spot. Move the playhead between I and O');
    if (project.markIn == null || project.markOut == null) return void notify(S().lang === 'he' ? 'קודם מסמנים טווח: I או [ בהתחלה, O או ] בסוף' : 'Mark a range first: I or [ at the start, O or ] at the end');
    const a = project.markIn;
    edit((p) => void cutRange(p, p.markIn!, p.markOut!));
    select([]);
    playback.seek(a);
  },
  /** The selected clip, or the top visual clip under the playhead (which then gets selected). */
  target(): { clip: Clip; track: Track } | null {
    const { project, selection, select } = S();
    if (!project) return null;
    for (const track of project.tracks) for (const clip of track.clips) if (clip.id === selection[0]) return { clip, track };
    const t = playback.time;
    for (const track of project.tracks)
      if (track.kind === 'video' || track.kind === 'text')
        for (const clip of track.clips)
          if (t >= clip.start && t < clip.start + clip.duration) {
            select([clip.id]);
            return { clip, track };
          }
    return null;
  },
  /** Add a keyframe at the playhead on the selected clip, or take away the one that is there. */
  toggleKeyframe() {
    const { edit, notify, project } = S();
    const he = S().lang === 'he';
    const hit = actions.target();
    if (!hit || !project) return void notify(he ? 'בחרו קליפ, ואז K מוסיף קי-פריים בסמן' : 'Select a clip, then K adds a keyframe at the playhead');
    const { clip } = hit;
    if (clip.type === 'audio') return void notify(he ? 'לקליפ אודיו אין תנועה. לעוצמה ולהגברה יש ידיות על הקליפ' : 'Audio clips have no motion. Volume and fades have handles on the clip');
    const t = playback.time;
    const half = 0.5 / project.fps;
    if (t < clip.start - half || t > clip.start + clip.duration + half) return void notify(he ? 'הסמן מחוץ לקליפ. הזיזו אותו לתוך הקליפ' : 'The playhead is outside the clip. Move it into the clip');
    const here = clip.keyframes?.some((k) => Math.abs(k.t - (t - clip.start)) <= half);
    edit((p) => void (here ? removeKeyframes(p, clip.id, t) : setKeyframe(p, clip.id, t, {}, 'ease-in-out')));
    const n = (S().project!.tracks.flatMap((tr) => tr.clips).find((c) => c.id === clip.id)?.keyframes || []).length;
    notify(
      here
        ? he
          ? 'הקי-פריים הוסר'
          : 'Keyframe removed'
        : n < 2
          ? he
            ? 'קי-פריים נוסף. הזיזו את הסמן ושנו מיקום או גודל בתצוגה: קי-פריים נוסף ייווצר לבד'
            : 'Keyframe added. Move the playhead and change position or size in the preview: the next keyframe is made for you'
          : he
            ? `קי-פריים נוסף (${n} בקליפ)`
            : `Keyframe added (${n} on the clip)`,
    );
  },
  /** Jump to the selected clip's previous / next keyframe. */
  stepKeyframe(dir: -1 | 1) {
    const hit = actions.target();
    if (!hit?.clip.keyframes?.length) return;
    const local = playback.time - hit.clip.start;
    const ks = hit.clip.keyframes.map((k) => k.t);
    const t = dir < 0 ? [...ks].reverse().find((k) => k < local - 1e-3) : ks.find((k) => k > local + 1e-3);
    if (t != null) (playback.pause(), playback.seek(hit.clip.start + t));
  },
  /** Speed of the selected video / audio clips: slower pushes what follows right, faster pulls it in (with Close gaps). */
  setSpeed(speed: number) {
    const { project, selection, edit, ripple, notify } = S();
    if (!project) return;
    const ids = project.tracks.flatMap((t) => t.clips).filter((c) => selection.includes(c.id) && (c.type === 'video' || c.type === 'audio')).map((c) => c.id);
    if (!ids.length) return void notify(S().lang === 'he' ? 'בחרו קליפ וידאו או אודיו כדי לשנות מהירות' : 'Select a video or audio clip to change its speed');
    edit((p) => ids.forEach((id) => setClipSpeed(p, id, speed, ripple)));
  },
  /** Split the selected video's sound onto an audio layer. */
  detachAudio() {
    const { edit, select, notify } = S();
    const hit = actions.target();
    if (!hit) return void notify(S().lang === 'he' ? 'בחרו קליפ וידאו עם סאונד' : 'Select a video clip with sound');
    let id = '';
    try {
      edit((p) => void (id = detachAudio(p, hit.clip.id).id));
    } catch (e: any) {
      return void notify(String(e.message || e));
    }
    if (id) select([id]);
  },
  addAsset(assetId: string, opts: { broll?: boolean; start?: number; trackId?: string } = {}) {
    const { edit, select } = S();
    let id = '';
    edit((p) => void (id = addMediaClip(p, assetId, opts).id));
    if (id) select([id]);
  },
  addText(preset: string, text: string) {
    const { edit, select } = S();
    let id = '';
    const font = getDefaultFont();
    // the default font is for projects without a brand; a brand's own fonts win
    edit((p) => void (id = addTextClip(p, { preset, text, start: playback.time, ...(font && !p.brand ? { style: { fontFamily: font } } : {}) }).id));
    if (id) select([id]);
  },
  /** Edits that run on the server (they need the files): save first, keep an undo step, then reload. */
  async server<T>(fn: (projectId: string) => Promise<T>): Promise<T | undefined> {
    const { project, checkpoint, reload, notify } = S();
    if (!project) return;
    try {
      await flushSave();
      checkpoint();
      const out = await fn(project.id);
      await reload();
      return out;
    } catch (e: any) {
      notify(String(e.message || e));
    }
  },
  /** Subtitle files (.srt, .vtt, .sbv): each becomes captions on the video at the file's own times. */
  async importSubtitles(files: File[]) {
    const { project, notify, reload } = S();
    if (!project || !files.length) return;
    try {
      await flushSave();
      const had = project.tracks.some((t) => t.kind === 'caption' && t.clips.length > 0);
      const he = S().lang === 'he';
      // Captions already there: ask once whether the file replaces them or is added beside them.
      const replace = had && confirm(he ? 'יש כבר כתוביות בסרטון. אישור: הקובץ יחליף אותן. ביטול: הכתוביות מהקובץ יתווספו לקיימות.' : 'The video already has captions. OK: the file replaces them. Cancel: the file is added to them.');
      let n = 0;
      for (const [i, f] of files.entries()) n += (await api.importCaptions(project.id, await f.text(), replace && i === 0)).imported;
      await reload();
      S().set({ leftTab: 'captions' });
      notify(he ? `נוספו ${n} כתוביות מהקובץ` : `${n} captions added from the file`);
    } catch (e: any) {
      notify(String(e.message || e));
    }
  },
  /** Resolves to how many files came in; the reason of a failure is in `failed` (and shown, unless `quiet`). */
  async upload(all: File[], opts: { quiet?: boolean; /** Carrying on after a reload: what came in before it goes on the timeline too. */ resumed?: boolean } = {}): Promise<{ added: number; failed?: string }> {
    // A subtitle file dropped with (or without) the video goes to the captions, not to the media.
    const subs = all.filter(isSubtitleFile);
    const files = all.filter((f) => !isSubtitleFile(f));
    if (subs.length && !files.length) return await actions.importSubtitles(subs), { added: 0 };
    const { project, notify, reload } = S();
    if (!project || !files.length) return { added: 0 };
    let added = 0;
    let failed: string | undefined;
    const free = guardLeave();
    const names = files.map((f) => f.name);
    pendingUpload.set({ projectId: project.id, names, done: 0 });
    const wasEmpty = projectDuration(project) === 0;
    try {
      await flushSave();
      const ctrl = new AbortController();
      const startedAt = Date.now();
      const base = { index: 0, count: files.length, sent: 0, total: files.reduce((n, f) => n + f.size, 0), startedAt, cancel: () => ctrl.abort() };
      S().set({ upload: { ...base, name: files[0].name } });
      const ids: string[] = [];
      try {
        // One file at a time, so a damaged one does not take the others with it.
        let before = 0;
        for (const [index, file] of files.entries()) {
          try {
            const [a] = await api.upload(project.id, [file], (sent, _t, f) => S().set({ upload: { ...base, name: f.name, index, sent: before + sent } }), ctrl.signal);
            ids.push(a.id);
          } catch (e: any) {
            if (ctrl.signal.aborted) throw e;
            const why = friendly(e, S().lang === 'he').text;
            failed = files.length > 1 ? `${file.name}: ${why}` : why;
          }
          before += file.size;
          pendingUpload.set({ projectId: project.id, names, done: index + 1 });
        }
      } finally {
        S().set({ upload: null });
        added = ids.length;
        // The person may have opened another project while it went up.
        if (added && S().project?.id === project.id) {
          await reload();
          // A first drop goes straight onto the timeline so there is something to cut right away.
          if (wasEmpty) for (const id of opts.resumed ? S().project!.assets.filter((a) => a.kind !== 'audio' || ids.includes(a.id)).map((a) => a.id) : ids) actions.addAsset(id);
        }
      }
      if (subs.length) await actions.importSubtitles(subs);
    } catch (e: any) {
      if (e.message !== 'Cancelled') failed = String(e.message || e);
    } finally {
      free();
      pendingUpload.set(null);
    }
    if (failed && !opts.quiet) notify(failed);
    return { added, failed };
  },
};

/** Choose a clip without a mouse: the next or previous one on its track (dx), or the one at the same time on the
 * track above or below (dy). The playhead goes to it and its name is announced. */
function stepClip(dx: number, dy: number) {
  const p = S().project;
  if (!p) return;
  const rows = p.tracks.map((t) => [...t.clips].sort((a, b) => a.start - b.start)).filter((r) => r.length);
  if (!rows.length) return;
  const at = playback.time;
  const near = (r: Clip[]) => r.find((c) => at >= c.start && at < clipEnd(c)) || r.reduce((a, b) => (Math.abs(b.start - at) < Math.abs(a.start - at) ? b : a));
  const sel = S().selection[0];
  let row = rows.findIndex((r) => r.some((c) => c.id === sel));
  let clip: Clip;
  if (row < 0) clip = near(rows[(row = 0)]);
  else if (dy) clip = near(rows[(row = Math.max(0, Math.min(rows.length - 1, row + dy)))]);
  else {
    const i = rows[row].findIndex((c) => c.id === sel);
    clip = rows[row][Math.max(0, Math.min(rows[row].length - 1, i + dx))];
  }
  S().select([clip.id]);
  playback.pause();
  playback.seek(clip.start);
  const he = S().lang === 'he';
  S().notify(`${he ? 'נבחר' : 'Selected'}: ${clip.text || clip.name || clip.type} · ${timecode(clip.start, p.fps)}`);
}

export function installShortcuts() {
  const onKey = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement;
    // Only fields you type into keep the keys. A slider, checkbox or button that still has focus after a click
    // must not swallow the shortcuts (that made I / O / [ / ] look dead after touching a slider).
    const typing = !!el?.closest?.('textarea, select, [contenteditable]:not([contenteditable="false"])') || (el instanceof HTMLInputElement && !['range', 'checkbox', 'radio', 'color', 'button', 'submit', 'reset', 'file'].includes(el.type));
    if (typing) return;
    // A dialog is open: the keys belong to it (Tab, Enter, Space on its buttons), not to the editor behind it.
    if (modal()) return;
    // A person who reached a control with Tab presses Space or Enter to use it. (After a click the control is
    // blurred, below, so Space still plays.) Arrow keys move inside a group of options.
    const control = el?.closest?.('button, a[href], summary, [role="button"], [role="tab"], [role="switch"], [role="separator"]') || (el instanceof HTMLInputElement && ['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'color'].includes(el.type));
    if (control && (e.code === 'Space' || e.key === 'Enter')) return;
    if (e.key.startsWith('Arrow') && ((el instanceof HTMLInputElement && el.type === 'radio') || el?.closest?.('[role="radiogroup"], [role="tablist"], [role="menu"], [role="listbox"], [role="separator"]'))) return;
    const slider = el instanceof HTMLInputElement && el.type === 'range';
    if (slider && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) return;
    const p = S().project;
    if (!p) return;
    const ctrl = e.ctrlKey || e.metaKey;
    const frame = 1 / p.fps;
    const stepTo = (d: number) => (playback.pause(), playback.seek(Math.round((playback.time + d) * p.fps) / p.fps));
    // Physical keys (e.code), so the shortcuts work the same with a Hebrew keyboard layout.
    const c = e.code;
    if (c === 'Space') playback.toggle();
    else if (ctrl && c === 'KeyZ') e.shiftKey ? S().redo() : S().undo();
    else if (ctrl && c === 'KeyY') S().redo();
    else if (ctrl && c === 'KeyD') actions.duplicate();
    // Text marked on the page is what Ctrl+C is for then.
    else if (ctrl && c === 'KeyC') {
      if (String(getSelection() || '').trim() || !actions.copy()) return;
    } else if (ctrl && c === 'KeyX') actions.cut();
    else if (ctrl && c === 'KeyV') actions.paste();
    else if (ctrl && c === 'KeyA') actions.selectAll();
    else if (e.code === 'KeyS' && !ctrl) actions.split();
    else if (e.key === 'Delete' || e.key === 'Backspace') actions.removeSelectedKeyframe() || actions.remove();
    else if (c === 'KeyF' && !ctrl) actions.toggleFullscreen();
    else if (c === 'KeyM' && !ctrl) monitor.toggleMute();
    else if ((c === 'KeyI' || c === 'BracketLeft') && !ctrl) actions.mark('in');
    else if ((c === 'KeyO' || c === 'BracketRight') && !ctrl) actions.mark('out');
    else if (c === 'KeyX' && e.altKey) actions.clearMarks();
    else if (c === 'KeyX' && !ctrl) actions.cutMarked();
    else if (c === 'KeyK' && !ctrl && !e.shiftKey) actions.toggleKeyframe();
    else if (c === 'KeyK' && e.shiftKey) actions.stepKeyframe(1);
    else if (c === 'KeyJ' && e.shiftKey) actions.stepKeyframe(-1);
    else if (e.altKey && e.key.startsWith('Arrow')) stepClip(e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0, e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0);
    else if (e.key === 'ArrowLeft') stepTo(e.shiftKey ? -1 : -frame);
    else if (e.key === 'ArrowRight') stepTo(e.shiftKey ? 1 : frame);
    else if (e.key === 'Home') playback.toEdge(false);
    else if (e.key === 'End') playback.toEdge(true);
    else if (e.key === 'Escape') document.fullscreenElement ? void document.exitFullscreen().catch(() => {}) : S().selectedKf ? S().set({ selectedKf: null }) : S().select([]);
    else return;
    e.preventDefault();
    // Focus stays where a keyboard user put it; it used to be dropped to the page on every shortcut.
    if (!input.keyboard && el instanceof HTMLElement && el !== document.body && !(el instanceof HTMLInputElement && el.type === 'range')) el.blur();
  };
  // A click leaves focus on the slider, checkbox or button it touched; give the keys back to the editor.
  const onUp = () => {
    const el = document.activeElement;
    if (el instanceof HTMLButtonElement || (el instanceof HTMLInputElement && ['range', 'checkbox', 'radio', 'color'].includes(el.type))) setTimeout(() => el.blur(), 0);
  };
  window.addEventListener('keydown', onKey);
  window.addEventListener('pointerup', onUp);
  return () => (window.removeEventListener('keydown', onKey), window.removeEventListener('pointerup', onUp));
}
