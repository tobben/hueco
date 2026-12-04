import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { Shell } from '../components/Shell';
import { LoadError } from '../components/LoadError';
import { Shield } from '../components/Icons';
import { WeekDots } from '../components/WeekDots';
import { ProgressCharts } from '../components/ProgressCharts';
import { VocabProgress } from '../components/VocabProgress';
import { CoverageCard } from '../components/CoverageCard';
import { ErrorsCard } from '../components/ErrorsCard';
import { WeakPoints } from '../components/WeakPoints';
import { AchievementsGrid } from '../components/AchievementsGrid';
import { HowWeCount } from '../components/HowWeCount';
import { Badge, Icon, ProgressRing, Skeleton } from '../ui';
import { thousands } from '../lib/format';
import { useAuth } from '../lib/auth';
import { cefrLabel, estimateText } from '../lib/learning';
import { initialStatsTab, rememberStatsTab, STATS_TABS, type StatsTab } from '../lib/statsTabs';
import { goalRing, summaryText } from '../lib/statsView';
import { levelLabel, shieldNotice, shieldsHelp, toNextText, weekDays, weekProgress } from '../lib/game';
import type { Achievements, PlacementResult, ProgressPoint, Stats as S, WeakPoint } from '../lib/types';
import './stats.css';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];

/** Laddning med samma proportioner som skärmen (inget hopp): hjältekort, nivå, streak. */
function StatsSkeleton() {
  return (
    <div className="st-skel" aria-hidden="true" data-testid="stats-skeleton">
      <div className="card st-skel-hero"><Skeleton w={150} h={12} /><Skeleton h={44} r={12} /><div className="st-skel-row"><Skeleton w={132} h={132} r="50%" /><div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 10 }}><Skeleton w="70%" h={34} r={10} /><Skeleton w="90%" h={12} /></div></div></div>
      <div className="card st-skel-row"><Skeleton w={72} h={72} r="50%" /><div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 10 }}><Skeleton w="80%" h={16} /><Skeleton w="50%" h={12} /></div></div>
      <div className="card"><Skeleton w="60%" h={26} r={10} /><Skeleton h={18} r={9} /></div>
    </div>
  );
}

