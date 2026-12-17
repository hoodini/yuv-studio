// Where this video stands, in the four steps of the work: materials, edit, review, publish. Each step is a button
// that takes you to it, the finished ones carry a tick, and the one to do now is marked. It answers "what do I do
// next?" without the person having to know the editor.
import { Check } from 'lucide-react';
import type { Project } from '../../shared/types';
import { useT } from '../i18n';

const studioMade = /^(VO|SFX|FX|Music|Credit|Logo) · /;

/** What the project already has: the creator's own media (not what the studio made or fetched), and an edit. */
export function progressOf(p: Project) {
  const hasMedia = p.assets.some((a) => (a.kind === 'video' || a.kind === 'image') && !a.alpha && !studioMade.test(a.name));
  const hasEdit = p.tracks.some((t) => t.clips.length > 0);
  return { hasMedia, hasEdit };
}

export function Steps({ project, exported, onMedia, onEdit, onReview, onPublish }: { project: Project; /** Exported or sent to publishing in this visit. */ exported: boolean; onMedia: () => void; onEdit: () => void; onReview: () => void; onPublish: () => void }) {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const { hasMedia, hasEdit } = progressOf(project);
  const steps = [
    { label: L('חומרים', 'Materials'), hint: L('העלאת קליפים, תמונות או הרצאה', 'Upload clips, photos or a talk'), done: hasMedia, go: onMedia },
    { label: L('עריכה', 'Edit'), hint: L('הסטודיו עורך לפי הטעם שלך', 'The studio edits it in your taste'), done: hasEdit, go: onEdit },
    { label: L('צפייה ותיקונים', 'Review and fix'), hint: L('צופים, ומבקשים מהעוזר לתקן', 'Watch it, and ask the assistant to fix'), done: exported, go: onReview },
    { label: L('פרסום', 'Publish'), hint: L('ייצוא ושליחה לרשתות', 'Export and send to the networks'), done: false, go: onPublish },
  ];
  // The step to do now: materials and edit by what exists, then review until it was exported, then publish.
  // A video made from a prompt has no media of its own, so an existing edit counts for both.
  const now = !hasMedia && !hasEdit ? 0 : !hasEdit ? 1 : !exported ? 2 : 3;
  return (
    <ol className="steps" aria-label={L('שלבי העבודה', 'The steps of the work')}>
      {steps.map((s, i) => {
        const done = i < now || s.done;
        return (
          <li key={s.label}>
            <button className={`step${i === now ? ' now' : ''}${done && i !== now ? ' done' : ''}`} onClick={s.go} aria-current={i === now ? 'step' : undefined} title={s.hint}>
              <i aria-hidden="true">{done && i !== now ? <Check size={14} strokeWidth={3} /> : i + 1}</i>
              <span>{s.label}</span>
              <span className="visually-hidden">{done && i !== now ? L(' (הושלם)', ' (done)') : i === now ? L(' (השלב הנוכחי)', ' (current step)') : ''}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
