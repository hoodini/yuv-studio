// PRO: Google Photos in the editor's media tab (and the phone's new-video screen). The same picker as the auto reel:
// pick in Google's window, every pick shows as a sharp tile, and each one downloads straight from Google into the
// open project (two at a time) with its own progress ring. Done tiles leave the tray once the media list has them.
import { useEffect, useRef, useState } from 'react';
import type { Job } from '../../shared/types';
import { useT } from '../i18n';
import { useStore } from '../store';
import { type GPick, GooglePhotosPick, gThumb } from './GooglePhotos';
import { type Item, MediaTray, post, StudioError, waitJob } from './ReelMedia';
import './reel.css';

export function GooglePhotosImport({ projectId, onImported }: { projectId?: string; onImported?: (assetIds: string[]) => void }) {
  const { isHe } = useT();
  const storeId = useStore((s) => s.project?.id);
  const pid = projectId || storeId || '';
  const [items, setState] = useState<Item[]>([]);
  const ref = useRef<Item[]>([]);
  const set = (fn: (cur: Item[]) => Item[]) => {
    ref.current = fn(ref.current);
    setState(ref.current);
  };
  const patch = (key: string, p: Partial<Item>) => set((cur) => cur.map((i) => (i.key === key ? { ...i, ...p } : i)));
  const ctrl = useRef(new AbortController());
  const sessions = useRef(new Set<string>());
  const since = useRef(0);
  const got = useRef<string[]>([]);

  useEffect(() => {
    if (ctrl.current.signal.aborted) ctrl.current = new AbortController();
    return () => ctrl.current.abort();
  }, []);

  const closeSessions = () => {
    for (const s of sessions.current) void fetch(`/api/pro/gphotos/sessions/${encodeURIComponent(s)}`, { method: 'DELETE' }).catch(() => {});
    sessions.current.clear();
  };

  /** Everything picked is in (or failed): refresh the project, report, and clear the finished tiles. */
  const settle = () => {
    const cur = ref.current;
    if (cur.some((i) => i.state === 'busy' || i.state === 'wait')) return;
    since.current = 0;
    if (got.current.length) {
      void useStore.getState().reload().catch(() => {});
      onImported?.(got.current);
      got.current = [];
    }
    if (!cur.some((i) => i.state === 'error')) closeSessions();
    setTimeout(() => set((c) => c.filter((i) => i.state !== 'done')), 1800);
  };

  const start = async (it: Item) => {
    if (!since.current) since.current = performance.now();
    patch(it.key, { state: 'busy', progress: 0, error: undefined });
    try {
      if (!it.gp?.ready) throw new Error(isHe ? 'גוגל עוד מעבדים את הסרטון הזה. נסו שוב בעוד כמה דקות.' : 'Google is still processing this video. Try again in a few minutes.');
      const job = await post<Job>(`/api/projects/${pid}/pro/gphotos/import-item`, { sessionId: it.gp.sid, itemId: it.gp.id });
      const end = await waitJob(job.id, (j) => patch(it.key, { progress: j.progress }), ctrl.current.signal);
      if (end.status === 'error') throw new StudioError(end.error || 'failed', `import ${it.name}: ${end.error || ''}`);
      got.current.push(end.result?.asset);
      // The media list shows it as soon as it lands, not only when the whole pick is done.
      void useStore.getState().reload().catch(() => {});
      patch(it.key, { state: 'done', progress: 1, assetId: end.result?.asset });
    } catch (e: any) {
      if (ctrl.current.signal.aborted) return;
      patch(it.key, { state: 'error', error: String(e.message || e) });
    } finally {
      pump();
      settle();
    }
  };
  const pump = () => {
    let busy = ref.current.filter((i) => i.state === 'busy').length;
    for (const i of ref.current) if (i.state === 'wait' && busy < 2) (busy++, void start(i));
  };

  const add = (g: GPick) => {
    sessions.current.add(g.sessionId);
    const fresh: Item[] = g.items
      .filter((x) => !ref.current.some((c) => c.gp?.id === x.id))
      .map((x) => ({
        key: `g${x.id}`,
        src: 'google',
        kind: x.video ? 'video' : 'image',
        name: x.name || (x.video ? 'video' : 'photo'),
        size: 0,
        thumb: gThumb(g.sessionId, x.id, 140),
        full: gThumb(g.sessionId, x.id, 900),
        gp: { sid: g.sessionId, id: x.id, ready: x.ready },
        state: 'wait',
        progress: 0,
      }));
    set((cur) => [...cur, ...fresh]);
    pump();
  };

  if (!pid) return null;
  return (
    <div className="gp-import">
      <GooglePhotosPick he={isHe} onPicked={add} />
      <MediaTray
        items={items}
        he={isHe}
        since={since.current}
        onRetry={(k) => (patch(k, { state: 'wait', progress: 0, error: undefined }), pump())}
        onRemove={(k) => set((cur) => cur.filter((i) => i.key !== k || i.state === 'busy'))}
      />
    </div>
  );
}