export function Stats() {
  const [s, setS] = useState<S | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [history, setHistory] = useState<PlacementResult[]>([]);
  const [ach, setAch] = useState<Achievements | null>(null);
  const [weeklyDays, setWeeklyDays] = useState(4);
  const [weak, setWeak] = useState<WeakPoint[] | null>(null);
  const [vocab, setVocab] = useState<ProgressPoint[] | null>(null);
  const courseId = useAuth().me?.activeCourseId;
  const [sp, setSp] = useSearchParams();
  const [tab, setTab] = useState<StatsTab>(() => initialStatsTab(sp.get('flik')));
  // Länkar som ändrar ?flik=… medan skärmen är öppen (bakåt, delad länk) följer med.
  const flik = sp.get('flik');
  useEffect(() => { if (flik) setTab(initialStatsTab(flik)); }, [flik]);
  const pick = (t: StatsTab) => { setTab(t); rememberStatsTab(t); setSp({ flik: t }, { replace: true }); };
  useEffect(() => {
    setError(false);
    api.stats(true).then(setS).catch(() => setError(true));
    api.placementResults().then(setHistory).catch(() => setHistory([]));
    api.achievements().then(setAch).catch(() => setAch(null));
    api.settings().then((r) => setWeeklyDays(r.weeklyDays ?? 4)).catch(() => undefined);
    // Svagpunkterna hämtas separat: /stats, som Hem anropar, ska inte bära dem.
    api.weakPoints().then(setWeak).catch(() => setWeak(null));
    // Ordkurvan (ADR 0027) likaså: den skriver dagens bild första gången, så den ska inte fördröja resten.
    api.progress(90).then((r) => setVocab(r.points)).catch(() => setVocab(null));
  }, [courseId, attempt]);

  const days = s?.perDay ?? [];
  const max = Math.max(1, ...days.map((d) => d.count));
  const first = days[0]?.date ? new Date(days[0].date + 'T12:00:00') : null;
  const todayCount = days[days.length - 1]?.count ?? 0;
  const total30 = days.reduce((a, d) => a + d.count, 0);
  const active30 = days.filter((d) => d.count > 0).length;

  const week = s ? weekDays(s.perDay, s.shields.savedDays) : [];
  const goal = s ? goalRing(s.goal) : null;

  return (
    <Shell tall wide>
      <h1 className="title">Statistik</h1>
      {error && !s && <LoadError message="Kunde inte hämta statistiken. Kontrollera nätet och försök igen." onRetry={() => setAttempt((n) => n + 1)} />}
      {!s && !error && (<><p className="sr-only" role="status" data-testid="stats-loading">Hämtar statistiken …</p><StatsSkeleton /></>)}
      {s && (
        <div className="st-tabs seg four" role="group" aria-label="Visa i statistiken" data-testid="st-tabs">
          {STATS_TABS.map((t) => (
            <button key={t.id} type="button" aria-pressed={tab === t.id} data-testid={`st-tab-${t.id}`} onClick={() => pick(t.id)}>{t.label}</button>
          ))}
        </div>
      )}
      {s && (
        <div className="st-page" data-tab={tab}>
          {/* 1. Läget i en rad (varv 4C): nivå, streak och dagens mål syns utan scroll; detaljerna (vecka, streakskydd) ligger i kortet längre ner. */}
          <div className="card st-glance" data-testid="st-glance">
            <section className="st-cell st-level" data-testid="level-card">
              <h2 className="sec-title" id="level-label">{levelLabel(s.level)}</h2>
              <div className="sr-only" data-testid="level-next">{toNextText(s.level)} ({s.level.nextName})</div>
              <ProgressRing value={s.level.pct} size={52} stroke={6} labelledBy="level-label" valueText={toNextText(s.level)}>
                <span className="st-level-num">{s.level.level}</span>
              </ProgressRing>
            </section>
            <section className="st-cell st-streak-mini" data-testid="streak-mini" aria-label="Streak">
              <div className="st-flame"><Icon name="flame-fill" width={22} height={22} /><b className="num" data-testid="streak-num">{s.streak}</b></div>
              <span className="st-cell-lab">{s.streak === 1 ? 'dag' : 'dagar'} i rad</span>
            </section>
            {goal && (
              <section className="st-cell st-goal" data-testid="stats-goal" aria-label="Dagens mål">
                <ProgressRing value={goal.pct} size={52} stroke={6} label="Dagens mål" valueText={`${goal.text}${goal.reached ? '. Målet är nått' : ''}`}>
                  {goal.reached ? <Icon name="check" width={20} height={20} /> : <span className="st-ring-num">{goal.pct}<small>%</small></span>}
                </ProgressRing>
                <span className="st-cell-lab">Dagens mål</span>
              </section>
            )}
          </div>

          {/* 1. Hjälten: vad du kan nu, i en mening och en stor siffra. */}
          {s.coverage ? (
            <CoverageCard coverage={s.coverage} summary={summaryText(s)} />
          ) : (
            <section className="card hero st-hero" data-testid="stats-hero">
              <h2 className="st-eyebrow">Så går det för dig</h2>
              <p className="st-summary serif" data-testid="stats-summary">{summaryText(s)}</p>
              <div className="st-words"><b className="num" data-testid="coverage-words">{thousands(s.learnedLemmas)}</b><span>ord du kan nu</span></div>
            </section>
          )}

          {/* 3. Streak, streakskydd, veckan och dagens mål. */}
          <section className="card st-streak" data-testid="streak-card" aria-labelledby="streak-h">
            <h2 className="sec-title" id="streak-h">Streak och vecka</h2>
            <Badge tone="accent" icon={<Shield />} data-testid="stats-shields">Streakskydd: <b>{s.shields.count}</b> av {s.shields.max}</Badge>
            {shieldNotice(s) && <p className="shield-note" style={{ margin: 0 }}><Shield />{shieldNotice(s)}</p>}
            <WeekDots days={week} labels />
            <div className="st-small" data-testid="stats-week">{weekProgress(week, weeklyDays).text}</div>
            <details className="wk-how" data-testid="shield-how">
              <summary>Så fungerar streakskydd</summary>
              <p>{shieldsHelp(s.shields)}</p>
            </details>
          </section>

          <section className="st-points" aria-labelledby="points-h">
            <h2 className="sec-title" id="points-h">Poäng</h2>
            <div className="tiles" data-testid="points-tiles">
              <div className="tile"><b>{thousands(s.points.today)}</b><span>idag</span></div>
              <div className="tile"><b>{thousands(s.points.week)}</b><span>7 dagar</span></div>
              <div className="tile"><b>{thousands(s.points.total)}</b><span>totalt</span></div>
            </div>
          </section>

          {/* 4. Framsteg över tid. */}
          {vocab && <VocabProgress points={vocab} />}
          <ProgressCharts weeks={s.perWeek} />

          <section className="card st-section st-reps" aria-labelledby="reps-h">
            <div className="st-head">
              <h2 className="sec-title" id="reps-h">Repetitioner per dag</h2>
              <div className="muted st-count">30 dagar</div>
            </div>
            <div className="bars" aria-hidden="true">
              {days.map((d, i) => (
                <div key={d.date} className={i === days.length - 1 ? 'today' : ''} style={{ height: Math.max(3, Math.round((d.count / max) * 78)) }} />
              ))}
            </div>
            <div className="st-axis muted" aria-hidden="true">
              <span>{first ? `${first.getDate()} ${MONTHS[first.getMonth()]}` : ''}</span>
              <span>idag</span>
            </div>
            <p className="st-small" data-testid="reps-summary">
              <b>{thousands(total30)}</b> repetitioner på <b>{active30}</b> av 30 dagar. Idag: <b>{todayCount}</b>.
            </p>
            <div className="tiles two st-tiles" data-testid="stat-tiles">
              <div className="tile" data-testid="stat-retention"><b>{s.retentionPct == null ? '–' : `${s.retentionPct} %`}</b><span>minns (mål {s.targetRetentionPct} %)</span></div>
              <div className="tile" data-testid="stat-tomorrow"><b>{thousands(s.tomorrow.due)}</b><span>kort i morgon, {s.tomorrow.new} nya</span></div>
            </div>
          </section>

          {/* 5. Prestationer. */}
          {ach && <AchievementsGrid ach={ach} />}

          {/* 6. Träna det här: svaga punkter och vanligaste fel, med en gemensam förklaring av hur vi räknar. */}
          {weak && <WeakPoints weak={weak} />}
          <ErrorsCard courseId={courseId} attempt={attempt} />
          <HowWeCount testid="how-we-count" errors />

          {s.hardest.length > 0 && (
            <section className="card flat st-section st-hardest" aria-labelledby="hard-h">
              <h2 className="sec-title" id="hard-h">Svårast just nu</h2>
              <div className="chips">{s.hardest.map((h) => <span className="chip" lang="es" key={h}>{h}</span>)}</div>
            </section>
          )}

          {history.length > 0 && (
            <details className="card flat st-section st-history" data-testid="placement-history">
              <summary>
                <span className="sec-title">Dina placeringstest</span>
                <span className="muted st-small">Senaste: {estimateText(history[0].estimatedVocabulary)} · {cefrLabel(history[0].cefr)}</span>
              </summary>
              <p className="muted st-small">Siffrorna är uppskattningar. <Link to="/placering" className="btn-text">Gör om testet</Link></p>
              <ul className="history-list">
                {history.map((h) => (
                  <li key={h.id}>
                    <span>{new Date(h.takenAt).toLocaleDateString('sv-SE', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                    <span><b>{estimateText(h.estimatedVocabulary)}</b> · {h.cefr}{h.partial ? ' (nedre gräns)' : ''}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </Shell>
  );
}
