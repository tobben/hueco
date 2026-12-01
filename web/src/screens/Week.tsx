import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { Shell } from '../components/Shell';
import { LoadError } from '../components/LoadError';
import { Medal } from '../components/Icons';
import { WeekDots } from '../components/WeekDots';
import { HowWeCountBody } from '../components/HowWeCount';
import { nearlyText } from '../lib/accuracy';
import { getActiveCollection, roundQuery, setActiveCollection } from '../lib/activeCollection';
import { useAuth } from '../lib/auth';
import { thousands } from '../lib/format';
import { useSettings } from '../lib/settings';
import type { WeekReport } from '../lib/types';
import {
  OFFSETS, accuracyDelta, achievementsCount, answersDelta, coverageText, daysOfGoal, decimal, emptyText, goalText, newWordsText, reportDays, shortDate,
  streakText, suggestionAction, suggestionMode, weakErrorText, weakGrammarText, weekRange, type Delta, type WeekOffset
} from '../lib/week';

const parseOffset = (v: string | null): WeekOffset => (v === '-1' ? -1 : v === '-2' ? -2 : 0);

/** Riktningen står som ord ("fler", "upp"); pilen är dekoration. */
function DeltaLine({ d, testid }: { d: Delta; testid: string }) {
  return (
    <span className="wk-delta" data-dir={d.dir} data-testid={testid}>
      <span aria-hidden="true">{d.arrow}</span> {d.text}
    </span>
  );
}

/**
 * Så gick din vecka (E15-07, ADR 0018): en vänlig sammanfattning av veckan (måndag–söndag i din tidszon) med jämförelse mot veckan före,
 * nya ord, täckning, streak, prestationer, svagaste punkter just nu och ett litet förslag. Siffrorna kommer från `GET /stats/week`; texterna byggs i `lib/week.ts`.
 * Riktning bärs av ord, aldrig bara av färg eller pil. Inga hover-lägen, tryckytor minst 44 px, ryms på 320 px.
 */
