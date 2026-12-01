import { HOW_WE_COUNT_ERRORS_NOTE, HOW_WE_COUNT_FOOT, HOW_WE_COUNT_ROWS, HOW_WE_COUNT_TITLE } from '../lib/accuracy';

/** Själva förklaringen av rätt, nästan och fel (ADR 0020), utan ram. Veckorapportens egen "Så räknar vi" bygger in den. */
export function HowWeCountBody({ errors = false }: { errors?: boolean }) {
  return (
    <>
      <dl lang="sv" className="how-dl">
        {HOW_WE_COUNT_ROWS.map((r) => (
          <div key={r.label}>
            <dt>{r.label}</dt>
            <dd>{r.text}</dd>
          </div>
        ))}
      </dl>
      <p>{HOW_WE_COUNT_FOOT}</p>
      {errors && <p>{HOW_WE_COUNT_ERRORS_NOTE}</p>}
    </>
  );
}

/**
 * "Så räknar vi" (ADR 0020): en fällbar förklaring, gemensam för Svaga punkter och Dina vanligaste fel (Veckorapporten har sin egen med samma innehåll).
 * Native details, så tangentbord och VoiceOver sköter öppna och stänga; summary är minst 44 px och inget kräver hover.
 */
export function HowWeCount({ testid = 'how-we-count', errors = false }: { testid?: string; errors?: boolean }) {
  return (
    <details className="wk-how" data-testid={testid}>
      <summary>{HOW_WE_COUNT_TITLE}</summary>
      <HowWeCountBody errors={errors} />
    </details>
  );
}
