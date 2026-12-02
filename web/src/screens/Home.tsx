import { useEffect, useState, useSyncExternalStore } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { Shell } from '../components/Shell';
import { Arrow, Chevron, Gear, Shield } from '../components/Icons';
import { Button, Icon, Skeleton, type IconName } from '../ui';
import { haptics } from '../platform';
import { GameStrip } from '../components/GameStrip';
import { SyncBadge } from '../components/SyncBadge';
import { EmailBanner } from '../components/EmailBanner';
import { InstallHint } from '../components/InstallHint';
import { StorageWarning } from '../components/StorageWarning';
import { LoadError } from '../components/LoadError';
import { FIRST_ROUND_PATH, isFirstRun } from '../lib/firstRun';
import { CollectionProgress } from '../components/CollectionProgress';
import { roundQuery, setActiveCollection, useActiveCollection } from '../lib/activeCollection';
import { dayPart, greeting, milestone, thousands } from '../lib/format';
import { useAuth } from '../lib/auth';
import { cacheSet, sessionCacheKey } from '../lib/queue';
import { cefrLabel, estimateText, goalText } from '../lib/learning';
import { shieldNotice, shieldsText } from '../lib/game';
import { updateSettings, useSettings } from '../lib/settings';
import { canSpeak } from '../lib/audio';
import { goalDone, planCounts, planText, smartButtonText } from '../lib/smartRound';
import { peekRound } from '../lib/roundResume';
import type { CollectionInfo, Mode, SessionResponse, Stats } from '../lib/types';

const MODES: { id: Mode; label: string; icon: IconName }[] = [
  { id: 'choice', label: 'Flerval', icon: 'choice' },
  { id: 'type', label: 'Skriv', icon: 'pencil' },
  { id: 'listen', label: 'Lyssna', icon: 'headphones' },
  { id: 'dictate', label: 'Diktamen', icon: 'waveform' },
  { id: 'translate', label: 'Översätt', icon: 'language' }
];

/** Så många samlingar visas direkt på Hem (plus den valda); resten nås via "Alla samlingar" på Samlingar. Håller Hem kort. */
const HOME_COLLECTIONS = 3;

/** Hemmets övre rad: logotyp, streak (när den finns) och inställningar. */
function TopRow({ streak }: { streak?: number }) {
  return (
    <div className="home-top">
      <div className="logo">hueco<span>_</span></div>
      <div className="home-top-r">
        {streak !== undefined && <div className="streak" data-testid="streak"><Icon name="flame-fill" />{streak} {streak === 1 ? 'dag' : 'dagar'}</div>}
        <Link to="/installningar" className="icon-btn" aria-label="Inställningar"><Gear /></Link>
      </div>
    </div>
  );
}

/** Förstagångsvyns illustration: en mening med en lucka, så att nybörjaren ser vad appen går ut på innan första trycket. Dekorativ. */
function GapDemo() {
  return (
    <div className="gap-demo" aria-hidden="true">
      <div className="gap-demo-s serif" lang="es">Me gusta <span className="gap-demo-gap">caminar</span> por la playa.</div>
      <div className="gap-demo-t" lang="en">I like walking on the beach.</div>
      <div className="gap-demo-o"><span lang="es">correr</span><span lang="es" className="on">caminar</span><span lang="es">nadar</span></div>
    </div>
  );
}

/** Hur många lägessegment som visas styr layouten (se .seg i styles.css): tre eller färre i en rad, fyra i en rad (två rader under 360 px), fem som 3 + 2. */
const SEG_CLASS: Record<number, string> = { 4: 'seg four', 5: 'seg five' };

/** Ett helt nytt konto (inga poäng, ingen streak) ser ingen spelrad: förstagångsflödet hålls kort. */
const showStrip = (s: Stats) => s.points.total > 0 || s.streak > 0;

