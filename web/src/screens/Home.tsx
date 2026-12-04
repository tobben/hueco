import { useEffect, useState, useSyncExternalStore } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { Shell } from '../components/Shell';
import { Arrow, Chevron, Gear, Shield } from '../components/Icons';
import { Button, Card, Icon, ListRow, ProgressRing, Sheet, Wordmark, type IconName } from '../ui';
import { GapSentence, IllusStairs } from '../components/Illustrations';
import { haptics, kv } from '../platform';
import { GameStrip } from '../components/GameStrip';
import { SyncBadge } from '../components/SyncBadge';
import { EmailBanner } from '../components/EmailBanner';
import { InstallHint } from '../components/InstallHint';
import { StorageWarning } from '../components/StorageWarning';
import { LoadError } from '../components/LoadError';
import { FIRST_ROUND_PATH, isFirstRun } from '../lib/firstRun';
import { CollectionProgress } from '../components/CollectionProgress';
import { SupportNudge } from '../components/SupportCard';
import './home.css';
import { roundQuery, setActiveCollection, useActiveCollection } from '../lib/activeCollection';
import { dayPart, greeting, milestone, thousands } from '../lib/format';
import { useAuth } from '../lib/auth';
import { noteStats } from '../lib/railStats';
import { cacheSet, sessionCacheKey } from '../lib/queue';
import { cefrLabel, estimateText, goalText } from '../lib/learning';
import { shieldNotice, shieldsText } from '../lib/game';
import { updateSettings, useSettings } from '../lib/settings';
import { canSpeak } from '../lib/audio';
import { GoalPlanCard } from '../components/GoalPlan';
import { isTheme, planLine, planSpoken, syncPending } from '../lib/goalPlan';
import { adoptServerDialect, syncDialect } from '../lib/dialect';
import { goalDone, planCounts, planText, smartButtonText } from '../lib/smartRound';
import { peekRound } from '../lib/roundResume';
import type { CollectionInfo, Mode, ServerSettings, SessionResponse, Stats } from '../lib/types';

const MODES: { id: Mode; label: string; icon: IconName; help: string }[] = [
  { id: 'choice', label: 'Flerval', icon: 'choice', help: 'Välj rätt ord bland alternativen.' },
  { id: 'type', label: 'Skriv', icon: 'pencil', help: 'Skriv ordet som saknas.' },
  { id: 'listen', label: 'Lyssna', icon: 'headphones', help: 'Lyssna på meningen och fyll i luckan.' },
  { id: 'dictate', label: 'Diktamen', icon: 'waveform', help: 'Skriv hela meningen du hör.' },
  { id: 'translate', label: 'Översätt', icon: 'language', help: 'Översätt en engelsk mening till spanska.' }
];

/** Så många samlingar visas i arket "Fler val" (plus den valda); resten nås via "Visa alla" på Samlingar. */
const HOME_COLLECTIONS = 4;

/** Hemmets övre rad: logotyp, streak (när den finns) och inställningar. */
function TopRow({ streak, ph }: { streak?: number; ph?: boolean }) {  // streak visas här bara när hjältekortets spelrad inte gör det (liten skärm, inga poäng än)
  return (
    <div className="home-top">
      <Wordmark />
      <div className="home-top-r">
        {ph && <div className="streak sk-t" aria-hidden="true"><Icon name="flame-fill" />12 dagar</div>}
        {streak !== undefined && <div className="streak" data-testid="streak"><Icon name="flame-fill" />{streak} {streak === 1 ? 'dag' : 'dagar'}</div>}
        <Link to="/installningar" className="icon-btn" aria-label="Inställningar"><Gear /></Link>
      </div>
    </div>
  );
}

/** Hur många lägessegment som visas styr layouten (se .seg i styles.css): tre eller färre i en rad, fyra i en rad (två rader under 360 px), fem som 3 + 2. */
const SEG_CLASS: Record<number, string> = { 4: 'seg four', 5: 'seg five' };

/** Ett helt nytt konto (inga poäng, ingen streak) ser ingen spelrad: förstagångsflödet hålls kort. */
const showStrip = (s: Stats) => s.points.total > 0 || s.streak > 0;

