// PRO: marks beside the logo watermark, on the whole video: a social handle with the official logo of the network
// (TikTok, Instagram, YouTube, Facebook, X, WhatsApp, Telegram), and a line of text. Each is drawn once into a sharp
// transparent PNG and becomes one of the project's extra marks (Project.marks, a slot each), with its own corner, size
// and opacity; marks in the same corner stack. The logo, the text and the handle can be used together or alone.
import { BadgeCheck, Loader2, Trash2, Type } from 'lucide-react';
import { useState } from 'react';
import { setMark } from '../../shared/ops';
import type { Watermark } from '../../shared/types';
import { api, clientId } from '../api';
import { loadFonts } from '../fonts';
import { useT } from '../i18n';
import { useStore } from '../store';
import { SOCIAL } from './socialLogos';
import './watermark.css';

type Look = 'pill' | 'clean';
interface Opts {
  text: string;
  platform: string;
  look: Look;
}
const PREF = 'studio.creditMark';
const INSTAGRAM = ['#FEDA75', '#FA7E1E', '#D62976', '#962FBF', '#4F5BD5'];
const hebrew = (s: string) => /[֐-׿؀-ۿ]/.test(s);

/** Draw the mark: an app-style tile with the network's own glyph, and the text beside it (Hebrew reads from the right). */
export async function drawCredit(o: Opts): Promise<HTMLCanvasElement> {
  await loadFonts().catch(() => {});
  await Promise.all(['800 96px Assistant', '700 96px Inter'].map((f) => document.fonts.load(f).catch(() => {})));
  const S = 2; // drawn at twice the size, so it stays sharp at any watermark size
  const tile = 120 * S;
  const pad = o.look === 'pill' ? 26 * S : 8 * S;
  const gap = 26 * S;
  const logo = SOCIAL[o.platform];
  const text = o.text.trim();
  const rtl = hebrew(text);
  const font = `800 ${86 * S}px ${rtl ? 'Assistant' : 'Inter'}, Assistant, sans-serif`;
  const probe = document.createElement('canvas').getContext('2d')!;
  probe.font = font;
  const tw = text ? Math.ceil(probe.measureText(text).width) : 0;
  const w = pad * 2 + (logo ? tile : 0) + (logo && text ? gap : 0) + tw;
  const h = tile + pad * 2;
  const c = document.createElement('canvas');
  c.width = Math.max(2, w);
  c.height = h;
  const g = c.getContext('2d')!;
  if (o.look === 'pill') {
    g.fillStyle = 'rgba(8,8,12,0.58)';
    g.beginPath();
    g.roundRect(0, 0, w, h, h / 2);
    g.fill();
  }
  // Logo first on the reading side: the left for English, the right for Hebrew.
  const tileX = logo ? (rtl ? w - pad - tile : pad) : 0;
  if (logo) {
    const y = pad;
    g.save();
    g.beginPath();
    g.roundRect(tileX, y, tile, tile, tile * 0.24);
    if (o.platform === 'instagram') {
      const gr = g.createLinearGradient(tileX, y + tile, tileX + tile, y);
      INSTAGRAM.forEach((col, i) => gr.addColorStop(i / (INSTAGRAM.length - 1), col));
      g.fillStyle = gr;
    } else g.fillStyle = logo.color;
    g.fill();
    // The black marks (TikTok, X) get a thin light rim so they read on dark video too.
    if (logo.color === '#000000') {
      g.lineWidth = 2 * S;
      g.strokeStyle = 'rgba(255,255,255,0.35)';
      g.stroke();
    }
    const k = (tile * 0.6) / 24;
    g.translate(tileX + tile * 0.2, y + tile * 0.2);
    g.scale(k, k);
    g.fillStyle = '#FFFFFF';
    g.fill(new Path2D(logo.path));
    g.restore();
  }
  if (text) {
    g.font = font;
    g.fillStyle = '#FFFFFF';
    g.textBaseline = 'middle';
    if (o.look === 'clean') {
      g.shadowColor = 'rgba(0,0,0,0.65)';
      g.shadowBlur = 14 * S;
      g.shadowOffsetY = 3 * S;
    }
    const x = logo ? (rtl ? tileX - gap - tw : tileX + tile + gap) : pad;
    g.direction = rtl ? 'rtl' : 'ltr';
    g.textAlign = rtl ? 'right' : 'left';
    g.fillText(text, rtl ? x + tw : x, h / 2 + 4 * S);
  }
  return c;
}

