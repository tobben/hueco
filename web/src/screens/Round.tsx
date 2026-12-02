import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../api';
import { Almost, Arrow, Back, Check, CheckBig, Close, Play, Replay, Retry, Speaker } from '../components/Icons';
import { Confetti, ProgressRing, Skeleton, Toast } from '../ui';
import { SyncBadge } from '../components/SyncBadge';
import { FIRST_ROUND_SIZE } from '../lib/firstRun';
import { roundQuery } from '../lib/activeCollection';
import { RoundRewardView, seedAchievementBaseline, useRoundReward } from '../components/RoundReward';
import { MasteryMeter } from '../components/MasteryMeter';
import { SentenceWords } from '../components/SentenceWords';
import { WordSheet } from '../components/WordSheet';
import { loadLookupMode, saveLookupMode } from '../lib/lookup';
import { frequencyLabel, intervalText, pointsText, posLabel, ratingLabel, thousands } from '../lib/format';
import { applyKnown, applyServerReview, summarizeRound, type ServerOutcome } from '../lib/roundResult';
import { deriveRating, distinctWordCount, gradeAnswerFull, isMeaningPair, minTranslateWords, words as wordsOf, type AccentMode } from '../lib/grading';
import { diffTranslation, type DiffToken } from '../lib/translateDiff';
import { deriveDictationRating, dictationHint, gradeDictation } from '../lib/dictation';
import { canSpeak, hasAudio, onPlayingChange, playCard, soundOn, stop } from '../lib/audio';
import { choiceKeyAction } from '../lib/keys';
import { explainForm, grammarCollectionName, grammarRule, isVerbTrack, splitMarked } from '../lib/grammar';
import { getAuth } from '../lib/auth';
import { clearRound, loadRound, saveRound } from '../lib/roundResume';
import { useSettings } from '../lib/settings';
import { AlternativeReport, ExplainPanel, MoreMenu, NoteEditor, useExplainStatus } from '../components/CardTools';
import { useKeyboardReveal } from '../lib/keyboard';
import { haptics } from '../platform';
import { cacheGet, cacheSet, dequeue, enqueue, flushQueue, newId, sessionCacheKey } from '../lib/queue';
import type { Card, Mode, Rating, ReviewResponse, SessionResponse, Verdict } from '../lib/types';

interface Result {
  /** Läget svaret gavs i. Kan skilja från rundans läge när man bytte från Flerval till Skriv på kortet (E1-04). */
  mode: Mode;
  /** Klientens id för svaret; används för att ångra det (E1-07). */
  clientId: string;
  given: string | null;
  verdict: Verdict;
  rating: Rating;
  nextDueAt?: string;
  intervalDays?: number;
  pending: boolean;
  known: boolean;
  /** Ordet servern godtog som alternativ (verdict `alternative`). */
  alternative?: string | null;
  /** Behärskning och poäng från servern. Saknas poäng/`masteryAfter` (offline, eller svaret ännu inte bekräftat) visas inget. */
  outcome: ServerOutcome;
}

const MODES: Mode[] = ['choice', 'type', 'listen', 'translate', 'dictate'];

