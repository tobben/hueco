import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Close, FlameFill, Play, Replay, Speaker } from '../components/Icons';
import { getAuth } from '../lib/auth';
import { clearRound } from '../lib/roundResume';
import { useSettings } from '../lib/settings';
import { useKeyboardReveal } from '../lib/keyboard';
import { choiceKeyAction } from '../lib/keys';
import { dictationHint } from '../lib/dictation';
import { minTranslateWords } from '../lib/grading';
import { grammarCollectionName, isVerbTrack } from '../lib/grammar';
import { LessonInfoButton } from '../components/GrammarLesson';
import { posLabel } from '../lib/format';
import { hasAudio, onPlayingChange, playCard, stop } from '../lib/audio';
import { haptics } from '../platform';
import type { Card, Mode } from '../lib/types';

/** Frågekorten för de fem lägena (varv 2A). Själva rättningen och rundans tillstånd ligger kvar i Round.tsx. */

type Answer = (a: string | null, hint: boolean) => void;

function collectionLabel(slug: string): string {
  const track = grammarCollectionName(slug);
  if (track) return track;
  const top = /^top-(\d+)$/.exec(slug);
  if (top) return `Topp ${Number(top[1]).toLocaleString('sv-SE')}`;
  return slug.replace(/-/g, ' ').replace(/\b(cefr)\b/i, 'CEFR').replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

export function TopBar({ n, total, from, lessonTag, onLesson }: { n: number; total: number; from?: number; lessonTag?: string | null; onLesson?: () => void }) {
  // Fyllnaden börjar på föregående kort och glider till det här (CSS stänger av övergången vid reducerad rörelse).
  const [w, setW] = useState(from ?? n);
  useEffect(() => { const id = requestAnimationFrame(() => setW(n)); return () => cancelAnimationFrame(id); }, [n]);
  return (
    <div className="row topbar">
      <Link to="/" className="icon-btn plain" aria-label="Avsluta rundan" onClick={() => clearRound(getAuth().user?.id)}><Close /></Link>
      <div className="bar" role="progressbar" aria-label={`Kort ${n} av ${total}`} aria-valuetext={`Kort ${n} av ${total}`} aria-valuemin={0} aria-valuemax={total} aria-valuenow={n}><div style={{ width: `${(w / total) * 100}%` }} /></div>
      <div className="count" aria-hidden="true">{n}/{total}</div>
      {lessonTag && onLesson && <LessonInfoButton tag={lessonTag} onOpen={onLesson} />}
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

/** Små rader över frågan: vad det är (samling eller läge), ny/repetition, och kombon när man har tre rätt i rad. */
function Pills({ card, mode, combo }: { card: Card; mode: Mode; combo: number }) {
  return (
    <>
      <div className="meta-row">
        {mode === 'listen' ? <span className="pill">Lyssna</span> : mode === 'translate' ? <span className="pill">Översätt</span> : mode === 'dictate' ? <span className="pill">Diktamen</span> : <span className="pill">{collectionLabel(card.collection)}</span>}
        <span className="pill">{card.isNew ? 'Ny mening' : 'Repetition'}</span>
        {isVerbTrack(card.grammarTag) && (mode === 'choice' || mode === 'type') && <span className="pill" data-testid="gram-verb" lang="sv">Verb: <b lang="es">{card.lemma}</b></span>}
        {combo >= 3 && <span className="combo" key={combo} data-testid="combo" aria-label={`${combo} rätt i rad`}><FlameFill width={14} height={14} />{combo} i rad</span>}
      </div>
      <ReasonLine card={card} />
    </>
  );
}

/**
 * Meningen med luckan. Före svaret får facit ALDRIG finnas i DOM:en: luckan är en bild med namnet "lucka" (`role="img"`) och
 * bredden sätts med CSS, så varken skärmläsare, Läs upp-funktioner eller sidsökning kan avslöja svaret. `live` (Skriv) speglar det man
 * skriver i luckan (dekorativt, aria-hidden; det är användarens egen text, inte facit). `focusTarget` gör stycket till ett programmatiskt fokusmål.
 */
export function Sentence({ card, minGap, focusTarget, live }: { card: Card; minGap?: number; focusTarget?: boolean; live?: string }) {
  const typing = !!live;
  return (
    <p className="sentence" lang="es" {...(focusTarget ? { tabIndex: -1, 'data-focus-target': '' } : {})}>
      {card.before}
      <span className={`gap${typing ? ' typing' : ''}`} role="img" aria-label="lucka" lang="sv" style={{ minWidth: minGap ?? Math.max(60, card.answer.length * 14) }}>
        {typing ? <span className="gap-live" aria-hidden="true" lang="es">{live}</span> : ' '}
      </span>
      {card.after}
    </p>
  );
}

/** Tangentrad för specialtecken ovanför tangentbordet. Riktiga knappar med etikett; tangentbordet behåller fokus (onMouseDown). */
function KeyRow({ keys, insert }: { keys: string[]; insert: (ch: string) => void }) {
  return (
    <div className={`keyrow k${keys.length}`} role="group" aria-label="Specialtecken">
      {keys.map((k) => <button key={k} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { haptics.selection(); insert(k); }} aria-label={`Infoga ${k}`}>{k}</button>)}
    </div>
  );
}

const ACCENT_KEYS = ['á', 'é', 'í', 'ó', 'ú', 'ñ', 'ü'];
/** Specialtecken för hela meningar: accenter och ñ, samt ¿ och ¡ som inleder frågor och utrop. */
const SENTENCE_KEYS = [...ACCENT_KEYS, '¿', '¡'];

/** Ledtråd-knapp och etikett över ett svarsfält. */
function FieldHead({ id, label, hint, onHint }: { id: string; label: string; hint: boolean; onHint: () => void }) {
  return (
    <div className="field-head">
      <label htmlFor={id}>{label}</label>
      {!hint && <button type="button" className="btn-text" onClick={onHint}>Ledtråd</button>}
    </div>
  );
}

/* ---------- Flerval ---------- */

export function ChoiceView({ card, combo, reveal = null, onAnswer, onSwitch }: { card: Card; combo: number; reveal?: { given: string | null; ok: boolean; correct: string } | null; onAnswer: Answer; onSwitch: () => void }) {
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
      <Pills card={card} mode="choice" combo={combo} />
      <div className="q-area">
        <div className="q-card hueco-card">
          <Sentence card={card} minGap={120} focusTarget />
          <Translation card={card} />
          {hasAudio(card) && (
            <button className="btn-chip listen-chip" data-kbd="Mellanslag" aria-label="Spela upp meningen" onClick={() => void playCard(card)} aria-pressed={playing}>
              <Speaker />Lyssna
            </button>
          )}
        </div>
      </div>
      <div className="options">
        {opts.map((o, i) => <button key={o} className={`option${reveal && o === reveal.given ? (reveal.ok ? ' picked ok' : ' picked bad') : ''}${reveal && !reveal.ok && reveal.correct && o === reveal.correct ? ' reveal' : ''}${reveal && o !== reveal.given && o !== reveal.correct ? ' dim' : ''}`} lang="es" data-key={i + 1} style={{ ['--i' as string]: i }} onClick={() => { haptics.impact('light'); onAnswer(o, false); }}>{o}</button>)}
      </div>
      <div className="row q-links">
        <button className="btn-text" onClick={onSwitch}>Skriv i stället</button>
        <button className="btn-text" data-kbd="0" onClick={() => onAnswer(null, false)}>Visa svaret</button>
      </div>
    </>
  );
}

/* ---------- Skriv ---------- */

export function TypeView({ card, combo, onAnswer }: { card: Card; combo: number; onAnswer: Answer }) {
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
      <Pills card={card} mode="type" combo={combo} />
      <div className="q-area top">
        <div className="q-card hueco-card flush">
          {/* Det man skriver syns direkt i luckan; fältet nedanför är det riktiga <input> med etikett. */}
          <Sentence card={card} minGap={84} live={val.trim()} />
          <Translation card={card} />
        </div>
        <div className="field-tray">
          <FieldHead id="answer" label="Ditt svar" hint={hint} onHint={() => { setHint(true); ref.current?.focus(); }} />
          <input id="answer" ref={ref} className="text-input active" lang="es" data-focus-target="" enterKeyHint="send" inputMode="text" value={val} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
            onChange={(e) => setVal(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') submit(); }} />
          {hint && <div className="muted hint-line">Ledtråd: börjar på <b lang="es">{card.answer[0]}</b>, {card.answer.length} bokstäver</div>}
        </div>
      </div>
      <div style={{ flex: 1 }} />
      <KeyRow keys={ACCENT_KEYS} insert={insert} />
      <div className="row actions">
        <button className="btn-ghost" onClick={() => onAnswer(null, hint)}>Visa svaret</button>
        <button ref={submitRef} className="btn-primary" data-kbd="Enter" style={{ flex: 1, width: 'auto' }} onClick={submit}>Svara</button>
      </div>
    </>
  );
}

/* ---------- Översätt ---------- */

/**
 * Översätt (E14-06): den engelska meningen visas och användaren skriver hela meningen på spanska.
 * Kortets ord (luckan) är det som bedöms: ordet visas som lemma ("Använd ordet"), men själva formen ska användaren komma på.
 */
export function TranslateView({ card, combo, onAnswer }: { card: Card; combo: number; onAnswer: Answer }) {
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
      <Pills card={card} mode="translate" combo={combo} />
      <div className="q-card hueco-card prompt-card">
        <div className="eyebrow">Översätt till spanska</div>
        <p className="sentence" data-testid="translate-prompt" lang="en">{card.translation}</p>
        <div className="muted lemma-line" data-testid="translate-lemma">Använd ordet <b lang="es">{card.lemma}</b>{card.partOfSpeech ? <> ({posLabel(card.partOfSpeech).toLowerCase()})</> : null}, i rätt form. Skriv en hel mening, minst {minTranslateWords(card.before + card.answer + card.after)} ord.</div>
      </div>
      <div className="field-tray area">
        <FieldHead id="answer" label="Din mening på spanska" hint={hint} onHint={() => { setHint(true); ref.current?.focus(); }} />
        <textarea id="answer" ref={ref} data-focus-target="" enterKeyHint="send" inputMode="text" className="text-input active area" rows={3} maxLength={200} value={val} lang="es" autoComplete="off" autoCapitalize="sentences" autoCorrect="off" spellCheck={false}
          onChange={(e) => setVal(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }} />
        {hint && <div className="muted hint-line">Ledtråd: ordet börjar på <b lang="es">{card.answer[0]}</b>, {card.answer.length} bokstäver</div>}
      </div>
      <div style={{ flex: 1 }} />
      <KeyRow keys={SENTENCE_KEYS} insert={insert} />
      <div className="row actions">
        <button className="btn-ghost" onClick={() => onAnswer(null, hint)}>Visa svaret</button>
        <button ref={submitRef} className="btn-primary" data-kbd="Enter" style={{ flex: 1, width: 'auto' }} onClick={submit}>Svara</button>
      </div>
    </>
  );
}

/* ---------- Lyssna ---------- */

const WAVE = [10, 18, 26, 14, 30, 38, 22, 12, 28, 34, 20, 16, 36, 40, 24, 14, 10, 22, 32, 26, 18, 12, 30, 36, 28, 16, 22, 34, 20, 12, 26, 18, 14, 24, 16, 10];

export function ListenView({ card, combo, onAnswer }: { card: Card; combo: number; onAnswer: Answer }) {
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
  const words = useMemo(() => {
    const w = (t: string) => t.split(/\s+/).filter(Boolean).map((x) => Math.max(24, x.length * 9));
    return { before: w(card.before), after: w(card.after) };
  }, [card]);
  const replay = () => { setFailed(false); void playCard(card, rate); };
  const submit = () => onAnswer(val, shown);
  return (
    <>
      <Pills card={card} mode="listen" combo={combo} />
      <div className="q-card hueco-card player-card">
        <button className={`play-big${playing ? ' playing' : ''}`} aria-label="Spela upp" data-focus-target="" onClick={replay}><Play /></button>
        <div className={`wave${playing ? ' live' : ''}`} aria-hidden="true">
          {WAVE.map((h, i) => <div key={i} style={{ height: h, ['--i' as string]: i % 9 }} />)}
        </div>
        <div className="seg two" role="group" aria-label="Hastighet">
          <button aria-pressed={rate === 1} onClick={() => { setRate(1); void playCard(card, 1); }}>1×</button>
          <button aria-pressed={rate === 0.75} onClick={() => { setRate(0.75); void playCard(card, 0.75); }}>0,75×</button>
        </div>
        {shown ? (
          <div className="player-sentence"><Sentence card={card} minGap={90} /></div>
        ) : (
          <>
            <div className="skel" aria-label="Meningen är dold tills du svarat">
              {words.before.map((w, i) => <span key={`b${i}`} style={{ width: w }} />)}
              <span className="gapmark" style={{ width: 72 }} />
              {words.after.map((w, i) => <span key={`a${i}`} style={{ width: w }} />)}
            </div>
            <div className="muted player-note">{failed ? 'Tryck på knappen för att höra meningen.' : hasAudio(card) ? 'Texten visas när du svarat' : 'Det här kortet saknar ljud – tryck Visa texten.'}</div>
          </>
        )}
      </div>
      <div className="field-tray">
        <div className="field-head"><label htmlFor="heard">Ordet i luckan</label></div>
        <input id="heard" ref={ref} className="text-input" lang="es" enterKeyHint="send" inputMode="text" placeholder="Skriv det du hörde" value={val} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
          onChange={(e) => setVal(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') submit(); }} />
      </div>
      <div style={{ flex: 1 }} />
      <div className="row actions">
        <button className="btn-ghost" onClick={() => setShown(true)} disabled={shown}>Visa texten</button>
        <button ref={submitRef} className="btn-primary" data-kbd="Enter" style={{ flex: 1, width: 'auto' }} onClick={submit}>Svara</button>
      </div>
    </>
  );
}

/* ---------- Diktamen ---------- */

/**
 * Diktamen (E14-05): meningen läses upp (ljudfil, annars enhetens talsyntes) och användaren skriver ner hela meningen.
 * Meningens text får INTE finnas i DOM:en före svaret (inte heller för skärmläsare): den finns bara i kortets data för talsyntesen
 * och renderas först i feedbacken. Därför visas ingen lucka, inget skelett med ordlängder och ingen text i någon etikett.
 * "Visa text" ger upp kortet (verdict shown): texten visas i feedbacken, och kortet räknas som missat.
 */
export function DictateView({ card, combo, onAnswer }: { card: Card; combo: number; onAnswer: Answer }) {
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
      <Pills card={card} mode="dictate" combo={combo} />
      <div className="q-card hueco-card prompt-card">
        <div className="eyebrow">Skriv det du hör</div>
        <div className={`wave small${playing ? ' live' : ''}`} aria-hidden="true">
          {WAVE.slice(0, 28).map((h, i) => <div key={i} style={{ height: Math.max(8, h * 0.7), ['--i' as string]: i % 9 }} />)}
        </div>
        <div className="dictate-buttons">
          <button className="btn-chip" aria-pressed={!slow && playing} disabled={!playable} data-testid="dictate-play" onClick={() => { setSlow(false); play(1); }}><Replay />Spela igen</button>
          <button className="btn-chip" aria-pressed={slow} disabled={!playable} data-testid="dictate-slow" onClick={() => { setSlow(true); play(0.75); }}>0,75×</button>
        </div>
        <div className="muted player-note" role="status" data-testid="dictate-status">
          {!playable ? 'Det här kortet kan inte spelas upp på den här enheten. Tryck Visa text.' : failed ? 'Tryck på Spela igen för att höra meningen.' : playing ? 'Lyssnar…' : 'Skriv hela meningen. Texten visas när du svarat.'}
        </div>
      </div>
      <div className="field-tray area">
        <FieldHead id="dictation" label="Meningen på spanska" hint={hint} onHint={() => { setHint(true); ref.current?.focus(); }} />
        <textarea id="dictation" ref={ref} data-focus-target="" enterKeyHint="send" inputMode="text" className="text-input active area" rows={3} maxLength={200} value={val} lang="es" autoComplete="off" autoCapitalize="sentences" autoCorrect="off" spellCheck={false}
          onChange={(e) => setVal(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }} />
        {hint && <div className="muted hint-line" data-testid="dictate-hint">Ledtråd: {initials.length} ord som börjar på <b lang="es">{initials.join(' ')}</b></div>}
      </div>
      <div style={{ flex: 1 }} />
      <KeyRow keys={SENTENCE_KEYS} insert={insert} />
      <div className="row actions">
        <button className="btn-ghost" onClick={() => onAnswer(null, hint)}>Visa text</button>
        <button ref={submitRef} className="btn-primary" data-kbd="Enter" style={{ flex: 1, width: 'auto' }} onClick={submit}>Svara</button>
      </div>
    </>
  );
}
