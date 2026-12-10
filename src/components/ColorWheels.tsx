// Lift / gamma / gain colour wheels for the Inspector's Look section. Each wheel steers the three
// RGB channels of one group (out = gain·x^(1/gamma) + lift, shared/geometry.ts); the slider under
// it moves all three together. The numbers live flat on the clip's fx (liftR..gainB).
import { useRef, useState } from 'react';
import { lggOf } from '../../shared/geometry';
import type { Fx } from '../../shared/types';
import { useT } from '../i18n';
import { useStore } from '../store';

const cp = () => useStore.getState().checkpoint();
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

type GroupKey = 'lift' | 'gamma' | 'gain';
interface Group {
  key: GroupKey;
  fields: [keyof Fx, keyof Fx, keyof Fx];
  neutral: number;
  min: number;
  max: number;
  /** Wheel sensitivity: value change per radius of puck travel. */
  k: number;
  /** Range of the master slider around neutral. */
  span: number;
}
const GROUPS: Group[] = [
  { key: 'lift', fields: ['liftR', 'liftG', 'liftB'], neutral: 0, min: -1, max: 1, k: 0.35, span: 0.5 },
  { key: 'gamma', fields: ['gammaR', 'gammaG', 'gammaB'], neutral: 1, min: 0.2, max: 5, k: 0.6, span: 0.8 },
  { key: 'gain', fields: ['gainR', 'gainG', 'gainB'], neutral: 1, min: 0, max: 4, k: 0.6, span: 1 },
];
// Channel directions on the wheel (y up): red top, green lower left, blue lower right.
const PHI = [Math.PI / 2, (7 * Math.PI) / 6, (11 * Math.PI) / 6];
const COS = PHI.map(Math.cos);
const SIN = PHI.map(Math.sin);

/** The group's three values, master offset and puck position, from the clip's fx. */
function state(fx: Fx, g: Group) {
  const v = lggOf(fx)[g.key];
  const d = v.map((x) => x - g.neutral);
  const m = (d[0] + d[1] + d[2]) / 3;
  // exact inverse of v_c = neutral + m + k·(dx·cosφ_c + dy·sinφ_c), since Σcosφ = Σsinφ = 0 and Σcos²φ = 3/2
  const dx = (2 / (3 * g.k)) * d.reduce((s, x, i) => s + (x - m) * COS[i], 0);
  const dy = (2 / (3 * g.k)) * d.reduce((s, x, i) => s + (x - m) * SIN[i], 0);
  return { v, m, dx, dy };
}

function Wheel({ fx, g, onChange }: { fx: Fx; g: Group; onChange: (patch: Partial<Fx>) => void }) {
  const { t } = useT();
  const ref = useRef<HTMLDivElement>(null);
  const { m, dx, dy } = state(fx, g);
  const emit = (m2: number, dx2: number, dy2: number) => {
    const patch: Partial<Fx> = {};
    g.fields.forEach((f, i) => (patch[f] = clamp(g.neutral + m2 + g.k * (dx2 * COS[i] + dy2 * SIN[i]), g.min, g.max) as any));
    onChange(patch);
  };
  const drag = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    let x = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
    let y = (r.top + r.height / 2 - e.clientY) / (r.height / 2);
    const len = Math.hypot(x, y);
    if (len > 1) (x /= len), (y /= len);
    emit(m, x, y);
  };
  return (
    <div className="wheel">
      <div
        ref={ref}
        className="wheel-disc"
        title={t('wheelHint')}
        onDoubleClick={() => emit(0, 0, 0)}
        onPointerDown={(e) => {
          cp();
          e.currentTarget.setPointerCapture(e.pointerId);
          drag(e);
        }}
        onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && drag(e)}
      >
        <div className="wheel-puck" style={{ left: `${50 + dx * 50}%`, top: `${50 - dy * 50}%` }} />
      </div>
      <span className="wheel-label">{t(g.key)}</span>
      <input
        type="range"
        min={-g.span}
        max={g.span}
        step={0.005}
        value={clamp(m, -g.span, g.span)}
        onPointerDown={cp}
        onKeyDown={cp}
        onChange={(e) => emit(Number(e.target.value), dx, dy)}
      />
    </div>
  );
}

export function ColorWheels({ fx, onChange }: { fx: Fx; onChange: (patch: Partial<Fx>) => void }) {
  const { t } = useT();
  const [numbers, setNumbers] = useState(false);
  const graded = GROUPS.some((g) => state(fx, g).v.some((v) => v !== g.neutral));
  return (
    <div className="wheels">
      <div className="wheel-row">
        {GROUPS.map((g) => (
          <Wheel key={g.key} fx={fx} g={g} onChange={onChange} />
        ))}
      </div>
      <div className="chip-row wrap">
        <button className="chip-btn" onClick={() => setNumbers((x) => !x)}>
          {t('numbers')}
        </button>
        {graded && (
          <button className="chip-btn" onClick={() => (cp(), onChange(Object.fromEntries(GROUPS.flatMap((g) => g.fields.map((f) => [f, g.neutral])))))}>
            {t('resetGrade')}
          </button>
        )}
      </div>
      {numbers &&
        GROUPS.map((g) =>
          g.fields.map((f, i) => (
            <label className="slider" key={f}>
              <span>{`${t(g.key)} ${'RGB'[i]}`}</span>
              <input
                type="range"
                min={g.key === 'lift' ? -g.span : g.neutral - g.span}
                max={g.key === 'lift' ? g.span : g.neutral + g.span}
                step={0.005}
                value={clamp(lggOf(fx)[g.key][i], g.min, g.max)}
                onPointerDown={cp}
                onKeyDown={cp}
                onChange={(e) => onChange({ [f]: Number(e.target.value) })}
              />
              <output dir="ltr">{Math.round(lggOf(fx)[g.key][i] * 100) / 100}</output>
            </label>
          )),
        )}
    </div>
  );
}
