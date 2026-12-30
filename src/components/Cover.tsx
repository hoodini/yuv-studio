// The cover of the open video: a picture and a title, ready at once, changed with a tap. For a portrait made by an image
// model there is a request ready to copy, and the picture that comes back is kept here too.
import { Check, Copy, Download, ImagePlus, Loader2, RefreshCw, Sparkles, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { COVER_TEMPLATES, coverPrompt } from '../../shared/cover';
import type { Shape } from '../../shared/shape';
import { copyText } from '../clipboard';
import { useT } from '../i18n';
import { flushSave, useStore } from '../store';
import { CopyForAgent } from './CopyForAgent';
import { ErrorNote } from './ErrorNote';

interface Made {
  url: string;
  pre: string;
  main: string;
  template: string;
  at?: number;
}
interface Info {
  covers: Partial<Record<Shape, Made>>;
  shape: Shape;
  title: { pre: string; main: string };
  usual: { template: string; frame: number };
  own: { plates: { id: string; shape: Shape }[]; request: string } | null;
}
export const openCover = () => window.dispatchEvent(new Event('studio-cover'));
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** Mounted once per screen; opens over whatever is there. */
export function CoverHost() {
  const id = useStore((s) => s.project?.id);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const on = () => setOpen(true);
    window.addEventListener('studio-cover', on);
    return () => window.removeEventListener('studio-cover', on);
  }, []);
  useEffect(() => setOpen(false), [id]);
  return open && id ? <CoverDialog key={id} projectId={id} onClose={() => setOpen(false)} /> : null;
}