function collectionLabel(slug: string): string {
  const track = grammarCollectionName(slug);
  if (track) return track;
  const top = /^top-(\d+)$/.exec(slug);
  if (top) return `Topp ${Number(top[1]).toLocaleString('sv-SE')}`;
  return slug.replace(/-/g, ' ').replace(/\b(cefr)\b/i, 'CEFR').replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

function TopBar({ n, total, from }: { n: number; total: number; from?: number }) {
  // Fyllnaden börjar på föregående kort och glider till det här (CSS stänger av övergången vid reducerad rörelse).
  const [w, setW] = useState(from ?? n);
  useEffect(() => { const id = requestAnimationFrame(() => setW(n)); return () => cancelAnimationFrame(id); }, [n]);
  return (
    <div className="row topbar">
      <Link to="/" className="icon-btn plain" aria-label="Avsluta rundan" onClick={() => clearRound(getAuth().user?.id)}><Close /></Link>
      <div className="bar" role="progressbar" aria-label={`Kort ${n} av ${total}`} aria-valuetext={`Kort ${n} av ${total}`} aria-valuemin={0} aria-valuemax={total} aria-valuenow={n}><div style={{ width: `${(w / total) * 100}%` }} /></div>
      <div className="count" aria-hidden="true">{n}/{total}</div>
    </div>
  );
}

/** Översättningen under frågan. Är den avstängd i inställningarna får man ändå titta, med ett tryck (E1-08). */
function Translation({ card }: { card: Card }) {
  const { showTranslation } = useSettings();
  const [peek, setPeek] = useState(false);
  if (showTranslation || peek) return <p className="translation" lang="en">{card.translation}</p>;
  return <button className="btn-text" style={{ alignSelf: 'flex-start' }} onClick={() => setPeek(true)}>Visa översättning</button>;
}

/** Varför kortet kom med i Dagens runda ("Därför: svag punkt: Pretérito indefinido"). Visas diskret och kan döljas i Inställningar. */
function ReasonLine({ card }: { card: Card }) {
  const { showReason } = useSettings();
  if (!showReason || !card.reasonLabel) return null;
  return <p className="reason-line" data-testid="card-reason">Därför: {card.reasonLabel}</p>;
}

function Pills({ card, mode }: { card: Card; mode: Mode }) {
  return (
    <>
    <div className="meta-row">
      {mode === 'listen' ? <span className="pill">Lyssna</span> : mode === 'translate' ? <span className="pill">Översätt</span> : mode === 'dictate' ? <span className="pill">Diktamen</span> : <span className="pill">{collectionLabel(card.collection)}</span>}
      <span className="pill">{card.isNew ? 'Ny mening' : 'Repetition'}</span>
      {isVerbTrack(card.grammarTag) && (mode === 'choice' || mode === 'type') && <span className="pill" data-testid="gram-verb" lang="sv">Verb: <b lang="es" style={{ color: 'var(--text)' }}>{card.lemma}</b></span>}
    </div>
    <ReasonLine card={card} />
    </>
  );
}

/**
 * Meningen med luckan. Före svaret får facit ALDRIG finnas i DOM:en: luckan är en bild med namnet "lucka" (`role="img"`) och
 * bredden sätts med CSS, så varken skärmläsare, Läs upp-funktioner eller sidsökning kan avslöja svaret. Efter svaret visas ordet
 * på riktigt. `focusTarget` gör stycket till ett programmatiskt fokusmål (rundan flyttar fokus hit efter Fortsätt och Ångra).
 */
function Sentence({ card, reveal, minGap, focusTarget }: { card: Card; reveal: boolean; minGap?: number; focusTarget?: boolean }) {
  return (
    <p className="sentence" lang="es" {...(focusTarget ? { tabIndex: -1, 'data-focus-target': '' } : {})}>
      {card.before}
      {reveal ? (
        <span className="filled filled-in">{card.answer}</span>
      ) : (
        <span className="gap" role="img" aria-label="lucka" lang="sv" style={{ minWidth: minGap ?? Math.max(60, card.answer.length * 14) }}>{'\u00a0'}</span>
      )}
      {card.after}
    </p>
  );
}

/* ---------- frågevyer ---------- */

function ChoiceView({ card, onAnswer, onSwitch }: { card: Card; onAnswer: (a: string | null, hint: boolean) => void; onSwitch: () => void }) {
  const opts = card.options ?? [card.answer];
  const [playing, setPlaying] = useState(false);
  useEffect(() => onPlayingChange(setPlaying), []);
  // Genvägar på dator: 1–4 väljer, mellanslag spelar upp, 0 visar svaret (E1-10).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const a = choiceKeyAction(e, opts.length, hasAudio(card));
      if (!a) return;
      e.preventDefault();
      if (a.type === 'pick') onAnswer(opts[a.index], false);
      else if (a.type === 'play') void playCard(card);
      else onAnswer(null, false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [card, opts, onAnswer]);
  return (
    <>
      <Pills card={card} mode="choice" />
      <div className="q-area">
        <div className="q-card">
          <Sentence card={card} reveal={false} minGap={120} focusTarget />
          <Translation card={card} />
          {hasAudio(card) && (
            <button className="btn-chip" style={{ alignSelf: 'flex-start', minHeight: 44, padding: '0 16px', borderRadius: 22 }} aria-label="Spela upp meningen" onClick={() => void playCard(card)} aria-pressed={playing}>
              <Speaker />Lyssna
            </button>
          )}
        </div>
      </div>
      <div className="options">
        {opts.map((o, i) => <button key={o} className="option" lang="es" data-key={i + 1} onClick={() => { haptics.impact('light'); onAnswer(o, false); }}>{o}</button>)}
      </div>
      <div className="row" style={{ justifyContent: 'center', gap: 20, marginTop: 8 }}>
        <button className="btn-text" onClick={onSwitch}>Skriv i stället</button>
        <button className="btn-text" onClick={() => onAnswer(null, false)}>Visa svaret</button>
      </div>
    </>
  );
}

const ACCENT_KEYS = ['á', 'é', 'í', 'ó', 'ú', 'ñ', 'ü'];

function TypeView({ card, onAnswer }: { card: Card; onAnswer: (a: string | null, hint: boolean) => void }) {
  const [val, setVal] = useState('');
  const [hint, setHint] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  useEffect(() => ref.current?.focus(), []);
  useKeyboardReveal(ref, submitRef);
  function insert(ch: string) {
    const el = ref.current;
    const s = el?.selectionStart ?? val.length;
    const e = el?.selectionEnd ?? val.length;
    const next = val.slice(0, s) + ch + val.slice(e);
    setVal(next);
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(s + 1, s + 1); });
  }
  const submit = () => onAnswer(val, hint);
  return (
    <>
      <Pills card={card} mode="type" />
      <div className="q-area top">
        <div className="q-card">
          <Sentence card={card} reveal={false} minGap={84} />
          <Translation card={card} />
        </div>
      </div>
      <div className="field">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <label htmlFor="answer">Ditt svar</label>
          {!hint && <button className="btn-text" style={{ minHeight: 44, padding: '0 4px' }} onClick={() => { setHint(true); ref.current?.focus(); }}>Ledtråd</button>}
        </div>
        <input id="answer" ref={ref} className="text-input active" lang="es" data-focus-target="" enterKeyHint="send" inputMode="text" value={val} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
          onChange={(e) => setVal(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') submit(); }} />
        {hint && <div className="muted" style={{ fontSize: '0.7647rem' }}>Ledtråd: börjar på <b lang="es" style={{ color: 'var(--text)' }}>{card.answer[0]}</b>, {card.answer.length} bokstäver</div>}
      </div>
      <div style={{ flex: 1 }} />
      <div className="accent-keys" role="group" aria-label="Specialtecken">
        {ACCENT_KEYS.map((k) => <button key={k} onMouseDown={(e) => e.preventDefault()} onClick={() => insert(k)} aria-label={`Infoga ${k}`}>{k}</button>)}
      </div>
      <div className="row" style={{ gap: 10, marginTop: 14 }}>
        <button className="btn-ghost" onClick={() => onAnswer(null, hint)}>Visa svaret</button>
        <button ref={submitRef} className="btn-primary" style={{ flex: 1, width: 'auto' }} onClick={submit}>Svara</button>
      </div>
    </>
  );
}

/** Specialtecken för hela meningar: accenter och ñ, samt ¿ och ¡ som inleder frågor och utrop. */
const SENTENCE_KEYS = [...ACCENT_KEYS, '¿', '¡'];

/**
 * Översätt (E14-06): den engelska meningen visas och användaren skriver hela meningen på spanska.
 * Kortets ord (luckan) är det som bedöms: ordet visas som lemma ("Använd ordet"), men själva formen ska användaren komma på.
 */
function TranslateView({ card, onAnswer }: { card: Card; onAnswer: (a: string | null, hint: boolean) => void }) {
  const [val, setVal] = useState('');
  const [hint, setHint] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  useEffect(() => ref.current?.focus(), []);
  useKeyboardReveal(ref, submitRef);
  function insert(ch: string) {
    const el = ref.current;
    const s = el?.selectionStart ?? val.length;
    const e = el?.selectionEnd ?? val.length;
    if (val.length - (e - s) + ch.length > 200) return;
    setVal(val.slice(0, s) + ch + val.slice(e));
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(s + ch.length, s + ch.length); });
  }
  const submit = () => onAnswer(val, hint);
  return (
    <>
      <Pills card={card} mode="translate" />
      <div className="q-card" style={{ marginTop: 'var(--sp-5)' }}>
        <div className="eyebrow">Översätt till spanska</div>
        <p className="sentence" data-testid="translate-prompt" lang="en">{card.translation}</p>
        <div className="muted" style={{ fontSize: '0.8235rem' }} data-testid="translate-lemma">Använd ordet <b lang="es" style={{ color: 'var(--text)' }}>{card.lemma}</b>{card.partOfSpeech ? <> ({posLabel(card.partOfSpeech).toLowerCase()})</> : null}, i rätt form. Skriv en hel mening, minst {minTranslateWords(card.before + card.answer + card.after)} ord.</div>
      </div>
      <div className="field" style={{ marginTop: 16 }}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <label htmlFor="answer">Din mening på spanska</label>
          {!hint && <button className="btn-text" style={{ minHeight: 44, padding: '0 4px' }} onClick={() => { setHint(true); ref.current?.focus(); }}>Ledtråd</button>}
        </div>
        <textarea id="answer" ref={ref} data-focus-target="" enterKeyHint="send" inputMode="text" className="text-input active area" rows={3} maxLength={200} value={val} lang="es" autoComplete="off" autoCapitalize="sentences" autoCorrect="off" spellCheck={false}
          onChange={(e) => setVal(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }} />
        {hint && <div className="muted" style={{ fontSize: '0.7647rem' }}>Ledtråd: ordet börjar på <b lang="es" style={{ color: 'var(--text)' }}>{card.answer[0]}</b>, {card.answer.length} bokstäver</div>}
      </div>
      <div style={{ flex: 1 }} />
      <div className="accent-keys nine" role="group" aria-label="Specialtecken">
        {SENTENCE_KEYS.map((k) => <button key={k} onMouseDown={(e) => e.preventDefault()} onClick={() => insert(k)} aria-label={`Infoga ${k}`}>{k}</button>)}
      </div>
      <div className="row" style={{ gap: 10, marginTop: 14 }}>
        <button className="btn-ghost" onClick={() => onAnswer(null, hint)}>Visa svaret</button>
        <button ref={submitRef} className="btn-primary" style={{ flex: 1, width: 'auto' }} onClick={submit}>Svara</button>
      </div>
    </>
  );
}