function readPref(slot: Slot): Opts {
  const base: Opts = { text: '', platform: slot === 'social' ? 'instagram' : '', look: 'pill' };
  try {
    const all = JSON.parse(localStorage.getItem(PREF) || '{}');
    // (before the two slots, the one credit was saved flat)
    const mine = all[slot] || (slot === 'social' && all.text !== undefined ? all : {});
    return { ...base, ...mine, ...(slot === 'text' ? { platform: '' } : {}) };
  } catch {
    return base;
  }
}
function savePref(slot: Slot, o: Opts) {
  try {
    const all = JSON.parse(localStorage.getItem(PREF) || '{}');
    localStorage.setItem(PREF, JSON.stringify({ ...(all.text !== undefined && !all.social ? {} : all), [slot]: o }));
  } catch {}
}

type Slot = 'text' | 'social';
const CORNERS: { id: Watermark['corner']; he: string; en: string }[] = [
  { id: 'tl', he: 'למעלה משמאל', en: 'Top left' },
  { id: 'tr', he: 'למעלה מימין', en: 'Top right' },
  { id: 'bl', he: 'למטה משמאל', en: 'Bottom left' },
  { id: 'br', he: 'למטה מימין', en: 'Bottom right' },
];
const op = (projectId: string, name: string, args: any) =>
  fetch(`/api/projects/${projectId}/ops`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-client-id': clientId }, body: JSON.stringify({ op: name, args }) });

/**
 * One extra mark on the whole video, beside the logo: a line of text, or a social handle with the network's logo.
 * Each has its own corner, size and opacity; any of them, all of them, or none.
 */
function MarkMaker({ slot }: { slot: Slot }) {
  const project = useStore((s) => s.project)!;
  const { edit, notify, reload } = useStore.getState();
  const { isHe } = useT();
  const L = (h: string, e: string) => (isHe ? h : e);
  const [o, setO] = useState<Opts>(() => readPref(slot));
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState('');
  const mark = (project.marks || []).find((m) => m.slot === slot);
  const social = slot === 'social';
  const set = (p: Partial<Opts>) => {
    const n = { ...o, ...p };
    setO(n);
    savePref(slot, n);
    void drawCredit(n).then((c) => setPreview(c.toDataURL('image/png')));
  };
  if (!preview && (o.text || o.platform)) void drawCredit(o).then((c) => setPreview(c.toDataURL('image/png')));
  const ready = social ? !!o.platform && !!o.text.trim() : !!o.text.trim();

  const apply = async () => {
    if (!ready) return;
    setBusy(true);
    try {
      const c = await drawCredit(o);
      const blob: Blob = await new Promise((r, j) => c.toBlob((b) => (b ? r(b) : j(new Error('PNG failed'))), 'image/png'));
      const label = (o.text.trim() || 'mark').replace(/[^\w֐-׿@.-]+/g, '_').slice(0, 40);
      const [a] = await api.upload(project.id, [new File([blob], `Credit · ${label}.png`, { type: 'image/png' })]);
      const prev = mark?.assetId;
      await reload();
      // About 5.5% of the frame's short side tall, whatever the text's length.
      const size = Math.min(0.8, Math.max(0.08, (c.width / c.height) * 0.055));
      edit((d) => setMark(d, slot, { assetId: a.id, corner: mark?.corner || (social ? 'br' : 'bl'), size, opacity: mark?.opacity ?? 0.9, margin: mark?.margin ?? 0.04 }));
      // The mark it replaces goes away (only one made here, never an uploaded logo).
      const old = prev && project.assets.find((x) => x.id === prev && x.name.startsWith('Credit · '));
      if (old) void op(project.id, 'remove_asset', { assetId: old.id }).then(() => reload());
      notify(L('החותמת על כל הסרטון. פינה, גודל ושקיפות משנים כאן.', 'The mark is on the whole video. Change its corner, size and opacity here.'));
    } catch (e: any) {
      notify(String(e.message || e));
    } finally {
      setBusy(false);
    }
  };
  const remove = () => {
    const old = mark && project.assets.find((x) => x.id === mark.assetId && x.name.startsWith('Credit · '));
    edit((d) => setMark(d, slot, null));
    if (old) void op(project.id, 'remove_asset', { assetId: old.id }).then(() => reload());
  };

  return (
    <section className="wm-maker">
      <h4>
        {social ? <BadgeCheck size={16} /> : <Type size={16} />} {social ? L('חותמת רשת חברתית', 'Social handle mark') : L('חותמת טקסט', 'Text mark')}
        {mark && <span className="wm-on">{L('מופיעה', 'On')}</span>}
      </h4>
      <input
        className="text-input"
        dir="auto"
        value={o.text}
        maxLength={40}
        onChange={(e) => set({ text: e.target.value })}
        placeholder={social ? L('למשל: ‎@yuv.ai', 'e.g. @yourhandle') : L('למשל: יובל אבידני · YUV.AI', 'e.g. your name or site')}
        aria-label={social ? L('שם החשבון', 'The handle') : L('הטקסט', 'The text')}
      />
      {social && (
        <div className="wm-platforms" role="radiogroup" aria-label={L('רשת', 'Network')}>
          {Object.entries(SOCIAL).map(([id, sv]) => (
            <button key={id} role="radio" aria-checked={o.platform === id} className={`wm-pf${o.platform === id ? ' active' : ''}`} onClick={() => set({ platform: id })} title={sv.label} aria-label={sv.label}>
              <svg viewBox="0 0 24 24" aria-hidden>
                <path d={sv.path} fill={sv.color === '#000000' ? '#fff' : sv.color} />
              </svg>
            </button>
          ))}
        </div>
      )}
      <div className="chip-row">
        <button className={`chip-btn${o.look === 'pill' ? ' active' : ''}`} onClick={() => set({ look: 'pill' })}>
          {L('על רקע כהה', 'On a dark pill')}
        </button>
        <button className={`chip-btn${o.look === 'clean' ? ' active' : ''}`} onClick={() => set({ look: 'clean' })}>
          {L('נקי, עם צל', 'Clean, with a shadow')}
        </button>
      </div>
      {preview && ready && (
        <div className="wm-preview">
          <img src={preview} alt={L('תצוגה מקדימה של החותמת', 'Preview of the mark')} />
        </div>
      )}
      <div className="wm-actions">
        <button className="pill strong wm-apply" onClick={() => void apply()} disabled={busy || !ready}>
          {busy ? <Loader2 size={16} className="spin" /> : social ? <BadgeCheck size={16} /> : <Type size={16} />} {mark ? L('לעדכן', 'Update') : L('להוסיף לכל הסרטון', 'Add to the whole video')}
        </button>
        {mark && (
          <button className="pill" onClick={remove} title={L('להסיר את החותמת', 'Remove the mark')}>
            <Trash2 size={15} /> {L('להסיר', 'Remove')}
          </button>
        )}
      </div>
      {mark && (
        <div className="wm-controls">
          <div className="wm-corners" role="radiogroup" aria-label={L('פינה', 'Corner')}>
            {CORNERS.map((c) => (
              <button key={c.id} role="radio" aria-checked={mark.corner === c.id} className={`wm-corner ${c.id}${mark.corner === c.id ? ' active' : ''}`} onClick={() => edit((d) => setMark(d, slot, { corner: c.id }), true)} title={isHe ? c.he : c.en} aria-label={isHe ? c.he : c.en}>
                <i />
              </button>
            ))}
          </div>
          <label className="wm-slider">
            <span>{L('גודל', 'Size')}</span>
            <input type="range" min={0.06} max={0.8} step={0.01} value={mark.size} onChange={(e) => edit((d) => setMark(d, slot, { size: Number(e.target.value) }), true)} />
          </label>
          <label className="wm-slider">
            <span>{L('שקיפות', 'Opacity')}</span>
            <input type="range" min={0.1} max={1} step={0.05} value={mark.opacity} onChange={(e) => edit((d) => setMark(d, slot, { opacity: Number(e.target.value) }), true)} />
          </label>
        </div>
      )}
    </section>
  );
}

/** The marks beside the logo: a line of text and a social handle, each on its own (the logo is set above). */
export function WatermarkMaker() {
  return (
    <div className="wm-makers">
      <MarkMaker slot="social" />
      <MarkMaker slot="text" />
    </div>
  );
}
