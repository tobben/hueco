import type { ReactNode } from 'react';

/** Liten etikett. `tone` ger färg men budskapet ska alltid också stå i texten (eller ikonen), aldrig bara i färgen. */
export function Badge({ tone = 'neutral', icon, children, ...rest }: { tone?: 'neutral' | 'accent' | 'good' | 'warn' | 'bad'; icon?: ReactNode; children: ReactNode; 'data-testid'?: string }) {
  return <span className={`badge ${tone}`} {...rest}>{icon}{children}</span>;
}