export function Week() {
  const [params, setParams] = useSearchParams();
  const offset = parseOffset(params.get('vecka'));
  const [report, setReport] = useState<WeekReport | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const nav = useNavigate();
  const { mode } = useSettings();
  const courseId = useAuth().me?.activeCourseId;
  const meta = OFFSETS.find((o) => o.offset === offset)!;

  useEffect(() => {
    let alive = true;
    setError(false);
    setReport(null);
    api.weekReport(offset).then((r) => { if (alive) setReport(r); }).catch(() => { if (alive) setError(true); });
    return () => { alive = false; };
  }, [offset, courseId, attempt]);

  const choose = (o: WeekOffset) => setParams(o === 0 ? {} : { vecka: String(o) }, { replace: true });

  const act = (r: WeekReport) => {
    const s = r.suggestion;
    if (!s) return;
    if (s.collection) { setActiveCollection(s.collection); nav(`/runda/${suggestionMode(s, mode)}${roundQuery(s.collection)}`); }
    else if (s.errorKind) nav(`/runda/${suggestionMode(s, mode)}${roundQuery(null, { errorKind: s.errorKind })}`);
    else nav(`/runda/${mode}${roundQuery(getActiveCollection())}`);
  };

  return (
    <Shell tall>
      <Link to="/statistik" className="wk-back" data-testid="week-back"><span aria-hidden="true">←</span> Statistik</Link>
      <h1 className="title">Så gick din vecka</h1>

      <div className="seg" role="group" aria-label="Välj vecka" data-testid="week-offsets">
        {OFFSETS.map((o) => (
          <button key={o.offset} type="button" aria-pressed={offset === o.offset} data-testid={`week-offset-${o.offset}`} onClick={() => choose(o.offset)}>{o.label}</button>
        ))}
      </div>

      {error && <LoadError message="Kunde inte hämta veckan. Det kräver nät. Kontrollera nätet och försök igen." onRetry={() => setAttempt((n) => n + 1)} />}
      {!error && !report && <p className="muted" role="status" data-testid="week-loading">Hämtar veckan …</p>}

      {report && (
        <>
          <p className="muted wk-range" data-testid="week-range">
            {meta.long} · {weekRange(report.weekStart, report.weekEnd)}{report.inProgress ? ' (pågår)' : ''}
          </p>

          {!report.hasData ? (
            <section className="card wk-card" data-testid="week-empty" aria-labelledby="wk-empty-h">
              <h2 className="sec-title" id="wk-empty-h">{report.inProgress ? 'Ingen övning än' : 'Ingen övning den veckan'}</h2>
              <p role="status" style={{ margin: 0, lineHeight: 1.5 }}>{emptyText(report.inProgress)}</p>
              {report.newWords > 0 && <p className="muted" style={{ margin: 0 }}>Du markerade ändå {newWordsText(report.newWords, report.inProgress)} som kända.</p>}
            </section>
          ) : (
            <>
              <section className="card wk-card" data-testid="week-days" aria-labelledby="wk-days-h">
                <h2 className="sec-title" id="wk-days-h">Dagar du övat</h2>
                <div className="wk-days-row">
                  <b className="wk-big" data-testid="week-played">{daysOfGoal(report.playedDays, report.goalDays)}</b>
                </div>
                <WeekDots days={reportDays([...report.days], report.inProgress)} labels />
                <p className="muted wk-note" data-testid="week-goal">{goalText(report)}</p>
              </section>

              <section className="card wk-card" aria-labelledby="wk-answers-h">
                <h2 className="sec-title" id="wk-answers-h">Svar och träffsäkerhet</h2>
                <dl className="wk-stats">
                  <div className="wk-stat" data-testid="week-answers">
                    <dt>Svar</dt>
                    <dd className="wk-val">{thousands(report.answers)}</dd>
                    <dd className="wk-note"><DeltaLine d={answersDelta(report.answers, report.prevAnswers, meta.prev)} testid="week-answers-delta" /></dd>
                  </div>
                  <div className="wk-stat" data-testid="week-accuracy">
                    <dt>Rätt</dt>
                    {report.accuracyPct === null ? (
                      <>
                        <dd className="wk-val">–</dd>
                        <dd className="wk-note muted" data-testid="week-accuracy-none">För få svar för en träffsäkerhet (minst 5).</dd>
                      </>
                    ) : (
                      <>
                        <dd className="wk-val">{report.accuracyPct} %</dd>
                        <dd className="wk-note">
                          {(() => {
                            const d = accuracyDelta(report.accuracyPct, report.prevAccuracyPct, meta.prev);
                            return d ? <DeltaLine d={d} testid="week-accuracy-delta" /> : <span className="muted" data-testid="week-accuracy-delta">Inget att jämföra med: {meta.prev} hade för få svar.</span>;
                          })()}
                        </dd>
                      </>
                    )}
                  </div>
                </dl>
                {report.nearly > 0 && <p className="muted wk-note" style={{ margin: 0 }} data-testid="week-nearly">{nearlyText(report.nearly)}. De räknas inte som rätt.</p>}
              </section>

              <section className="card wk-card" aria-labelledby="wk-words-h">
                <h2 className="sec-title" id="wk-words-h">Nya ord</h2>
                <dl className="wk-stats">
                  <div className="wk-stat" data-testid="week-words">
                    <dt>Du lärde dig</dt>
                    <dd className="wk-val">{newWordsText(report.newWords, report.inProgress)}</dd>
                    {report.newWordSamples.length > 0 && (
                      <dd className="wk-note">
                        <span className="chips wk-chips" data-testid="week-word-samples">
                          {report.newWordSamples.map((w) => <span className="chip" lang="es" key={w}>{w}</span>)}
                        </span>
                        {report.newWords > report.newWordSamples.length && <span className="muted"> och {report.newWords - report.newWordSamples.length} till</span>}
                      </dd>
                    )}
                  </div>
                  {coverageText(report.coverageChangePp) !== null && (
                    <div className="wk-stat" data-testid="week-coverage">
                      <dt>Vanlig text du förstår</dt>
                      <dd className="wk-val">{coverageText(report.coverageChangePp)}</dd>
                      {report.coveragePct !== null && <dd className="wk-note muted">Nu ungefär {decimal(report.coveragePct)} % av orden i vanlig spanska.</dd>}
                    </div>
                  )}
                </dl>
                <p className="muted wk-note" style={{ margin: 0 }}>Ett ord räknas som nytt när du kan det så stadigt att du väntas minnas det i ungefär två månader.</p>
              </section>

              <section className="card wk-card" aria-labelledby="wk-streak-h">
                <h2 className="sec-title" id="wk-streak-h">Streak</h2>
                <p style={{ margin: 0 }} data-testid="week-streak"><b>{streakText(report.streakEnd, report.inProgress)}</b></p>
                <p className="muted wk-note" style={{ margin: 0 }} data-testid="week-best">
                  Din längsta streak: {report.bestStreak} {report.bestStreak === 1 ? 'dag' : 'dagar'}.
                  {report.newRecord && <b className="wk-record" data-testid="week-record"> Nytt rekord den här veckan!</b>}
                </p>
              </section>

              {report.achievements.length > 0 && (
                <section className="card wk-card" data-testid="week-achievements" aria-labelledby="wk-ach-h">
                  <h2 className="sec-title" id="wk-ach-h">Prestationer den här veckan</h2>
                  <p className="muted wk-note" style={{ margin: 0 }}>{achievementsCount(report.achievements.length)} tjänades.</p>
                  <ul className="ach-list">
                    {report.achievements.map((a) => (
                      <li className="ach" key={a.id} data-testid={`week-ach-${a.id}`}>
                        <span className="ico"><Medal /></span>
                        <div>
                          <h3>{a.name}</h3>
                          <p className="ach-d">{a.description}</p>
                          {a.earnedOn && <p className="ach-s">Uppnådd {shortDate(a.earnedOn)}</p>}
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {(report.weakGrammar || report.weakError) && (
                <section className="card wk-card" data-testid="week-weak" aria-labelledby="wk-weak-h">
                  <h2 className="sec-title" id="wk-weak-h">Dina svagaste punkter just nu</h2>
                  <ul className="wk-weak">
                    {report.weakGrammar && (
                      <li data-testid="week-weak-grammar"><span className="muted">Grammatik</span> <span>{weakGrammarText(report.weakGrammar.name, report.weakGrammar.accuracyPct)}</span></li>
                    )}
                    {report.weakError && (
                      <li data-testid="week-weak-error"><span className="muted">Vanligaste felet</span> <span>{weakErrorText(report.weakError.name, report.weakError.count, report.weakError.total, report.weakError.sharePct)}</span></li>
                    )}
                  </ul>
                </section>
              )}
            </>
          )}

          {report.suggestion && (
            <section className="card wk-card wk-suggest" data-testid="week-suggestion" aria-labelledby="wk-sug-h" data-kind={report.suggestion.kind}>
              <h2 className="sec-title" id="wk-sug-h">Förslag</h2>
              <p style={{ margin: 0, lineHeight: 1.5 }} data-testid="week-suggestion-text">{report.suggestion.text}</p>
              <button type="button" className="btn-primary" data-testid="week-suggestion-go" onClick={() => act(report)}>{suggestionAction(report.suggestion)}</button>
            </section>
          )}

          <details className="wk-how" data-testid="week-how">
            <summary>Så räknar vi</summary>
            <p>Veckan går från måndag till söndag i den tidszon du valt i inställningarna. Allt räknas ur dina egna svar; ingen jämför dig med någon annan.</p>
            <HowWeCountBody />
            <p>Träffsäkerhet visas först från fem svar i en vecka.</p>
            <p>Nya ord är ord som blev inlärda under veckan. Äldre veckor räknas ut ur din svarshistorik. Täckningen visar hur mycket av orden i vanlig text de nya orden tillför, som en uppskattning.</p>
            <p>Svagaste punkter och förslaget gäller nuläget och visas därför bara för den pågående veckan.</p>
          </details>
        </>
      )}
    </Shell>
  );
}