/** Din mening mot Tatoebas exempel, ord för ord. Bara information: betyget bygger på målordet, inte på den här jämförelsen. */
function TranslateDiffView({ given, reference }: { given: string; reference: string }) {
  const d = useMemo(() => diffTranslation(given, reference), [given, reference]);
  const tok = (t: DiffToken, i: number) => (
    <span key={i} className={`dw ${t.status}`} data-status={t.status}>{t.text}</span>
  );
  const list = (ts: DiffToken[]) => ts.map((t, i) => <span key={i}>{i > 0 ? ' ' : ''}{tok(t, i)}</span>);
  return (
    <div className="diff" data-testid="translate-diff">
      <div className="diff-row">
        <div className="eyebrow">Din mening</div>
        <p className="diff-text" lang="es" data-testid="diff-given">{d.given.length ? list(d.given) : <span className="muted">(inga ord)</span>}</p>
      </div>
      <div className="diff-row">
        <div className="eyebrow">Exempel</div>
        <p className="diff-text" lang="es" data-testid="diff-reference">{list(d.reference)}</p>
      </div>
      <div className="diff-legend muted">
        <span><span className="dw hit">ord</span> finns i båda</span>
        <span><span className="dw extra">ord</span> bara hos dig</span>
        <span><span className="dw missing">ord</span> saknas hos dig</span>
      </div>
      <p className="muted" style={{ fontSize: '0.7647rem', lineHeight: 1.45 }}>Det finns flera sätt att översätta; jämför med exemplet. Jämförelsen påverkar inte betyget, bara ordet i luckan gör det.</p>
    </div>
  );
}

