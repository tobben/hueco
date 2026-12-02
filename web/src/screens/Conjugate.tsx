import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api';
import { Almost, Arrow, CheckBig, Close, Retry } from '../components/Icons';
import { IllusGapEmpty } from '../components/Illustrations';
import { LoadError, loadErrorMessage, loadErrorTone, type LoadErrorTone } from '../components/LoadError';
import { Shell } from '../components/Shell';
import { getAuth } from '../lib/auth';
import {
  checkForm, loadProgress, loadTense, PERSONS, remember, retryIds, saveProgress, saveTense, scoreText, skipIds, taskText, tenseCounts, totalForms, type FormCheck,
} from '../lib/conjugation';
import { useKeyboardReveal } from '../lib/keyboard';
import type { ConjugationItem, ConjugationTense } from '../lib/types';
import { haptics } from '../platform';
import { Badge, Button, Card, Confetti, ProgressRing, Skeleton } from '../ui';
import './conjugate.css';

const ACCENT_KEYS = ['á', 'é', 'í', 'ó', 'ú', 'ñ', 'ü'];
const AUTO = 'auto';

/** En fråga i rundan. `again` = ett extra försök efter ett fel (räknas inte i resultatet). */
interface Task { item: ConjugationItem; again: boolean }
interface Outcome { item: ConjugationItem; check: FormCheck }

type Phase = 'loading' | 'error' | 'pick' | 'starting' | 'ask' | 'feedback' | 'done';

/**
 * Böj verbet (E15-06, ADR 0017): visar ett verb, ett tempus och en person, och användaren skriver formen. Rättningen görs här (exakt, med accent som krav);
 * inget skickas till servern, så rundan skapar inga kort och ingen loggrad. Vad som gick bra eller dåligt minns bara den här enheten (`lib/conjugation.ts`).
 */
