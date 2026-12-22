import { useState } from 'react';

/** Type a clip's speed as any percentage (10–800, any precision); applies on Enter or when leaving the field. */
export function SpeedPercent({ value, onApply }: { value: number; onApply: (speed: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const apply = () => {
    const n = Number(text);
    if (text != null && text.trim() && Number.isFinite(n)) onApply(Math.min(8, Math.max(0.1, n / 100)));
    setText(null);
  };
  return (
    <label className="speed-pct" dir="ltr" onPointerDown={(e) => e.stopPropagation()}>
      <input type="number" inputMode="decimal" min={10} max={800} step="any" value={text ?? Math.round(value * 10000) / 100} onChange={(e) => setText(e.target.value)} onBlur={apply} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
      <span>%</span>
    </label>
  );
}