function ListenView({ card, onAnswer }: { card: Card; onAnswer: (a: string | null, hint: boolean) => void }) {
  const [val, setVal] = useState('');
  const [rate, setRate] = useState(1);
  const [shown, setShown] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  useKeyboardReveal(ref, submitRef);
  useEffect(() => onPlayingChange(setPlaying), []);
  useEffect(() => {
    void playCard(card, 1).then((ok) => { if (!ok) setFailed(true); });
    return () => stop();
  }, [card.clozeId, card.audioUrl]);
  const wave = useMemo(() => {
    const hs = [10,18,26,14,30,38,22,12,28,34,20,16,36,40,24,14,10,22,32,26,18,12,30,36,28,16,22,34,20,12,26,18,14,24,16,10];
    return hs;
  }, []);
  const words = useMemo(() => {
    const w = (t: string) => t.split(/\s+/).filter(Boolean).map((x) => Math.max(24, x.length * 9));
    return { before: w(card.before), after: w(card.after) };
  }, [card]);
  const replay = () => { setFailed(false); void playCard(card, rate); };
  const submit = () => onAnswer(val, shown);
  return (
    <>
      <Pills card={card} mode="listen" />
      <div className="center" style={{ gap: 28 }}>
        <button className="play-big" aria-label="Spela upp" data-focus-target="" onClick={replay}><Play /></button>
        <div className="wave" aria-hidden="true">
          {wave.map((h, i) => <div key={i} className={playing && i < 13 ? 'on' : ''} style={{ height: h }} />)}
        </div>
        <div className="seg two" role="group" aria-label="Hastighet" style={{ width: 200 }}>
          <button aria-pressed={rate === 1} onClick={() => { setRate(1); void playCard(card, 1); }}>1×</button>
          <button aria-pressed={rate === 0.75} onClick={() => { setRate(0.75); void playCard(card, 0.75); }}>0,75×</button>
        </div>
        {shown ? (
          <div style={{ maxWidth: 320 }}><Sentence card={card} reveal={false} minGap={90} /></div>
        ) : (
          <>
            <div className="skel" aria-label="Meningen är dold tills du svarat">
              {words.before.map((w, i) => <span key={`b${i}`} style={{ width: w }} />)}
              <span className="gapmark" style={{ width: 72 }} />
              {words.after.map((w, i) => <span key={`a${i}`} style={{ width: w }} />)}
            </div>
            <div className="muted" style={{ fontSize: '0.7647rem', marginTop: -16 }}>{failed ? 'Tryck på knappen för att höra meningen.' : hasAudio(card) ? 'Texten visas när du svarat' : 'Det här kortet saknar ljud – tryck Visa texten.'}</div>
          </>
        )}
      </div>
      <div className="field">
        <label htmlFor="heard">Ordet i luckan</label>
        <input id="heard" ref={ref} className="text-input" lang="es" enterKeyHint="send" inputMode="text" placeholder="Skriv det du hörde" value={val} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
          onChange={(e) => setVal(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') submit(); }} />
      </div>
      <div className="row" style={{ gap: 10, marginTop: 14 }}>
        <button className="btn-ghost" onClick={() => setShown(true)} disabled={shown}>Visa texten</button>
        <button ref={submitRef} className="btn-primary" style={{ flex: 1, width: 'auto' }} onClick={submit}>Svara</button>
      </div>
    </>
  );
}


/**
 * Diktamen (E14-05): meningen läses upp (ljudfil, annars enhetens talsyntes) och användaren skriver ner hela meningen.
 * Meningens text får INTE finnas i DOM:en före svaret (inte heller för skärmläsare): den finns bara i kortets data för talsyntesen
 * och renderas först i feedbacken. Därför visas ingen lucka, inget skelett med ordlängder och ingen text i någon etikett.
 * "Visa text" ger upp kortet (verdict shown): texten visas i feedbacken, och kortet räknas som missat.
 */
function DictateView({ card, onAnswer }: { card: Card; onAnswer: (a: string | null, hint: boolean) => void }) {
  const [val, setVal] = useState('');
  const [hint, setHint] = useState(false);
  const [slow, setSlow] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  useEffect(() => ref.current?.focus(), []);
  useKeyboardReveal(ref, submitRef);
  useEffect(() => onPlayingChange(setPlaying), []);
  useEffect(() => {
    void playCard(card, 1).then((ok) => { if (!ok) setFailed(true); });
    return () => stop();
  }, [card.clozeId, card.audioUrl]);
  const play = (rate: number) => { setFailed(false); void playCard(card, rate); };
  const playable = hasAudio(card);
  const initials = useMemo(() => dictationHint(card.before + card.answer + card.after), [card]);
  function insert(ch: string) {
    const el = ref.current;
    const s = el?.selectionStart ?? val.length;
    const e = el?.selectionEnd ?? val.length;
    if (val.length - (e - s) + ch.length > 200) return;
    setVal(val.slice(0, s) + ch + val.slice(e));
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(s + ch.length, s + ch.length); });
  }
  const submit = () => onAnswer(val, hint);
  return (
    <>
      <Pills card={card} mode="dictate" />
      <div className="q-card" style={{ marginTop: 'var(--sp-5)' }}>
        <div className="eyebrow">Skriv det du hör</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
          <button className="btn-chip" aria-pressed={!slow && playing} disabled={!playable} data-testid="dictate-play" onClick={() => { setSlow(false); play(1); }}><Replay />Spela igen</button>
          <button className="btn-chip" aria-pressed={slow} disabled={!playable} data-testid="dictate-slow" onClick={() => { setSlow(true); play(0.75); }}>0,75×</button>
        </div>
        <div className="muted" style={{ fontSize: '0.7647rem' }} role="status" data-testid="dictate-status">
          {!playable ? 'Det här kortet kan inte spelas upp på den här enheten. Tryck Visa text.' : failed ? 'Tryck på Spela igen för att höra meningen.' : playing ? 'Lyssnar…' : 'Skriv hela meningen. Texten visas när du svarat.'}
        </div>
      </div>
      <div className="field" style={{ marginTop: 16 }}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <label htmlFor="dictation">Meningen på spanska</label>
          {!hint && <button className="btn-text" style={{ minHeight: 44, padding: '0 4px' }} onClick={() => { setHint(true); ref.current?.focus(); }}>Ledtråd</button>}
        </div>
        <textarea id="dictation" ref={ref} data-focus-target="" enterKeyHint="send" inputMode="text" className="text-input active area" rows={3} maxLength={200} value={val} lang="es" autoComplete="off" autoCapitalize="sentences" autoCorrect="off" spellCheck={false}
          onChange={(e) => setVal(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }} />
        {hint && <div className="muted" style={{ fontSize: '0.7647rem' }} data-testid="dictate-hint">Ledtråd: {initials.length} ord som börjar på <b lang="es" style={{ color: 'var(--text)' }}>{initials.join(' ')}</b></div>}
      </div>
      <div style={{ flex: 1 }} />
      <div className="accent-keys nine" role="group" aria-label="Specialtecken">
        {SENTENCE_KEYS.map((k) => <button key={k} onMouseDown={(e) => e.preventDefault()} onClick={() => insert(k)} aria-label={`Infoga ${k}`}>{k}</button>)}
      </div>
      <div className="row" style={{ gap: 10, marginTop: 14 }}>
        <button className="btn-ghost" onClick={() => onAnswer(null, hint)}>Visa text</button>
        <button ref={submitRef} className="btn-primary" style={{ flex: 1, width: 'auto' }} onClick={submit}>Svara</button>
      </div>
    </>
  );
}

/** Din text mot meningen, ord för ord, med accentmarkering. Bara information: betyget kommer från servern. */
function DictationDiffView({ given, reference }: { given: string; reference: string }) {
  const d = useMemo(() => diffTranslation(given, reference), [given, reference]);
  const tok = (t: DiffToken, i: number) => (
    <span key={i} className={`dw ${t.status}${t.accent ? ' accent' : ''}`} data-status={t.accent ? 'accent' : t.status}>{t.text}</span>
  );
  const list = (ts: DiffToken[]) => ts.map((t, i) => <span key={i}>{i > 0 ? ' ' : ''}{tok(t, i)}</span>);
  return (
    <div className="diff" data-testid="dictate-diff">
      <div className="diff-row">
        <div className="eyebrow">Du skrev</div>
        <p className="diff-text" lang="es" data-testid="diff-given">{d.given.length ? list(d.given) : <span className="muted">(inga ord)</span>}</p>
      </div>
      <div className="diff-row">
        <div className="eyebrow">Meningen</div>
        <p className="diff-text" lang="es" data-testid="diff-reference">{list(d.reference)}</p>
      </div>
      <div className="diff-legend muted">
        <span><span className="dw hit">ord</span> rätt</span>
        <span><span className="dw hit accent">ord</span> fel accent</span>
        <span><span className="dw extra">ord</span> för mycket</span>
        <span><span className="dw missing">ord</span> saknas eller fel</span>
      </div>
    </div>
  );
}

/* ---------- efter svaret ---------- */

/**
 * `simple` (första rundan, ADR 0019): en nybörjare ser bara rätt/fel, rätt svar, meningen med luckan ifylld och en stor Fortsätt. Resten (förklaring,
 * anteckning, "Kan redan", "Slå upp ord", ljud, Ångra och fler val) ligger bakom "Mer" och är oförändrat när det öppnas. Vanliga rundor ser alltid allt.
 */
