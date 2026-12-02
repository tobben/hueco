import type { CSSProperties } from 'react';

/**
 * Laddningsplats i stället för en tom yta. Ge den samma mått som innehållet den ersätter (annars hoppar sidan, CLS).
 * Skelettet är dekorativt: förklara laddningen med ett `role="status"` med text (gärna `sr-only`) i närheten.
 * Skimmer bara när rörelse är tillåten.
 */
export function Skeleton({ w, h = 16, r, style, className }: { w?: number | string; h?: number | string; r?: number | string; style?: CSSProperties; className?: string }) {
  return <span className={`skeleton${className ? ' ' + className : ''}`} aria-hidden="true" style={{ width: w, height: h, borderRadius: r, ...style }} />;
}