/** Placeringstestet är valfritt och aldrig ett hinder: ett lugnt kort. `intro` = förstagångsvyn, med frågan i klartext. */
function PlacementCard({ intro }: { intro?: boolean }) {
  return (
    <Link to="/placering" className="card placement-card" data-testid="placement-card">
      <h2 className="sec-title">{intro ? 'Kan du redan lite spanska?' : 'Hitta din nivå'}</h2>
      <div className="muted" style={{ fontSize: '0.8235rem', lineHeight: 1.45 }}>
        {intro ? 'Gör ett kort test (under 5 minuter) så börjar du på rätt nivå och slipper ord du redan kan. Du kan också göra det senare.' : 'Ett kort test (cirka 20 frågor, under 5 minuter) uppskattar hur många ord du kan, så att nya ord börjar på rätt ställe.'}
      </div>
      <span className="btn-text" style={{ alignSelf: 'flex-start' }}>{intro ? 'Hitta min nivå' : 'Gör testet'} <Arrow /></span>
    </Link>
  );
}

/**
 * Smala eller låga skärmar (under 360 px bredd eller 600 px höjd, till exempel iPhone SE 1:a gen): där får "Starta runda" inte skjutas ner av
 * spelraden. Nivå, vecka och streakskydd flyttas då till ett eget block under kortet, och kortets rubrik har kvar bara streak och poäng.
 */
const COMPACT_QUERY = '(max-width: 359px), (max-height: 600px)';
function useCompact(): boolean {
  return useSyncExternalStore(
    (cb) => { const m = window.matchMedia(COMPACT_QUERY); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb); },
    () => window.matchMedia(COMPACT_QUERY).matches,
    () => false
  );
}