function FeedbackView({ card, res, accents, n, total, simple = false, onKnown, onUndo, onNext, onNote, onSkipped }: { card: Card; res: Result; accents: AccentMode; n: number; total: number; simple?: boolean; onKnown: () => void; onUndo: () => void; onNext: () => void; onNote: (t: string | null) => void; onSkipped: (message: string) => void }) {
  const [slow, setSlow] = useState(false);
  const [more, setMore] = useState(false);
  const lean = simple && !more;
  // "Mer" tar bort sin egen knapp ur trädet: fokus flyttas till resultatet så att det inte tappas (VoiceOver läser upp det igen).
  useEffect(() => { if (more) document.querySelector<HTMLElement>('.screen.fb .banner')?.focus({ preventScroll: true }); }, [more]);
  // "Ångra" erbjuds i 10 sekunder, och först när svaret är bekräftat av servern eller ligger i offline-kön.
  const [undoOpen, setUndoOpen] = useState(true);
  useEffect(() => { const t = setTimeout(() => setUndoOpen(false), 10_000); return () => clearTimeout(t); }, []);
  const canUndo = undoOpen && !res.known && (res.pending || !!res.nextDueAt);
  const explain = useExplainStatus();
  // Ordslagning (E3): bara här, efter svaret. "Slå upp ord" ger orden stora tryckytor; valet kommer ihåg per enhet.
  const [lookupMode, setLookupMode] = useState(loadLookupMode);
  const [picked, setPicked] = useState<string | null>(null);
  const pickedRef = useRef<string | null>(null);
  pickedRef.current = picked;
  const given = res.given?.trim() ?? '';
  let tone: 'good' | 'warn' | 'bad' = 'good';
  let title = 'Rätt!';
  let detail: React.ReactNode = <>Rätt svar: <span className="w" lang="es" style={{ fontWeight: 600 }}>{card.answer}</span>.</>;
  const reference = card.before + card.answer + card.after;
  const dict = useMemo(() => (res.mode === 'dictate' ? gradeDictation(res.given, reference, card.before.length, card.answer.length, accents) : null), [res.mode, res.given, reference, card.before.length, card.answer.length, accents]);
  // Accenten: betydelsepar (esta/está) förlåts aldrig; annars förlåts den i förlåtande läge (räknas som rätt, men feedbacken säger hur ordet skrivs).
  const meaning = dict ? dict.accentChangesMeaning : (!!card.grammarTag || isMeaningPair(card.answer));
  const gram = explainForm(card.grammarTag, card.morph, card.lemma, card.answer);
  const rule = grammarRule(card.grammarTag, card.lemma, card.answer);
  const lenient = res.verdict === 'accent' && accents === 'forgiving' && !meaning;
  const word = (w: string) => <span className="w" lang="es" style={{ fontWeight: 600 }}>{w}</span>;
  const target = word(card.answer);
  switch (res.verdict) {
    case 'accent':
      if (lenient) {
        tone = 'good'; title = 'Rätt!';
        detail = <>Rätt ord. Med accent skrivs det {target}.</>;
      } else if (meaning) {
        tone = 'warn'; title = 'Nästan rätt';
        detail = card.grammarTag
          ? <>Du skrev <span className="w" lang="es">{given}</span> – rätt är {target}. <b>Accenten avgör formen</b>: till exempel person eller tempus, så det är två olika former.</>
          : <>Du skrev <span className="w" lang="es">{given}</span> – rätt är {target}. <b>Accenten ändrar betydelsen</b>: det är två olika ord.</>;
      } else {
        tone = 'warn'; title = 'Nästan rätt';
        detail = <>Du skrev <span className="w" lang="es">{given}</span> – rätt är {target}. Accenten saknas eller är fel (du har valt strikt rättning av accenter).</>;
      }
      break;
    case 'alternative':
      tone = 'good'; title = 'Rätt!';
      detail = <>Ett annat ord som också passar: {word(res.alternative ?? given)}. Målordet var {target}.</>;
      break;
    case 'almost':
      tone = 'warn'; title = 'Nästan rätt';
      detail = <>Du skrev <span className="w" lang="es">{given}</span> – rätt är {target}. Ett stavfel räknas som svårt, inte som fel.</>;
      break;
    case 'wrong':
      tone = 'bad'; title = 'Inte riktigt';
      detail = <>Du {res.mode === 'choice' ? 'valde' : 'skrev'} <span className="w" lang="es">{given}</span> – rätt är {target}.</>;
      break;
    case 'shown':
      tone = 'bad'; title = 'Här är svaret';
      detail = <>Rätt svar är {target}. Du får se kortet snart igen.</>;
      break;
  }
  if (res.mode === 'translate') {
    // Översätt: svaret är en hel mening, så texterna talar om ordet i luckan i stället för att citera hela meningen.
    switch (res.verdict) {
      case 'correct': detail = <>Du använde ordet {target}.</>; break;
      case 'accent':
        detail = lenient ? <>Du använde ordet {target}. Med accent skrivs det så.</>
          : meaning ? <>Du skrev ordet utan rätt accent – rätt är {target}. <b>Accenten ändrar betydelsen</b>: det är två olika ord.</>
          : <>Du skrev ordet utan rätt accent – rätt är {target}.</>;
        break;
      case 'alternative': detail = <>Du använde ett annat ord som också passar: {word(res.alternative ?? given)}. Målordet var {target}.</>; break;
      case 'almost':
        detail = distinctWordCount(given) < minTranslateWords(reference)
          ? <>Skriv hela meningen, inte bara ordet. Ordet {target} fanns, men du skrev för få ord (minst {minTranslateWords(reference)}).</>
          : <>Nästan: ordet ska vara {target}.</>;
        break;
      case 'wrong': detail = <>Ordet {target} fanns inte i din mening.</>; break;
    }
  }
  if (dict) {
    // Diktamen: svaret är en hel mening. Texterna säger hur många ord som var rätta och, om ordet i luckan var fel, att det är det kortet gäller.
    const rightWords = dict.matches.filter((m) => m !== 'missed').length;
    const accentCount = dict.matches.filter((m) => m === 'accent').length;
    const extra = dict.given.filter((t) => t.status === 'extra').length;
    const targetNote = dict.target === 'missed' ? <> Kortets ord {target} var fel, så kortet räknas som svårt.</> : null;
    switch (res.verdict) {
      case 'correct': detail = <>Du skrev hela meningen rätt.</>; break;
      case 'accent':
        if (lenient) { tone = 'good'; title = 'Rätt!'; detail = <>Alla ord var rätt. {accentCount === 1 ? 'Ett ord' : `${accentCount} ord`} skrivs med annan accent, se jämförelsen nedan.</>; }
        else detail = <>Alla ord var rätt, men {accentCount === 1 ? 'ett ord saknade' : `${accentCount} ord saknade`} rätt accent.{meaning ? <> <b>Accenten ändrar betydelsen</b> i minst ett av dem.</> : null}</>;
        break;
      case 'almost': detail = <>{rightWords} av {dict.refWords} ord var rätt{extra > 0 ? `, och du skrev ${extra} ord för mycket` : ''}.{targetNote}</>; break;
      case 'wrong': detail = <>{rightWords} av {dict.refWords} ord var rätt. Lyssna igen och jämför.</>; break;
      case 'shown': detail = <>Här är meningen. Du får se kortet snart igen.</>; break;
    }
    if (res.verdict === 'shown') title = 'Här är texten';
  }
  useEffect(() => {
    // Fördröjd, så att Enter som skickade svaret inte även går vidare till nästa kort.
    const onKey = (e: KeyboardEvent) => {
      // Enter i en anteckning, en kommentar eller på en knapp ska inte hoppa till nästa kort.
      const t = e.target as HTMLElement | null;
      if (t && ['TEXTAREA', 'INPUT', 'BUTTON', 'SELECT', 'A'].includes(t.tagName)) return;
      if (pickedRef.current) return;   // ordboken är öppen: Enter ska inte gå vidare bakom den
      if (e.key === 'Enter' && !e.repeat) onNext();
    };
    const t = setTimeout(() => window.addEventListener('keydown', onKey), 300);
    return () => { clearTimeout(t); window.removeEventListener('keydown', onKey); };
  }, [onNext]);

  const banner = (
    <div className={`banner fb-banner ${tone}`} role="status" tabIndex={-1} data-focus-target="" style={{ marginTop: 'var(--sp-5)' }}>
      {tone === 'good' && <Confetti />}
      <span className="fb-ico">{tone === 'good' ? <Check width={26} height={26} /> : res.verdict === 'accent' || res.verdict === 'almost' ? <Almost width={26} height={26} /> : <Retry width={26} height={26} />}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="t">{title}{(res.outcome.points ?? 0) > 0 && <span className="pts" data-testid="points-earned">{pointsText(res.outcome.points!)}</span>}</div>
        <div className="d">{detail}</div>
      </div>
    </div>
  );

  if (lean) {
    return (
      <>
        <TopBar n={n} total={total} from={n} />
        {banner}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 28 }} data-testid="first-feedback">
          <p className="sentence" lang="es" data-testid="first-sentence">{card.before}<span className="filled">{card.answer}</span>{card.after}</p>
          <p className="translation" lang="en">{card.translation}</p>
        </div>
        <div style={{ flex: 1 }} />
        <div className="fb-more">
          <button type="button" className="btn-text" data-testid="first-more" aria-expanded={false} aria-label="Mer: förklaring, anteckning, ordslagning och fler val" onClick={() => setMore(true)}>Mer</button>
        </div>
        <div className="sticky-next">
          <button className="btn-primary" data-testid="first-continue" onClick={onNext}>{n >= total ? 'Avsluta' : 'Fortsätt'}<Arrow /></button>
        </div>
      </>
    );
  }

  return (
    <>
      <TopBar n={n} total={total} from={n} />
      {banner}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 28 }}>
        {res.mode === 'dictate' && <h2 className="sec-title" data-testid="dictate-heading">Så här lät meningen</h2>}
        <SentenceWords text={reference} answerStart={card.before.length} answerLength={card.answer.length} enlarged={lookupMode} onPick={setPicked} />
        <p className="translation" lang="en">{card.translation}</p>
        <div className="row" style={{ gap: 12, alignItems: 'center' }}>
          <button type="button" className="btn-chip lookup-toggle" aria-pressed={lookupMode} data-testid="lookup-toggle"
            onClick={() => { const on = !lookupMode; setLookupMode(on); saveLookupMode(on); }}>Slå upp ord</button>
          <span className="muted" style={{ fontSize: '0.7647rem' }}>Tryck på ett ord för att se vad det betyder.</span>
        </div>
        {gram && (
          <section className="gram-note" data-testid="grammar-note" lang="sv" aria-labelledby="gram-h">
            <h2 className="sec-title" id="gram-h">Grammatik</h2>
            {(gram.tense || gram.person || gram.lemma) && (
              <p className="gram-form" data-testid="grammar-form">
                {[
                  gram.tense && <span key="t" lang="es">{gram.tense}</span>,
                  gram.person && <span key="p">{gram.person}</span>,
                  gram.lemma && <span key="l" lang="es">{gram.lemma} → {gram.answer}</span>,
                ].filter(Boolean).flatMap((x, i) => (i === 0 ? [x] : [' · ', x]))}
              </p>
            )}
            {rule && <p className="gram-rule" data-testid="grammar-rule">{splitMarked(rule).map((p, i) => p.es ? <i key={i} lang="es">{p.text}</i> : <span key={i}>{p.text}</span>)}</p>}
          </section>
        )}
        {res.mode === 'translate' && res.verdict !== 'shown' && given && <TranslateDiffView given={given} reference={card.before + card.answer + card.after} />}
        {res.mode === 'dictate' && res.verdict !== 'shown' && given && <DictationDiffView given={given} reference={reference} />}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: hasAudio(card) ? 'repeat(3, minmax(0, 1fr))' : 'minmax(0, 1fr)', gap: 8, marginTop: 22 }}>
        {hasAudio(card) && <button className="btn-chip" onClick={() => void playCard(card, slow ? 0.75 : 1)}><Replay />Spela igen</button>}
        {hasAudio(card) && <button className="btn-chip" aria-pressed={slow} onClick={() => { setSlow(!slow); void playCard(card, !slow ? 0.75 : 1); }}>0,75×</button>}
        <button className="btn-chip" aria-pressed={res.known} disabled={res.known} onClick={onKnown}>{res.known ? 'Markerad' : 'Kan redan'}</button>
      </div>

      <div className="word-card" style={{ marginTop: 22 }}>
        <div><span className="serif" lang="es" style={{ fontSize: '1.2941rem', fontWeight: 600 }}>{card.lemma}</span><span className="muted" style={{ fontSize: '0.7647rem', marginLeft: 8 }}>{posLabel(card.partOfSpeech)}</span></div>
        <div className="row muted" style={{ gap: 16, fontSize: '0.7647rem' }}>
          <div>Frekvens <b style={{ color: 'var(--text)' }}>{frequencyLabel(card.frequencyRank)}</b></div>
          <div>Sett <b style={{ color: 'var(--text)' }}>{card.seenCount + 1} {card.seenCount === 0 ? 'gång' : 'gånger'}</b></div>
        </div>
        <MasteryMeter before={res.outcome.masteryBefore} after={res.outcome.masteryAfter} />
        <div className="credit" style={{ paddingTop: 10, borderTop: '1px solid var(--border)' }}>
          Mening från <a className="ext-link" href="https://tatoeba.org" target="_blank" rel="noreferrer">Tatoeba</a> (CC BY 2.0 FR) · es: {card.authorEs || 'okänd'} · en: {card.authorEn || 'okänd'}
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 18 }}>
        {(res.verdict === 'wrong' || res.verdict === 'almost') && (res.mode === 'type' || res.mode === 'listen') && wordsOf(given).length === 1 && !res.pending && (
          <AlternativeReport clozeId={card.clozeId} answer={given} />
        )}
        <ExplainPanel clozeId={card.clozeId} status={explain} />
        <NoteEditor clozeId={card.clozeId} initial={card.note ?? null} onSaved={onNote} />
        <MoreMenu clozeId={card.clozeId} onDone={onSkipped} />
      </div>

      <div style={{ flex: 1 }} />
      <div className="row muted" style={{ justifyContent: 'space-between', fontSize: '0.7647rem', margin: '16px 0 4px' }}>
        <span>Räknas som <span style={{ color: 'var(--text)' }}>{ratingLabel(res.rating)}</span>{canUndo && <button className="btn-text" style={{ marginLeft: 10 }} onClick={onUndo}>Ångra</button>}</span>
        <span>{res.intervalDays ? <>Nästa gång om <span style={{ color: 'var(--text)' }}>{intervalText(res.intervalDays)}</span></> : res.pending ? 'Synkas när nätet är tillbaka' : ''}</span>
      </div>
      <div className="sticky-next">
        <button className="btn-primary" onClick={onNext}>{n >= total ? 'Avsluta' : 'Fortsätt'}<Arrow /></button>
      </div>
      {picked && <WordSheet word={picked} clozeId={card.clozeId} onClose={() => setPicked(null)} />}
    </>
  );
}