/** Placeringstestet är valfritt och aldrig ett hinder: ett lugnt kort. `intro` = förstagångsvyn, med frågan i klartext; annars en kompakt rad. */
function PlacementCard({ intro }: { intro?: boolean }) {
  if (!intro) return (
    <Link to="/placering" className="lrow placement-lrow" data-testid="placement-card">
      <span className="lrow-ico" aria-hidden="true"><Icon name="target" /></span>
      <span className="lrow-main">
        <h2 className="lrow-title">Hitta din nivå</h2>
        <span className="lrow-sub">Ett kort test, under 5 minuter.</span>
      </span>
      <span className="lrow-chev" aria-hidden="true"><Chevron /></span>
    </Link>
  );
  return (
    <Link to="/placering" className="card placement-card intro" data-testid="placement-card">
      <IllusStairs />
      <h2 className="sec-title">Kan du redan lite spanska?</h2>
      <div className="muted placement-intro-t">Ett kort test, under 5 minuter.</div>
      <span className="placement-intro-b" aria-hidden="true"><Chevron /></span>
    </Link>
  );
}

/** Förklaringen av "läge" och "samling" ligger bakom ett litet frågetecken, så att Välj själv inte behöver ett stycke text. */
function OwnHelp({ modes, onClose }: { modes: typeof MODES; onClose: () => void }) {
  return (
    <Sheet onClose={onClose} labelledBy="own-help-h" testId="own-help-sheet">
      {(close) => (
        <>
          <div className="sheet-head">
            <h2 id="own-help-h" className="own-help-h">Läge och samling</h2>
            <button type="button" className="icon-btn plain" onClick={close} aria-label="Stäng"><Icon name="close" /></button>
          </div>
          <p className="own-help-p">Läge är hur du svarar. En samling är en grupp ord eller meningar att öva på.</p>
          <dl className="own-help-l">
            {modes.map((m) => (<div key={m.id}><dt><Icon name={m.icon} width={18} height={18} />{m.label}</dt><dd>{m.help}</dd></div>))}
          </dl>
        </>
      )}
    </Sheet>
  );
}

