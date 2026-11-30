import { thousands } from '../lib/format';
import { CURVE, coverageAria, coverageHeadline, coverageLead, curveGeometry, goalText, nextGoal, pctText, xFor, type Coverage } from '../lib/coverage';

const { width: W, height: H, left: L, right: R, bottom: B } = CURVE;
const TICKS = [100, 1000];   // 10 000 skulle hamna ovanpå slutetiketten ("20 000 ord") på en smal skärm

/**
 * "Hur mycket spanska förstår du?" (E3-täckning): andel av orden i vanlig talad spanska som tillhör orden du lärt dig, med kurvan
 * "så här mycket ger de N vanligaste orden" som jämförelse och avståndet till 80, 90 och 95 %. Ärlig ton: en uppskattning ur frekvenser,
 * inte ett test. Diagrammet har ett textalternativ (aria-label) och en tabell.
 */
export function CoverageCard({ coverage }: { coverage: Coverage }) {
  const g = curveGeometry(coverage);
  const empty = coverage.learnedLemmas === 0;
  const next = nextGoal(coverage);
  return (
    <div className="card" style={{ padding: 16, gap: 12, borderRadius: 16 }} data-testid="coverage">
      <h2 className="sec-title" id="coverage-title">Hur mycket spanska förstår du?</h2>

      <div className="coverage-big" role="group" aria-labelledby="coverage-title">
        <b data-testid="coverage-pct">{empty ? '0 %' : coverageHeadline(coverage.pct)}</b>
        <span className="muted">av orden i vanlig talad spanska</span>
      </div>
      <p className="muted" style={{ margin: 0, fontSize: '0.8235rem', lineHeight: 1.5 }} data-testid="coverage-lead">{coverageLead(coverage.pct)}</p>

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
        <path className="line" d={g.path} />
        {TICKS.filter((t) => t < coverage.ofTop).map((t) => (
          <text key={t} x={xFor(t, coverage.ofTop)} y={H - 8} textAnchor="middle">{thousands(t)}</text>
        ))}
        <text x={W - R} y={H - 8} textAnchor="end">{thousands(coverage.ofTop)} ord</text>
        {!empty && <circle className="dot now" cx={g.you.x} cy={g.you.y} r={5} />}
      </svg>
      <div className="muted" style={{ fontSize: '0.7059rem' }}>
        Linjen visar hur mycket de vanligaste orden ger tillsammans{empty ? '' : '; pricken är du'}. Inlärda ord: <b style={{ color: 'var(--text)' }}>{thousands(coverage.learnedLemmas)}</b> av de {thousands(coverage.ofTop)} vanligaste.
      </div>

      <div>
        <h3 style={{ fontSize: '0.8235rem', fontWeight: 600, margin: '0 0 6px' }}>Vägen till mer</h3>
        <ul className="coverage-goals" data-testid="coverage-goals">
          {coverage.goals.map((x) => (
            <li key={x.targetPct} data-reached={x.reached} data-next={x === next}>{goalText(x)}{x === next && <span className="sr-only"> (nästa mål)</span>}</li>
          ))}
        </ul>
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
        <div className="muted" style={{ fontSize: '0.7647rem', lineHeight: 1.55 }}>
          <p>Vi utgår från en frekvenslista över {thousands(coverage.ofTop)} ord i filmundertexter, alltså <b>talad</b> spanska. Varje ord i listan står för en andel av all text. Siffran är den sammanlagda andelen för de ord du lärt dig, och ett ord räknas som inlärt när du kan det så stadigt att du väntas minnas det i ungefär två månader (samma som "inlärda ord" ovan). Böjda former räknas med ordets grundform.</p>
          <p>Det här är en <b>uppskattning ur frekvenser, inte ett test</b> av vad du faktiskt förstår: du kan känna igen ord du inte övat, och kunna ett ord utan att förstå det i en mening. Undertexter är inte samma sak som böcker eller nyheter, och ordens grundformer bestäms av ett program som ibland har fel. Se siffran som en riktning, inte som ett betyg.</p>
        </div>
      </details>
    </div>
  );
}
