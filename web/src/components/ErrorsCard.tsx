import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { roundQuery } from '../lib/activeCollection';
import { periodAccuracyText } from '../lib/accuracy';
import { barWidth, emptyText, exampleSentence, kindSummary, trainMode } from '../lib/errors';
import { useSettings } from '../lib/settings';
import { Icon } from '../ui';
import type { ErrorKindStat, ErrorStats } from '../lib/types';

/** Så många felklasser visas direkt; resten fälls ut med "Visa fler typer". */
const SHOWN = 3;

/**
 * "Dina vanligaste fel" (ADR 0015) i Statistik, som kompakta kort (varv 2B). Varje klass: namn, antal och andel som text (stapeln är bara en bild av samma tal),
 * "Träna det här" högst upp, och förklaring med egna exempel i ett fällbart avsnitt (native details: tangentbord och VoiceOver sköter det).
 * Inga hover-lägen; alla tryckytor är minst 44 px; texten bryts så att inget kräver sidscroll på 320 px.
 */
export function ErrorsCard({ courseId, attempt }: { courseId: number | null | undefined; attempt: number }) {
  const [days, setDays] = useState<30 | 90>(30);
  const [data, setData] = useState<ErrorStats | null>(null);
  const [all, setAll] = useState(false);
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
  const kinds = all ? data.kinds : data.kinds.slice(0, SHOWN);

  return (
    <section className="card st-section err-card" data-testid="errors-card" aria-labelledby="err-h">
      <div className="err-head">
        <h2 className="sec-title" id="err-h">Dina vanligaste fel</h2>
        <div className="seg two err-days" role="group" aria-label="Period">
          <button type="button" aria-pressed={days === 30} data-testid="err-days-30" onClick={() => setDays(30)}>30 dagar</button>
          <button type="button" aria-pressed={days === 90} data-testid="err-days-90" onClick={() => setDays(90)}>90 dagar</button>
        </div>
      </div>

      {periodAccuracyText(data.accuracyPct, data.answers, data.nearly) && (
        <p className="err-acc" data-testid="errors-accuracy">{periodAccuracyText(data.accuracyPct, data.answers, data.nearly)} de senaste {data.days} dagarna.</p>
      )}

      {!data.enough ? (
        <div className="st-empty err-empty" role="status" data-testid="errors-empty">
          <span className="st-empty-ico" aria-hidden="true"><Icon name="pencil" width={22} height={22} /></span>
          <div>
            <p className="st-empty-title">Fel att träna på dyker upp här</p>
            <p className="muted st-empty-text">{emptyText(data.total, data.minErrors, data.days)}</p>
          </div>
        </div>
      ) : (
        <>
          <p className="muted st-empty-text" data-testid="errors-total">{data.total} fel de senaste {data.days} dagarna. Här är de vanligaste typerna.</p>
          <ul className="err-list st-errs">
            {kinds.map((k) => (
              <li key={k.kind} data-testid={`err-${k.kind}`}>
                <div className="err-top">
                  <h3>{k.name}</h3>
                  <button type="button" className="btn-ghost st-train err-train" data-testid={`train-err-${k.kind}`} aria-label={`Träna det här: ${k.name}`} onClick={() => train(k)}>Träna det här</button>
                </div>
                <span className="err-num" data-testid="err-summary">{kindSummary(k)}</span>
                <div className="bar thin" aria-hidden="true"><div style={{ width: `${barWidth(k.sharePct)}%` }} /></div>
                <details className="err-ex" data-testid={`err-examples-${k.kind}`}>
                  <summary>Förklaring och exempel{k.examples.length > 0 ? ` (${k.examples.length})` : ''}</summary>
                  <p className="muted err-desc">{k.description}</p>
                  {k.examples.length > 0 && (
                    <ul>
                      {k.examples.map((e, i) => (
                        <li key={i}>
                          <span lang="es" className="err-sent">{exampleSentence(e)}</span>
                          <span className="err-line">Du skrev <b lang="es">{e.given}</b>, rätt är <b lang="es">{e.expected}</b></span>
                        </li>
                      ))}
                    </ul>
                  )}
                </details>
              </li>
            ))}
          </ul>
          {data.kinds.length > SHOWN && (
            <button type="button" className="btn-text st-more-btn" data-testid="errors-toggle" aria-expanded={all} onClick={() => setAll((v) => !v)}>{all ? 'Visa färre typer' : `Visa fler typer (${data.kinds.length - SHOWN})`}</button>
          )}
        </>
      )}
    </section>
  );
}
