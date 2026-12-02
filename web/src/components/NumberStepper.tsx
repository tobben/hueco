import { useId } from 'react';

/**
 * Heltal med minus/plus och ett riktigt fält, som en rad i en inställningslista: etikett (och hjälptext) till vänster, väljare till höger
 * (på en smal skärm hamnar väljaren under). Knapparna har tydliga namn för skärmläsare och är minst 44 px.
 * Värdet klampas till [min, max] vid varje ändring.
 */
export function NumberStepper({ label, value, min, max, onChange, hint }: {
  label: string; value: number; min: number; max: number; onChange: (v: number) => void; hint?: string;
}) {
  const id = useId();
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  return (
    <div className="sr">
      <div className="sr-main">
        <label htmlFor={id}>{label}</label>
        {hint && <span className="hint">{hint}</span>}
      </div>
      <div className="stepper">
        <button type="button" aria-label={`Minska: ${label}`} disabled={value <= min} onClick={() => onChange(clamp(value - 1))}>−</button>
        <input id={id} type="number" inputMode="numeric" min={min} max={max} value={value}
          onChange={(e) => { const n = parseInt(e.target.value, 10); if (Number.isFinite(n)) onChange(clamp(n)); }} />
        <button type="button" aria-label={`Öka: ${label}`} disabled={value >= max} onClick={() => onChange(clamp(value + 1))}>+</button>
      </div>
    </div>
  );
}
