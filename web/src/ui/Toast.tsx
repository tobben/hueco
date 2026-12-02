import type { ReactNode } from 'react';
import { Check, Info } from '../components/Icons';

/** Kort besked i flödet (inte en svävande ruta): `role="status"` läses upp utan att ta fokus. `tone` ger ikon + färg. */
export function Toast({ tone = 'neutral', children, ...rest }: { tone?: 'neutral' | 'good' | 'warn'; children: ReactNode; 'data-testid'?: string }) {
  return (
    <div className={`toast ${tone === 'neutral' ? '' : tone}`.trim()} role="status" {...rest}>
      {tone === 'good' ? <Check width={18} height={18} /> : tone === 'warn' ? <Info width={18} height={18} /> : null}
      <span>{children}</span>
    </div>
  );
}
