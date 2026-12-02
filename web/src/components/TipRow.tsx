import { useId, useState, type ReactNode } from 'react';
import { Icon, type IconName } from '../ui';

/**
 * Varv 4C: tips och påminnelser (e-postbekräftelse, hemskärm) är en kompakt rad, inte ett helt kort. Raden är en knapp (`aria-expanded`)
 * som fäller ut detaljerna; krysset avfärdar. Samma komponent för båda, så att de ser likadana ut och tar lika lite plats (56 px) tills man vill veta mer.
 * `forceOpen` håller raden utfälld (till exempel när ett svar eller ett fel ska synas).
 */
export function TipRow({ icon, title, tone = 'calm', label, testId, className, onDismiss, dismissLabel = 'Dölj', forceOpen = false, defaultOpen = false, children }: {
  icon: IconName; title: string; tone?: 'calm' | 'mail'; label: string; testId?: string; className?: string;
  onDismiss?: () => void; dismissLabel?: string; forceOpen?: boolean; defaultOpen?: boolean; children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  const shown = open || forceOpen;
  return (
    <div className={`tip tiprow ${tone} verify${shown ? ' open' : ''}${className ? ' ' + className : ''}`} role="region" aria-label={label} data-testid={testId}>
      <div className="tiprow-head">
        <button type="button" className="tiprow-btn" aria-expanded={shown} aria-controls={id} onClick={() => setOpen(!shown)}>
          <span className="tip-ico"><Icon name={icon} /></span>
          <span className="tip-t">{title}</span>
          <span className="tiprow-chev" aria-hidden="true"><Icon name="chevron-down" /></span>
        </button>
        {onDismiss && <button type="button" className="tip-x" onClick={onDismiss} aria-label={dismissLabel}><Icon name="close" /></button>}
      </div>
      <div className="tip-body tiprow-body" id={id} hidden={!shown}>{children}</div>
    </div>
  );
}
