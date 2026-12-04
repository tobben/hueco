import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../api';
import { Back, Close } from '../components/Icons';
import { SyncBadge } from '../components/SyncBadge';
import { EmptyState, Skeleton, Toast, motionOk, reducedMotion, wait } from '../ui';
import { Icon } from '../ui/Icon';
import { FIRST_ROUND_SIZE } from '../lib/firstRun';
import { seedAchievementBaseline, useRoundReward } from '../components/RoundReward';
import { applyKnown, applyServerReview, summarizeRound, type ServerOutcome } from '../lib/roundResult';
import { deriveRating, gradeAnswerFull, words as wordsOf, type AccentMode } from '../lib/grading';
import { deriveDictationRating, gradeDictation } from '../lib/dictation';
import { canSpeak, playCard, soundOn, stop } from '../lib/audio';
import { getAuth } from '../lib/auth';
import { clearRound, loadRound, saveRound } from '../lib/roundResume';
import { comboOf } from '../lib/combo';
import { haptics } from '../platform';
import { cacheGet, cacheSet, dequeue, enqueue, flushQueue, newId, sessionCacheKey } from '../lib/queue';
import type { Card, Mode, Rating, ReviewResponse, SessionResponse, Verdict } from '../lib/types';
import { FeedbackView, type Result } from './RoundFeedback';
import { GrammarLessonSheet } from '../components/GrammarLesson';
import { lessonFor, markLessonSeen, shouldAutoShowLesson, trackOfCollection } from '../lib/grammarLessons';
import { RoundDone } from './RoundSummary';
import { ChoiceView, DictateView, ListenView, TopBar, TranslateView, TypeView } from './RoundQuestions';
import './round.css';

const MODES: Mode[] = ['choice', 'type', 'listen', 'translate', 'dictate'];

/* ---------- container ---------- */

type Phase = 'loading' | 'error' | 'empty' | 'question' | 'feedback' | 'done';