function CoverDialog({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const project = useStore((s) => s.project);
  const [info, setInfo] = useState<Info | null>(null);
  const [cover, setCover] = useState<Made | null>(null);
  const [pre, setPre] = useState('');
  const [main, setMain] = useState('');
  const [template, setTemplate] = useState('bold');
  const [busy, setBusy] = useState<'' | 'draw' | 'title' | 'file'>('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState<'' | 'yes' | 'byhand'>('');
  const file = useRef<HTMLInputElement>(null);
  const live = useRef(true);
  const url = `/api/projects/${projectId}/cover`;
  const ask = async (path: string, body?: unknown) => {
    const r = await fetch(url + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || r.statusText);
    return j;
  };
  const run = async (what: 'draw' | 'title' | 'file', fn: () => Promise<void>) => {
    setBusy(what);
    setError('');
    try {
      await fn();
    } catch (e: any) {
      if (live.current) setError(String(e.message || e));
    } finally {
      if (live.current) setBusy('');
    }
  };
  const draw = (t: string, frame: number, words = { pre, main }) =>
    run('draw', async () => {
      const c = await ask('', { ...words, template: t, frame, ui: isHe ? 'he' : 'en' });
      if (!live.current) return;
      setCover(c);
      setPre(c.pre);
      setMain(c.main);
      setTemplate(c.template);
    });
  useEffect(() => {
    live.current = true;
    void run('draw', async () => {
      await flushSave();
      const i: Info = await ask('');
      if (!live.current) return;
      setInfo(i);
      const has = i.covers[i.shape];
      setPre(has?.pre || i.title.pre);
      setMain(has?.main || i.title.main);
      setTemplate(has?.template || i.usual.template);
      if (has) return setCover(has);
      const c = await ask('', { ...i.title, template: i.usual.template, frame: i.usual.frame });
      if (live.current) (setCover(c), setTemplate(c.template));
    });
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => ((live.current = false), window.removeEventListener('keydown', esc));
  }, []);
  const changed = !!cover && (cover.pre !== pre.trim() || cover.main !== main.trim()) && !!(pre.trim() || main.trim());
  const about = (project?.tracks.filter((t) => t.kind === 'caption').flatMap((t) => t.clips.map((c) => c.text || '')).join(' ') || project?.name || '').slice(0, 400);
  const prompt = coverPrompt({ pre: pre.trim(), main: main.trim(), shape: info?.shape || '9:16', about, colors: project?.brand ? [project.brand.colors.primary, project.brand.colors.accent] : undefined });
  const copy = async () => setCopied((await copyText(prompt)) ? 'yes' : 'byhand');
  const upload = (f?: File) =>
    f &&
    run('file', async () => {
      const r = await fetch(`${url}/file?shape=${info?.shape || ''}`, { method: 'PUT', headers: { 'content-type': f.type }, body: f });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || r.statusText);
      if (live.current) setCover({ ...j, pre: pre.trim(), main: main.trim() });
    });
  const save = async () => {
    if (!cover) return;
    const name = decodeURIComponent(cover.url.split('/').pop() || 'cover.jpg');
    // An iPhone saves to Photos only from its own share sheet.
    if (IOS && 'share' in navigator)
      try {
        const f = new File([await (await fetch(cover.url)).blob()], name, { type: 'image/jpeg' });
        if (navigator.canShare?.({ files: [f] })) return await navigator.share({ files: [f] });
      } catch (e: any) {
        if (e?.name === 'AbortError') return;
      }
    const a = document.createElement('a');
    a.href = `${cover.url}?dl=1`;
    a.download = name;
    a.click();
  };
  const templates: [string, string][] = [...(info?.own?.plates.some((p) => p.shape === info.shape) ? [['own', L('עם הפורטרט שלי', 'With my portrait')] as [string, string]] : []), ...COVER_TEMPLATES.map((t) => [t.id, isHe ? t.he : t.en] as [string, string])];
  return (
    <div className="scrim" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog cover-dlg" role="dialog" aria-modal="true" aria-label={L('קאבר', 'Cover')}>
        <header>
          <h2>{L('קאבר לסרטון', 'Cover for the video')}</h2>
          <button className="icon-btn sm" onClick={onClose} aria-label={L('סגירה', 'Close')}>
            <X size={18} />
          </button>
        </header>
        <div className={`cover-pic ${info?.shape === '16:9' ? 'wide' : 'tall'}`} aria-busy={!!busy}>
          {cover && <img src={cover.url} alt={`${cover.pre} ${cover.main}`} />}
          {(busy === 'draw' || busy === 'file') && <Loader2 className="spin" size={28} />}
        </div>
        {error && <ErrorNote error={error} />}
        <div className="cover-title">
          <label>
            <span>{L('השורה הקטנה', 'The small line')}</span>
            <input dir="auto" maxLength={48} value={pre} onChange={(e) => setPre(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void draw(template, cover?.at || 0)} />
          </label>
          <label>
            <span>{L('השורה הגדולה', 'The big line')}</span>
            <input dir="auto" maxLength={48} value={main} onChange={(e) => setMain(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void draw(template, cover?.at || 0)} />
          </label>
        </div>
        <div className="cover-row">
          {changed && (
            <button className="pill strong" disabled={!!busy} onClick={() => void draw(template, cover?.at || 0)}>
              <Check size={18} /> {L('לעדכן את הכותרת', 'Update the title')}
            </button>
          )}
          <button
            className="pill"
            disabled={!!busy}
            onClick={() =>
              void run('title', async () => {
                const t = await ask('/title', { ui: isHe ? 'he' : 'en' });
                await draw(template, cover?.at || 0, t);
              })
            }
          >
            {busy === 'title' ? <Loader2 className="spin" size={18} /> : <Sparkles size={18} />} {L('להציע כותרת', 'Suggest a title')}
          </button>
          <button className="pill" disabled={!!busy || !cover} onClick={() => void draw(template, (cover?.at || 0) + 1)}>
            <RefreshCw size={18} /> {L('תמונה אחרת', 'Another picture')}
          </button>
        </div>
        <div className="dest-chips" role="radiogroup" aria-label={L('עיצוב', 'Look')}>
          {templates.map(([id, name]) => (
            <button key={id} type="button" role="radio" aria-checked={template === id} disabled={!!busy} onClick={() => void draw(id, id === 'own' ? info?.usual.frame || 0 : 0)}>
              {name}
            </button>
          ))}
        </div>
        <button className="cta" disabled={!cover || !!busy} onClick={() => void save()}>
          <Download size={20} /> {IOS ? L('לשמור לתמונות', 'Save to Photos') : L('להוריד את הקאבר', 'Download the cover')}
        </button>
        {info?.own?.request && (
          <section className="cover-ai">
            <h3>{L('פורטרט חדש שלי, במיוחד לסרטון הזה', 'A new portrait of me, for this video')}</h3>
            <CopyForAgent projectId={projectId} request={`${info.own.request}\n${L('הכותרת', 'Title')}: ${pre} / ${main}. ${L('הצורה', 'Shape')}: ${info.shape}.`} />
          </section>
        )}
        <section className="cover-ai">
          <h3>{L('עם מודל תמונות משלכם', 'With an image model of yours')}</h3>
          <p>{L('מעתיקים את הבקשה, מדביקים ב-ChatGPT, ב-Gemini או במודל אחר ומצרפים תמונה שלכם. את מה שיצא מעלים לכאן.', 'Copy the request, paste it in ChatGPT, Gemini or another model with a photo of you, and bring the result back here.')}</p>
          <div className="cover-row">
            <button className="pill" onClick={() => void copy()}>
              {copied === 'yes' ? <Check size={18} /> : <Copy size={18} />} {copied === 'yes' ? L('הועתק', 'Copied') : L('להעתיק את הבקשה', 'Copy the request')}
            </button>
            <button className="pill" disabled={!!busy} onClick={() => file.current?.click()}>
              <ImagePlus size={18} /> {L('להעלות קאבר מוכן', 'Upload a finished cover')}
            </button>
          </div>
          {copied === 'byhand' && <textarea readOnly dir="ltr" rows={5} value={prompt} onFocus={(e) => e.currentTarget.select()} aria-label={L('הבקשה להעתקה', 'The request to copy')} />}
          <input ref={file} type="file" hidden accept="image/png,image/jpeg,image/webp" onChange={(e) => (void upload(e.target.files?.[0]), (e.target.value = ''))} />
        </section>
      </div>
    </div>
  );
}
