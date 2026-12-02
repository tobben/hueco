import { useId, type ReactNode } from 'react';
import { Ico, type Icon2CName } from './Icons2C';

/**
 * Hopfällbart avsnitt i Inställningar (iOS-lik grupp med ikon och en rad som sammanfattar innehållet). Rubriken är en h2 som innehåller
 * en riktig knapp (aria-expanded, Enter och Mellanslag, synlig fokusram, minst 44 px hög). Innehållet i ett stängt avsnitt har attributet
 * `hidden`: det går inte att nå med Tab och ligger inte i tillgänglighetsträdet, men finns kvar i DOM så att ifyllda fält inte tappas.
 * Öppet/stängt syns som en pil som vänds (inte bara färg). Sammanfattningen ritas som `::after` (data-summary) så att h2:ans text är bara titeln.
 */
export function SettingsSection({ id, title, icon, summary, open, fixed = false, onToggle, children }: {
  id: string; title: string; icon?: Icon2CName; summary?: string; open: boolean; /** Bred skärm: avsnittet är alltid öppet och rubriken är ingen knapp. */ fixed?: boolean; onToggle: () => void; children: ReactNode;
}) {
  const uid = useId();
  const head = `${uid}-h`;
  const body = `${uid}-b`;
  return (
    <section className="set-sec" id={id} data-testid={`sec-${id}`} data-open={open}>
      <h2 className="set-h">
        {fixed ? (
          <span className="set-btn set-fixed" id={head} data-summary={summary || undefined}>
            {icon && <span className="set-ico" aria-hidden="true"><Ico name={icon} size={20} /></span>}
            <span className="set-title">{title}</span>
          </span>
        ) : (
          <button type="button" className="set-btn" id={head} aria-expanded={open} aria-controls={body} onClick={onToggle} data-summary={summary || undefined}>
            {icon && <span className="set-ico" aria-hidden="true"><Ico name={icon} size={20} /></span>}
            <span className="set-title">{title}</span>
            <svg className="set-chev" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
          </button>
        )}
      </h2>
      <div className="set-body" id={body} role="region" aria-labelledby={head} hidden={!open}>{children}</div>
    </section>
  );
}
