import type { ProgressPoint } from '../lib/types';
import { GEOMETRY } from '../lib/progress';
import { thousands } from '../lib/format';
import { chartAria, chartFor, dateLabel, headline, tableRows, understandText } from '../lib/vocabProgress';
import { EmptyState, Icon } from '../ui';

const { width: W, height: H, left: L, right: R } = GEOMETRY;

/**
 * "Ord du kan" över tid (E14-03, ADR 0027): rubrik, en linje i ren SVG och en ärlig förklaring. Färgerna kommer från temats variabler, diagrammet har
 * textalternativ (role="img" + aria-label) och en tabell. Ett nytt konto (inga bilder) får en inbjudan i stället för ett tomt diagram, och med bara
 * en bild visas siffran men ingen linje.
 */
export function VocabProgress({ points }: { points: ProgressPoint[] }) {
  const head = headline(points);
  const understand = understandText(points);
  const chart = points.length >= 2 ? chartFor(points) : null;

  return (
    <section className="card st-section" data-testid="vocab-progress" aria-labelledby="vocab-h">
      <div className="st-head">
        <h2 className="sec-title" id="vocab-h">Ord du kan</h2>
        <div className="muted st-count">uppskattning</div>
      </div>

      {!head ? (
        <EmptyState icon={<Icon name="chart" width={30} height={30} />} title="Din ordkurva börjar här" data-testid="vocab-empty">
          Efter din första runda sparar vi en bild av hur många ord du kan, och sedan en per dag du övar. Då ser du hur orden växer.
        </EmptyState>
      ) : (
        <>
          <p className="vp-head" data-testid="vocab-headline" aria-live="polite">
            <b className="serif">{head.words}</b>
            {head.change && <span data-testid="vocab-change"> · {head.change}</span>}
          </p>
          {understand && <p className="st-small vp-understand" data-testid="vocab-understand">{understand}</p>}

          {chart ? (
            <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={chartAria(points)} data-testid="chart-vocab">
              <line className="grid" x1={L} x2={W - R} y1={chart.baselineY} y2={chart.baselineY} />
              {!chart.flat && <line className="grid faint" x1={L} x2={W - R} y1={GEOMETRY.top} y2={GEOMETRY.top} />}
              {!chart.flat && <text x={L - 6} y={GEOMETRY.top + 4} textAnchor="end">{thousands(chart.max)}</text>}
              <text x={L - 6} y={chart.flat ? chart.points[0].y + 4 : chart.baselineY + 4} textAnchor="end">{thousands(chart.min)}</text>
              <path className="area" d={`${chart.path} L${chart.points[chart.points.length - 1].x} ${chart.baselineY} L${chart.points[0].x} ${chart.baselineY} Z`} />
              <path className="line" d={chart.path} />
              {chart.points.length <= 40 && chart.points.slice(0, -1).map((p) => <circle key={p.point.date} className="dot" cx={p.x} cy={p.y} r={2.5} />)}
              <circle className="dot now" cx={chart.points[chart.points.length - 1].x} cy={chart.points[chart.points.length - 1].y} r={4} />
              <text x={chart.points[0].x} y={H - 6} textAnchor="start">{dateLabel(points[0].date)}</text>
              <text x={chart.points[chart.points.length - 1].x} y={H - 6} textAnchor="end">{dateLabel(points[points.length - 1].date)}</text>
            </svg>
          ) : (
            <p className="muted st-small" data-testid="vocab-one">Kurvan visas när du övat två dagar. Fortsätt, så ser du den växa.</p>
          )}

          {chart && (
            <details className="progress-table">
              <summary>Visa som tabell</summary>
              <table data-testid="vocab-table">
                <caption className="sr-only">Uppskattat antal ord du kan, en rad per dag med aktivitet.</caption>
                <thead><tr><th scope="col">Dag</th><th scope="col">Uppskattat</th><th scope="col">Inlärda ord</th></tr></thead>
                <tbody>
                  {tableRows(points).map((r) => <tr key={r.date}><th scope="row">{r.date}</th><td>~{thousands(r.estimate)}</td><td>{thousands(r.known)}</td></tr>)}
                </tbody>
              </table>
            </details>
          )}
        </>
      )}

      <details className="wk-how" data-testid="vocab-how">
        <summary>Så räknar vi</summary>
        <p>Det här är en uppskattning, inte ett test. Ett ord räknas som inlärt när något av dess kort har en stabilitet på minst 60 dagar. Har du gjort placeringstestet räknas
        de vanligaste orden du då fick hoppa över som kända. Siffran avrundas till närmaste tiotal och kan ligga fel: du kan fler ord än du övat, och kanske färre än testet tror.</p>
        <p>Andelen av vanlig text bygger på hur ofta orden förekommer i talad spanska (E3). Vi sparar en bild per dag du övar, uppdaterad högst var halvtimme.</p>
      </details>
    </section>
  );
}
