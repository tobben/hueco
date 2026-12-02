import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { Shell } from '../components/Shell';
import { IllusGapEmpty } from '../components/Illustrations';
import { LoadError, loadErrorMessage, loadErrorTone, type LoadErrorTone } from '../components/LoadError';
import { Medal } from '../components/Icons';
import { WeekDots } from '../components/WeekDots';
import { HowWeCountBody } from '../components/HowWeCount';
import { Badge, Button, Icon, Skeleton } from '../ui';
import { nearlyText } from '../lib/accuracy';
import { getActiveCollection, roundQuery, setActiveCollection } from '../lib/activeCollection';
import { useAuth } from '../lib/auth';
import { thousands } from '../lib/format';
import { useSettings } from '../lib/settings';
import { firstName, weekHeadline } from '../lib/statsView';
import type { WeekReport } from '../lib/types';
import {
  OFFSETS, accuracyDelta, achievementsCount, answersDelta, coverageText, daysOfGoal, decimal, emptyText, goalText, newWordsText, reportDays, shortDate,
  streakText, suggestionAction, suggestionMode, weakErrorText, weakGrammarText, weekRange, type Delta, type WeekOffset
} from '../lib/week';
import './week.css';

const parseOffset = (v: string | null): WeekOffset => (v === '-1' ? -1 : v === '-2' ? -2 : 0);

/** Riktningen står som ord ("fler", "upp"); pilen är dekoration. */
function DeltaLine({ d, testid }: { d: Delta; testid: string }) {
  return (
    <span className="wk-delta" data-dir={d.dir} data-testid={testid}>
      <span aria-hidden="true">{d.arrow}</span> {d.text}
    </span>
  );
}

/** Laddning med samma proportioner som rapporten, så att sidan inte hoppar. */
function WeekSkeleton() {
  return (
    <div className="wk2-skel" aria-hidden="true">
      <div className="card wk2-hero"><Skeleton w={120} h={12} /><Skeleton w={150} h={34} r={10} /><Skeleton h={44} r={12} /></div>
      <div className="card"><Skeleton w="50%" h={14} /><Skeleton h={54} r={12} /><Skeleton h={54} r={12} /></div>
      <div className="card"><Skeleton w="40%" h={14} /><Skeleton h={34} r={12} /></div>
    </div>
  );
}

/**
 * Så gick din vecka (E15-07, ADR 0018; varv 2B: en delbar veckorapport): en stor rubrik som säger hur veckan gick ("Fin vecka, Tobias"), dagarna som prickar,
 * jämförelser med ord, nya ord som brickor och förslaget som ett handlingskort. Siffrorna kommer från `GET /stats/week`; texterna byggs i `lib/week.ts`.
 * Riktning bärs av ord, aldrig bara av färg eller pil. Inga hover-lägen, tryckytor minst 44 px, ryms på 320 px.
 */
