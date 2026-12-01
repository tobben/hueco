import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { roundQuery } from '../lib/activeCollection';
import { periodAccuracyText } from '../lib/accuracy';
import { barWidth, emptyText, exampleSentence, kindSummary, trainMode } from '../lib/errors';
import { useSettings } from '../lib/settings';
import type { ErrorKindStat, ErrorStats } from '../lib/types';
import { HowWeCount } from './HowWeCount';

/**
 * "Dina vanligaste fel" (ADR 0015) i Statistik. Varje klass är en rad med namn, antal och andel som text (stapeln är bara en bild av samma tal),
 * en förklaring, ett fällbart avsnitt med egna exempel (native details: tangentbord och VoiceOver sköter det) och "Träna det här".
 * Inga hover-lägen; alla tryckytor är minst 44 px; texten bryts så att inget kräver sidscroll på 320 px.
 */
export function ErrorsCard({ courseId, attempt }: { courseId: number | null | undefined; attempt: number }) {
  const [days, setDays] = useState<30 | 90>(30);
  const [data, setData] = useState<ErrorStats | null>(null);
  const nav = useNavigate();
  const { mode } = useSettings();

  useEffect(() => {
    let alive = true;
    api.errorStats(days).then((r) => { if (alive) setData(r); }).catch(() => { if (alive) setData(null); });
    return () => { alive = false; };
  }, [days, courseId, attempt]);

  // Misslyckas hämtningen visas inget (resten av Statistik fungerar): det är ett tillägg, inget felmeddelande värt.
  if (!data) return null;

  const train = (k: ErrorKindStat) => nav(`/runda/${trainMode(k.kind, mode)}${roundQuery(null, { errorKind: k.kind })}`);

  return (
    <section className="card err-card" style={{ padding: 16, gap: 10, borderRadius: 16 }} data-testid="errors-card" aria-labelledby="err-h">
      <div className="err-head">
        <h2 className="sec-title" id="err-h">Dina vanligaste fel</h2>
        <div className="seg two err-days" role="group" aria-label="Period">
          <button type="button" aria-pressed={days === 30} data-testid="err-days-30" onClick={() => setDays(30)}>30 dagar</button>
          <button type="button" aria-pressed={days === 90} data-testid="err-days-90" onClick={() => setDays(90)}>90 dagar</button>
        </div>
      </div>

      {periodAccuracyText(data.accuracyPct, data.answers, data.nearly) && (
        <p className="err-acc" style={{ margin: 0 }} data-testid="errors-accuracy">{periodAccuracyText(data.accuracyPct, data.answers, data.nearly)} de senaste {data.days} dagarna.</p>
      )}

      {!data.enough ? (
        <p className="muted err-empty" style={{ fontSize: '0.7647rem', lineHeight: 1.5, margin: 0 }} role="status" data-testid="errors-empty">{emptyText(data.total, data.minErrors, data.days)}</p>
      ) : (
        <>
          <p className="muted" style={{ fontSize: '0.7647rem', lineHeight: 1.5, margin: 0 }} data-testid="errors-total">{data.total} fel de senaste {data.days} dagarna. Här är de vanligaste typerna.</p>
          <ul className="err-list">
            {data.kinds.map((k) => (
              <li key={k.kind} data-testid={`err-${k.kind}`}>
                <div className="err-top">
                  <h3 style={{ fontSize: '0.8824rem', fontWeight: 600 }}>{k.name}</h3>
                  <span className="err-num" data-testid="err-summary">{kindSummary(k)}</span>
                </div>
                <div className="bar" aria-hidden="true"><div style={{ width: `${barWidth(k.sharePct)}%` }} /></div>
                <p className="muted" style={{ fontSize: '0.7647rem', lineHeight: 1.5, margin: 0 }}>{k.description}</p>
                {k.examples.length > 0 && (
                  <details className="err-ex" data-testid={`err-examples-${k.kind}`}>
                    <summary>Visa exempel ({k.examples.length})</summary>
                    <ul>
                      {k.examples.map((e, i) => (
                        <li key={i}>
                          <span lang="es" className="err-sent">{exampleSentence(e)}</span>
                          <span className="err-line">Du skrev <b lang="es">{e.given}</b>, rätt är <b lang="es">{e.expected}</b></span>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                <button type="button" className="btn-ghost err-train" data-testid={`train-err-${k.kind}`} aria-label={`Träna det här: ${k.name}`} onClick={() => train(k)}>Träna det här</button>
              </li>
            ))}
          </ul>
        </>
      )}
      <HowWeCount testid="how-we-count-errors" errors />
    </section>
  );
}