export function Round() {
  const params = useParams();
  const [sp] = useSearchParams();
  const requested: Mode = MODES.includes(params.mode as Mode) ? (params.mode as Mode) : 'choice';
  // Ljud av: en direktlänk till Lyssna spelas som Flerval i stället.
  const mode: Mode = (requested === 'listen' || requested === 'dictate') && !soundOn() ? 'choice' : requested;
  const collection = sp.get('smart') === '1' ? undefined : sp.get('collection') ?? undefined;
  /** Extra övning på svåra ord (`?focus=hard`). */
  const focus: 'hard' | null = sp.get('focus') === 'hard' ? 'hard' : null;
  /** Dagens runda (`?smart=1`, ADR 0016): servern väljer blandningen. Samling och fokus gäller inte då. */
  const smart = sp.get('smart') === '1';
  /** Första rundan (ADR 0019): fem meningar i Flerval från Hems stora "Börja". Hämtas utan cache (cachenyckeln känner inte till storleken). */
  const first = sp.get('first') === '1' && !smart;
  /** Träna ett felmönster (`?errorKind=accent`, ADR 0015). Servern avvisar okända värden; här släpps bara enkla slugs igenom. */
  const errorKind: string | null = /^[a-z-]{1,16}$/.test(sp.get('errorKind') ?? '') ? sp.get('errorKind') : null;

  const [cards, setCards] = useState<Card[]>([]);
  /** Användarens accentläge (följer med rundan från servern, så att rättningen offline är som servern). */
  const [accents, setAccents] = useState<AccentMode>('forgiving');
  const [idx, setIdx] = useState(0);
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState('');
  const [errorOffline, setErrorOffline] = useState(false);
  const [res, setRes] = useState<Result | null>(null);
  const [tally, setTally] = useState<Rating[]>([]);
  /** Ett resultat per kort (samma index som `cards`), för sammanfattningen i slutet. */
  const [outcomes, setOutcomes] = useState<ServerOutcome[]>([]);
  const shownAt = useRef(0);
  /** Satt när fokus ska flyttas efter nästa vyombyte (svar, Fortsätt, Ångra). Se effekten nedan. */
  const moveFocus = useRef(false);
  const [offlineNote, setOfflineNote] = useState<false | 'offline' | 'throttled'>(false);
  const [baseline, setBaseline] = useState<string[] | null>(null);
  /** Kort besked på nästa kort, till exempel att en mening dolts. */
  const [toast, setToast] = useState('');
  /** Bytte från Flerval till Skriv på det här kortet (E1-04). Nollställs vid nästa kort. */
  const [typeInstead, setTypeInstead] = useState(false);
  /** Kortet tonas ut efter Fortsätt (utgångsanimationen). */
  const [leaving, setLeaving] = useState(false);
  /** Svaret visas ett ögonblick på kortet innan feedbacken tar över (valt alternativ lyfts eller sjunker, rätta svaret markeras). */
  const [reveal, setReveal] = useState<{ given: string | null; ok: boolean; correct: string } | null>(null);
  const answering = useRef(false);
  /** Förklaringsarket (ADR 0026): öppnas av sig själv överst i spårets första runda och via info-knappen. Spårets tag, eller null. */
  const [lessonTag, setLessonTag] = useState<string | null>(null);
  /** Arket öppnades av sig självt (spårets första runda): då heter knappen "Börja öva", annars "Stäng". */
  const [lessonAuto, setLessonAuto] = useState(false);
  const cardMode: Mode = mode === 'choice' && typeInstead ? 'type' : mode;

  /** Lyssningsrundor får meningar utan ljudfil när enheten kan läsa upp dem själv. */
  const speech = (mode === 'listen' || mode === 'dictate') && canSpeak();

  const load = useCallback(async () => {
    setPhase('loading'); setTypeInstead(false); setError(''); setErrorOffline(false); setIdx(0); setTally([]); setOutcomes([]); setRes(null); setToast('');
    // Avbruten runda (E1-09): fortsätt med samma kort i stället för att hämta en ny runda.
    const saved = loadRound(getAuth().user?.id, { mode, collection: collection ?? null, focus: smart ? null : focus, smart, errorKind });
    if (saved) {
      setBaseline(saved.baseline ?? null);
      setCards(saved.cards); setIdx(saved.idx); setTally(saved.tally); setOutcomes(saved.outcomes); setAccents(saved.accents === 'strict' ? 'strict' : 'forgiving');
      setToast('Du fortsätter där du slutade.');
      shownAt.current = Date.now();
      setPhase('question');
      return;
    }
    setBaseline(null);
    seedAchievementBaseline(setBaseline);
    let r: SessionResponse | undefined;
    try {
      // Utan size: servern använder rundstorleken ur inställningarna.
      r = await api.session(mode, first ? FIRST_ROUND_SIZE : undefined, collection, smart ? null : focus, speech, smart, errorKind);
      if (!first) void cacheSet(sessionCacheKey(mode, undefined, undefined, collection, smart ? null : focus, speech, smart, errorKind), r);
    } catch (e) {
      // Offline, eller servern bromsar läsningarna (429): spela den hämtade rundan i stället för att visa ett fel. Första rundan hämtas utan cache.
      if (e instanceof ApiError && (e.network || e.status === 429) && !first) {
        r = await cacheGet<SessionResponse>(sessionCacheKey(mode, undefined, undefined, collection, smart ? null : focus, speech, smart, errorKind));
        if (r) setOfflineNote(e.network ? 'offline' : 'throttled');
      }
      if (!r) { setError((e as Error).message); setErrorOffline(e instanceof ApiError && e.network); setPhase('error'); return; }
    }
    // Servern avgör läget per kort, men vi spelar alltid det valda läget.
    const list = r.cards.map((c) => ({ ...c, mode, options: mode === 'choice' ? c.options ?? [c.answer] : null }));
    setCards(list);
    setAccents(r.accents === 'strict' ? 'strict' : 'forgiving');
    shownAt.current = Date.now();
    setPhase(list.length ? 'question' : 'empty');
  }, [mode, collection, focus, speech, smart, errorKind, first]);

  useEffect(() => { void load(); }, [load]);
  // Spårets första runda: förklaringen ligger överst innan det första kortet. Den visas bara en gång per elev och spår (sedan finns info-knappen).
  const roundReady = phase === 'question' || phase === 'feedback';
  const lessonShown = useRef<string | null>(null);
  useEffect(() => {
    if (!roundReady || smart || first || lessonShown.current === (collection ?? '')) return;
    lessonShown.current = collection ?? '';
    const tag = shouldAutoShowLesson(collection);
    if (tag) { setLessonAuto(true); setLessonTag(tag); }
  }, [roundReady, collection, smart, first]);
  const lessonOwn = smart || first ? null : trackOfCollection(collection);
  const closeLesson = useCallback(() => { if (lessonTag) markLessonSeen(lessonTag); setLessonTag(null); }, [lessonTag]);
  // Prestationer (E6): baslinjen (vad som var uppnått före rundan) sparas med rundan, så att en återupptagen runda firar det som uppnåddes före omladdningen.
  const roundSum = summarizeRound(outcomes);
  const reward = useRoundReward(phase === 'done', roundSum.unconfirmed, baseline);

  // Spara rundan så att den kan återupptas. Efter ett svar är nästa kort det som visas härnäst.
  useEffect(() => {
    const userId = getAuth().user?.id;
    if (!userId) return;
    if (phase !== 'question' && phase !== 'feedback') { if (phase === 'done' || phase === 'empty') clearRound(userId); return; }
    const resumeIdx = phase === 'feedback' ? idx + 1 : idx;
    if (resumeIdx <= 0 || resumeIdx >= cards.length) { if (resumeIdx >= cards.length && cards.length > 0) clearRound(userId); return; }
    saveRound({ v: 1, userId, mode, collection: collection ?? null, focus: smart ? null : focus, smart, errorKind, cards, idx: resumeIdx, tally, outcomes, accents, savedAt: Date.now(), ...(baseline ? { baseline } : {}) });
  }, [phase, idx, cards, tally, outcomes, accents, mode, collection, focus, smart, errorKind, baseline]);
  useEffect(() => { void flushQueue(); }, []);

  const card = cards[idx];

  // Fokus: när frågan byts mot facit (och tillbaka) försvinner det fokuserade elementet, och fokus faller då till <body>, så
  // tangentbords- och skärmläsaranvändare tappar sin plats. Efter svar går fokus till svarsbanderollen (role=status, läses upp),
  // efter Fortsätt och Ångra till frågan (stycket med meningen, svarsfältet eller uppspelningsknappen), och efter sista kortet
  // till rubriken. Första kortet i en runda flyttas inte (sidan har just öppnats).
  useEffect(() => {
    if (!moveFocus.current) return;
    if (phase !== 'question' && phase !== 'feedback' && phase !== 'done') return;
    moveFocus.current = false;
    document.querySelector<HTMLElement>('[data-focus-target]')?.focus();
  }, [phase, idx]);

  async function answer(given: string | null, hint: boolean) {
    if (!card || answering.current) return;
    answering.current = true;
    try { await answerNow(given, hint); } finally { answering.current = false; }
  }

  async function answerNow(given: string | null, hint: boolean) {
    if (!card) return;
    const elapsedMs = Date.now() - shownAt.current;
    let verdict: Verdict;
    let rating: Rating;
    if (cardMode === 'dictate') {
      // Diktamen: hela meningen rättas ordvis, betyget gäller kortets ord (som servern).
      const g = gradeDictation(given, card.before + card.answer + card.after, card.before.length, card.answer.length, accents);
      verdict = g.verdict;
      rating = deriveDictationRating(g, elapsedMs, hint);
    } else {
      // Klienten känner inte kortets godtagbara alternativ (de skickas aldrig före svar): servern kan därför ge `alternative` där vi säger `wrong`.
      const g = gradeAnswerFull(given, card.answer, cardMode, card.before + card.answer + card.after, { accents, known: card.confusable ?? [], accentsMatter: !!card.grammarTag });
      verdict = g.verdict;
      rating = deriveRating(verdict, cardMode, elapsedMs, hint, Math.max(1, wordsOf(given).length), g.lenient);
    }
    // Utgångsanimation: flerval visar valet (och rätta svaret) i 420 ms, övriga lägen tonar ut kortet i 170 ms. Inget av det vid reducerad rörelse.
    if (motionOk()) {
      const ok = verdict === 'correct' || verdict === 'alternative';
      if (cardMode === 'choice') { setReveal({ given, ok, correct: card.answer }); await wait(420); }
      else { setReveal({ given, ok, correct: '' }); await wait(170); }
      setReveal(null);
    }
    const at = idx;
    const before = card.masteryPct;
    const clientId = newId();
    const result: Result = { clientId, mode: cardMode, given, verdict, rating, pending: false, known: false, outcome: { masteryBefore: before } };
    setRes(result);
    setOutcomes((o) => { const n = [...o]; n[at] = result.outcome; return n; });
    moveFocus.current = true;
    setPhase('feedback');
    haptics.notification(verdict === 'correct' || verdict === 'alternative' ? 'success' : verdict === 'accent' || verdict === 'almost' ? 'warning' : 'error');
    if (comboOf([...tally, rating]) === 3) window.setTimeout(() => haptics.impact('medium'), 160);   // kombon tänds
    if (card.audioUrl && cardMode !== 'dictate') void playCard(card);   // efter svaret spelas bara riktiga ljudfiler automatiskt; talsyntes bara på begäran
    const body = { clozeId: card.clozeId, mode: cardMode, answer: given, elapsedMs, hintUsed: hint, clientId, answeredAt: new Date().toISOString() };
    const userId = getAuth().user?.id ?? '';
    setTally((t) => [...t, rating]);
    try {
      const s: ReviewResponse = await api.review(body);
      const outcome = applyServerReview(before, s);
      setRes((r) => (r ? { ...r, verdict: s.verdict, rating: s.rating, alternative: s.alternative ?? null, nextDueAt: s.nextDueAt, intervalDays: s.intervalDays, outcome } : r));
      setOutcomes((o) => { const n = [...o]; n[at] = outcome; return n; });
      setTally((t) => [...t.slice(0, -1), s.rating]);
    } catch (e) {
      if (e instanceof ApiError && !e.network && e.status !== 401) return; // servern nekade; spara inte om
      if (!userId) return;
      await enqueue({ id: body.clientId, kind: 'review', body, createdAt: Date.now(), userId });
      setRes((r) => (r ? { ...r, pending: true } : r));
    }
  }

  /** Ångrar senaste svaret (E1-07): kortet och poängen återställs och frågan visas igen. */
  async function undo() {
    if (!res || res.known) return;
    const { clientId } = res;
    try {
      if (res.pending && await dequeue(clientId)) {
        // Köat svar: oftast har servern aldrig sett det. Men ett nätverksfel kan komma efter att servern hunnit behandla det,
        // så vi ber också servern ångra. 404 (den såg det aldrig) och nätverksfel är väntade och ignoreras.
        await api.undoReview(clientId).catch(() => undefined);
      } else {
        await api.undoReview(clientId);
      }
    } catch (e) {
      setToast(e instanceof ApiError && !e.network ? e.message : 'Det gick inte att ångra just nu.');
      setRes((r) => (r ? { ...r, nextDueAt: undefined, pending: false } : r)); // knappen försvinner; svaret står kvar
      return;
    }
    stop();
    setTally((t) => t.slice(0, -1));
    setOutcomes((o) => { const n = [...o]; n[idx] = { masteryBefore: card?.masteryPct ?? 0 }; return n; });
    setRes(null);
    setToast('Svaret ångrades.');
    shownAt.current = Date.now();
    moveFocus.current = true;
    setPhase('question');
  }

  async function known() {
    if (!card) return;
    const at = idx;
    setRes((r) => (r ? { ...r, known: true } : r));
    try {
      const k = await api.known(card.clozeId);
      const outcome = applyKnown(card.masteryPct, k.masteryPct);
      setRes((r) => (r ? { ...r, intervalDays: k.intervalDays, nextDueAt: k.nextDueAt, rating: 'easy', outcome } : r));
      setOutcomes((o) => { const n = [...o]; n[at] = outcome; return n; });
    } catch {
      const userId = getAuth().user?.id;
      if (!userId) return;
      await enqueue({ id: newId(), kind: 'known', clozeId: card.clozeId, createdAt: Date.now(), userId });
      setRes((r) => (r ? { ...r, pending: true } : r));
    }
  }

  const saveNote = (text: string | null) => setCards((cs) => cs.map((c, i) => (i === idx ? { ...c, note: text } : c)));

  const nextNow = useCallback(() => {
    stop();
    moveFocus.current = true;
    setLeaving(false);
    if (idx + 1 >= cards.length) { setPhase('done'); return; }
    setIdx(idx + 1); setRes(null); setTypeInstead(false);
    setToast('');
    shownAt.current = Date.now();
    setPhase('question');
  }, [idx, cards.length]);
  /** Fortsätt: kortet tonas ut (150 ms) innan nästa kommer in. Vid reducerad rörelse byts det direkt. */
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const next = useCallback(() => {
    if (reducedMotion()) { nextNow(); return; }
    if (leaveTimer.current) return;
    setLeaving(true);
    leaveTimer.current = setTimeout(() => { leaveTimer.current = null; nextNow(); }, 150);
  }, [nextNow]);
  useEffect(() => () => { if (leaveTimer.current) clearTimeout(leaveTimer.current); }, []);

  if (phase === 'loading') return (
    <main className="screen rnd-loading">
      <div className="row topbar"><span className="icon-btn plain" aria-hidden="true"><Close /></span><div className="bar" aria-hidden="true"><div style={{ width: 0 }} /></div><div className="count" aria-hidden="true">&nbsp;</div></div>
      <p className="sr-only" role="status">Hämtar kort…</p>
      <div className="meta-row" aria-hidden="true"><Skeleton w={96} h={22} r={11} /><Skeleton w={84} h={22} r={11} /></div>
      <div className="q-area" aria-hidden="true">
        <div className="q-card hueco-card"><Skeleton w="90%" h={32} r={10} /><Skeleton w="62%" h={32} r={10} /><Skeleton w="45%" h={16} /></div>
      </div>
      <div className="options" aria-hidden="true">{[0, 1, 2, 3].map((i) => <Skeleton key={i} h={72} r={20} />)}</div>
      <div className="row q-links" aria-hidden="true"><Skeleton w={110} h={20} /><Skeleton w={90} h={20} /></div>
    </main>
  );
  if (phase === 'error') return (
    <main className="screen">
      <div className="row"><Link to="/" className="icon-btn plain" aria-label="Tillbaka"><Back /></Link></div>
      <div className="center rnd-state">
        <EmptyState icon={<Icon name={errorOffline ? 'language' : 'retry'} width={30} height={30} />} title={errorOffline ? 'Du är offline' : 'Rundan kunde inte hämtas'}
          action={<><button className="btn-primary" onClick={() => void load()}>Försök igen</button><Link to="/" className="btn-ghost">Till startsidan</Link></>}>
          {errorOffline ? 'Det finns ingen sparad runda på den här enheten ännu. Anslut till nätet och försök igen; rundor du hämtat tidigare kan spelas offline.' : 'Det är inget fel hos dig. Prova igen om en liten stund.'}
        </EmptyState>
        <div className="notice" role="alert">{error}</div>
      </div>
    </main>
  );
  if (phase === 'empty') return (
    <main className="screen">
      <div className="row"><Link to="/" className="icon-btn plain" aria-label="Tillbaka"><Back /></Link></div>
      <div className="center rnd-state">
        <EmptyState icon={<Icon name="sparkle" width={30} height={30} />} title={errorKind ? 'Inget att träna just nu' : focus === 'hard' ? 'Inga svåra ord än' : 'Klart för idag'}
          action={<Link className="btn-primary" to="/">Till startsidan</Link>}>
          {errorKind ? 'Det finns inga luckor kvar där just det här felet hänt de senaste 90 dagarna, eller så har de dolts. Kom tillbaka när det dykt upp fler.' : focus === 'hard' ? 'Du har inga svåra ord just nu. Ord du ofta missar dyker upp här, så kom tillbaka efter några fler rundor.' : mode === 'listen' ? 'Inga meningar med ljud väntar just nu. Ljud skapas i importen, så prova Flerval eller Skriv under tiden.' : mode === 'dictate' ? 'Inga meningar att skriva ner just nu. Diktamen behöver ljud eller en enhet som kan läsa upp spanska, så prova Flerval eller Skriv under tiden.' : 'Inga kort väntar just nu. Kom tillbaka senare, eller höj gränserna i Inställningar.'}
        </EmptyState>
      </div>
    </main>
  );
  if (phase === 'done') {
    return <RoundDone cards={cards} tally={tally} outcomes={outcomes} sum={roundSum} reward={reward.data} ready={reward.ready} first={first} mode={mode} smart={smart} focus={focus} errorKind={errorKind} onAgain={() => void load()} />;
  }

  if (!card) return null;
  const combo = comboOf(tally);
  // Långa meningar: tre steg som minskar typstorleken i frågan och feedbacken (round.css, `len-m`/`len-l`/`len-xl`), så att Översätt och Diktamen ryms på små skärmar.
  const len = Math.max((card.before + card.answer + card.after).length, card.translation.length);
  const lenClass = len > 130 ? ' len-xl' : len > 85 ? ' len-l' : len > 55 ? ' len-m' : '';
  return (
    <>
    <main className={`screen${lenClass}${phase === 'feedback' ? ' fb' : ' q-in'}${leaving ? ' leaving' : ''}${reveal ? ' answering' : ''}`} key={`${idx}-${phase}`} data-mode={cardMode}>
      <h1 className="sr-only">Runda</h1>
      {phase === 'feedback' && res ? (
        <FeedbackView card={card} res={res} accents={accents} n={idx + 1} total={cards.length} combo={combo} topBar={<TopBar n={idx + 1} total={cards.length} from={idx + 1} lessonTag={lessonOwn && lessonFor(lessonOwn) ? lessonOwn : null} onLesson={() => { setLessonAuto(false); setLessonTag(lessonOwn); }} />}
          onKnown={() => void known()} onUndo={() => void undo()} onNext={next} simple={first} onNote={saveNote} onSkipped={(m) => { nextNow(); setToast(m); }} />
      ) : (
        <>
          <TopBar n={idx + 1} total={cards.length} from={idx} lessonTag={lessonOwn && lessonFor(lessonOwn) ? lessonOwn : null} onLesson={() => { setLessonAuto(false); setLessonTag(lessonOwn); }} />
          {offlineNote && idx > 0 && <div className="offline-chip" data-testid="offline-chip" role="status"><Icon name="info" width={16} height={16} />{offlineNote === 'throttled' ? 'Pausad: spelar den hämtade rundan' : 'Offline: spelar den hämtade rundan'}</div>}
          {offlineNote && idx === 0 && <div className="toast" style={{ marginTop: 12 }}>{offlineNote === 'throttled' ? 'Servern behöver en paus – spelar den hämtade rundan.' : 'Offline – spelar den hämtade rundan.'}</div>}
          {toast && <Toast data-testid="round-toast">{toast}</Toast>}
          {card.note && <div className="note-line" data-testid="card-note">Din anteckning: {card.note}</div>}
          <SyncBadge />
          {cardMode === 'choice' && <ChoiceView card={card} combo={combo} reveal={reveal} onAnswer={answer} onSwitch={() => setTypeInstead(true)} />}
          {cardMode === 'type' && <TypeView card={card} combo={combo} onAnswer={answer} />}
          {cardMode === 'listen' && <ListenView card={card} combo={combo} onAnswer={answer} />}
          {cardMode === 'translate' && <TranslateView card={card} combo={combo} onAnswer={answer} />}
          {cardMode === 'dictate' && <DictateView card={card} combo={combo} onAnswer={answer} />}
        </>
      )}
    </main>
    {lessonTag && <GrammarLessonSheet tag={lessonTag} cta={lessonAuto ? 'Börja öva' : 'Stäng'} onClose={closeLesson} />}
    </>
  );
}
