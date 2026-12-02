import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Almost, Arrow, Check, Close, FlameFill, Replay, Retry, Sparkle } from '../components/Icons';
import { Confetti, CountUp, Sheet } from '../ui';
import { MasteryMeter } from '../components/MasteryMeter';
import { SentenceWords } from '../components/SentenceWords';
import { WordSheet } from '../components/WordSheet';
import { openFeedback } from '../lib/feedback';
import { AlternativeReport, ExplainPanel, MoreMenu, NoteEditor, useExplainStatus } from '../components/CardTools';
import { loadLookupMode, saveLookupMode } from '../lib/lookup';
import { frequencyLabel, intervalText, pointsText, posLabel, ratingLabel } from '../lib/format';
import type { ServerOutcome } from '../lib/roundResult';
import { distinctWordCount, isMeaningPair, minTranslateWords, words as wordsOf, type AccentMode } from '../lib/grading';
import { diffTranslation, type DiffToken } from '../lib/translateDiff';
import { gradeDictation } from '../lib/dictation';
import { hasAudio, playCard } from '../lib/audio';
import { explainForm, grammarRule, splitMarked } from '../lib/grammar';
import { kv } from '../platform';
import type { Card, Mode, Rating, Verdict } from '../lib/types';

export interface Result {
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

/** Hur många gånger ordtips-raden visas ("Tryck på ett ord"); därefter bär bara understrykningen affordansen. */
const HINT_KEY = 'hueco.wordHintSeen';
const HINT_TIMES = 3;
function wordHintLeft(): boolean {
  return Number(kv.get(HINT_KEY) ?? 0) < HINT_TIMES;
}
function wordHintCount() {
  kv.set(HINT_KEY, String(Number(kv.get(HINT_KEY) ?? 0) + 1));
}

/**
 * Jämförelsens ram (varv 6A). Visas öppen, men om sidan annars inte ryms (sidan skulle då rulla; det drabbar långa meningar på mobil) fälls den ihop till en rad med antalet avvikelser, och man öppnar den med ett tryck. Mätningen sker före första målning, så
 * ingenting hoppar. Kroppen får `hidden` (inte bara en klass) så att den stängda jämförelsen inte heller läses upp.
 */
function overflowsFold(): boolean {
  return document.documentElement.scrollHeight > window.innerHeight + 1;
}

function DiffShell({ testId, title, summary, children }: { testId: string; title: string; summary: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(true);
  const [foldable, setFoldable] = useState(false);
  const bodyId = useId();
  useLayoutEffect(() => {
    if (overflowsFold()) { setFoldable(true); setOpen(false); }
  }, []);
  return (
    <div className={`diff${foldable ? ' foldable' : ''}${open ? '' : ' folded'}`} data-testid={testId}>
      {foldable && (
        <button type="button" className="diff-toggle" aria-expanded={open} aria-controls={bodyId} data-testid="diff-toggle" onClick={() => setOpen((v) => !v)}>
          <span className="diff-toggle-title">{title}</span>
          <span className="diff-toggle-sum">{summary}</span>
          <span className="diff-toggle-chev" aria-hidden="true" />
        </button>
      )}
      <div className="diff-body" id={bodyId} hidden={!open}>{children}</div>
    </div>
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
    <DiffShell testId="translate-diff" title="Jämför med exemplet" summary={`${d.hits} av ${d.reference.length} ord`}>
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
      <p className="muted diff-note">Det finns flera sätt att översätta; jämför med exemplet. Jämförelsen påverkar inte betyget, bara ordet i luckan gör det.</p>
    </DiffShell>
  );
}

/** Din text mot meningen, ord för ord, med accentmarkering. Bara information: betyget kommer från servern. */
function DictationDiffView({ given, reference }: { given: string; reference: string }) {
  const d = useMemo(() => diffTranslation(given, reference), [given, reference]);
  const dev = d.given.filter((t) => t.status !== 'hit' || t.accent).length + d.reference.filter((t) => t.status === 'missing').length;
  const tok = (t: DiffToken, i: number) => (
    <span key={i} className={`dw ${t.status}${t.accent ? ' accent' : ''}`} data-status={t.accent ? 'accent' : t.status}>{t.text}</span>
  );
  const list = (ts: DiffToken[]) => ts.map((t, i) => <span key={i}>{i > 0 ? ' ' : ''}{tok(t, i)}</span>);
  return (
    <DiffShell testId="dictate-diff" title="Jämför ord för ord" summary={dev === 0 ? 'Allt stämmer' : `${dev} ${dev === 1 ? 'avvikelse' : 'avvikelser'}`}>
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
    </DiffShell>
  );
}

/** Rubrikgrupp i Mer-arket. */
function Group({ title, children, testId }: { title: string; children: React.ReactNode; testId?: string }) {
  const id = useId();
  return (
    <section className="mer-group" aria-labelledby={id} data-testid={testId}>
      <h3 className="mer-h" id={id}>{title}</h3>
      {children}
    </section>
  );
}

/**
 * Feedbacken efter svaret (varv 2A). Huvudvyn visar bara utfallet: stor rätt/nästan/fel med ikon och ord, meningen med luckan ifylld
 * (orden är tryckbara), översättningen och en stor Fortsätt. Allt annat ligger bakom "Mer" i ett ark med grupperat innehåll.
 * Kvar i huvudvyn: "Ångra" (bara de första 10 sekunderna, bara när det går) och "Spela igen" i lyssnarlägen (Lyssna, Diktamen).
 * `simple` (första rundan, ADR 0019) är samma vy utan behärskningsraden.
 */
export function FeedbackView({ card, res, accents, n, total, combo, simple = false, topBar, onKnown, onUndo, onNext, onNote, onSkipped }: {
  card: Card; res: Result; accents: AccentMode; n: number; total: number; combo: number; simple?: boolean; topBar: React.ReactNode;
  onKnown: () => void; onUndo: () => void; onNext: () => void; onNote: (t: string | null) => void; onSkipped: (message: string) => void;
}) {
  const [slow, setSlow] = useState(false);
  const [more, setMore] = useState(false);
  const moreRef = useRef(false);
  moreRef.current = more;
  // "Ångra" erbjuds i 10 sekunder, och först när svaret är bekräftat av servern eller ligger i offline-kön.
  const [undoOpen, setUndoOpen] = useState(true);
  useEffect(() => { const t = setTimeout(() => setUndoOpen(false), 10_000); return () => clearTimeout(t); }, []);
  const canUndo = undoOpen && !res.known && (res.pending || !!res.nextDueAt);
  const explain = useExplainStatus();
  // Ordslagning (E3): bara här, efter svaret. "Stora ordknappar" (i Mer) ger orden stora tryckytor; valet kommer ihåg per enhet.
  const [lookupMode, setLookupMode] = useState(loadLookupMode);
  const [picked, setPicked] = useState<{ word: string; start: boolean } | null>(null);
  const pickedRef = useRef<{ word: string; start: boolean } | null>(null);
  pickedRef.current = picked;
  // Tipset om att orden går att trycka på visas bara de första gångerna.
  const [hint] = useState(() => wordHintLeft());
  useEffect(() => { if (hint) wordHintCount(); }, [hint]);
  const given = res.given?.trim() ?? '';
  let tone: 'good' | 'warn' | 'bad' = 'good';
  let title = 'Rätt!';
  let detail: React.ReactNode = <>Rätt svar: <span className="w" lang="es">{card.answer}</span>.</>;
  const reference = card.before + card.answer + card.after;
  const dict = useMemo(() => (res.mode === 'dictate' ? gradeDictation(res.given, reference, card.before.length, card.answer.length, accents) : null), [res.mode, res.given, reference, card.before.length, card.answer.length, accents]);
  // Accenten: betydelsepar (esta/está) förlåts aldrig; annars förlåts den i förlåtande läge (räknas som rätt, men feedbacken säger hur ordet skrivs).
  const meaning = dict ? dict.accentChangesMeaning : (!!card.grammarTag || isMeaningPair(card.answer));
  const gram = explainForm(card.grammarTag, card.morph, card.lemma, card.answer);
  const rule = grammarRule(card.grammarTag, card.lemma, card.answer);
  const lenient = res.verdict === 'accent' && accents === 'forgiving' && !meaning;
  const word = (w: string) => <span className="w" lang="es">{w}</span>;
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
      if (pickedRef.current || moreRef.current) return;   // ordboken eller Mer-arket är öppet: Enter ska inte gå vidare bakom det
      if (e.key === 'Enter' && !e.repeat) onNext();
    };
    const t = setTimeout(() => window.addEventListener('keydown', onKey), 300);
    return () => { clearTimeout(t); window.removeEventListener('keydown', onKey); };
  }, [onNext]);

  const listenMode = res.mode === 'listen' || res.mode === 'dictate';
  const masteryChanged = res.outcome.masteryAfter !== undefined && res.outcome.masteryAfter !== res.outcome.masteryBefore;
  const showCombo = tone === 'good' && combo >= 3;
  /** Kortet steg i nivå: belöningsögonblicket under meningen (meter som fylls, procenten som räknas upp). */
  const rise = masteryChanged && res.outcome.masteryAfter! > res.outcome.masteryBefore;
  /** Lemmat är samma ord som står i meningen: belöningskortet behöver inte upprepa det. */
  const sameWord = card.lemma.trim().toLowerCase() === card.answer.trim().toLowerCase();
  const toneIcon = tone === 'good' ? <Check width={30} height={30} /> : res.verdict === 'accent' || res.verdict === 'almost' ? <Almost width={30} height={30} /> : <Retry width={30} height={30} />;

  return (
    <>
      {topBar}
      <div className={`banner fb-banner ${tone}`} role="status" tabIndex={-1} data-focus-target="" data-testid="outcome">
        {tone === 'good' && <Confetti below />}
        <span className="fb-ico">{toneIcon}</span>
        <div className="fb-text">
          <div className="t">
            <span className="fb-title">{title}</span>
            {(res.outcome.points ?? 0) > 0 && <span className="pts" data-testid="points-earned"><CountUp value={res.outcome.points!} format={(n) => pointsText(n)} duration={600} delay={180} /></span>}
            {showCombo && <span className="combo" data-testid="combo" aria-label={`${combo} rätt i rad`}><FlameFill width={14} height={14} />{combo} i rad</span>}
          </div>
          <div className="d">{detail}</div>
          {res.pending && <div className="fb-reward pending" data-testid="pending-line">Synkas när nätet är tillbaka</div>}
        </div>
      </div>

      <div className="fb-center">
      <div className="fb-body" data-testid="first-feedback">
        {res.mode === 'dictate' && <h2 className="sec-title" data-testid="dictate-heading">Så här lät meningen</h2>}
        <SentenceWords text={reference} answerStart={card.before.length} answerLength={card.answer.length} enlarged={lookupMode} onPick={(word, start) => setPicked({ word, start })} />
        <p className="translation" lang="en">{card.translation}</p>
        {hint && <p className="word-hint" aria-hidden="true"><span className="word-hint-dot" />Orden går att trycka på</p>}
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
        {listenMode && hasAudio(card) && (
          <button className="btn-chip replay-chip" onClick={() => void playCard(card, slow ? 0.75 : 1)}><Replay />Spela igen</button>
        )}
        {res.mode === 'translate' && res.verdict !== 'shown' && given && <TranslateDiffView given={given} reference={reference} />}
        {res.mode === 'dictate' && res.verdict !== 'shown' && given && <DictationDiffView given={given} reference={reference} />}
      </div>

      {!simple && (
        <div className="fb-rise-slot">
          {(rise || (tone === 'good' && card.isNew)) && (
            <div className={`fb-rise${rise ? ' up' : ''}${sameWord ? ' same' : ''}`} data-testid="word-rise" style={{ ['--from' as string]: (res.outcome.masteryBefore / 100).toFixed(2), ['--to' as string]: ((rise ? res.outcome.masteryAfter! : res.outcome.masteryBefore) / 100).toFixed(2) }}>
              <div className="rise-head">
                <span className="rise-lemma" lang="es">{card.lemma}</span>
                {tone === 'good' && card.isNew && <span className="rise-new" data-testid="new-word"><Sparkle width={14} height={14} />Nytt ord</span>}
              </div>
              <div className="rise-meter" aria-hidden="true"><i /></div>
              <div className="rise-label" data-testid={rise ? 'reward-line' : undefined}>
                {rise ? <>Behärskning {res.outcome.masteryBefore} → <CountUp from={res.outcome.masteryBefore} value={res.outcome.masteryAfter!} duration={650} delay={250} /> %</> : '\u00a0'}
              </div>
            </div>
          )}
        </div>
      )}

      </div>

      <div className="fb-more">
        {canUndo ? <button type="button" className="btn-text" onClick={onUndo}>Ångra</button> : <span />}
        {listenMode && hasAudio(card) && <button className="btn-chip replay-chip replay-compact" onClick={() => void playCard(card, slow ? 0.75 : 1)}><Replay />Spela igen</button>}
        <button type="button" className="btn-text" data-testid="more-open" aria-haspopup="dialog" aria-label="Mer: ord, förklaring, anteckning och fler val" onClick={() => setMore(true)}>Mer</button>
      </div>
      <div className="sticky-next">
        <button className="btn-primary" data-testid="first-continue" data-kbd="Enter" onClick={onNext}>{n >= total ? 'Avsluta' : 'Fortsätt'}<Arrow /></button>
      </div>

      {more && (
        <Sheet onClose={() => setMore(false)} labelledBy="mer-title" testId="more-sheet" className="sheet-mer">
          {(close) => (
            <>
              <div className="sheet-head">
                <h2 id="mer-title" className="mer-title">Mer om meningen</h2>
                <button type="button" className="icon-btn plain" onClick={close} aria-label="Stäng"><Close /></button>
              </div>

              <Group title="Ordet" testId="mer-word">
                <div className="word-card">
                  <div><span className="serif word-lemma" lang="es">{card.lemma}</span><span className="muted word-pos">{posLabel(card.partOfSpeech)}</span></div>
                  <div className="row muted word-facts">
                    <div>Frekvens <b>{frequencyLabel(card.frequencyRank)}</b></div>
                    <div>Sett <b>{card.seenCount + 1} {card.seenCount === 0 ? 'gång' : 'gånger'}</b></div>
                  </div>
                  <MasteryMeter before={res.outcome.masteryBefore} after={res.outcome.masteryAfter} />
                  <div className="row muted word-next">
                    <span>Räknas som <b>{ratingLabel(res.rating)}</b></span>
                    <span>{res.intervalDays ? <>Nästa gång om <b>{intervalText(res.intervalDays)}</b></> : res.pending ? 'Synkas när nätet är tillbaka' : ''}</span>
                  </div>
                </div>
              </Group>

              <Group title="Ljud och ord">
                <div className="mer-actions">
                  {hasAudio(card) && <button className="btn-chip" onClick={() => void playCard(card, slow ? 0.75 : 1)}><Replay />Spela igen</button>}
                  {hasAudio(card) && <button className="btn-chip" aria-pressed={slow} onClick={() => { setSlow(!slow); void playCard(card, !slow ? 0.75 : 1); }}>0,75×</button>}
                  <button className="btn-chip" aria-pressed={res.known} disabled={res.known} onClick={onKnown}>{res.known ? 'Markerad' : 'Kan redan'}</button>
                  <button type="button" className="btn-chip lookup-toggle" aria-pressed={lookupMode} data-testid="lookup-toggle"
                    onClick={() => { const on = !lookupMode; setLookupMode(on); saveLookupMode(on); }}>Slå upp ord</button>
                </div>
                <p className="muted mer-note">Slå upp ord ger varje ord i meningen en stor tryckyta.</p>
              </Group>

              {explain?.enabled && <Group title="Förklaring"><ExplainPanel clozeId={card.clozeId} status={explain} /></Group>}

              <Group title="Din anteckning">
                <NoteEditor clozeId={card.clozeId} initial={card.note ?? null} onSaved={onNote} />
              </Group>

              {(res.verdict === 'wrong' || res.verdict === 'almost') && (res.mode === 'type' || res.mode === 'listen') && wordsOf(given).length === 1 && !res.pending && (
                <Group title="Rättningen">
                  <AlternativeReport clozeId={card.clozeId} answer={given} />
                </Group>
              )}

              <Group title="Den här meningen">
                <MoreMenu flat clozeId={card.clozeId} onDone={(m) => { setMore(false); onSkipped(m); }}
                  onFeedback={() => { setMore(false); openFeedback({ kind: 'content', clozeId: card.clozeId, word: card.lemma, title: 'Fel i meningen?' }); }} />
              </Group>

              <div className="credit mer-credit">
                Mening från <a className="ext-link" href="https://tatoeba.org" target="_blank" rel="noreferrer">Tatoeba</a> (CC BY 2.0 FR) · es: {card.authorEs || 'okänd'} · en: {card.authorEn || 'okänd'}
              </div>
            </>
          )}
        </Sheet>
      )}
      {picked && <WordSheet word={picked.word} start={picked.start} clozeId={card.clozeId} onClose={() => setPicked(null)} />}
    </>
  );
}
