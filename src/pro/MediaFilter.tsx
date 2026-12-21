// PRO: search, type and order over the media list. The list comes in newest first (upload order); the filter keeps
// the choice per browser, and shows how many of all the files are listed when it narrows them.
import { Search, X } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Asset } from '../../shared/types';
import { useT } from '../i18n';
import './mediafilter.css';

type Kind = 'all' | 'video' | 'audio' | 'image';
type Order = 'new' | 'old' | 'name' | 'long';
const KEY = 'studio.mediaFilter';

export function MediaFilter({ assets, render }: { assets: Asset[]; render: (list: Asset[]) => ReactNode }) {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const saved = (() => {
    try {
      return JSON.parse(localStorage.getItem(KEY) || '{}');
    } catch {
      return {};
    }
  })();
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<Kind>(saved.kind || 'all');
  const [order, setOrder] = useState<Order>(saved.order || 'new');
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ kind, order }));
    } catch {}
  }, [kind, order]);

  const list = useMemo(() => {
    // `assets` is newest first; its index stands in for the date of files from before dates were kept.
    const rank = new Map(assets.map((a, i) => [a.id, i]));
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const out = assets.filter((a) => (kind === 'all' || a.kind === kind) && words.every((w) => a.name.toLowerCase().includes(w)));
    const when = (a: Asset) => (a.addedAt ? Date.parse(a.addedAt) : 0);
    if (order === 'old') out.sort((a, b) => when(a) - when(b) || rank.get(b.id)! - rank.get(a.id)!);
    else if (order === 'name') out.sort((a, b) => a.name.localeCompare(b.name, isHe ? 'he' : 'en', { numeric: true }));
    else if (order === 'long') out.sort((a, b) => (b.duration || 0) - (a.duration || 0));
    else out.sort((a, b) => when(b) - when(a) || rank.get(a.id)! - rank.get(b.id)!);
    return out;
  }, [assets, q, kind, order, isHe]);

  const counts = useMemo(() => {
    const c: Record<Kind, number> = { all: assets.length, video: 0, audio: 0, image: 0 };
    for (const a of assets) c[a.kind as Kind]++;
    return c;
  }, [assets]);
  const kinds: { id: Kind; label: string }[] = [
    { id: 'all', label: L('הכול', 'All') },
    { id: 'video', label: L('וידאו', 'Video') },
    { id: 'audio', label: L('אודיו', 'Audio') },
    { id: 'image', label: L('תמונות', 'Images') },
  ];
  return (
    <>
      {assets.length > 1 && (
        <div className="media-filter">
          <label className="mf-search">
            <Search size={14} />
            <input dir="auto" value={q} onChange={(e) => setQ(e.target.value)} placeholder={L('חיפוש לפי שם', 'Search by name')} aria-label={L('חיפוש לפי שם', 'Search by name')} />
            {q && (
              <button className="mini" onClick={() => setQ('')} aria-label={L('ניקוי', 'Clear')}>
                <X size={13} />
              </button>
            )}
          </label>
          <div className="mf-row">
            <div className="mf-kinds" role="group" aria-label={L('סוג', 'Type')}>
              {kinds
                .filter((k) => k.id === 'all' || counts[k.id])
                .map((k) => (
                  <button key={k.id} className={`chip-btn${kind === k.id ? ' active' : ''}`} aria-pressed={kind === k.id} onClick={() => setKind(k.id)}>
                    {k.label} <small>{counts[k.id]}</small>
                  </button>
                ))}
            </div>
            <select className="mf-order" value={order} onChange={(e) => setOrder(e.target.value as Order)} aria-label={L('סדר', 'Order')}>
              <option value="new">{L('החדשים קודם', 'Newest first')}</option>
              <option value="old">{L('הישנים קודם', 'Oldest first')}</option>
              <option value="name">{L('לפי שם', 'By name')}</option>
              <option value="long">{L('הארוכים קודם', 'Longest first')}</option>
            </select>
          </div>
          {list.length !== assets.length && <p className="hint mf-count">{L(`${list.length} מתוך ${assets.length}`, `${list.length} of ${assets.length}`)}</p>}
        </div>
      )}
      {render(list)}
    </>
  );
}
