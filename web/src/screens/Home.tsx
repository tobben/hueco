import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { Shell } from '../components/Shell';
import { Arrow, Flame, Gear } from '../components/Icons';
import { SyncBadge } from '../components/SyncBadge';
import { EmailBanner } from '../components/EmailBanner';
import { InstallHint } from '../components/InstallHint';
import { CollectionProgress } from '../components/CollectionProgress';
import { roundQuery, setActiveCollection, useActiveCollection } from '../lib/activeCollection';
import { dayPart, greeting, milestone, thousands } from '../lib/format';
import { useAuth } from '../lib/auth';
import { cacheSet, sessionCacheKey } from '../lib/queue';
import { cefrLabel, estimateText, goalText } from '../lib/learning';
import { updateSettings, useSettings } from '../lib/settings';
import type { CollectionInfo, Mode, Stats } from '../lib/types';

const MODES: { id: Mode; label: string }[] = [
  { id: 'choice', label: 'Flerval' },
  { id: 'type', label: 'Skriv' },
  { id: 'listen', label: 'Lyssna' },
  { id: 'translate', label: 'Översätt' }
];

export function Home() {
  const s = useSettings();
  const auth = useAuth();
  const courseId = auth.me?.activeCourseId;
  const nav = useNavigate();
  const [stats, setStats] = useState<Stats | null>(null);
  const [cols, setCols] = useState<CollectionInfo[]>([]);
  const [error, setError] = useState('');
  const [roundSize, setRoundSize] = useState<number | null>(null);
  const active = useActiveCollection();

  useEffect(() => {
    api.stats().then(setStats).catch((e: Error) => setError(e.message));
    api.collections().then(setCols).catch(() => undefined);
    api.settings().then((r) => setRoundSize(r.roundSize)).catch(() => undefined);
  }, [courseId]);

  // En vald samling som inte finns längre nollställs, så att man inte fastnar på en tom runda.
  useEffect(() => {
    if (active && cols.length > 0 && !cols.some((c) => c.slug === active)) setActiveCollection(null);
  }, [active, cols]);

  // Hämta rundan i förväg så att den går att spela offline. Servern bestämmer rundstorleken ur inställningarna.
  useEffect(() => {
    api.session(s.mode, undefined, active).then((r) => cacheSet(sessionCacheKey(s.mode, undefined, undefined, active), r)).catch(() => undefined);
  }, [s.mode, courseId, active]);

  const goal = stats ? milestone(stats.learnedLemmas) : 500;
  const pct = stats ? Math.min(100, Math.round((stats.learnedLemmas / goal) * 100)) : 0;
  const first = (auth.me?.displayName ?? auth.user?.displayName ?? '').trim();
  const activeName = cols.find((c) => c.slug === active)?.name ?? null;
  const placed = auth.me?.courses.find((c) => c.id === courseId) ?? auth.me?.courses[0];
  const hasPlacement = placed?.estimatedVocabulary != null;
  const goalInfo = stats?.goal ? goalText(stats.goal) : null;
  const modes = s.sound ? MODES : MODES.filter((m) => m.id !== 'listen');

  // Ljud av: ett sparat Lyssna-val faller tillbaka på Flerval.
  useEffect(() => {
    if (!s.sound && s.mode === 'listen') updateSettings({ mode: 'choice' });
  }, [s.sound, s.mode]);

  return (
    <Shell>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div className="logo">hueco<span>_</span></div>
        <Link to="/installningar" className="icon-btn" aria-label="Inställningar"><Gear /></Link>
      </div>

      <div>
        <div className="muted" style={{ fontSize: 14 }}>{dayPart()}</div>
        <h1 className="hello">{greeting()}{first ? <>,<br />{first}.</> : '.'}</h1>
      </div>

      <SyncBadge />
      <EmailBanner />
      <InstallHint />
      {error && <div className="notice" role="alert">{error}</div>}

      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <div className="eyebrow">Dagens runda</div>
            <div className="row" style={{ gap: 20, marginTop: 10, alignItems: 'flex-start' }}>
              <div><div className="big-num">{stats?.today.dueRemaining ?? '–'}</div><div className="muted" style={{ fontSize: 13, marginTop: 4 }}>att repetera</div></div>
              <div><div className="big-num" style={{ color: 'var(--accent-ink)' }}>{stats?.today.newRemaining ?? '–'}</div><div className="muted" style={{ fontSize: 13, marginTop: 4 }}>nya meningar</div></div>
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-end' }}>
            <div className="streak"><Flame />{stats?.streak ?? 0} {stats?.streak === 1 ? 'dag' : 'dagar'}</div>
            {stats && <div className="pill-points" data-testid="points-today">{thousands(stats.points.today)} poäng idag</div>}
          </div>
        </div>
        <div className="seg" role="group" aria-label="Spelläge" style={{ gridTemplateColumns: `repeat(${modes.length}, minmax(0, 1fr))` }}>
          {modes.map((m) => (
            <button key={m.id} aria-pressed={s.mode === m.id} onClick={() => updateSettings({ mode: m.id })}>{m.label}</button>
          ))}
        </div>
        <div className="active-chip">
          <span className="chip" data-testid="active-collection">Övar: {active ? (activeName ?? active) : 'Alla samlingar'}</span>
          {active && <button className="btn-text" onClick={() => setActiveCollection(null)}>Alla samlingar</button>}
        </div>
        <button className="btn-primary" onClick={() => nav(`/runda/${s.mode}${roundQuery(active)}`)}>Starta runda{roundSize ? ` · ${roundSize} kort` : ''} <Arrow /></button>
        {stats && stats.hardest.length > 0 && (
          <button className="btn-ghost" style={{ width: '100%' }} onClick={() => nav(`/runda/${s.mode}${roundQuery(active, { focus: 'hard' })}`)}>Träna mina svåra ord</button>
        )}
      </div>

      {goalInfo && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }} data-testid="daily-goal">
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
            <div className="sec-title" id="goal-label">{goalInfo.label}</div>
            {goalInfo.reached && <span className="goal-done" data-testid="goal-reached">Målet är nått</span>}
          </div>
          <div className="bar" role="progressbar" aria-labelledby="goal-label" aria-valuetext={`${goalInfo.label}${goalInfo.reached ? '. Målet är nått' : ''}`} aria-valuenow={goalInfo.pct} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${goalInfo.pct}%` }} /></div>
        </div>
      )}

      {hasPlacement ? (
        <Link to="/placering" className="placement-row" data-testid="placement-row">
          <span>
            <span className="muted" style={{ fontSize: 13, display: 'block' }}>Din uppskattade nivå</span>
            <span style={{ fontSize: 17, fontWeight: 600 }}>{estimateText(placed!.estimatedVocabulary!)}</span>
            {placed!.cefr && <span className="muted" style={{ fontSize: 14 }}> · {cefrLabel(placed!.cefr)}</span>}
          </span>
          <span className="btn-text">Gör om</span>
        </Link>
      ) : (
        <Link to="/placering" className="card placement-card" data-testid="placement-card">
          <div className="sec-title">Hitta din nivå</div>
          <div className="muted" style={{ fontSize: 14, lineHeight: 1.45 }}>Ett kort test (cirka 20 frågor) uppskattar hur många ord du kan, så att nya ord börjar på rätt ställe.</div>
          <span className="btn-text" style={{ alignSelf: 'flex-start' }}>Gör testet <Arrow /></span>
        </Link>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
          <div className="sec-title">Inlärda ord</div>
          <div className="muted" style={{ fontSize: 13 }}>mot {thousands(goal)}</div>
        </div>
        <div className="row" style={{ alignItems: 'baseline', gap: 8 }}>
          <span style={{ fontSize: 28, fontWeight: 600 }}>{stats ? thousands(stats.learnedLemmas) : '–'}</span>
          {stats && <span style={{ fontSize: 13, color: 'var(--good)' }}>+{stats.learnedThisWeek} denna vecka</span>}
        </div>
        <div className="bar" role="progressbar" aria-label="Framsteg mot nästa milstolpe" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${pct}%` }} /></div>
      </div>

      <div>
        <div className="sec-title" style={{ marginBottom: 8 }}>Samlingar</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {cols.map((c) => (
            <button key={c.slug} className="coll-row" aria-pressed={active === c.slug} aria-label={`${c.name}: inlärda ${c.learned} av ${c.total}. ${active === c.slug ? 'Vald, tryck för att välja alla samlingar' : 'Tryck för att öva bara den här'}`}
              onClick={() => setActiveCollection(active === c.slug ? null : c.slug)}>
              <span className="row" style={{ justifyContent: 'space-between', gap: 12 }}>
                <span style={{ fontSize: 15 }}>{c.name}</span>
                <span style={{ fontSize: 14, fontWeight: 600 }}>{c.total ? Math.round((c.learned / c.total) * 100) : 0} %</span>
              </span>
              <CollectionProgress learned={c.learned} seen={c.seen} total={c.total} />
              <span className="muted" style={{ fontSize: 13 }}>inlärda {thousands(c.learned)} av {thousands(c.total)} · sedda {thousands(c.seen)}</span>
            </button>
          ))}
        </div>
      </div>
    </Shell>
  );
}
