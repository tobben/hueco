import { Link } from 'react-router-dom';
import { thousands } from '../lib/format';
import { barChart, GEOMETRY, hasProgress, learnedAria, learnedChange, lineChart, pointsAria, signed, tableRows, weekLabel, type Week } from '../lib/progress';

const { width: W, height: H, left: L, right: R } = GEOMETRY;

/** Framsteg över tid (E14-03): inlärda ord och poäng per vecka som inline-SVG. Färgerna kommer från temats variabler. */
export function ProgressCharts({ weeks }: { weeks: Week[] }) {
  const empty = !hasProgress(weeks);
  const line = lineChart(weeks);
  const bars = barChart(weeks);
  const change = learnedChange(weeks);
  const last = weeks[weeks.length - 1];
  const axisLabels = weeks.length ? [0, Math.floor((weeks.length - 1) / 2), weeks.length - 1] : [];

  return (
    <div className="card" style={{ padding: 16, gap: 14, borderRadius: 16 }} data-testid="progress">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
        <h2 className="sec-title">Framsteg</h2>
        <div className="muted" style={{ fontSize: '0.7059rem' }}>{weeks.length} veckor</div>
      </div>

      {empty ? (
        <p className="muted" style={{ margin: 0, fontSize: '0.8235rem' }} data-testid="progress-empty">
          Här visas dina framsteg vecka för vecka så fort du har övat en tid. Ett ord räknas som inlärt när du kan det riktigt stadigt, vilket tar några veckor.
        </p>
      ) : (
        <>
          <div>
            <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
              <h3 style={{ fontSize: '0.8824rem', fontWeight: 400, margin: 0 }}>Inlärda ord</h3>
              {change !== null && (
                <div className="muted" style={{ fontSize: '0.7647rem' }} data-testid="progress-change">
                  <b style={{ color: 'var(--text)' }}>{signed(change)}</b> på {weeks.length - 1} veckor
                </div>
              )}
            </div>
            <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={learnedAria(weeks)} data-testid="chart-learned">
              <line className="grid" x1={L} x2={W - R} y1={line.baselineY} y2={line.baselineY} />
              {!line.flat && <line className="grid faint" x1={L} x2={W - R} y1={GEOMETRY.top} y2={GEOMETRY.top} />}
              {!line.flat && <text x={L - 6} y={GEOMETRY.top + 4} textAnchor="end">{thousands(line.max)}</text>}
              <text x={L - 6} y={line.flat ? line.points[0]?.y + 4 : line.baselineY + 4} textAnchor="end">{thousands(line.min)}</text>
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
            <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
              <h3 style={{ fontSize: '0.8824rem', fontWeight: 400, margin: 0 }}>Poäng per vecka</h3>
              <div className="muted" style={{ fontSize: '0.7647rem' }}>denna vecka <b style={{ color: 'var(--text)' }}>{thousands(last.points)}</b></div>
            </div>
            <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={pointsAria(weeks)} data-testid="chart-points">
              <line className="grid" x1={L} x2={W - R} y1={bars.baselineY} y2={bars.baselineY} />
              <text x={L - 6} y={GEOMETRY.top + 4} textAnchor="end">{thousands(bars.max)}</text>
              <text x={L - 6} y={bars.baselineY + 4} textAnchor="end">0</text>
              {bars.bars.map((b) => (
                <rect key={b.week.weekStart} className={b.current ? 'chart-bar now' : 'chart-bar'} x={b.x} y={b.y} width={b.width} height={b.height} rx={2} />
              ))}
              {axisLabels.map((i, k) => (
                <text key={i} x={bars.bars[i].x + bars.bars[i].width / 2} y={H - 6} textAnchor={k === 0 ? 'start' : k === axisLabels.length - 1 ? 'end' : 'middle'}>{weekLabel(weeks[i].weekStart)}</text>
              ))}
            </svg>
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

      <div className="muted" style={{ fontSize: '0.7059rem', lineHeight: 1.5 }} data-testid="progress-how">
        <b style={{ color: 'var(--text)' }}>Så räknar vi.</b> Ett ord räknas som inlärt när något av dess kort har en stabilitet på minst 60 dagar, det vill säga att du väntas minnas det i
        ungefär två månader. Veckans siffra gäller veckans slut (den pågående veckan: just nu), så sista punkten är alltid samma som antalet inlärda ord ovan.
        Äldre veckor räknas ut ur din svarshistorik, så de är en rekonstruktion och inte ett sparat facit. Ord du markerat som &quot;kan redan&quot; räknas från ungefär den vecka du markerade dem.
        En veckas poäng är summan av poängen för svaren den veckan (måndag till söndag, din tidszon).
      </div>

      <Link to="/vecka" className="btn-ghost" data-testid="week-link">Så gick din vecka</Link>
    </div>
  );
}
