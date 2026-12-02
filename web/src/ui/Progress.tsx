import type { ReactNode } from 'react';

interface A11y { label?: string; labelledBy?: string; valueText?: string }

/** Lodrät räknare utan visuell barstil: delad av stapel och ring. `value` 0–100. */
const aria = (value: number, a: A11y) => ({
  role: 'progressbar' as const, 'aria-label': a.label, 'aria-labelledby': a.labelledBy, 'aria-valuetext': a.valueText, 'aria-valuenow': Math.round(value), 'aria-valuemin': 0, 'aria-valuemax': 100
});

/** Framstegsstapel (10 px, ram med 3:1-kontrast). Fyllnaden animeras med `--d-slow` (inte vid reducerad rörelse). Ge den `label` eller `labelledBy`. */
export function ProgressBar({ value, thin, ...a }: { value: number; thin?: boolean } & A11y) {
  const v = Math.max(0, Math.min(100, value));
  return <div className={`bar${thin ? ' thin' : ''}`} {...aria(v, a)}><div style={{ width: `${v}%` }} /></div>;
}

/**
 * Framstegsring. `size` i px (rund SVG, ej text). `children` hamnar i mitten (siffra eller ikon). Spåret har 3:1-kontrast mot ytan.
 * Utan `label`/`labelledBy` är ringen dekorativ (`aria-hidden`) – använd det när siffran bredvid redan säger allt.
 */
export function ProgressRing({ value, size = 72, stroke = 8, children, ...a }: { value: number; size?: number; stroke?: number; children?: ReactNode } & A11y) {
  const v = Math.max(0, Math.min(100, value));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const decorative = !a.label && !a.labelledBy;
  return (
    <div className="ring" style={{ width: size, height: size }} {...(decorative ? { 'aria-hidden': true } : aria(v, a))}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle className="ring-track" cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} fill="none" />
        <circle className="ring-fill" cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - v / 100)} style={{ '--c': c } as React.CSSProperties} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </svg>
      {children && <div className="ring-mid">{children}</div>}
    </div>
  );
}
