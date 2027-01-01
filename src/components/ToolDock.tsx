// The simple view's tools: every everyday thing to do to a video, by its everyday name, always on the screen. The name
// opens its panel beside the video, and the view stays as it is. (Until now the simple view offered the assistant
// only: cutting, a title, music and a logo were found in the full editor, which most people never opened.)
import { Bot, Captions, Clapperboard, Film, Gem, Mic, Music, Palette, Scissors, Shapes, Shirt, SlidersHorizontal, Sparkles, Type } from 'lucide-react';
import type { ComponentType } from 'react';
import { useT } from '../i18n';
import { useMe } from '../me';
import { pro } from '../proSlot';
import { useStore } from '../store';
import { Inspector } from './Inspector';
import { LeftPanel } from './LeftPanel';

export const TOOLS: { id: string; icon: ComponentType<{ size?: number }>; he: string; en: string }[] = [
  { id: 'agent', icon: Bot, he: 'לבקש מה-AI', en: 'Ask the AI' },
  { id: 'upgrade', icon: Gem, he: 'שדרוג בצילומים', en: 'Real footage' },
  { id: 'cut', icon: Scissors, he: 'לחתוך', en: 'Cut' },
  { id: 'captions', icon: Captions, he: 'כתוביות', en: 'Captions' },
  { id: 'text', icon: Type, he: 'כותרת', en: 'Title' },
  { id: 'anims', icon: Shapes, he: 'אנימציות', en: 'Animations' },
  { id: 'sounds', icon: Music, he: 'מוזיקה', en: 'Music' },
  { id: 'media', icon: Film, he: 'הקבצים שלי', en: 'My files' },
  { id: 'voice', icon: Mic, he: 'קריינות', en: 'Narration' },
  { id: 'stock', icon: Clapperboard, he: 'צילומים חינם', en: 'Free footage' },
  { id: 'brand', icon: Palette, he: 'לוגו ומיתוג', en: 'Logo and brand' },
  { id: 'light', icon: Shirt, he: 'תאורה ובגדים', en: 'Light, clothes' },
  { id: 'smart', icon: Sparkles, he: 'שיפורים', en: 'Auto fixes' },
];

export function ToolDock({ tool, onTool }: { tool: string; onTool: (id: string) => void }) {
  const { isHe } = useT();
  const chosen = useStore((s) => s.selection.length === 1);
  const owner = useMe((s) => s.owner);
  const tools = TOOLS.filter((x) => (x.id !== 'light' || (owner && pro?.AiEdit)) && (x.id !== 'upgrade' || pro?.Upgrade) && (x.id !== 'anims' || pro?.Anims));
  const items = chosen ? [{ id: 'edit', icon: SlidersHorizontal, he: 'מה שנבחר', en: 'Selected' }, ...tools] : tools;
  const now = tool === 'edit' && !chosen ? 'agent' : tool;
  return (
    <div className="dock">
      {now === 'edit' ? <Inspector /> : <LeftPanel only={now} />}
      <nav className="dock-rail" aria-label={isHe ? 'מה עושים לסרטון' : 'What to do to the video'}>
        {items.map(({ id, icon: Icon, he, en }) => (
          <button key={id} data-track={`tool.${id}`} aria-pressed={now === id} className={now === id ? 'active' : ''} onClick={() => onTool(id)}>
            <Icon size={22} />
            <span>{isHe ? he : en}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