export function Conjugate() {
  const userId = getAuth().user?.id;
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState<LoadErrorTone | null>(null);
  const [tenses, setTenses] = useState<ConjugationTense[]>([]);
  const [tense, setTense] = useState<string>(AUTO);
  const [queue, setQueue] = useState<Task[]>([]);
  const [idx, setIdx] = useState(0);
  const [check, setCheck] = useState<FormCheck | null>(null);
  const [outcomes, setOutcomes] = useState<Outcome[]>([]);
  const [startError, setStartError] = useState('');
  const focusNext = useRef(false);

  const loadOverview = useCallback(async () => {
    setPhase('loading'); setError(null);
    try {
      const set = await api.conjugation({ size: 5 });
      setTenses(set.tenses);
      // Ett sparat tempus utan former (efter en ny import) faller tillbaka på Anpassat.
      const saved = loadTense(userId, [AUTO, ...set.tenses.map((t) => t.tense)]);
      setTense(saved === AUTO || (set.tenses.find((t) => t.tense === saved)?.forms ?? 0) > 0 ? saved : AUTO);
      setPhase('pick');
    } catch (e) {
      setError(loadErrorTone(e));
      setPhase('error');
    }
  }, [userId]);
  useEffect(() => { void loadOverview(); }, [loadOverview]);

  // Efter ett byte av vy flyttas fokus till rubriken eller fältet, så att skärmläsaren följer med (som i rundorna).
  useEffect(() => {
    if (!focusNext.current) return;
    if (phase !== 'ask' && phase !== 'feedback' && phase !== 'done') return;
    focusNext.current = false;
    document.querySelector<HTMLElement>('[data-focus-target]')?.focus();
  }, [phase, idx]);

  async function start(chosen = tense, retryOnly?: ConjugationItem[]) {
    setStartError('');
    if (retryOnly) {
      begin(retryOnly.map((item) => ({ item, again: false })));
      return;
    }
    setPhase('starting');
    try {
      const now = Date.now();
      const progress = loadProgress(userId);
      const set = await api.conjugation({ tense: chosen === AUTO ? undefined : chosen, skip: skipIds(progress, now), retry: retryIds(progress, now) });
      setTenses(set.tenses);
      if (set.items.length === 0) { setStartError('Det finns inga verbformer att öva i det här tempuset än.'); setPhase('pick'); return; }
      begin(set.items.map((item) => ({ item, again: false })));
    } catch (e) {
      setStartError(e instanceof ApiError && e.network ? 'Kunde inte hämta en runda. Det kräver nät. Försök igen.' : (e as Error).message);
      setPhase('pick');
    }
  }

  function begin(tasks: Task[]) {
    setQueue(tasks); setIdx(0); setCheck(null); setOutcomes([]);
    focusNext.current = false;
    setPhase('ask');
  }

  function choose(t: string) { setTense(t); saveTense(userId, t); setStartError(''); }

  const task = queue[idx];

  function answer(given: string | null) {
    if (!task) return;
    const result = checkForm(given, task.item);
    const ok = result.verdict === 'correct';
    if (!task.again) {
      saveProgress(userId, remember(loadProgress(userId), task.item.id, ok, Date.now()));
      setOutcomes((o) => [...o, { item: task.item, check: result }]);
      // Ett fel får ett försök till sist i rundan (ett, inte fler).
      if (!ok) setQueue((q) => [...q, { item: task.item, again: true }]);
    }
    haptics.notification(ok ? 'success' : result.verdict === 'accent' || result.verdict === 'typo' ? 'warning' : 'error');
    setCheck(result);
    focusNext.current = true;
    setPhase('feedback');
  }

  function next() {
    focusNext.current = true;
    // `queue` kan ha vuxit med ett extra försök i answer(); idx + 1 jämförs mot den nya längden.
    if (idx + 1 >= queue.length) { setPhase('done'); return; }
    setIdx(idx + 1); setCheck(null);
    setPhase('ask');
  }

  const leave = () => { setPhase('pick'); void loadOverview(); };

  if (phase === 'loading' || phase === 'starting') {
    return (
      <Shell tall wide className="conj-page">
        <h1 className="title">Böj verbet</h1>
        <div role="status" className="conj-loading">
          <span className="sr-only">{phase === 'starting' ? 'Hämtar en runda…' : 'Hämtar verbformerna…'}</span>
          <div className="conj-chips-skel"><Skeleton w={120} h={64} r={20} /><Skeleton w={120} h={64} r={20} /><Skeleton w={120} h={64} r={20} /></div>
          <Skeleton h={96} r={28} />
          <Skeleton h={56} r={20} />
        </div>
      </Shell>
    );
  }
  if (phase === 'error') {
    return <Shell tall wide className="conj-page"><h1 className="title">Böj verbet</h1><LoadError tone={error ?? 'error'} message={loadErrorMessage(error ?? 'error', 'verbformerna')} onRetry={() => void loadOverview()} /></Shell>;
  }
  if (phase === 'pick') return <Pick tenses={tenses} tense={tense} onChoose={choose} onStart={() => void start()} error={startError} />;

  if (phase === 'done') {
    const firsts = outcomes;
    const correct = firsts.filter((o) => o.check.verdict === 'correct').length;
    const missed = firsts.filter((o) => o.check.verdict !== 'correct');
    const pct = firsts.length ? Math.round((correct / firsts.length) * 100) : 0;
    return (
      <main className="screen" data-testid="conj-done">
        <div className="center conj-done">
          <div className="done-emblem">
            {pct >= 50 && <Confetti count={18} />}
            <ProgressRing value={pct} size={112} stroke={10}><CheckBig /></ProgressRing>
          </div>
          <h1 className="title done-title" tabIndex={-1} data-focus-target="">{missed.length === 0 ? 'Alla rätt!' : 'Klart!'}</h1>
          <p className="conj-score" data-testid="conj-score">{scoreText(correct, firsts.length)}</p>
          <p className="muted conj-done-sub">{missed.length === 0 ? 'Varje form satt, med accent och allt.' : 'Det som gick fel kommer tillbaka sist i nästa runda.'}</p>
          {missed.length > 0 && (
            <section className="conj-missed" aria-labelledby="conj-missed-h" data-testid="conj-missed">
              <h2 className="sec-title" id="conj-missed-h">Att repetera</h2>
              <ul className="word-list conj-missed-list">
                {missed.map((o) => (
                  <li key={o.item.id} className="conj-missed-item">
                    <span className="serif conj-missed-answer" lang="es">{o.check.answer}</span>
                    <span className="muted conj-missed-meta"><span lang="es">{o.item.lemma}</span> · <span lang="es">{o.item.tenseName}</span>{o.item.person ? ` · ${PERSONS[o.item.person]?.label ?? ''}` : ''}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <p className="muted conj-done-note">Det här räknas inte i dagens mål eller i streaken. Appen minns bara på den här enheten vad som gick bra.</p>
        </div>
        <div className="sticky-next done-actions">
          {missed.length > 0 && <button className="btn-primary" onClick={() => void start(tense, missed.map((o) => o.item))} data-testid="conj-again">Öva de felen igen</button>}
          <button className={missed.length > 0 ? 'btn-ghost' : 'btn-primary'} onClick={() => void start()}>En runda till</button>
          <button className="btn-ghost" onClick={leave}>Välj tempus</button>
        </div>
      </main>
    );
  }

  if (!task) return null;
  const total = queue.length;
  return (
    <main className={`screen conj-screen${phase === 'feedback' ? ' fb' : ''}`} key={`${idx}-${phase}`} data-testid="conj-round">
      <div className="row conj-top">
        <button type="button" className="icon-btn plain" aria-label="Avsluta rundan" onClick={leave}><Close /></button>
        <div className="bar" style={{ flex: 1 }} role="progressbar" aria-label={`Fråga ${idx + 1} av ${total}`} aria-valuetext={`Fråga ${idx + 1} av ${total}`} aria-valuemin={0} aria-valuemax={total} aria-valuenow={idx + 1}>
          <div style={{ width: `${((idx + 1) / total) * 100}%` }} />
        </div>
        <div className="muted conj-count" aria-hidden="true">{idx + 1}/{total}</div>
      </div>
      {phase === 'ask' ? <Ask task={task} onAnswer={answer} /> : check && <Feedback task={task} check={check} last={idx + 1 >= queue.length} onNext={next} />}
    </main>
  );
}

// ---------------------------------------------------------------------------------------------------------------- val av tempus

function Pick({ tenses, tense, onChoose, onStart, error }: { tenses: ConjugationTense[]; tense: string; onChoose: (t: string) => void; onStart: () => void; error: string }) {
  const empty = totalForms(tenses) === 0;
  const weak = tenses.filter((t) => t.weak);
  const chosenInfo = tenses.find((t) => t.tense === tense);
  const canStart = tense === AUTO ? !empty : (chosenInfo?.forms ?? 0) > 0;
  const autoDetail = weak.length > 0 ? `Svaga punkter först: ${weak.map((w) => w.name).join(', ')}.` : 'Appen blandar tempusen. Svaga punkter från dina grammatikspår kommer först.';
  const chosenDetail = tense === AUTO ? autoDetail : chosenInfo ? (chosenInfo.forms > 0 ? `${chosenInfo.description} ${tenseCounts(chosenInfo)}.` : 'Inga bekräftade former än.') : '';
  const err = error ? <div className="notice" role="alert" data-testid="conj-start-error">{error}</div> : null;
  const fine = <p className="muted conj-fine">Rätt eller fel här påverkar inte repetitionsschemat och räknas inte i dagens mål. Verbformerna kommer från meningarna i appen och är inte kontrollerade av en lärare.</p>;
  const chosenName = tense === AUTO ? 'Anpassat' : chosenInfo?.name ?? '';
  return (
    <Shell tall wide className="conj-page">
      <header className="coll-head">
        <h1 className="title">Böj verbet</h1>
        <p className="muted coll-lead">
          Du får ett verb, ett tempus och en person, och skriver formen. Accenten räknas: <span lang="es">entro</span> och <span lang="es">entró</span> är olika former.
        </p>
      </header>
      {empty ? (
        <>
          <Card className="conj-empty" data-testid="conj-empty">
            <span className="conj-empty-art" aria-hidden="true"><IllusGapEmpty /></span>
            <div className="conj-empty-body">
              <h2 className="empty-title">Inga verbformer att öva än</h2>
              <p className="muted conj-empty-text">Formerna hämtas ur meningarna i grammatikspåren och de vanliga samlingarna, och bara de som finns bekräftade där visas. Just nu finns inga. Öva ett grammatikspår först, eller kom tillbaka när fler meningar har importerats.</p>
              <Button to="/samlingar" variant="secondary">Till samlingarna</Button>
            </div>
          </Card>
          {err}
          {fine}
        </>
      ) : (
        <div className="conj-grid">
          <fieldset className="conj-pick">
            <legend className="sec-title conj-legend">Vilket tempus vill du öva?</legend>
            <div role="radiogroup" aria-label="Tempus" className="conj-tenses">
              <TenseOption value={AUTO} checked={tense === AUTO} onChoose={onChoose} name="Anpassat" meta="Blandat" detail={autoDetail} />
              {tenses.map((t) => (
                <TenseOption key={t.tense} value={t.tense} checked={tense === t.tense} onChoose={onChoose} name={t.name} lang="es"
                  meta={t.forms > 0 ? tenseCounts(t) : 'Inga former än'} detail={t.forms > 0 ? `${t.description} ${tenseCounts(t)}.` : 'Inga bekräftade former än.'} disabled={t.forms === 0} weak={t.weak} />
              ))}
            </div>
          </fieldset>
          <aside className="conj-side">
            <div className="conj-preview" aria-hidden="true">
              <span className="conj-pv-eyebrow">Valt tempus</span>
              <span className="conj-pv-name serif" lang={tense === AUTO ? 'sv' : 'es'}>{chosenName}</span>
              <p className="conj-detail" data-testid="conj-detail">{chosenDetail}</p>
            </div>
            {err}
            {fine}
            <div className="cta-bar" data-testid="conj-cta"><Button onClick={onStart} disabled={!canStart} data-testid="conj-start" haptic="light">Starta runda</Button></div>
          </aside>
        </div>
      )}
    </Shell>
  );
}

function TenseOption({ value, checked, onChoose, name, meta, detail, lang, disabled, weak }: { value: string; checked: boolean; onChoose: (t: string) => void; name: string; meta: string; detail: string; lang?: string; disabled?: boolean; weak?: boolean }) {
  return (
    <label className={`conj-tense${checked ? ' on' : ''}${disabled ? ' off' : ''}`} data-testid={`conj-tense-${value}`}>
      <input type="radio" name="conj-tense" value={value} checked={checked} disabled={disabled} onChange={() => onChoose(value)} />
      <span className="conj-tense-name" lang={lang ?? 'sv'}>{name}</span>
      {weak && <Badge tone="warn">Svag punkt</Badge>}
      <span className="conj-tense-meta">{meta}</span>
      <span className="sr-only">{detail}</span>
    </label>
  );
}

// ---------------------------------------------------------------------------------------------------------------- fråga och svar

/** Uppgiften: verb, betydelse, tempus och person. Betydelsen är engelsk (ordboken har inga svenska översättningar). */
function Prompt({ item, compact }: { item: ConjugationItem; compact?: boolean }) {
  const person = item.person ? PERSONS[item.person] : null;
  return (
    <Card tone="default" className={`conj-prompt${compact ? ' compact' : ''}`} data-testid="conj-prompt" role="group" aria-label={`Uppgift: ${taskText(item)}`}>
      <div className="serif conj-lemma" lang="es" data-testid="conj-lemma">{item.lemma}</div>
      {item.gloss && <div className="muted conj-gloss" lang="en" data-testid="conj-gloss">{item.gloss}</div>}
      <div className="conj-task">
        <span className="pill conj-tag tense" lang="es" data-testid="conj-tense">{item.tenseName}</span>
        {person && <span className="pill conj-tag who" data-testid="conj-person"><span lang="es">{person.es}</span> <span lang="sv">({person.sv})</span></span>}
      </div>
    </Card>
  );
}

function Ask({ task, onAnswer }: { task: Task; onAnswer: (a: string | null) => void }) {
  const [val, setVal] = useState('');
  const [empty, setEmpty] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  useEffect(() => ref.current?.focus(), []);
  useKeyboardReveal(ref, submitRef);
  function insert(ch: string) {
    const el = ref.current;
    const s = el?.selectionStart ?? val.length;
    const e = el?.selectionEnd ?? val.length;
    setVal(val.slice(0, s) + ch + val.slice(e));
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(s + 1, s + 1); });
  }
  const submit = () => {
    if (!val.trim()) { setEmpty(true); ref.current?.focus(); return; }
    onAnswer(val);
  };
  return (
    <>
      {task.again && <p className="muted conj-again" data-testid="conj-again-note">Ett försök till på en du missade.</p>}
      <div className="conj-stage"><Prompt item={task.item} /></div>
      <div className="field conj-field">
        <label htmlFor="conj-answer">Skriv formen</label>
        <input id="conj-answer" ref={ref} className="text-input active" lang="es" enterKeyHint="send" inputMode="text" value={val} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
          aria-describedby={empty ? 'conj-empty-hint' : undefined} aria-invalid={empty || undefined}
          onChange={(e) => { setVal(e.target.value); setEmpty(false); }} onKeyDown={(e) => { if (e.key === 'Enter') submit(); }} data-testid="conj-input" />
        {empty && <div className="muted conj-empty-hint" id="conj-empty-hint" role="alert">Skriv en form först, eller tryck på Visa svaret.</div>}
      </div>
      <div className="conj-spacer" />
      <div className="accent-keys" role="group" aria-label="Specialtecken">
        {ACCENT_KEYS.map((k) => <button key={k} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => insert(k)} aria-label={`Infoga ${k}`}>{k}</button>)}
      </div>
      <div className="row conj-actions">
        <button type="button" className="btn-ghost" onClick={() => onAnswer(null)} data-testid="conj-show">Visa svaret</button>
        <button ref={submitRef} type="button" className="btn-primary" data-kbd="Enter" style={{ flex: 1, width: 'auto' }} onClick={submit} data-testid="conj-submit">Svara</button>
      </div>
      <p className="conj-keyhint" aria-hidden="true"><kbd>Enter</kbd> svarar. Skriv accenterna direkt, eller tryck på tecknen ovanför.</p>
    </>
  );
}

const TITLES: Record<FormCheck['verdict'], string> = {
  correct: 'Rätt!', accent: 'Rätt bokstäver, fel accent', 'other-form': 'Fel form', typo: 'Nästan', wrong: 'Inte riktigt', shown: 'Så här böjs det',
};
const TONE: Record<FormCheck['verdict'], 'good' | 'warn' | 'bad' | 'neutral'> = { correct: 'good', accent: 'warn', typo: 'warn', 'other-form': 'bad', wrong: 'bad', shown: 'neutral' };

/** Rätt form med de tecken som skilde sig från det man skrev markerade (bara när det handlar om accent eller tryckfel). */
function answerMarks(answer: string, given: string): { ch: string; diff: boolean }[] {
  const a = [...answer];
  const g = [...given];
  return a.map((ch, i) => ({ ch, diff: g[i] !== ch }));
}

function FeedbackIcon({ verdict }: { verdict: FormCheck['verdict'] }) {
  if (verdict === 'correct') return <CheckBig />;
  if (verdict === 'accent' || verdict === 'typo') return <Almost width={34} height={34} />;
  if (verdict === 'shown') return <Arrow width={30} height={30} />;
  return <Retry width={32} height={32} />;
}

function Feedback({ task, check, last, onNext }: { task: Task; check: FormCheck; last: boolean; onNext: () => void }) {
  const ok = check.verdict === 'correct';
  // Enter går vidare (som i rundorna), men först efter en kort stund så att Enter från svaret inte hoppar över förklaringen,
  // och aldrig när en knapp har fokus (då klickar Enter redan på den).
  useEffect(() => {
    const armed = Date.now() + 300;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || Date.now() < armed || (document.activeElement as HTMLElement | null)?.tagName === 'BUTTON') return;
      e.preventDefault();
      onNext();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onNext]);
  const marks = (check.verdict === 'accent' || check.verdict === 'typo') && check.given ? answerMarks(check.answer, check.given) : null;
  return (
    <>
      <div className="conj-stage"><Prompt item={task.item} compact /></div>
      <section className={`conj-fb ${TONE[check.verdict]}`} role="status" data-testid="conj-feedback" data-verdict={check.verdict}>
        {ok && <Confetti />}
        <div className="conj-fb-head">
          <span className="conj-fb-ico" aria-hidden="true"><FeedbackIcon verdict={check.verdict} /></span>
          <h2 className="conj-fb-title" tabIndex={-1} data-focus-target="">{TITLES[check.verdict]}</h2>
        </div>
        <p className="serif conj-fb-answer" lang="es" data-testid="conj-answer-shown">{marks ? marks.map((m, i) => (m.diff ? <mark key={i}>{m.ch}</mark> : m.ch)) : check.answer}</p>
        {!ok && check.given && check.verdict !== 'shown' && <p className={`conj-fb-line${check.verdict === 'accent' ? ' sr-only' : ''}`} data-testid="conj-given">Du skrev <span lang="es">{check.given}</span>.</p>}
        {check.message && <p className={`conj-fb-line${check.message === `Rätt form: ${check.answer}.` ? ' sr-only' : ''}`} lang="sv" data-testid="conj-message">{check.message}</p>}
        {!ok && !task.again && <p className="conj-fb-line muted">Du får den här igen sist i rundan.</p>}
      </section>
      <div className="conj-spacer" />
      <div className="sticky-next">
        <button className="btn-primary" data-kbd="Enter" onClick={onNext} data-testid="conj-next">{last ? 'Avsluta' : 'Fortsätt'}<Arrow /></button>
      </div>
    </>
  );
}
