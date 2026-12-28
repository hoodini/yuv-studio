// After a reload in the middle of an upload: says what came in and what did not, and takes the missing files again.
import { Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { actions, pendingUpload } from '../actions';
import { useT } from '../i18n';
import { useStore } from '../store';

export function UploadResume({ onOpen }: { /** Open the project the files belong to. */ onOpen: (id: string) => Promise<unknown> }) {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const [p, setP] = useState(pendingUpload.get);
  const uploading = useStore((s) => !!s.upload);
  const input = useRef<HTMLInputElement>(null);
  if (!p || uploading) return null;
  const left = p.names.slice(p.done);
  const drop = () => (pendingUpload.set(null), setP(null));
  return (
    <div className="resume" role="alertdialog" aria-label={L('העלאה שנקטעה', 'An upload that was cut off')}>
      <Upload size={20} aria-hidden="true" />
      <div>
        <b>{p.names.length === 1 ? L('ההעלאה נקטעה באמצע.', 'The upload was cut off.') : p.done ? L(`עלו ${p.done} מתוך ${p.names.length} קבצים.`, `${p.done} of ${p.names.length} files came in.`) : L(`אף אחד מ-${p.names.length} הקבצים לא הספיק לעלות.`, `None of the ${p.names.length} files came in.`)}</b>
        <p dir="auto">
          {L('חסר: ', 'Missing: ')}
          {left.slice(0, 3).join(', ')}
          {left.length > 3 ? L(` ועוד ${left.length - 3}`, ` and ${left.length - 3} more`) : ''}
        </p>
        <div className="err-do">
          <button className="pill strong" onClick={() => input.current?.click()}>
            {L('לבחור אותם ולהמשיך', 'Choose them and carry on')}
          </button>
          <button className="pill" onClick={drop}>
            {L('לא צריך', 'Not needed')}
          </button>
        </div>
      </div>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept="video/*,image/*,audio/*"
        onChange={(e) => {
          // Picked with one that already came in: it is not sent twice.
          const came = p.names.slice(0, p.done);
          const files = [...(e.target.files || [])].filter((f) => !came.includes(f.name));
          e.target.value = '';
          if (!files.length) return;
          drop();
          void onOpen(p.projectId)
            .then(() => actions.upload(files, { resumed: true }))
            .catch((err) => useStore.getState().notify(String(err.message || err)));
        }}
      />
    </div>
  );
}