export function Week() {
  const [params, setParams] = useSearchParams();
  const offset = parseOffset(params.get('vecka'));
  const [report, setReport] = useState<WeekReport | null>(null);
  const [error, setError] = useState<LoadErrorTone | null>(null);
  const [attempt, setAttempt] = useState(0);
  const nav = useNavigate();
  const { mode } = useSettings();
  const auth = useAuth();
  const courseId = auth.me?.activeCourseId;
  const name = firstName(auth.me?.displayName ?? auth.user?.displayName);
  const meta = OFFSETS.find((o) => o.offset === offset)!;

  useEffect(() => {
    let alive = true;
    setError(null);
    setReport(null);
    api.weekReport(offset).then((r) => { if (alive) setReport(r); }).catch((e) => { if (alive) setError(loadErrorTone(e)); });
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
    <Shell tall wide>
      <Link to="/statistik" className="wk-back" data-testid="week-back"><span aria-hidden="true">←</span> Statistik</Link>
      <h1 className="wk2-title">
        <span className="st-eyebrow">Så gick din vecka</span>
        {report && <span className="wk2-headline serif" data-testid="week-headline">{weekHeadline(report, name)}</span>}
      </h1>

      <div className="seg" role="group" aria-label="Välj vecka" data-testid="week-offsets">
        {OFFSETS.map((o) => (
          <button key={o.offset} type="button" aria-pressed={offset === o.offset} data-testid={`week-offset-${o.offset}`} onClick={() => choose(o.offset)}>{o.label}</button>
        ))}
      </div>

      {error && <LoadError tone={error} message={loadErrorMessage(error, 'veckan')} onRetry={() => setAttempt((n) => n + 1)} />}
      {!error && !report && (<><p className="sr-only" role="status" data-testid="week-loading">Hämtar veckan …</p><WeekSkeleton /></>)}

      {report && (
        <div className="wk2-page">
          <p className="muted wk-range" data-testid="week-range">
            {meta.long} · {weekRange(report.weekStart, report.weekEnd)}{report.inProgress ? ' (pågår)' : ''}
          </p>

          {!report.hasData ? (
            <section className="card empty wk2-empty" data-testid="week-empty" aria-labelledby="wk-empty-h">
              <div className="wk2-empty-art" aria-hidden="true"><IllusGapEmpty /></div>
              <h2 className="empty-title" id="wk-empty-h">{report.inProgress ? 'Ingen övning än' : 'Ingen övning den veckan'}</h2>
              <p role="status" className="muted empty-text">{emptyText(report.inProgress)}</p>
              {report.newWords > 0 && <p className="muted empty-text">Du markerade ändå {newWordsText(report.newWords, report.inProgress)} som kända.</p>}
            </section>
          ) : (
            <>
              <section className="card hero wk2-hero" data-testid="week-days" aria-labelledby="wk-days-h">
                <h2 className="st-eyebrow" id="wk-days-h">Dagar du övat</h2>
                <div className="wk2-days-row">
                  <b className="wk2-big" data-testid="week-played">{daysOfGoal(report.playedDays, report.goalDays)}</b>
                  {report.newRecord && <Badge tone="accent" icon={<Icon name="flame-fill" width={14} height={14} />} data-testid="week-record">Nytt rekord den här veckan</Badge>}
                </div>
                <WeekDots days={reportDays([...report.days], report.inProgress)} labels />
                <p className="muted wk-note" data-testid="week-goal">{goalText(report)}</p>
                <div className="wk2-streak">
                  <Icon name="flame-fill" width={18} height={18} />
                  <div>
                    <p data-testid="week-streak"><b>{streakText(report.streakEnd, report.inProgress)}</b></p>
                    <p className="muted wk-note" data-testid="week-best">Din längsta streak: {report.bestStreak} {report.bestStreak === 1 ? 'dag' : 'dagar'}.</p>
                  </div>
                </div>
              </section>

              <section className="card wk-card" aria-labelledby="wk-answers-h">
                <h2 className="sec-title" id="wk-answers-h">Svar och träffsäkerhet</h2>
                <dl className="wk-stats wk2-rows">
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
                    <dt className="sr-only">Du lärde dig</dt>
                    <dd className="wk-val">{newWordsText(report.newWords, report.inProgress)}</dd>
                    {report.newWordSamples.length > 0 && (
                      <dd className="wk-note">
                        <span className="chips wk-chips" data-testid="week-word-samples">
                          {report.newWordSamples.map((w) => <span className="chip" lang="es" key={w}>{w}</span>)}
                        </span>
                        {report.newWords > report.newWordSamples.length && <span className="muted wk2-more"> och {report.newWords - report.newWordSamples.length} till</span>}
                      </dd>
                    )}
                  </div>
                  {coverageText(report.coverageChangePp) !== null && (
                    <div className="wk-stat" data-testid="week-coverage">
                      <dt>Din förståelse</dt>
                      <dd className="wk-val">{coverageText(report.coverageChangePp)}</dd>
                      {report.coveragePct !== null && <dd className="wk-note muted">Nu ungefär {decimal(report.coveragePct)} % av orden i vanlig spanska.</dd>}
                    </div>
                  )}
                </dl>
                <p className="muted wk-note" style={{ margin: 0 }}>Ett ord räknas som nytt när du kan det så stadigt att du väntas minnas det i ungefär två månader.</p>
              </section>

              {report.achievements.length > 0 && (
                <section className="card wk-card" data-testid="week-achievements" aria-labelledby="wk-ach-h">
                  <h2 className="sec-title" id="wk-ach-h">Prestationer den här veckan</h2>
                  <p className="muted wk-note" style={{ margin: 0 }}>{achievementsCount(report.achievements.length)} tjänades.</p>
                  <ul className="wk2-ach">
                    {report.achievements.map((a) => (
                      <li key={a.id} data-testid={`week-ach-${a.id}`}>
                        <span className="wk2-ach-ico"><Medal /></span>
                        <div>
                          <h3>{a.name}</h3>
                          <p>{a.description}</p>
                          {a.earnedOn && <p className="wk2-ach-date">Uppnådd {shortDate(a.earnedOn)}</p>}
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
            <section className="card hero wk2-suggest" data-testid="week-suggestion" aria-labelledby="wk-sug-h" data-kind={report.suggestion.kind}>
              <h2 className="st-eyebrow wk2-sug-head" id="wk-sug-h"><span className="wk2-sug-ico" aria-hidden="true"><Icon name="sparkle" width={22} height={22} /></span>Förslag</h2>
              <p className="wk2-sug-text serif" data-testid="week-suggestion-text">{report.suggestion.text}</p>
              <Button data-testid="week-suggestion-go" haptic="light" iconRight={<Icon name="arrow" width={18} height={18} />} onClick={() => act(report)}>{suggestionAction(report.suggestion)}</Button>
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
        </div>
      )}
    </Shell>
  );
}
