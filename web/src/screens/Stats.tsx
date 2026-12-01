import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { Shell } from '../components/Shell';
import { LoadError } from '../components/LoadError';
import { Calendar, Lock, Medal, Shield } from '../components/Icons';
import { WeekDots } from '../components/WeekDots';
import { ProgressCharts } from '../components/ProgressCharts';
import { CoverageCard } from '../components/CoverageCard';
import { ErrorsCard } from '../components/ErrorsCard';
import { HowWeCount } from '../components/HowWeCount';
import { thousands } from '../lib/format';
import { useAuth } from '../lib/auth';
import { cefrLabel, estimateText } from '../lib/learning';
import { roundQuery, setActiveCollection } from '../lib/activeCollection';
import { accuracyText, splitName } from '../lib/grammar';
import { useSettings } from '../lib/settings';
import { levelLabel, shieldNotice, shieldsHelp, toNextText, weekDays, weekProgress } from '../lib/game';
import type { Achievement, Achievements, PlacementResult, Stats as S, WeakPoint } from '../lib/types';

const dateText = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('sv-SE', { day: 'numeric', month: 'short', year: 'numeric' });

/** En prestation: ikon (uppnådd eller låst), namn, förklaring och status som text, så att ingenting bärs av färg eller ikon ensam. */
function AchievementItem({ a }: { a: Achievement }) {
  const status = a.earned ? (a.earnedOn ? `Uppnådd ${dateText(a.earnedOn)}` : 'Uppnådd') : a.progress > 0 && a.target > 1 ? `Låst · ${a.progress} av ${a.target}` : 'Låst';
  return (
    <li className={`ach${a.earned ? '' : ' locked'}`} data-testid={`ach-${a.id}`} data-earned={a.earned}>
      <span className="ico">{a.earned ? <Medal /> : <Lock />}</span>
      <div>
        <h3>{a.name}</h3>
        <p className="ach-d">{a.description}</p>
        <p className="ach-s">{status}</p>
      </div>
    </li>
  );
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];