/**
 * Rundans slut: en ring med andelen rätt och en bock i mitten, med återhållen konfetti när minst hälften blev rätt (aldrig vid reducerad rörelse).
 * Ringen är dekorativ: "x av y rätt" står i texten och i brickorna.
 */
function DoneEmblem({ good, total }: { good: number; total: number }) {
  const pct = total ? Math.round((good / total) * 100) : 0;
  return (
    <div className="done-emblem">
      {pct >= 50 && <Confetti count={18} />}
      <ProgressRing value={pct} size={120} stroke={10}><CheckBig /></ProgressRing>
    </div>
  );
}

/* ---------- container ---------- */

type Phase = 'loading' | 'error' | 'empty' | 'question' | 'feedback' | 'done';

export function Round() {
  const params = useParams();
  const [sp] = useSearchParams();
  const nav = useNavigate();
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
  const cardMode: Mode = mode === 'choice' && typeInstead ? 'type' : mode;

  /** Lyssningsrundor får meningar utan ljudfil när enheten kan läsa upp dem själv. */
  const speech = (mode === 'listen' || mode === 'dictate') && canSpeak();

  const load = useCallback(async () => {
    setPhase('loading'); setTypeInstead(false); setError(''); setIdx(0); setTally([]); setOutcomes([]); setRes(null); setToast('');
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
      if (!r) { setError((e as Error).message); setPhase('error'); return; }
    }
    // Servern avgör läget per kort, men vi spelar alltid det valda läget.
    const list = r.cards.map((c) => ({ ...c, mode, options: mode === 'choice' ? c.options ?? [c.answer] : null }));
    setCards(list);
    setAccents(r.accents === 'strict' ? 'strict' : 'forgiving');
    shownAt.current = Date.now();
    setPhase(list.length ? 'question' : 'empty');
  }, [mode, collection, focus, speech, smart, errorKind, first]);

  useEffect(() => { void load(); }, [load]);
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
    const at = idx;
    const before = card.masteryPct;
    const clientId = newId();
    const result: Result = { clientId, mode: cardMode, given, verdict, rating, pending: false, known: false, outcome: { masteryBefore: before } };
    setRes(result);
    setOutcomes((o) => { const n = [...o]; n[at] = result.outcome; return n; });
    moveFocus.current = true;
    setPhase('feedback');
    haptics.notification(verdict === 'correct' || verdict === 'alternative' ? 'success' : verdict === 'accent' || verdict === 'almost' ? 'warning' : 'error');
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

  const next = useCallback(() => {
    stop();
    moveFocus.current = true;
    if (idx + 1 >= cards.length) { setPhase('done'); return; }
    setIdx(idx + 1); setRes(null); setTypeInstead(false);
    setToast('');
    shownAt.current = Date.now();
    setPhase('question');
  }, [idx, cards.length]);

  if (phase === 'loading') return (
    <div className="screen">
      <div className="row topbar"><span className="icon-btn plain" aria-hidden="true"><Close /></span><div className="bar" aria-hidden="true"><div style={{ width: 0 }} /></div><div className="count" aria-hidden="true">&nbsp;</div></div>
      <p className="sr-only" role="status">Hämtar kort…</p>
      <div className="q-area" aria-hidden="true">
        <div className="q-card"><Skeleton w="90%" h={30} r={10} /><Skeleton w="62%" h={30} r={10} /><Skeleton w="45%" h={14} /></div>
      </div>
      <div className="options" aria-hidden="true">{[0, 1, 2, 3].map((i) => <Skeleton key={i} h={72} r={20} />)}</div>
    </div>
  );
  if (phase === 'error') return (
    <div className="screen">
      <div className="row"><Link to="/" className="icon-btn plain" aria-label="Tillbaka"><Back /></Link></div>
      <div className="center"><div className="notice" role="alert">{error}</div><button className="btn-primary" style={{ maxWidth: 240 }} onClick={() => void load()}>Försök igen</button></div>
    </div>
  );
  if (phase === 'empty') return (
    <div className="screen">
      <div className="row"><Link to="/" className="icon-btn plain" aria-label="Tillbaka"><Back /></Link></div>
      <div className="center"><h1 className="title">{errorKind ? 'Inget att träna just nu' : focus === 'hard' ? 'Inga svåra ord än' : 'Klart för idag'}</h1><p className="muted">{errorKind ? 'Det finns inga luckor kvar där just det här felet hänt de senaste 90 dagarna, eller så har de dolts. Kom tillbaka när det dykt upp fler.' : focus === 'hard' ? 'Du har inga svåra ord just nu. Ord du ofta missar dyker upp här, så kom tillbaka efter några fler rundor.' : mode === 'listen' ? 'Inga meningar med ljud väntar just nu. Ljud skapas i importen, så prova Flerval eller Skriv under tiden.' : mode === 'dictate' ? 'Inga meningar att skriva ner just nu. Diktamen behöver ljud eller en enhet som kan läsa upp spanska, så prova Flerval eller Skriv under tiden.' : 'Inga kort väntar just nu. Kom tillbaka senare, eller höj gränserna i Inställningar.'}</p><Link className="btn-primary" style={{ maxWidth: 240 }} to="/">Till startsidan</Link></div>
    </div>
  );
  if (phase === 'done') {
    const good = tally.filter((r) => r === 'good' || r === 'easy').length;
    const hard = tally.filter((r) => r === 'hard').length;
    const again = tally.filter((r) => r === 'again').length;
    const sum = roundSum;
    if (first) return (
      <div className="screen">
        <div className="center done-center">
          <DoneEmblem good={good} total={tally.length} />
          <h1 className="title done-title" tabIndex={-1} data-focus-target="" data-testid="first-done">Snyggt, där satt den första rundan!</h1>
          <p style={{ lineHeight: 1.5 }} data-testid="first-done-line">{good} av {tally.length} rätt. {again === 0 ? 'Inga missar. ' : ''}Ord du missade kommer tillbaka snart, så att de fastnar.</p>
          {sum.unconfirmed > 0 && <p className="muted" style={{ fontSize: '0.7647rem' }}>{sum.unconfirmed} svar väntar på synk. Poäng visas när de är skickade.</p>}
          {reward.ready && <RoundRewardView sum={sum} total={tally.length} missed={again} data={reward.data} />}
        </div>
        <div className="sticky-next done-actions">
          <Link to={`/runda/${mode}${roundQuery(null, { smart: true })}`} className="btn-primary" data-testid="first-next">Dagens runda</Link>
          <Link to="/" className="btn-ghost">Till startsidan</Link>
        </div>
      </div>
    );
    return (
      <div className="screen">
        <div className="center done-center">
          <DoneEmblem good={good} total={tally.length} />
          <h1 className="title done-title" tabIndex={-1} data-focus-target="">Bra jobbat!</h1>
          <p className="muted">{focus === 'hard' ? 'Extra övning' : smart ? 'Dagens runda' : errorKind ? 'Träna dina vanligaste fel' : null}{focus === 'hard' || smart || errorKind ? ' · ' : ''}{tally.length} kort i rundan</p>
          <div className="tiles" style={{ width: '100%' }}>
            <div className="tile good"><Check width={20} height={20} /><b style={{ color: 'var(--good)' }}>{good}</b><span>rätt</span></div>
            <div className="tile warn"><Almost width={20} height={20} /><b style={{ color: 'var(--warn)' }}>{hard}</b><span>svåra</span></div>
            <div className="tile bad"><Retry width={20} height={20} /><b style={{ color: 'var(--bad)' }}>{again}</b><span>missade</span></div>
          </div>
          <div className="tiles" style={{ width: '100%', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }} data-testid="round-summary">
            <div className="tile"><b style={{ color: 'var(--accent-ink)' }}>{thousands(sum.points)}</b><span>poäng i rundan</span></div>
            <div className="tile"><b>{sum.levelUps}</b><span>{sum.levelUps === 1 ? 'kort steg i nivå' : 'kort steg i nivå'}</span></div>
          </div>
          {sum.unconfirmed > 0 && <p className="muted" style={{ fontSize: '0.7647rem' }}>{sum.unconfirmed} svar väntar på synk. Poäng och nivå visas när de är skickade.</p>}
          {reward.ready && <RoundRewardView sum={sum} total={tally.length} missed={again} data={reward.data} />}
          <SyncBadge />
        </div>
        <div className="sticky-next done-actions">
          <button className="btn-primary" onClick={() => void load()}>{focus === 'hard' ? 'Mer extra övning' : smart ? 'Dagens runda igen' : errorKind ? 'Mer träning på det här' : 'En runda till'}</button>
          <Link to="/" className="btn-ghost" onClick={() => nav('/')}>Till startsidan</Link>
        </div>
      </div>
    );
  }

  if (!card) return null;
  return (
    <main className={`screen${phase === 'feedback' ? ' fb' : ' q-in'}`} key={`${idx}-${phase}`}>
      {phase === 'feedback' && res ? (
        <FeedbackView card={card} res={res} accents={accents} n={idx + 1} total={cards.length} onKnown={() => void known()} onUndo={() => void undo()} onNext={next} simple={first} onNote={saveNote} onSkipped={(m) => { next(); setToast(m); }} />
      ) : (
        <>
          <TopBar n={idx + 1} total={cards.length} from={idx} />
          {offlineNote && idx === 0 && <div className="toast" style={{ marginTop: 12 }}>{offlineNote === 'throttled' ? 'Servern behöver en paus – spelar den hämtade rundan.' : 'Offline – spelar den hämtade rundan.'}</div>}
          {toast && <Toast data-testid="round-toast">{toast}</Toast>}
          {card.note && <div className="note-line" data-testid="card-note">Din anteckning: {card.note}</div>}
          <SyncBadge />
          {cardMode === 'choice' && <ChoiceView card={card} onAnswer={answer} onSwitch={() => setTypeInstead(true)} />}
          {cardMode === 'type' && <TypeView card={card} onAnswer={answer} />}
          {cardMode === 'listen' && <ListenView card={card} onAnswer={answer} />}
          {cardMode === 'translate' && <TranslateView card={card} onAnswer={answer} />}
          {cardMode === 'dictate' && <DictateView card={card} onAnswer={answer} />}
        </>
      )}
    </main>
  );
}
