import { AudioLines, Bot, Captions, Clapperboard, Film, FolderOpen, Image as ImageIcon, Images, Layers, Mic, Music, Palette, Play, Plus, Shapes, Sparkles, Trash2, Type, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { brandTitleStyle } from '../../shared/brand';
import { SFX, SFX_GROUPS, TITLE_PRESETS } from '../../shared/presets';
import { drawTextItem } from '../../shared/renderText';
import type { Asset, Clip, TextStyle } from '../../shared/types';
import { actions } from '../actions';
import { api, thumbUrl } from '../api';
import { loadFonts } from '../fonts';
import { useT } from '../i18n';
import { playback } from '../playback';
import { openTool } from '../tools';
import { pro } from '../proSlot';
import { useStore } from '../store';
import { Library } from '../flow/Library';
import { AgentTab } from './AgentTab';
import { BrandTab } from './BrandTab';
import { CaptionsTab } from './CaptionsTab';
import { FontsBox } from './FontsBox';
import { SmartTab } from './SmartTab';
import { StockTab } from './StockTab';
import { CutTab } from './CutTab';
import { VoiceTab } from './VoiceTab';

/** A small live rendering of a text style, drawn with the real renderer. */
export function StylePreview({ style, text, words }: { style: TextStyle; text: string; words?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  // Keyed on the style's content: a parent that builds the style on each render (brand looks) must not redraw, or
  // loading the fonts (which re-renders font pickers) would start the next redraw, forever.
  const key = JSON.stringify(style);
  useEffect(() => {
    let live = true;
    void loadFonts().then(() => {
      const c = ref.current;
      if (!live || !c) return;
      const W = 640;
      const H = 240;
      c.width = W;
      c.height = H;
      const g = c.getContext('2d')!;
      const tokens = text.split(/\s+/);
      const clip = { text, duration: 4, words: words ? tokens.map((w, i) => ({ text: w, t0: i, t1: i + 1 })) : undefined } as Clip;
      const st = { ...style, animIn: 'none', animOut: 'none', maxWidth: 3 } as TextStyle;
      const draw = (scale: number) => drawTextItem(g, { clip, style: st, transform: { x: 0.5, y: 0.5, scale, rotation: 0, opacity: 1 }, track: {} as any }, W, H, 1.5);
      const box = draw(1);
      g.clearRect(0, 0, W, H);
      draw(Math.min(2.4, (W * 0.84) / box.w, (H * 0.6) / box.h));
    });
    return () => void (live = false);
  }, [key, text, words]);
  return <canvas ref={ref} className="style-preview" />;
}

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function MediaTab() {
  const project = useStore((s) => s.project)!;
  const { t, isHe } = useT();
  const [library, setLibrary] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const up = useStore((s) => s.upload);
  const [path, setPath] = useState('');
  const upload = async (files: File[]) => {
    setBusy(true);
    await actions.upload(files);
    setBusy(false);
  };
  // Newest first: what was just uploaded is on top (the project keeps them in the order they came in).
  const assets = project.assets.filter((a) => !a.name.startsWith('SFX · ') && !a.words && !a.anim).reverse();
  return (
    <div className="tab-body">
      <button className="drop" onClick={() => input.current?.click()} disabled={busy}>
        <Upload size={22} />
        <strong>{busy ? (up ? `${Math.round((up.sent / Math.max(1, up.total)) * 100)}%` : '…') : t('upload')}</strong>
        <span>{t('dropHere')}</span>
      </button>
      <input ref={input} type="file" multiple hidden accept="video/*,audio/*,image/*,.mkv,.mov" onChange={(e) => (upload([...(e.target.files || [])]), (e.target.value = ''))} />
      <button className="cut-act" onClick={() => setLibrary(true)}>
        <Images size={22} />
        <span>
          <b>{isHe ? 'מהספרייה שלי' : 'From my library'}</b>
          <small>{isHe ? 'קבצים שכבר העליתי, בלי להעלות שוב' : 'Files I already uploaded, with no second upload'}</small>
        </span>
      </button>
      {library &&
        createPortal(
          <Library
            useLabel={isHe ? 'להוסיף לפרויקט' : 'Add to the project'}
            busy={busy}
            onClose={() => setLibrary(false)}
            onUse={(items) => {
              setBusy(true);
              void actions
                .server(async (id) => {
                  for (const it of items) await api.reuse(id, it);
                  return true;
                })
                .then((ok) => ok && setLibrary(false))
                .finally(() => setBusy(false));
            }}
          />,
          document.body,
        )}
      {pro?.GooglePhotosImport && <pro.GooglePhotosImport />}
      <form
        className="path-row"
        onSubmit={(e) => {
          e.preventDefault();
          const src = path.trim().replace(/^"|"$/g, '');
          if (!src) return;
          setBusy(true);
          void actions
            .server((id) => (/^https?:\/\//i.test(src) ? api.importUrl(id, src) : api.importPath(id, src)))
            .then((a) => a && setPath(''))
            .finally(() => setBusy(false));
        }}
      >
        <FolderOpen size={16} />
        <input dir="ltr" value={path} onChange={(e) => setPath(e.target.value)} placeholder={t('importPath')} aria-label={t('importPath')} />
        <button className="pill sm" type="submit" disabled={!path.trim() || busy}>
          {busy && path.trim() ? '…' : t('import')}
        </button>
      </form>
      {pro?.MediaFilter ? <pro.MediaFilter assets={assets} render={(list) => <AssetList list={list} />} /> : <AssetList list={assets} />}
    </div>
  );
}

/** The media, as rows: drag one to the timeline, or use its buttons. */
function AssetList({ list }: { list: Asset[] }) {
  const project = useStore((s) => s.project)!;
  const { t, isHe } = useT();
  return (
      <div className="asset-list">
        {list.map((a) => {
          const Icon = a.kind === 'video' ? Film : a.kind === 'audio' ? Music : ImageIcon;
          return (
            <div key={a.id} className="asset" draggable onDragStart={(e) => e.dataTransfer.setData('application/x-asset', a.id)}>
              <div className="asset-thumb">{a.kind === 'audio' ? <AudioLines size={22} /> : <img src={thumbUrl(project.id, a.id, 0)} alt="" draggable={false} />}</div>
              <div className="asset-info">
                <strong dir="auto" title={a.name}>
                  {a.name}
                </strong>
                <span dir="ltr">
                  <Icon size={12} /> {a.kind === 'image' ? `${a.width}×${a.height}` : fmt(a.duration)}
                  {a.kind === 'video' && ` · ${a.height}p${a.fps ? ` · ${Math.round(a.fps)}fps` : ''}`}
                  {a.addedAt && ` · ${new Date(a.addedAt).toLocaleDateString(isHe ? 'he-IL' : 'en-US', { day: 'numeric', month: 'numeric' })}`}
                </span>
              </div>
              <div className="asset-actions">
                <button className="mini" title={t('addToTimeline')} aria-label={t('addToTimeline')} onClick={() => actions.addAsset(a.id)}>
                  <Plus size={16} />
                </button>
                {a.kind !== 'audio' && (
                  <button className="mini" title={t('addBroll')} aria-label={t('addBroll')} onClick={() => actions.addAsset(a.id, { broll: true, start: playback.time })}>
                    <Layers size={15} />
                  </button>
                )}
                <button className="mini" title={t('remove')} aria-label={t('remove')} onClick={() => void actions.server((id) => api.op(id, 'remove_asset', { assetId: a.id }))}>
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
  );
}

function TextTab() {
  const { t, isHe } = useT();
  const brand = useStore((s) => s.project?.brand);
  return (
    <div className="tab-body">
      {pro?.WordEffect && <pro.WordEffect />}
      <p className="hint">{brand ? (isHe ? `הכותרות במראה של "${brand.name}"` : `Titles in the look of "${brand.name}"`) : t('titlesHint')}</p>
      <div className="preset-grid">
        {TITLE_PRESETS.map((p) => (
          <button key={p.id} className="preset" onClick={() => actions.addText(p.id, isHe ? p.sampleHe : p.sample)}>
            <StylePreview style={brand ? brandTitleStyle(brand, p.id) : p.style} text={isHe ? p.sampleHe : p.sample} />
            <span>{isHe ? p.labelHe : p.label}</span>
          </button>
        ))}
      </div>
      <FontsBox />
    </div>
  );
}

/** Music, first: people who look for a song open this tab, and it held short effects only. */
function Music2() {
  const { isHe } = useT();
  const L = (he: string, en: string) => (isHe ? he : en);
  const input = useRef<HTMLInputElement>(null);
  return (
    <section className="music-ways">
      <h4>{L('מוזיקה', 'Music')}</h4>
      <button className="cut-act" onClick={() => input.current?.click()}>
        <Upload size={22} />
        <span>
          <b>{L('שיר מהמחשב', 'A song from the computer')}</b>
          <small>{L('נכנס לסרטון מההתחלה', 'Goes into the video from the start')}</small>
        </span>
      </button>
      <button className="cut-act" onClick={() => openTool('stock', 'audio')}>
        <Music size={22} />
        <span>
          <b>{L('מוזיקה חינם', 'Free music')}</b>
          <small>{L('חיפוש במאגר שמותר להשתמש בו', 'Search a library you may use')}</small>
        </span>
      </button>
      <input
        ref={input}
        type="file"
        accept="audio/*"
        hidden
        onChange={async (e) => {
          const files = [...(e.target.files || [])];
          e.target.value = '';
          const was = new Set(useStore.getState().project?.assets.map((a) => a.id));
          const empty = !useStore.getState().project?.tracks.some((x) => x.clips.length);
          if (!files.length || !(await actions.upload(files)).added || empty) return;
          for (const a of useStore.getState().project!.assets) if (!was.has(a.id)) actions.addAsset(a.id, { start: 0 });
        }}
      />
    </section>
  );
}

function SoundsTab() {
  const { t, isHe } = useT();
  const play = (id: string) => void new Audio(`/sfx/${id}.wav`).play().catch(() => {});
  return (
    <div className="tab-body">
      <Music2 />
      <h4>{isHe ? 'אפקטים קצרים' : 'Short effects'}</h4>
      <p className="hint">{t('sfxHint')}</p>
      {SFX_GROUPS.map((g) => (
        <section key={g.id} className="sfx-group">
          <h4>{isHe ? g.labelHe : g.label}</h4>
          <div className="sfx-list">
            {SFX.filter((s) => s.group === g.id).map((s) => (
              <div key={s.id} className="sfx">
                <button className="sfx-play" onClick={() => play(s.id)}>
                  <Play size={14} fill="currentColor" />
                  <span>{isHe ? s.labelHe : s.label}</span>
                </button>
                <button className="mini" aria-label={t('addToTimeline')} title={t('addToTimeline')} onClick={() => void actions.server((id) => api.sfx(id, s.id, playback.time))}>
                  <Plus size={16} />
                </button>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function AnimsTab() {
  return <div className="tab-body">{pro?.Anims && <pro.Anims />}</div>;
}

const TABS = [
  // In the order the work goes: what I have, words on it, sound, more footage, then the look and the automatic tools.
  { id: 'media', icon: Film, C: MediaTab },
  { id: 'captions', icon: Captions, C: CaptionsTab },
  { id: 'text', icon: Type, C: TextTab },
  ...(pro?.Anims ? [{ id: 'anims', icon: Shapes, C: AnimsTab }] : []),
  { id: 'sounds', icon: Music, C: SoundsTab },
  { id: 'voice', icon: Mic, C: VoiceTab },
  { id: 'stock', icon: Clapperboard, C: StockTab },
  { id: 'brand', icon: Palette, C: BrandTab },
  { id: 'smart', icon: Sparkles, C: SmartTab },
  { id: 'agent', icon: Bot, C: AgentTab },
];
/** The light, the clothes and the background: a tool of its own in the simple view, inside the automatic tools in the full editor. */
function LightTab() {
  return <div className="tab-body">{pro?.AiEdit && <pro.AiEdit open />}</div>;
}

/** `only`: show just that tab, with no tab bar (the simple view docks the assistant alone beside the video). */
export function LeftPanel({ only }: { only?: string } = {}) {
  const picked = useStore((s) => s.leftTab);
  const tab = only || picked;
  const setTab = (id: string) => (useStore.getState().set({ leftTab: id }), localStorage.setItem('studio.leftTab', id));
  // the agent tab's chat survives switching tabs: it is hidden, not unmounted
  const { t } = useT();
  // Cutting has its own panel in the simple view; in the full editor it is on the timeline.
  const Body = tab === 'cut' ? CutTab : tab === 'light' ? LightTab : tab === 'upgrade' && pro?.Upgrade ? pro.Upgrade : (TABS.find((x) => x.id === tab) || TABS[0]).C;
  return (
    <aside className={`panel left-panel${only ? ' docked' : ''}`} aria-label={only === 'agent' ? t('agent') : undefined}>
      <div className="tabs" role="tablist" hidden={!!only}>
        {TABS.map(({ id, icon: Icon }) => (
          <button key={id} data-tab={id} role="tab" aria-selected={tab === id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)} title={t(id)}>
            <Icon size={17} />
            <span>{t(id)}</span>
          </button>
        ))}
      </div>
      <div className="tab-host" hidden={tab !== 'agent'}>
        <AgentTab />
      </div>
      {tab !== 'agent' && <Body />}
    </aside>
  );
}
