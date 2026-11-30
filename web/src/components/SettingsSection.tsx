import { useId, type ReactNode } from 'react';

/**
 * Hopfällbart avsnitt i Inställningar. Rubriken är en h2 som innehåller en riktig knapp (aria-expanded, Enter och
 * Mellanslag, synlig fokusram, minst 44 px hög). Innehållet i ett stängt avsnitt har attributet `hidden`: det går inte
 * att nå med Tab och ligger inte i tillgänglighetsträdet, men finns kvar i DOM så att ifyllda fält inte tappas.
 * Öppet/stängt syns som en pil som vänds (inte bara färg).
 */
export function SettingsSection({ id, title, open, onToggle, children }: {
  id: string; title: string; open: boolean; onToggle: () => void; children: ReactNode;
}) {
  const uid = useId();
  const head = `${uid}-h`;
  const body = `${uid}-b`;
  return (
    <section className="set-sec" id={id} data-testid={`sec-${id}`} data-open={open}>
      <h2 className="set-h">
        <button type="button" className="set-btn" id={head} aria-expanded={open} aria-controls={body} onClick={onToggle}>
          <span>{title}</span>
          <svg className="set-chev" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
        </button>
      </h2>
      <div className="set-body" id={body} role="region" aria-labelledby={head} hidden={!open}>{children}</div>
    </section>
  );
}
