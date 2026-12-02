import { thousands } from '../lib/format';
import { CURVE, coverageAria, coverageHeadline, coverageLead, curveGeometry, goalText, nextGoal, pctText, xFor, type Coverage } from '../lib/coverage';
import { goalRingPct } from '../lib/statsView';
import { Button, Icon, ProgressRing } from '../ui';

const { width: W, height: H, left: L, right: R, bottom: B } = CURVE;
const TICKS = [100, 1000];   // 10 000 skulle hamna ovanpå slutetiketten ("20 000 ord") på en smal skärm

/**
 * "Hur mycket spanska förstår du?" (E3-täckning, varv 2B: hjältevyn). Den stora siffran är andelen av orden i vanlig talad spanska som tillhör orden
 * du lärt dig, som en ring mot nästa mål (80, 90 och 95 %) och antalet ord bredvid. Kurvan, tabellen och förklaringen ligger bakom "Kurvan och hur vi räknar".
 * Ärlig ton: en uppskattning ur frekvenser, inte ett test. Diagrammet har ett textalternativ (aria-label) och en tabell.
 */
export function CoverageCard({ coverage, summary }: { coverage: Coverage; summary?: string }) {
  const g = curveGeometry(coverage);
  const empty = coverage.learnedLemmas === 0;
  const next = nextGoal(coverage);
  const ringPct = goalRingPct(coverage);
  const headline = empty ? '0 %' : coverageHeadline(coverage.pct);
  const ringText = empty ? 'Du har inga inlärda ord än' : next ? `${headline} av orden i vanlig talad spanska, ${ringPct} % av vägen till ${next.targetPct} %` : `${headline} av orden i vanlig talad spanska, alla mål nådda`;
  return (
    <section className="card hero st-hero" data-testid="coverage" aria-labelledby="coverage-title">
      <h2 className="st-eyebrow" id="coverage-title">Hur mycket spanska förstår du?</h2>
      {summary && <p className="st-summary serif" data-testid="stats-summary">{summary}</p>}

      <div className="st-cov">
        <ProgressRing value={empty ? 0 : ringPct} size={132} stroke={11} label="Täckning mot nästa mål" valueText={ringText}>
          <div className="st-cov-mid">
            <b data-testid="coverage-pct">{headline}</b>
            <span>av vanlig text</span>
          </div>
        </ProgressRing>
        <div className="st-cov-side">
          <div className="st-words"><b className="num" data-testid="coverage-words">{thousands(coverage.learnedLemmas)}</b><span>ord du kan nu</span></div>
          {next && !empty && <p className="st-next">Nästa mål: <b>{next.targetPct} %</b>, ungefär {thousands(next.missing)} ord bort</p>}
          {!next && <p className="st-next"><b>Alla mål nådda.</b></p>}
          {empty && <Button to="/" size="sm" className="st-cta">Starta en runda</Button>}
        </div>
      </div>

      <ul className="coverage-goals st-goals" data-testid="coverage-goals">
        {coverage.goals.map((x) => (
          <li key={x.targetPct} data-reached={x.reached} data-next={x === next}>
            <span className="sr-only">{goalText(x)}{x === next && ' (nästa mål)'}</span>
            <span className="st-goal-cell" aria-hidden="true">
              <span className="st-goal-pct">{x.reached ? <Icon name="check" width={15} height={15} /> : <span className="st-goal-dot" />}{x.targetPct} %</span>
              <span className="st-goal-miss">{x.reached ? 'nått' : `saknar ${thousands(x.missing)} ord`}</span>
            </span>
          </li>
        ))}
      </ul>
      {!empty && <p className="muted st-lead" data-testid="coverage-lead">{coverageLead(coverage.pct)}</p>}

      <details className="st-more" data-testid="coverage-more">
        <summary>Kurvan och hur vi räknar</summary>
        <div className="st-more-body">
          <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={coverageAria(coverage)} data-testid="coverage-chart">
            {coverage.goals.map((x, i) => {
              // Etiketten utelämnas när den skulle hamna ovanpå föregående (90 och 95 ligger några pixlar isär); linjen finns kvar.
              const labelled = i === 0 || Math.abs(g.goals[i].y - g.goals[i - 1].y) >= 12;
              return (
                <g key={x.targetPct}>
                  <line className="goalline" x1={L} x2={W - R} y1={g.goals[i].y} y2={g.goals[i].y} />
                  {labelled && <text x={L - 6} y={g.goals[i].y + 4} textAnchor="end">{x.targetPct}</text>}
                </g>
              );
            })}
            <line className="grid" x1={L} x2={W - R} y1={H - B} y2={H - B} />
            <text x={L - 6} y={H - B + 4} textAnchor="end">0</text>
            <path className="area" d={`${g.path} L${g.points[g.points.length - 1]?.x ?? L} ${H - B} L${g.points[0]?.x ?? L} ${H - B} Z`} />
            <path className="line" d={g.path} />
            {TICKS.filter((t) => t < coverage.ofTop).map((t) => (
              <text key={t} x={xFor(t, coverage.ofTop)} y={H - 8} textAnchor="middle">{thousands(t)}</text>
            ))}
            <text x={W - R} y={H - 8} textAnchor="end">{thousands(coverage.ofTop)} ord</text>
            {!empty && <circle className="dot now" cx={g.you.x} cy={g.you.y} r={5} />}
          </svg>
          <div className="muted" style={{ fontSize: 'var(--fs-caption)' }}>
            Linjen visar hur mycket de vanligaste orden ger tillsammans{empty ? '' : '; pricken är du'}. Inlärda ord: <b style={{ color: 'var(--text)' }}>{thousands(coverage.learnedLemmas)}</b> av de {thousands(coverage.ofTop)} vanligaste.
          </div>

          <details className="coverage-tab">
            <summary>Visa som tabell</summary>
            <table data-testid="coverage-table">
              <caption className="sr-only">Hur stor del av vanlig text de vanligaste orden täcker.</caption>
              <thead><tr><th scope="col">De vanligaste orden</th><th scope="col">Täcker</th></tr></thead>
              <tbody>
                {coverage.curve.map((p) => (
                  <tr key={p.words}><th scope="row">{thousands(p.words)}</th><td>{pctText(p.pct)} %</td></tr>
                ))}
              </tbody>
            </table>
          </details>

          <details className="coverage-how" data-testid="coverage-how">
            <summary>Så här räknar vi</summary>
            <div className="muted" style={{ fontSize: 'var(--fs-small)', lineHeight: 1.55 }}>
              <p>Vi utgår från en frekvenslista över {thousands(coverage.ofTop)} ord i filmundertexter, alltså <b>talad</b> spanska. Varje ord i listan står för en andel av all text. Siffran är den sammanlagda andelen för de ord du lärt dig, och ett ord räknas som inlärt när du kan det så stadigt att du väntas minnas det i ungefär två månader (samma som &quot;inlärda ord&quot; ovan). Böjda former räknas med ordets grundform.</p>
              <p>Det här är en <b>uppskattning ur frekvenser, inte ett test</b> av vad du faktiskt förstår: du kan känna igen ord du inte övat, och kunna ett ord utan att förstå det i en mening. Undertexter är inte samma sak som böcker eller nyheter, och ordens grundformer bestäms av ett program som ibland har fel. Se siffran som en riktning, inte som ett betyg.</p>
            </div>
          </details>
        </div>
      </details>
    </section>
  );
}
