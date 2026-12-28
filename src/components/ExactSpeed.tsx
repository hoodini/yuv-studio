// The speed of a clip as a typed percentage, for the speeds the ready buttons and the slider skip (103.5%).
import { useT } from '../i18n';

export function ExactSpeed({ speed, onSet }: { speed: number; onSet: (speed: number) => void }) {
  const { isHe } = useT();
  const now = Math.round(speed * 10000) / 100;
  const label = isHe ? 'מהירות מדויקת באחוזים, מ-10 עד 800' : 'Exact speed in percent, 10 to 800';
  return (
    <span className="exact-speed" dir="ltr">
      <input
        key={now}
        className="text-input"
        type="number"
        inputMode="decimal"
        min={10}
        max={800}
        step="any"
        defaultValue={now}
        aria-label={label}
        title={label}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') e.currentTarget.value = String(now);
          if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
        }}
        onBlur={(e) => {
          const typed = e.currentTarget.valueAsNumber;
          const next = Number.isFinite(typed) ? Math.min(800, Math.max(10, typed)) : now;
          e.currentTarget.value = String(next);
          if (next !== now) onSet(next / 100);
        }}
      />
      %
    </span>
  );
}
