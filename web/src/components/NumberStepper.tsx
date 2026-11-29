import { useId } from 'react';

/**
 * Heltal med minus/plus och ett riktigt fält. Knapparna har tydliga namn för skärmläsare och är minst 44 px.
 * Värdet klampas till [min, max] vid varje ändring.
 */
export function NumberStepper({ label, value, min, max, onChange, hint }: {
  label: string; value: number; min: number; max: number; onChange: (v: number) => void; hint?: string;
}) {
  const id = useId();
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="stepper">
        <button type="button" aria-label={`Minska: ${label}`} disabled={value <= min} onClick={() => onChange(clamp(value - 1))}>−</button>
        <input id={id} type="number" inputMode="numeric" min={min} max={max} value={value}
          onChange={(e) => { const n = parseInt(e.target.value, 10); if (Number.isFinite(n)) onChange(clamp(n)); }} />
        <button type="button" aria-label={`Öka: ${label}`} disabled={value >= max} onClick={() => onChange(clamp(value + 1))}>+</button>
      </div>
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}
