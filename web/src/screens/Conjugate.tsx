import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '../api';
import { Arrow, Close } from '../components/Icons';
import { LoadError } from '../components/LoadError';
import { Shell } from '../components/Shell';
import { getAuth } from '../lib/auth';
import {
  checkForm, loadProgress, loadTense, PERSONS, remember, retryIds, saveProgress, saveTense, scoreText, skipIds, taskText, tenseCounts, totalForms, type FormCheck,
} from '../lib/conjugation';
import { useKeyboardReveal } from '../lib/keyboard';
import type { ConjugationItem, ConjugationTense } from '../lib/types';
import { haptics } from '../platform';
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
  const [error, setError] = useState('');
  const [tenses, setTenses] = useState<ConjugationTense[]>([]);
  const [tense, setTense] = useState<string>(AUTO);
  const [queue, setQueue] = useState<Task[]>([]);
  const [idx, setIdx] = useState(0);
  const [check, setCheck] = useState<FormCheck | null>(null);
  const [outcomes, setOutcomes] = useState<Outcome[]>([]);
  const [startError, setStartError] = useState('');
  const focusNext = useRef(false);

  const loadOverview = useCallback(async () => {
    setPhase('loading'); setError('');
    try {
      const set = await api.conjugation({ size: 5 });
      setTenses(set.tenses);
      // Ett sparat tempus utan former (efter en ny import) faller tillbaka på Anpassat.
      const saved = loadTense(userId, [AUTO, ...set.tenses.map((t) => t.tense)]);
      setTense(saved === AUTO || (set.tenses.find((t) => t.tense === saved)?.forms ?? 0) > 0 ? saved : AUTO);
      setPhase('pick');
    } catch (e) {
      setError(e instanceof ApiError && e.network ? 'Kunde inte hämta verbformerna. Det kräver nät. Kontrollera nätet och försök igen.' : (e as Error).message);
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
    return <Shell tall><h1 className="title">Böj verbet</h1><div className="muted" role="status">{phase === 'starting' ? 'Hämtar en runda…' : 'Hämtar verbformerna…'}</div></Shell>;
  }
  if (phase === 'error') {
    return <Shell tall><h1 className="title">Böj verbet</h1><LoadError message={error} onRetry={() => void loadOverview()} /></Shell>;
  }
  if (phase === 'pick') return <Pick tenses={tenses} tense={tense} onChoose={choose} onStart={() => void start()} error={startError} />;

  if (phase === 'done') {
    const firsts = outcomes;
    const correct = firsts.filter((o) => o.check.verdict === 'correct').length;
    const missed = firsts.filter((o) => o.check.verdict !== 'correct');
    return (
      <main className="screen" data-testid="conj-done">
        <div className="center">
          <h1 className="title" style={{ fontSize: '2rem' }} tabIndex={-1} data-focus-target="">{missed.length === 0 ? 'Alla rätt!' : 'Klart!'}</h1>
          <p style={{ margin: 0, fontSize: '1.1765rem' }} data-testid="conj-score">{scoreText(correct, firsts.length)}</p>
          {missed.length > 0 && (
            <section style={{ width: '100%', textAlign: 'left' }} aria-labelledby="conj-missed-h" data-testid="conj-missed">
              <h2 className="sec-title" id="conj-missed-h">Att repetera</h2>
              <ul className="word-list" style={{ marginTop: 8 }}>
                {missed.map((o) => (
                  <li key={o.item.id} className="word-item" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
                    <span className="muted" style={{ fontSize: '0.7647rem' }}><span lang="es">{o.item.lemma}</span> · <span lang="es">{o.item.tenseName}</span>{o.item.person ? ` · ${PERSONS[o.item.person]?.label ?? ''}` : ''}</span>
                    <span className="serif" lang="es" style={{ fontSize: '1.1765rem', fontWeight: 600 }}>{o.check.answer}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <p className="muted" style={{ fontSize: '0.7647rem', margin: 0 }}>Det här räknas inte i dagens mål eller i streaken. Appen minns bara på den här enheten vad som gick bra.</p>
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
    <main className={`screen${phase === 'feedback' ? ' fb' : ''}`} key={`${idx}-${phase}`} data-testid="conj-round">
      <div className="row" style={{ gap: 12 }}>
        <button type="button" className="icon-btn plain" aria-label="Avsluta rundan" onClick={leave}><Close /></button>
        <div className="bar" style={{ flex: 1 }} role="progressbar" aria-label={`Fråga ${idx + 1} av ${total}`} aria-valuetext={`Fråga ${idx + 1} av ${total}`} aria-valuemin={0} aria-valuemax={total} aria-valuenow={idx + 1}>
          <div style={{ width: `${((idx + 1) / total) * 100}%` }} />
        </div>
        <div className="muted" style={{ fontSize: '0.7647rem', minWidth: 36, textAlign: 'right' }} aria-hidden="true">{idx + 1}/{total}</div>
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
  return (
    <Shell tall>
      <h1 className="title">Böj verbet</h1>
      <p className="muted" style={{ margin: 0, lineHeight: 1.5 }}>
        Du får ett verb, ett tempus och en person, och skriver formen. Accenten räknas: <span lang="es">entro</span> och <span lang="es">entró</span> är olika former.
      </p>
      {empty ? (
        <div className="card" data-testid="conj-empty" style={{ gap: 10 }}>
          <h2 className="sec-title">Inga verbformer att öva än</h2>
          <p style={{ margin: 0, lineHeight: 1.5 }}>Formerna hämtas ur meningarna i grammatikspåren och de vanliga samlingarna, och bara de som finns bekräftade där visas. Just nu finns inga. Öva ett grammatikspår först, eller kom tillbaka när fler meningar har importerats.</p>
          <Link className="btn-ghost" to="/samlingar" style={{ minHeight: 44 }}>Till samlingarna</Link>
        </div>
      ) : (
        <fieldset className="conj-pick" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
          <legend className="sec-title" style={{ padding: 0, marginBottom: 8 }}>Vilket tempus vill du öva?</legend>
          <div role="radiogroup" aria-label="Tempus" className="conj-tenses">
            <TenseOption value={AUTO} checked={tense === AUTO} onChoose={onChoose} name="Anpassat"
              detail={weak.length > 0 ? `Svaga punkter först: ${weak.map((w) => w.name).join(', ')}.` : 'Appen blandar tempusen. Svaga punkter från dina grammatikspår kommer först.'} />
            {tenses.map((t) => (
              <TenseOption key={t.tense} value={t.tense} checked={tense === t.tense} onChoose={onChoose} name={t.name} lang="es"
                detail={t.forms > 0 ? `${t.description} ${tenseCounts(t)}.` : 'Inga bekräftade former än.'} disabled={t.forms === 0} weak={t.weak} />
            ))}
          </div>
        </fieldset>
      )}
      {error && <div className="notice" role="alert" data-testid="conj-start-error">{error}</div>}
      {!empty && <button className="btn-primary" onClick={onStart} disabled={!canStart} data-testid="conj-start">Starta runda</button>}
      <p className="muted" style={{ fontSize: '0.7647rem', margin: 0, lineHeight: 1.5 }}>Rätt eller fel här påverkar inte repetitionsschemat och räknas inte i dagens mål. Verbformerna kommer från meningarna i appen och är inte kontrollerade av en lärare.</p>
    </Shell>
  );
}

function TenseOption({ value, checked, onChoose, name, detail, lang, disabled, weak }: { value: string; checked: boolean; onChoose: (t: string) => void; name: string; detail: string; lang?: string; disabled?: boolean; weak?: boolean }) {
  return (
    <label className={`conj-tense${checked ? ' on' : ''}${disabled ? ' off' : ''}`} data-testid={`conj-tense-${value}`}>
      <input type="radio" name="conj-tense" value={value} checked={checked} disabled={disabled} onChange={() => onChoose(value)} />
      <span className="conj-tense-body">
        <span className="conj-tense-name"><span lang={lang ?? 'sv'}>{name}</span>{weak && <span className="pill" style={{ marginLeft: 8 }}>Svag punkt</span>}</span>
        <span className="muted conj-tense-detail">{detail}</span>
      </span>
    </label>
  );
}

// ---------------------------------------------------------------------------------------------------------------- fråga och svar

/** Uppgiften: verb, betydelse, tempus och person. Betydelsen är engelsk (ordboken har inga svenska översättningar). */
function Prompt({ item }: { item: ConjugationItem }) {
  const person = item.person ? PERSONS[item.person] : null;
  return (
    <div className="conj-prompt" data-testid="conj-prompt" role="group" aria-label={`Uppgift: ${taskText(item)}`}>
      <div className="serif conj-lemma" lang="es" data-testid="conj-lemma">{item.lemma}</div>
      {item.gloss && <div className="muted" lang="en" style={{ fontSize: '0.8235rem' }} data-testid="conj-gloss">{item.gloss}</div>}
      <div className="conj-task">
        <span className="pill" lang="es" data-testid="conj-tense">{item.tenseName}</span>
        {person && <span className="pill" data-testid="conj-person"><span lang="es">{person.es}</span> <span lang="sv">({person.sv})</span></span>}
      </div>
    </div>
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
      {task.again && <p className="muted" style={{ margin: '14px 0 0', fontSize: '0.7647rem' }} data-testid="conj-again-note">Ett försök till på en du missade.</p>}
      <div style={{ marginTop: task.again ? 10 : 32 }}><Prompt item={task.item} /></div>
      <div className="field" style={{ marginTop: 28 }}>
        <label htmlFor="conj-answer">Skriv formen</label>
        <input id="conj-answer" ref={ref} className="text-input active" lang="es" enterKeyHint="send" inputMode="text" value={val} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
          aria-describedby={empty ? 'conj-empty-hint' : undefined} aria-invalid={empty || undefined}
          onChange={(e) => { setVal(e.target.value); setEmpty(false); }} onKeyDown={(e) => { if (e.key === 'Enter') submit(); }} data-testid="conj-input" />
        {empty && <div className="muted" id="conj-empty-hint" role="alert" style={{ fontSize: '0.7647rem' }}>Skriv en form först, eller tryck på Visa svaret.</div>}
      </div>
      <div style={{ flex: 1 }} />
      <div className="accent-keys" role="group" aria-label="Specialtecken">
        {ACCENT_KEYS.map((k) => <button key={k} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => insert(k)} aria-label={`Infoga ${k}`}>{k}</button>)}
      </div>
      <div className="row" style={{ gap: 10, marginTop: 14 }}>
        <button type="button" className="btn-ghost" onClick={() => onAnswer(null)} data-testid="conj-show">Visa svaret</button>
        <button ref={submitRef} type="button" className="btn-primary" style={{ flex: 1, width: 'auto' }} onClick={submit} data-testid="conj-submit">Svara</button>
      </div>
    </>
  );
}

const TITLES: Record<FormCheck['verdict'], string> = {
  correct: 'Rätt!', accent: 'Rätt bokstäver, fel accent', 'other-form': 'Fel form', typo: 'Nästan', wrong: 'Inte riktigt', shown: 'Så här böjs det',
};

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
  return (
    <>
      <div style={{ marginTop: 32 }}><Prompt item={task.item} /></div>
      <section className={ok ? 'notice-ok' : 'notice'} style={{ marginTop: 22 }} role="status" data-testid="conj-feedback" data-verdict={check.verdict}>
        <h2 className="sec-title" tabIndex={-1} data-focus-target="" style={{ color: 'inherit' }}>{TITLES[check.verdict]}</h2>
        <p className="serif" lang="es" style={{ margin: '6px 0 0', fontSize: '1.4118rem', fontWeight: 600 }} data-testid="conj-answer-shown">{check.answer}</p>
        {!ok && check.given && check.verdict !== 'shown' && <p style={{ margin: '6px 0 0' }} data-testid="conj-given">Du skrev <span lang="es">{check.given}</span>.</p>}
        {check.message && <p style={{ margin: '6px 0 0', lineHeight: 1.45 }} lang="sv" data-testid="conj-message">{check.message}</p>}
        {!ok && !task.again && <p className="muted" style={{ margin: '8px 0 0', fontSize: '0.7647rem' }}>Du får den här igen sist i rundan.</p>}
      </section>
      <div style={{ flex: 1 }} />
      <div className="sticky-next">
        <button className="btn-primary" onClick={onNext} data-testid="conj-next">{last ? 'Avsluta' : 'Fortsätt'}<Arrow /></button>
      </div>
    </>
  );
}