/** "Fler val": samling (med framsteg), svåra ord och vägen till alla samlingar. Samlar det som förut var ett eget avsnitt på Hem i ett ark. */
function OwnMore({ cols, shown, hidden, active, hasHard, onPick, onHard, onClose }: {
  cols: CollectionInfo[]; shown: CollectionInfo[]; hidden: number; active: string | null; hasHard: boolean;
  onPick: (slug: string | null) => void; onHard: () => void; onClose: () => void;
}) {
  return (
    <Sheet onClose={onClose} labelledBy="own-more-h" testId="own-more-sheet" className="sheet-own">
      {(close) => (
        <>
          <div className="sheet-head">
            <h2 id="own-more-h" className="own-help-h">Fler val</h2>
            <button type="button" className="icon-btn plain" onClick={close} aria-label="Stäng"><Icon name="close" /></button>
          </div>
          <div className="own-more-list" role="group" aria-label="Samling att öva på">
            <button type="button" className="coll-row" data-testid="coll-all" aria-pressed={active === null} onClick={() => { haptics.selection(); onPick(null); close(); }}>
              <span className="coll-row-top"><span className="coll-row-n">Alla samlingar</span><span className="coll-row-p muted">Dagens mix</span></span>
            </button>
            {cols.length === 0 && <p className="muted coll-empty-note">Här dyker samlingarna upp, till exempel de vanligaste orden. Tills vidare väljer Dagens runda åt dig.</p>}
            {shown.map((c) => (
              <button key={c.slug} type="button" className="coll-row" aria-pressed={active === c.slug} aria-label={`${c.name}: inlärda ${c.learned} av ${c.total}. ${active === c.slug ? 'Vald, tryck för att välja alla samlingar' : 'Tryck för att öva bara den här'}`}
                onClick={() => { haptics.selection(); onPick(active === c.slug ? null : c.slug); close(); }}>
                <span className="coll-row-top">
                  <span className="coll-row-n">{c.name}</span>
                  <span className="num coll-row-p">{c.total ? Math.round((c.learned / c.total) * 100) : 0} %</span>
                </span>
                <CollectionProgress learned={c.learned} seen={c.seen} total={c.total} />
              </button>
            ))}
            {hidden > 0 && <Link to="/samlingar" className="more-link" data-testid="all-collections" onClick={close}>Visa alla {cols.length} samlingar <Chevron /></Link>}
          </div>
          {hasHard && (
            <button type="button" className="own-row" data-testid="own-hard" onClick={() => { close(); onHard(); }}><Icon name="target" width={18} height={18} /><span className="own-row-t">Träna mina svåra ord</span><Chevron /></button>
          )}
        </>
      )}
    </Sheet>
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

const SHAPE_KEY = 'hueco.homeShape';

/** Hemmets lilla välkomströrelse (streaklågan tänds, målringen fylls) spelas en gång per appstart, inte varje gång man byter flik. */
let introPlayed = false;

/**
 * Skelettet har huvudkortets verkliga struktur (samma klasser, samma textrader) men genomskinlig text, så att höjden blir exakt densamma som innehållets
 * och sidan inte hoppar när statistiken kommer (CLS 0). Spelraden tas med om kontot sist visade den (annars ett nytt konto, ADR 0019: bara hälsningen avslöjar inget).
 */
function HomeSkeleton({ strip }: { strip: boolean }) {
  return (
    <div className="card hero home-card sk-hero" aria-hidden="true" data-testid="home-skeleton">
      <div className="hero-top">
        <div className="hero-main">
          <div className="eyebrow sk-t">Idag</div>
          <div className="stats-row">
            <div><div className="big-num sk-t">0</div><div className="stat-lab sk-t">att repetera</div></div>
            <div><div className="big-num sk-t">0</div><div className="stat-lab sk-t">nya meningar</div></div>
          </div>
        </div>
        <div className="hero-side"><div className="pill-points sk-t">0 poäng idag</div></div>
      </div>
      <div className="smart-block">
        <span className="btn-primary smart-start sk-block" />
        <p className="smart-plan sk-t">Appen har valt åt dig: 6 repetitioner, 4 nya ord.</p>
      </div>
      {strip && (
        <div className="game-strip sk-strip">
          <span className="gs-main"><span className="streak sk-t"><Icon name="flame-fill" />12 dagar</span><span className="gs-level"><span className="gs-title sk-t">Nivå 14 · Samtalspartner</span><span className="bar thin" /><span className="gs-sub sk-t">240 poäng till nivå 15</span></span></span>
          <span className="gs-week"><span className="weekdots"><span className="wd"><span className="dot" /></span></span><span className="gs-sub sk-t">2 av 4 dagar denna vecka</span></span>
        </div>
      )}
    </div>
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
  const [help, setHelp] = useState(false);
  const [more, setMore] = useState(false);
  const [intro] = useState(() => !introPlayed);
  const [roundSize, setRoundSize] = useState<number | null>(null);
  const [weeklyDays, setWeeklyDays] = useState(4);
  /** Mål och plan (ADR 0024): serverns inställningar som planraden visar (null tills de hämtats). */
  const [planSrv, setPlanSrv] = useState<Pick<ServerSettings, 'dailyMinutes' | 'weeklyDays' | 'dailyGoalPoints' | 'goalTheme'> | null>(null);
  const [pickGoal, setPickGoal] = useState(false);
  /** Dagens runda (ADR 0016): den förhämtade blandningen, för "12 kort" och vad den innehåller. Null tills den hämtats (eller offline utan cache). */
  const [plan, setPlan] = useState<SessionResponse | null>(null);
  const active = useActiveCollection();

  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setError(false);
    api.stats().then((r) => { setStats(r); noteStats(auth.user?.id, r); }).catch(() => setError(true));
    api.collections().then(setCols).catch(() => undefined);
    api.settings().then((r) => { setRoundSize(r.roundSize); setWeeklyDays(r.weeklyDays ?? 4); setPlanSrv(r); adoptServerDialect(r); void syncDialect(r); }).catch(() => undefined);
    // Svar på målfrågorna som inte nådde servern (offline vid första försöket) skickas nu.
    void syncPending().then((r) => { if (r) { setRoundSize(r.roundSize); setWeeklyDays(r.weeklyDays ?? 4); setPlanSrv(r); } });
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

  useEffect(() => { if (stats) introPlayed = true; }, [stats]);
  useEffect(() => { if (stats) kv.set(SHAPE_KEY, showStrip(stats) && !isFirstRun(stats) ? 'strip' : 'plain'); }, [stats]);

  const goal = stats ? milestone(stats.learnedLemmas) : 500;
  const pct = stats ? Math.min(100, Math.round((stats.learnedLemmas / goal) * 100)) : 0;
  const first = (auth.me?.displayName ?? auth.user?.displayName ?? '').trim();
  const activeName = cols.find((c) => c.slug === active)?.name ?? null;
  const placed = auth.me?.courses.find((c) => c.id === courseId) ?? auth.me?.courses[0];
  const hasPlacement = placed?.estimatedVocabulary != null;
  /** Förstagångsflödet (ADR 0019): ett konto utan besvarat kort ser bara ett stort "Börja". Okänt (stats saknas) räknas inte som nytt. */
  const firstRun = !!stats && isFirstRun(stats);
  const planRow = planLine(planSrv);
  const hasGoalChoice = isTheme(planSrv?.goalTheme);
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
    <Shell wide className="home-page">
      <TopRow ph={compact && kv.get(SHAPE_KEY) !== 'plain'} />
      <div>
        <div className="muted hello-part">{dayPart()}</div>
        <h1 className="hello">{greeting()}{first ? `, ${first}.` : '.'}</h1>
      </div>
      <p className="sr-only" role="status">Hämtar…</p>
      <div className="home-col home-a">
        <HomeSkeleton strip={!compact && kv.get(SHAPE_KEY) !== 'plain'} />
      </div>
    </Shell>
  );

  if (firstRun) return (
    <Shell>
      <TopRow />
      <div className="ob-hello">
        <h1 className="hello first-h">Hej{first ? `, ${first}` : ''}!</h1>
        <p>Du lär dig spanska genom att fylla i ordet som saknas i en mening.</p>
      </div>
      <Card className="ob-demo"><GapSentence before="Yo " word="hablo" after=" español." translation="Jag talar spanska." options={['hablo', 'hablas', 'habla']} /></Card>
      <Card tone="hero" className="ob-card first-card" data-testid="first-run">
        <h2 className="sec-title">Din första runda</h2>
        <ul className="ob-points">
          <li><span className="p-ico"><Icon name="choice" /></span><span>Fem korta meningar. Välj det ord som passar i luckan.</span></li>
          <li><span className="p-ico"><Icon name="clock" /></span><span>Ca 1 minut</span></li>
          <li><span className="p-ico"><Icon name="heart" /></span><span>Fel är okej</span></li>
        </ul>
        <Button className="first-start ob-start" data-testid="first-start" haptic="light" iconRight={<Arrow />} onClick={() => nav(FIRST_ROUND_PATH)}>Börja</Button>
      </Card>
      <PlacementCard intro />
    </Shell>
  );

  const shownCols = cols.filter((c, i) => i < HOME_COLLECTIONS || c.slug === active);
  const hiddenCols = cols.length - shownCols.length;

  return (
    <Shell wide className={`home-page${intro ? ' home-intro' : ''}`}>
      <TopRow streak={compact || (stats && !showStrip(stats)) ? stats?.streak : undefined} />

      <div>
        <div className="muted hello-part">{dayPart()}</div>
        <h1 className="hello">{greeting()}{first ? `, ${first}.` : '.'}</h1>
      </div>

      <SyncBadge />
      {error && !stats && <LoadError message="Kunde inte hämta dagens runda. Kontrollera nätet och försök igen." onRetry={() => setAttempt((n) => n + 1)} />}

      <div className="home-col home-a">
      <div className="card hero home-card">
        <div className="hero-top">
          <div className="hero-main">
            <h2 className="eyebrow">Idag</h2>
            {(stats || !error) && (
              <div className="stats-row">
                <div><div className="big-num">{stats?.today.dueRemaining ?? '–'}</div><div className="stat-lab">att repetera</div></div>
                <div><div className="big-num accent">{stats?.today.newRemaining ?? '–'}</div><div className="stat-lab">nya meningar</div></div>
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
        {stats && !compact && showStrip(stats) && <GameStrip stats={stats} weeklyDays={weeklyDays} streak={stats.streak} />}
      </div>

      <div className="card own-card">
        <div className="own-head">
          <h2 className="sec-title own-choice" id="own-choice">Välj själv</h2>
          <button type="button" className="icon-btn plain own-help" data-testid="own-help" aria-haspopup="dialog" aria-label="Vad är läge och samling?" onClick={() => setHelp(true)}><Icon name="help" /></button>
        </div>
        <div className={`${SEG_CLASS[modes.length] ?? 'seg'} modes`} role="group" aria-label="Spelläge" style={SEG_CLASS[modes.length] ? undefined : { gridTemplateColumns: `repeat(${modes.length}, minmax(0, 1fr))` }}>
          {modes.map((m) => (
            <button key={m.id} aria-pressed={s.mode === m.id} onClick={() => { haptics.selection(); updateSettings({ mode: m.id }); }}><Icon name={m.icon} width={20} height={20} /><span className="m-l">{m.label}</span></button>
          ))}
        </div>
        <div className="own-rows">
          <button className="own-row" onClick={() => nav(`/runda/${s.mode}${roundQuery(active)}`)}><Icon name="play" width={18} height={18} /><span className="own-row-t">Starta runda{roundSize ? ` · ${roundSize} kort` : ''}</span><Chevron /></button>
          <button className="own-row own-more" data-testid="own-more" aria-haspopup="dialog" onClick={() => setMore(true)}>
            <Icon name="collections" width={18} height={18} />
            <span className="own-row-t"><span className="own-row-k">Fler val</span><span className={`own-row-v${active ? ' on' : ''}`} data-testid="active-collection">Övar: {active ? (activeName ?? active) : 'Alla samlingar'}</span></span>
            <Chevron />
          </button>
        </div>
      </div>
      {pickGoal && (
        <Sheet onClose={() => setPickGoal(false)} labelledBy="goal-ask-h" testId="goal-sheet">
          {() => <GoalPlanCard onSaved={(r) => { if (r) { setRoundSize(r.roundSize); setWeeklyDays(r.weeklyDays ?? 4); setPlanSrv(r); } }} onClose={() => setPickGoal(false)} />}
        </Sheet>
      )}
      {help && <OwnHelp modes={modes} onClose={() => setHelp(false)} />}
      {more && <OwnMore cols={cols} shown={shownCols} hidden={hiddenCols} active={active} hasHard={!!stats && stats.hardest.length > 0} onPick={setActiveCollection} onHard={() => nav(`/runda/${s.mode}${roundQuery(active, { focus: 'hard' })}`)} onClose={() => setMore(false)} />}

      {stats && compact && showStrip(stats) && (
        <div className="game-below">
          {shieldNotice(stats) && <p className="shield-note" data-testid="shield-notice"><Shield />{shieldNotice(stats)}</p>}
          <GameStrip stats={stats} weeklyDays={weeklyDays} shields />
        </div>
      )}

      </div>

      <div className="home-col home-b">
      <EmailBanner />
      <StorageWarning />
      <InstallHint />

      <div className="card flat words-card">
        {goalInfo && (
          <div className="goal-block" data-testid="daily-goal">
            <ProgressRing value={goalInfo.pct} size={60} stroke={6} labelledBy="goal-label" valueText={`${goalInfo.label}${goalInfo.reached ? '. Målet är nått' : ''}`}>
              <span className="goal-pct">{goalInfo.pct}<small>%</small></span>
            </ProgressRing>
            <div className="goal-text">
              <h2 className="sec-title" id="goal-label">{goalInfo.label}</h2>
              {goalInfo.reached && <span className="goal-done" data-testid="goal-reached">Målet är nått</span>}
            </div>
          </div>
        )}
        <div className="learn-block">
          <div className="row spread base">
            <h2 className="sec-title">Inlärda ord</h2>
            <div className="muted words-goal">mot {thousands(goal)}</div>
          </div>
          <div className="row words-line">
            <span className="num words-n">{stats ? thousands(stats.learnedLemmas) : '–'}</span>
            {stats && <span className="gain">+{stats.learnedThisWeek} denna vecka</span>}
          </div>
          <div className="bar" role="progressbar" aria-label="Framsteg mot nästa milstolpe" aria-valuetext={stats ? `${thousands(stats.learnedLemmas)} av ${thousands(goal)} ord` : undefined} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${pct}%` }} /></div>
        </div>
        {planRow && <p className="plan-line" data-testid="plan-line"><span className="plan-text" aria-label={planSpoken(planRow)}>{planRow}</span>
          <Link to="/installningar#ovning" className="plan-edit" data-testid="plan-edit" aria-label="Ändra planen i Inställningar">Ändra</Link>
          {!hasGoalChoice && <button type="button" className="plan-edit" data-testid="plan-pick" onClick={() => setPickGoal(true)}>Välj mål</button>}</p>}
      </div>

      {hasPlacement ? (
        <ListRow to="/placering" data-testid="placement-row" icon={<Icon name="target" />} title={<>{estimateText(placed!.estimatedVocabulary!)}{placed!.cefr && <span className="muted"> · {cefrLabel(placed!.cefr)}</span>}</>}
          subtitle="Din uppskattade nivå" trailing={<span className="btn-text lrow-act">Gör om</span>} />
      ) : <PlacementCard />}

      <SupportNudge stats={stats} createdAt={auth.me?.createdAt} />
      </div>
    </Shell>
  );
}