export function Home() {
  const compact = useCompact();
  const s = useSettings();
  const auth = useAuth();
  const courseId = auth.me?.activeCourseId;
  const nav = useNavigate();
  const [stats, setStats] = useState<Stats | null>(null);
  const [cols, setCols] = useState<CollectionInfo[]>([]);
  const [error, setError] = useState(false);
  const [roundSize, setRoundSize] = useState<number | null>(null);
  const [weeklyDays, setWeeklyDays] = useState(4);
  /** Dagens runda (ADR 0016): den förhämtade blandningen, för "12 kort" och vad den innehåller. Null tills den hämtats (eller offline utan cache). */
  const [plan, setPlan] = useState<SessionResponse | null>(null);
  const active = useActiveCollection();

  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setError(false);
    api.stats().then(setStats).catch(() => setError(true));
    api.collections().then(setCols).catch(() => undefined);
    api.settings().then((r) => { setRoundSize(r.roundSize); setWeeklyDays(r.weeklyDays ?? 4); }).catch(() => undefined);
  }, [courseId, attempt]);

  // En vald samling som inte finns längre nollställs, så att man inte fastnar på en tom runda.
  useEffect(() => {
    if (active && cols.length > 0 && !cols.some((c) => c.slug === active)) setActiveCollection(null);
  }, [active, cols]);

  // Hämta rundan i förväg så att den går att spela offline. Servern bestämmer rundstorleken ur inställningarna.
  useEffect(() => {
    // Diktamen frågar efter meningar för talsyntesen (tts=true), som Rundan gör, så att samma cachenyckel används offline.
    const speech = s.mode === 'dictate' && canSpeak();
    api.session(s.mode, undefined, active, null, speech).then((r) => cacheSet(sessionCacheKey(s.mode, undefined, undefined, active, null, speech), r)).catch(() => undefined);
  }, [s.mode, courseId, active]);

  // Dagens runda hämtas i förväg på samma sätt (visar antal kort och blandning, och går att spela offline). Läget är det senast valda (s.mode).
  useEffect(() => {
    let live = true;
    const speech = s.mode === 'dictate' && canSpeak();
    api.session(s.mode, undefined, null, null, speech, true)
      .then((r) => { if (live) { setPlan(r); void cacheSet(sessionCacheKey(s.mode, undefined, undefined, null, null, speech, true), r); } })
      .catch(() => { if (live) setPlan(null); });
    return () => { live = false; };
  }, [s.mode, courseId, attempt]);

  const goal = stats ? milestone(stats.learnedLemmas) : 500;
  const pct = stats ? Math.min(100, Math.round((stats.learnedLemmas / goal) * 100)) : 0;
  const first = (auth.me?.displayName ?? auth.user?.displayName ?? '').trim();
  const activeName = cols.find((c) => c.slug === active)?.name ?? null;
  const placed = auth.me?.courses.find((c) => c.id === courseId) ?? auth.me?.courses[0];
  const hasPlacement = placed?.estimatedVocabulary != null;
  /** Förstagångsflödet (ADR 0019): ett konto utan besvarat kort ser bara ett stort "Börja". Okänt (stats saknas) räknas inte som nytt. */
  const firstRun = !!stats && isFirstRun(stats);
  const goalInfo = stats?.goal ? goalText(stats.goal) : null;
  // Dagens runda: antal kort, vad den innehåller, om dagens mål är klart, och en påbörjad (sparad) runda som återupptas som vanligt.
  const planInfo = plan ? planCounts(plan.cards) : null;
  const saved = peekRound(auth.user?.id, { mode: s.mode, collection: null, focus: null, smart: true });
  const savedLeft = saved ? saved.cards.length - saved.idx : null;
  const done = stats && roundSize ? goalDone(stats, roundSize) : false;
  const smartText = smartButtonText({ cards: planInfo?.total || null, done, remaining: savedLeft });
  // Ljud av döljer Lyssna och Diktamen. Diktamen kräver dessutom att enheten kan läsa upp spanska (ljudfiler finns inte alltid, så de räknas inte här).
  const speaks = canSpeak();
  const modes = MODES.filter((m) => (m.id === 'listen' ? s.sound : m.id === 'dictate' ? s.sound && speaks : true));

  // Ljud av (eller ingen talsyntes): ett sparat Lyssna- eller Diktamen-val faller tillbaka på Flerval.
  useEffect(() => {
    if ((!s.sound && s.mode === 'listen') || (!(s.sound && speaks) && s.mode === 'dictate')) updateSettings({ mode: 'choice' });
  }, [s.sound, speaks, s.mode]);

  // Tills statistiken kommit vet vi inte om kontot är nytt: visa bara hälsningen, så att nya konton inte ser den fulla startsidan blinka förbi.
  if (!stats && !error) return (
    <Shell>
      <TopRow />
      <h1 className="hello">{greeting()}{first ? `, ${first}.` : '.'}</h1>
      <p className="sr-only" role="status">Hämtar…</p>
      {/* Skelett med samma mått som huvudkortet, så att sidan inte hoppar när statistiken kommer (och bara hälsningen avslöjar inget om kontot, ADR 0019). */}
      <div className="card home-card skeleton-card" aria-hidden="true">
        <Skeleton w={64} h={12} />
        <div className="stats-row"><Skeleton w={56} h={34} r={10} /><Skeleton w={56} h={34} r={10} /></div>
        <Skeleton h={56} r={20} />
        <Skeleton w="70%" h={12} />
      </div>
    </Shell>
  );

  if (firstRun) return (
    <Shell>
      <TopRow />
      <GapDemo />
      <div>
        <h1 className="hello first-h">Hej{first ? `, ${first}` : ''}!</h1>
        <p className="muted" style={{ fontSize: 'var(--fs-ui)', lineHeight: 1.5, marginTop: 6 }}>Du lär dig spanska genom att fylla i ordet som saknas i en mening.</p>
      </div>
      <div className="card first-card" data-testid="first-run">
        <h2 className="sec-title">Din första runda</h2>
        <p style={{ margin: 0, lineHeight: 1.5 }}>Fem korta meningar. Välj det ord som passar i luckan. Det tar ungefär en minut, och det gör inget om du svarar fel.</p>
        <Button className="first-start" data-testid="first-start" haptic="light" iconRight={<Arrow />} onClick={() => nav(FIRST_ROUND_PATH)}>Börja</Button>
      </div>
      <PlacementCard intro />
    </Shell>
  );

  const shownCols = cols.filter((c, i) => i < HOME_COLLECTIONS || c.slug === active);
  const hiddenCols = cols.length - shownCols.length;

  return (
    <Shell>
      <TopRow streak={stats?.streak} />

      <div>
        <div className="muted" style={{ fontSize: 'var(--fs-label)' }}>{dayPart()}</div>
        <h1 className="hello">{greeting()}{first ? `, ${first}.` : '.'}</h1>
      </div>

      <SyncBadge />
      {error && !stats && <LoadError message="Kunde inte hämta dagens runda. Kontrollera nätet och försök igen." onRetry={() => setAttempt((n) => n + 1)} />}

      <div className="card hero home-card">
        <div className="hero-top">
          <div style={{ minWidth: 0 }}>
            <h2 className="eyebrow">Idag</h2>
            {(stats || !error) && (
              <div className="stats-row">
                <div><div className="big-num">{stats?.today.dueRemaining ?? '–'}</div><div className="stat-lab">att repetera</div></div>
                <div><div className="big-num" style={{ color: 'var(--accent-ink)' }}>{stats?.today.newRemaining ?? '–'}</div><div className="stat-lab">nya meningar</div></div>
              </div>
            )}
          </div>
          <div className="hero-side">
            {stats && <div className="pill-points" data-testid="points-today">{thousands(stats.points.today)} poäng idag</div>}
            {stats && !compact && (stats.streak > 0 || stats.shields.count > 0) && <div className="shield-line" data-testid="shields"><Shield />{shieldsText(stats.shields)}</div>}
          </div>
        </div>
        <div className="smart-block" data-testid="smart-block">
          <button className="btn-primary smart-start" data-testid="smart-start" aria-describedby="smart-plan"
            onClick={() => { haptics.impact('light'); nav(`/runda/${s.mode}${roundQuery(null, { smart: true })}`); }}>{smartText} <Arrow /></button>
          <p className="smart-plan" id="smart-plan" data-testid="smart-plan">
            {savedLeft ? 'Du har en påbörjad runda. ' : ''}
            {done && !savedLeft ? 'Bra jobbat, dagens mål är klart. Vill du köra en till? ' : ''}
            {planInfo && planInfo.total > 0 ? `Appen har valt åt dig: ${planText(planInfo)}.` : planInfo ? 'Inget väntar just nu. Välj själv nedan, eller kom tillbaka senare.' : 'Appen väljer kort åt dig: repetitioner, svaga punkter och nya ord.'}
          </p>
        </div>
        {stats && !compact && shieldNotice(stats) && <p className="shield-note" data-testid="shield-notice"><Shield />{shieldNotice(stats)}</p>}
        {stats && !compact && showStrip(stats) && <GameStrip stats={stats} weeklyDays={weeklyDays} />}
      </div>

      <div className="card own-card">
        <h2 className="sec-title own-choice" id="own-choice">Välj själv</h2>
        <p className="muted own-help" style={{ margin: 0, fontSize: 'var(--fs-small)', lineHeight: 1.45 }}>Läge är hur du svarar. En samling är en grupp ord eller meningar att öva på.</p>
        <div className={`${SEG_CLASS[modes.length] ?? 'seg'} modes`} role="group" aria-label="Spelläge" style={SEG_CLASS[modes.length] ? undefined : { gridTemplateColumns: `repeat(${modes.length}, minmax(0, 1fr))` }}>
          {modes.map((m) => (
            <button key={m.id} aria-pressed={s.mode === m.id} onClick={() => { haptics.selection(); updateSettings({ mode: m.id }); }}><Icon name={m.icon} width={20} height={20} />{m.label}</button>
          ))}
        </div>
        <div className="active-chip">
          <span className="chip" data-testid="active-collection">Övar: {active ? (activeName ?? active) : 'Alla samlingar'}</span>
          {active && <button className="btn-text" onClick={() => setActiveCollection(null)}>Alla samlingar</button>}
        </div>
        <button className="btn-ghost" style={{ width: '100%' }} onClick={() => nav(`/runda/${s.mode}${roundQuery(active)}`)}>Starta runda{roundSize ? ` · ${roundSize} kort` : ''} <Arrow /></button>
        {stats && stats.hardest.length > 0 && (
          <button className="btn-ghost" style={{ width: '100%' }} onClick={() => nav(`/runda/${s.mode}${roundQuery(active, { focus: 'hard' })}`)}>Träna mina svåra ord</button>
        )}
      </div>

      {stats && compact && showStrip(stats) && (
        <div className="game-below">
          {shieldNotice(stats) && <p className="shield-note" data-testid="shield-notice"><Shield />{shieldNotice(stats)}</p>}
          <GameStrip stats={stats} weeklyDays={weeklyDays} shields />
        </div>
      )}

      <EmailBanner />
      <StorageWarning />
      <InstallHint />

      {goalInfo && (
        <div className="card flat goal-card" data-testid="daily-goal">
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
            <h2 className="sec-title" id="goal-label">{goalInfo.label}</h2>
            {goalInfo.reached && <span className="goal-done" data-testid="goal-reached">Målet är nått</span>}
          </div>
          <div className="bar" role="progressbar" aria-labelledby="goal-label" aria-valuetext={`${goalInfo.label}${goalInfo.reached ? '. Målet är nått' : ''}`} aria-valuenow={goalInfo.pct} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${goalInfo.pct}%` }} /></div>
        </div>
      )}

      <div className="card flat words-card">
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
          <h2 className="sec-title">Inlärda ord</h2>
          <div className="muted" style={{ fontSize: 'var(--fs-small)' }}>mot {thousands(goal)}</div>
        </div>
        <div className="row" style={{ alignItems: 'baseline', gap: 8 }}>
          <span className="num" style={{ fontSize: 'var(--fs-headline)', fontWeight: 700 }}>{stats ? thousands(stats.learnedLemmas) : '–'}</span>
          {stats && <span className="gain">+{stats.learnedThisWeek} denna vecka</span>}
        </div>
        <div className="bar" role="progressbar" aria-label="Framsteg mot nästa milstolpe" aria-valuetext={stats ? `${thousands(stats.learnedLemmas)} av ${thousands(goal)} ord` : undefined} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${pct}%` }} /></div>
      </div>

      {hasPlacement ? (
        <Link to="/placering" className="placement-row" data-testid="placement-row">
          <span>
            <span className="muted" style={{ fontSize: 'var(--fs-small)', display: 'block' }}>Din uppskattade nivå</span>
            <span style={{ fontSize: '1rem', fontWeight: 650 }}>{estimateText(placed!.estimatedVocabulary!)}</span>
            {placed!.cefr && <span className="muted" style={{ fontSize: 'var(--fs-label)' }}> · {cefrLabel(placed!.cefr)}</span>}
          </span>
          <span className="btn-text">Gör om</span>
        </Link>
      ) : <PlacementCard />}

      <div className="coll-section">
        <h2 className="sec-title">Samlingar</h2>
        {cols.length === 0 && <p className="muted" style={{ margin: 0, fontSize: 'var(--fs-label)', lineHeight: 1.45 }}>Här dyker samlingarna upp, till exempel de vanligaste orden. Tills vidare väljer Dagens runda åt dig.</p>}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {shownCols.map((c) => (
            <button key={c.slug} className="coll-row" aria-pressed={active === c.slug} aria-label={`${c.name}: inlärda ${c.learned} av ${c.total}. ${active === c.slug ? 'Vald, tryck för att välja alla samlingar' : 'Tryck för att öva bara den här'}`}
              onClick={() => { haptics.selection(); setActiveCollection(active === c.slug ? null : c.slug); }}>
              <span className="row" style={{ justifyContent: 'space-between', gap: 12 }}>
                <span style={{ fontSize: 'var(--fs-ui)', fontWeight: 600 }}>{c.name}</span>
                <span className="num" style={{ fontSize: 'var(--fs-label)', fontWeight: 700 }}>{c.total ? Math.round((c.learned / c.total) * 100) : 0} %</span>
              </span>
              <CollectionProgress learned={c.learned} seen={c.seen} total={c.total} />
              <span className="muted" style={{ fontSize: 'var(--fs-small)' }}>inlärda {thousands(c.learned)} av {thousands(c.total)} · sedda {thousands(c.seen)}</span>
            </button>
          ))}
          {hiddenCols > 0 && (
            <Link to="/samlingar" className="more-link" data-testid="all-collections">Visa alla {cols.length} samlingar <Chevron /></Link>
          )}
        </div>
      </div>
    </Shell>
  );
}