export function Stats() {
  const [s, setS] = useState<S | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [history, setHistory] = useState<PlacementResult[]>([]);
  const [ach, setAch] = useState<Achievements | null>(null);
  const [weeklyDays, setWeeklyDays] = useState(4);
  const [weak, setWeak] = useState<WeakPoint[] | null>(null);
  const nav = useNavigate();
  const { mode } = useSettings();
  const courseId = useAuth().me?.activeCourseId;
  useEffect(() => {
    setError(false);
    api.stats(true).then(setS).catch(() => setError(true));
    api.placementResults().then(setHistory).catch(() => setHistory([]));
    api.achievements().then(setAch).catch(() => setAch(null));
    api.settings().then((r) => setWeeklyDays(r.weeklyDays ?? 4)).catch(() => undefined);
    // Svagpunkterna hämtas separat: /stats, som Hem anropar, ska inte bära dem.
    api.weakPoints().then(setWeak).catch(() => setWeak(null));
  }, [courseId, attempt]);

  const days = s?.perDay ?? [];
  const max = Math.max(1, ...days.map((d) => d.count));
  const first = days[0]?.date ? new Date(days[0].date + 'T12:00:00') : null;
  const todayCount = days[days.length - 1]?.count ?? 0;

  return (
    <Shell tall>
      <h1 className="title">Statistik</h1>
      {error && !s && <LoadError message="Kunde inte hämta statistiken. Kontrollera nätet och försök igen." onRetry={() => setAttempt((n) => n + 1)} />}
      {s && (
        <>
          <div className="tiles">
            <div className="tile"><b style={{ color: 'var(--accent-ink)' }}>{s.streak}</b><span>dagar i rad</span></div>
            <div className="tile"><b>{thousands(s.learnedLemmas)}</b><span>inlärda ord</span></div>
            <div className="tile"><b>{s.retentionPct == null ? "–" : `${s.retentionPct} %`}</b><span>minns (mål {s.targetRetentionPct})</span></div>
          </div>

          {s.coverage && <CoverageCard coverage={s.coverage} />}

          <div className="card level-card" data-testid="level-card">
            <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
              <h2 className="sec-title" id="level-label">{levelLabel(s.level)}</h2>
              <div className="muted" style={{ fontSize: '0.7647rem' }}>{thousands(s.level.points)} poäng</div>
            </div>
            <div className="bar" role="progressbar" aria-labelledby="level-label" aria-valuetext={`${toNextText(s.level)}`} aria-valuenow={s.level.pct} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${s.level.pct}%` }} /></div>
            <div className="muted" style={{ fontSize: '0.7647rem' }} data-testid="level-next">{toNextText(s.level)} ({s.level.nextName})</div>
          </div>

          <div className="card level-card" data-testid="streak-card">
            <h2 className="sec-title">Streak och veckomål</h2>
            <div style={{ fontSize: '0.8824rem' }}><b>{s.streak} {s.streak === 1 ? 'dag' : 'dagar'}</b> i rad · <span data-testid="stats-shields">Streakskydd: <b>{s.shields.count}</b> av {s.shields.max}</span></div>
            {shieldNotice(s) && <p className="shield-note" style={{ margin: 0 }}><Shield />{shieldNotice(s)}</p>}
            <div className="muted" style={{ fontSize: '0.7647rem', lineHeight: 1.5 }}>{shieldsHelp(s.shields)}</div>
            <WeekDots days={weekDays(s.perDay, s.shields.savedDays)} labels />
            <div style={{ fontSize: '0.8235rem' }} data-testid="stats-week">{weekProgress(weekDays(s.perDay, s.shields.savedDays), weeklyDays).text}</div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h2 className="sec-title">Poäng</h2>
            <div className="tiles" data-testid="points-tiles">
              <div className="tile"><b>{thousands(s.points.today)}</b><span>idag</span></div>
              <div className="tile"><b>{thousands(s.points.week)}</b><span>7 dagar</span></div>
              <div className="tile"><b>{thousands(s.points.total)}</b><span>totalt</span></div>
            </div>
          </div>

          <div className="card" style={{ padding: 16, gap: 12, borderRadius: 16 }}>
            <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
              <h2 className="sec-title">Repetitioner per dag</h2>
              <div className="muted" style={{ fontSize: '0.7059rem' }}>30 dagar</div>
            </div>
            <div className="bars" role="img" aria-label={`Stapeldiagram: repetitioner per dag de senaste 30 dagarna, idag ${todayCount}`}>
              {days.map((d, i) => (
                <div key={d.date} className={i === days.length - 1 ? 'today' : ''} style={{ height: Math.max(2, Math.round((d.count / max) * 110)) }} />
              ))}
            </div>
            <div className="row muted" style={{ justifyContent: 'space-between', fontSize: '0.7059rem' }}>
              <span>{first ? `${first.getDate()} ${MONTHS[first.getMonth()]}` : ''}</span>
              <span>Idag · <b style={{ color: 'var(--text)' }}>{todayCount}</b></span>
            </div>
          </div>

          <ProgressCharts weeks={s.perWeek} />

          <div className="row" style={{ gap: 12, padding: '14px 16px', borderRadius: 14, border: '1px solid var(--border)' }}>
            <span className="muted"><Calendar /></span>
            <div style={{ flex: 1 }}>
              <h2 style={{ fontSize: '0.8824rem', fontWeight: 400 }}>I morgon</h2>
              <div className="muted" style={{ fontSize: '0.7647rem', marginTop: 2 }}>{s.tomorrow.due} kort att repetera · {s.tomorrow.new} nya</div>
            </div>
          </div>

          {history.length > 0 && (
            <div className="card" style={{ padding: 16, gap: 10, borderRadius: 16 }} data-testid="placement-history">
              <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
                <h2 className="sec-title">Dina placeringstest</h2>
                <Link to="/placering" className="btn-text">Gör om</Link>
              </div>
              <div className="muted" style={{ fontSize: '0.7647rem' }}>Senaste: <b style={{ color: 'var(--text)' }}>{estimateText(history[0].estimatedVocabulary)}</b> · {cefrLabel(history[0].cefr)}. Siffrorna är uppskattningar.</div>
              <ul className="history-list">
                {history.map((h) => (
                  <li key={h.id}>
                    <span>{new Date(h.takenAt).toLocaleDateString('sv-SE', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                    <span><b>{estimateText(h.estimatedVocabulary)}</b> · {h.cefr}{h.partial ? ' (nedre gräns)' : ''}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {ach && (
            <div className="card" style={{ padding: 16, gap: 8, borderRadius: 16 }} data-testid="achievements">
              <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
                <h2 className="sec-title">Prestationer</h2>
                <div className="muted" style={{ fontSize: '0.7647rem' }} data-testid="ach-count">{ach.earned} av {ach.total}</div>
              </div>
              <ul className="ach-list">{ach.items.map((a) => <AchievementItem key={a.id} a={a} />)}</ul>
            </div>
          )}

          {weak && (
            <section className="card" style={{ padding: 16, gap: 10, borderRadius: 16 }} data-testid="weak-points" aria-labelledby="weak-h">
              <h2 className="sec-title" id="weak-h">Dina svagaste grammatikpunkter</h2>
              {weak.length === 0 ? (
                <p className="muted" style={{ fontSize: '0.7647rem', lineHeight: 1.5, margin: 0 }} data-testid="weak-empty">Här visas de grammatikspår du missar mest, när du har minst 10 svar i ett spår de senaste 30 dagarna. <Link to="/samlingar" className="btn-text">Välj ett grammatikspår</Link></p>
              ) : (
                <ul className="weak-list">
                  {weak.map((w) => (
                    <li key={w.tag} data-testid={`weak-${w.tag}`}>
                      <div style={{ minWidth: 0 }}>
                        <h3 style={{ fontSize: '0.8824rem', fontWeight: 600 }}>{splitName(w.name).map((p, i) => <span key={i} lang={p.es ? 'es' : 'sv'}>{p.text}</span>)}</h3>
                        <div className="bar" role="progressbar" aria-label={`Träffsäkerhet ${w.name}`} aria-valuenow={w.accuracyPct} aria-valuemin={0} aria-valuemax={100} aria-valuetext={`${w.accuracyPct} %`}><div style={{ width: `${w.accuracyPct}%` }} /></div>
                        <div className="muted" style={{ fontSize: '0.7647rem' }} lang="sv" data-testid="weak-acc">{accuracyText(w.correct, w.answers, w.nearly)}</div>
                      </div>
                      <button className="btn-ghost" style={{ minHeight: 44 }} data-testid={`train-${w.tag}`} onClick={() => { setActiveCollection(w.collection); nav(`/runda/${mode}${roundQuery(w.collection)}`); }}>
                        Träna {splitName(w.name).map((p, i) => <span key={i} lang={p.es ? 'es' : 'sv'}>{p.text}</span>)}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <HowWeCount testid="how-we-count-weak" />
            </section>
          )}

          <ErrorsCard courseId={courseId} attempt={attempt} />

          {s.hardest.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <h2 className="sec-title">Svårast just nu</h2>
              <div className="chips">{s.hardest.map((h) => <span className="chip" lang="es" key={h}>{h}</span>)}</div>
            </div>
          )}
        </>
      )}
    </Shell>
  );
}
