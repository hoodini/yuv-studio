// PRO: images for the AI agent. A paperclip by the message box (or paste, or drop an image on it) uploads the images
// into the project's media and shows them as chips; the next message takes them along, so the agent knows their
// asset ids ("add this at the end") and, with a model that sees images, sees them too.
import { Loader2, Paperclip, X } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Asset } from '../../shared/types';
import { api, thumbUrl } from '../api';
import { useT } from '../i18n';
import { useStore } from '../store';
import './agentattach.css';

let list: Asset[] = [];
let busy = 0;
const subs = new Set<() => void>();
const changed = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => (subs.add(f), () => void subs.delete(f));
let snap = { list, busy };
const read = () => (snap.list === list && snap.busy === busy ? snap : (snap = { list, busy }));

export const agentAttachments = {
  count: () => list.length,
  take: () => {
    const p = useStore.getState().project;
    const out = { ids: list.map((a) => a.id), preview: list[0] && p ? thumbUrl(p.id, list[0].id, 0) : '' };
    list = [];
    changed();
    return out;
  },
};

async function add(files: File[]) {
  const images = files.filter((f) => f.type.startsWith('image/')).slice(0, 6);
  const p = useStore.getState().project;
  if (!images.length || !p) return;
  busy++;
  changed();
  try {
    const assets: Asset[] = await api.upload(p.id, images, () => {});
    list = [...list, ...assets.filter((a) => a && a.kind === 'image')].slice(0, 6);
  } catch (e: any) {
    useStore.getState().notify(String(e?.message || e));
  } finally {
    busy--;
    changed();
  }
}

export function AgentAttach({ button }: { button?: boolean }) {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const s = useSyncExternalStore(subscribe, read);
  const input = useRef<HTMLInputElement>(null);
  const project = useStore((x) => x.project);
  const [over, setOver] = useState(false);

  // Paste an image into the message box, or drop one on it.
  useEffect(() => {
    if (!button) return;
    const box = document.querySelector('.agent-input') as HTMLElement | null;
    if (!box) return;
    const paste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
      if (files.length) (e.preventDefault(), void add(files));
    };
    const drag = (e: DragEvent) => {
      if (![...(e.dataTransfer?.items || [])].some((i) => i.kind === 'file' && i.type.startsWith('image/'))) return;
      e.preventDefault();
      e.stopPropagation();
      setOver(e.type === 'dragover');
    };
    const drop = (e: DragEvent) => {
      const files = [...(e.dataTransfer?.files || [])].filter((f) => f.type.startsWith('image/'));
      setOver(false);
      if (!files.length) return;
      e.preventDefault();
      e.stopPropagation();
      void add(files);
    };
    box.addEventListener('paste', paste);
    box.addEventListener('dragover', drag);
    box.addEventListener('dragleave', drag);
    box.addEventListener('drop', drop);
    return () => (box.removeEventListener('paste', paste), box.removeEventListener('dragover', drag), box.removeEventListener('dragleave', drag), box.removeEventListener('drop', drop));
  }, [button]);
  useEffect(() => {
    document.querySelector('.agent-input')?.classList.toggle('attach-over', over);
  }, [over]);

  if (button)
    return (
      <>
        <button className="send-btn attach-btn" onClick={() => input.current?.click()} title={L('צירוף תמונה לסוכן', 'Attach an image for the agent')} aria-label={L('צירוף תמונה לסוכן', 'Attach an image for the agent')}>
          {s.busy ? <Loader2 className="spin" size={16} /> : <Paperclip size={16} />}
        </button>
        <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => (void add([...(e.target.files || [])]), (e.target.value = ''))} />
      </>
    );
  if (!s.list.length || !project) return null;
  return (
    <div className="attach-chips" aria-label={L('תמונות מצורפות', 'Attached images')}>
      {s.list.map((a) => (
        <span key={a.id} className="attach-chip" title={a.name}>
          <img src={thumbUrl(project.id, a.id, 0)} alt="" />
          <button
            className="mini"
            onClick={() => ((list = list.filter((x) => x.id !== a.id)), changed())}
            aria-label={L(`להסיר את ${a.name}`, `Remove ${a.name}`)}
            title={L('להסיר מההודעה (התמונה נשארת במדיה)', 'Remove from the message (the image stays in the media)')}
          >
            <X size={12} />
          </button>
        </span>
      ))}
      <span className="hint">{L('יישלחו עם ההודעה הבאה', 'Go with your next message')}</span>
    </div>
  );
}
