import { MASTERY_STEPS, masteryText } from '../lib/roundResult';

/**
 * "Behärskning" i fyra steg (25/50/75/100 %). Stegen skiljs åt med form och inte bara färg:
 *  - nådd tidigare: fylld (neutral)
 *  - uppnådd nu: fylld med accent och en ram, och texten "+"
 *  - ej nådd: streckad ram utan fyllning
 * `after` saknas när servern ännu inte bekräftat svaret (offline): då visas bara nivån före, och inget gissas.
 */
export function MasteryMeter({ before, after }: { before: number; after?: number }) {
  const level = after ?? before;
  return (
    <div className="mastery">
      <div className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
        <span className="muted" style={{ fontSize: '0.7647rem' }}>Behärskning</span>
        <b style={{ fontSize: '0.7647rem' }} data-testid="mastery-text">
          {after !== undefined && after !== before ? <>{before} % → {after} %</> : <>{level} %</>}
        </b>
      </div>
      <div className="steps" role="img" aria-label={masteryText(before, after)}>
        {MASTERY_STEPS.map((v) => {
          const kind = v <= before ? 'was' : after !== undefined && v <= after ? 'gained' : 'todo';
          return <span key={v} className={`step ${kind}`}>{kind === 'gained' ? '+' : ''}</span>;
        })}
      </div>
    </div>
  );
}
