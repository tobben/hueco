import { thousands } from '../lib/format';
import { barChart, GEOMETRY, hasProgress, learnedAria, learnedChange, lineChart, pointsAria, signed, tableRows, weekLabel, type Week } from '../lib/progress';
import { EmptyState, Icon, ListRow } from '../ui';

const { width: W, height: H, left: L, right: R } = GEOMETRY;

/**
 * Framsteg över tid (E14-03, varv 2B): inlärda ord och poäng per vecka som inline-SVG, utan bibliotek. Färgerna kommer från temats variabler.
 * Diagrammen har textalternativ (role="img" + aria-label) och värdena finns som text bredvid och i tabellen. Tomt läge är en inbjudan.
 */
export function ProgressCharts({ weeks }: { weeks: Week[] }) {
  const empty = !hasProgress(weeks);
  const line = lineChart(weeks);
  const bars = barChart(weeks);
  const change = learnedChange(weeks);
  const last = weeks[weeks.length - 1];
  const axisLabels = weeks.length ? [0, Math.floor((weeks.length - 1) / 2), weeks.length - 1] : [];

  return (
    <section className="card st-section" data-testid="progress" aria-labelledby="progress-h">
      <div className="st-head">
        <h2 className="sec-title" id="progress-h">Framsteg</h2>
        <div className="muted st-count">{weeks.length} veckor</div>
      </div>

      {empty ? (
        <EmptyState icon={<Icon name="chart" width={30} height={30} />} title="Dina framsteg dyker upp här" data-testid="progress-empty">
          Så fort du övat en tid ser du vecka för vecka hur orden växer. Ett ord räknas som inlärt när du kan det riktigt stadigt, vilket tar några veckor.
        </EmptyState>
      ) : (
        <>
          <div className="st-charts">
          <div>
            <div className="st-h3-row">
              <h3 className="st-h3">Inlärda ord</h3>
              {change !== null && (
                <div className="muted st-small" data-testid="progress-change">
                  <b style={{ color: 'var(--text)' }}>{signed(change)}</b> på {weeks.length - 1} veckor
                </div>
              )}
            </div>
            <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={learnedAria(weeks)} data-testid="chart-learned">
              <line className="grid" x1={L} x2={W - R} y1={line.baselineY} y2={line.baselineY} />
              {!line.flat && <line className="grid faint" x1={L} x2={W - R} y1={GEOMETRY.top} y2={GEOMETRY.top} />}
              {!line.flat && <text x={L - 6} y={GEOMETRY.top + 4} textAnchor="end">{thousands(line.max)}</text>}
              <text x={L - 6} y={line.flat ? line.points[0]?.y + 4 : line.baselineY + 4} textAnchor="end">{thousands(line.min)}</text>
              <path className="area" d={`${line.path} L${line.points[line.points.length - 1].x} ${line.baselineY} L${line.points[0].x} ${line.baselineY} Z`} />
              <path className="line" d={line.path} />
              {line.points.map((p, i) => (
                <circle key={p.week.weekStart} className={i === line.points.length - 1 ? 'dot now' : 'dot'} cx={p.x} cy={p.y} r={i === line.points.length - 1 ? 4 : 2.5} />
              ))}
              {axisLabels.map((i, k) => (
                <text key={i} x={line.points[i].x} y={H - 6} textAnchor={k === 0 ? 'start' : k === axisLabels.length - 1 ? 'end' : 'middle'}>{weekLabel(weeks[i].weekStart)}</text>
              ))}
            </svg>
          </div>

          <div>
            <div className="st-h3-row">
              <h3 className="st-h3">Poäng per vecka</h3>
              <div className="muted st-small">denna vecka <b style={{ color: 'var(--text)' }}>{thousands(last.points)}</b></div>
            </div>
            <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={pointsAria(weeks)} data-testid="chart-points">
              <line className="grid" x1={L} x2={W - R} y1={bars.baselineY} y2={bars.baselineY} />
              <text x={L - 6} y={GEOMETRY.top + 4} textAnchor="end">{thousands(bars.max)}</text>
              <text x={L - 6} y={bars.baselineY + 4} textAnchor="end">0</text>
              {bars.bars.map((b) => (
                <rect key={b.week.weekStart} className={b.current ? 'chart-bar now' : 'chart-bar'} x={b.x} y={b.y} width={b.width} height={b.height} rx={3} />
              ))}
              {axisLabels.map((i, k) => (
                <text key={i} x={bars.bars[i].x + bars.bars[i].width / 2} y={H - 6} textAnchor={k === 0 ? 'start' : k === axisLabels.length - 1 ? 'end' : 'middle'}>{weekLabel(weeks[i].weekStart)}</text>
              ))}
            </svg>
          </div>
          </div>

          <details className="progress-table">
            <summary>Visa som tabell</summary>
            <table data-testid="progress-table">
              <caption className="sr-only">Inlärda ord och poäng per vecka. Veckan börjar på måndag; sista raden är pågående vecka.</caption>
              <thead>
                <tr><th scope="col">Vecka från</th><th scope="col">Inlärda ord</th><th scope="col">Ändring</th><th scope="col">Poäng</th></tr>
              </thead>
              <tbody>
                {tableRows(weeks).map((r) => (
                  <tr key={r.label} aria-current={r.current ? 'date' : undefined}>
                    <th scope="row">{r.label}{r.current ? ' (nu)' : ''}</th>
                    <td>{thousands(r.learned)}</td>
                    <td>{r.change === null ? '–' : signed(r.change)}</td>
                    <td>{thousands(r.points)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}

      <details className="wk-how" data-testid="progress-how">
        <summary>Så räknar vi</summary>
        <p>Ett ord räknas som inlärt när något av dess kort har en stabilitet på minst 60 dagar, det vill säga att du väntas minnas det i
        ungefär två månader. Veckans siffra gäller veckans slut (den pågående veckan: just nu), så sista punkten är alltid samma som antalet inlärda ord ovan.</p>
        <p>Äldre veckor räknas ut ur din svarshistorik, så de är en rekonstruktion och inte ett sparat facit. Ord du markerat som &quot;kan redan&quot; räknas från ungefär den vecka du markerade dem.
        En veckas poäng är summan av poängen för svaren den veckan (måndag till söndag, din tidszon).</p>
      </details>

      <ListRow to="/vecka" title="Så gick din vecka" data-testid="week-link" />
    </section>
  );
}
