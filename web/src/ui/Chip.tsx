import type { ReactNode } from 'react';
import { haptics } from '../platform';

/** Statisk bricka (ord, samling). Serifstil för spanska ord; sätt `lang="es"` på spanska. */
export function Chip({ children, lang, ...rest }: { children: ReactNode; lang?: string; 'data-testid'?: string }) {
  return <span className="chip" lang={lang} {...rest}>{children}</span>;
}

/** Växlare: en tryckbar bricka med `aria-pressed`. Minst 48 px hög. Vald syns med färg, ram och bakgrund. */
export function ToggleChip({ pressed, onToggle, children, ...rest }: { pressed: boolean; onToggle: () => void; children: ReactNode; 'aria-label'?: string; 'data-testid'?: string }) {
  return (
    <button type="button" className="btn-chip" aria-pressed={pressed} onClick={() => { haptics.selection(); onToggle(); }} {...rest}>{children}</button>
  );
}
