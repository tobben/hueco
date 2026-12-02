import { useCallback, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, ApiError } from '../api';
import { Arrow, Back, Close, Info } from '../components/Icons';
import { IllusStairs } from '../components/Illustrations';
import { LoadError, loadErrorTone, type LoadErrorTone } from '../components/LoadError';
import { Button, Confetti, Icon, motionOk, wait } from '../ui';
import { haptics } from '../platform';
import { setMe, useAuth } from '../lib/auth';
import { thousands } from '../lib/format';
import { bandPct, bandRange, bandsSummary, cefrLabel, estimateText, hasThinBand, NEEDS_NETWORK, placementProgress } from '../lib/learning';
import type { PlacementItem, PlacementResult } from '../lib/types';

const CEFR_STEPS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

type Phase = 'intro' | 'loading' | 'question' | 'submitting' | 'result' | 'error';

function message(e: unknown): string {
  if (e instanceof ApiError && e.status === 429) return 'Du gör det för snabbt just nu. Vänta en stund och försök igen.';
  if (e instanceof ApiError) return e.network ? `Placeringstestet kräver nät. ${NEEDS_NETWORK}` : e.message;
  return 'Något gick fel. Försök igen.';
}

/** Placeringstestet: ~20 flervalsfrågor utan rätt/fel-återkoppling, och ett resultat som är en uppskattning. */
export function Placement() {
  const nav = useNavigate();
  const auth = useAuth();
  const courseId = auth.me?.activeCourseId ?? undefined;
  const [phase, setPhase] = useState<Phase>('intro');
  const [error, setError] = useState('');
  const [errorTone, setErrorTone] = useState<LoadErrorTone>('error');
  const [items, setItems] = useState<PlacementItem[]>([]);
  const [answers, setAnswers] = useState<{ clozeId: number; answer: string | null }[]>([]);
  const [result, setResult] = useState<PlacementResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  /** Skyddar mot dubbeltryck: ett svar går inte att ändra eller räkna två gånger. */
  const locked = useRef(false);

  const start = useCallback(async () => {
    setPhase('loading'); setError('');
    try {
      const p = await api.placement();
      if (p.items.length === 0) { setError('Det finns inga osedda meningar att testa dig på just nu.'); setErrorTone('error'); setPhase('error'); return; }
      setItems(p.items); setAnswers([]); locked.current = false;
      setPhase('question');
    } catch (e) { setError(message(e)); setErrorTone(loadErrorTone(e)); setPhase('error'); }
  }, []);

  const submit = useCallback(async (all: { clozeId: number; answer: string | null }[]) => {
    setPhase('submitting'); setError('');
    try {
      const r = await api.submitPlacement(all);
      setResult(r);
      // Profilen får den nya uppskattningen så att startsidans "Hitta din nivå" försvinner.
      void api.me().then(setMe).catch(() => undefined);
      setPhase('result');
    } catch (e) { setError(message(e)); setErrorTone(loadErrorTone(e)); setPhase('error'); }
  }, []);

  /** Valt alternativ och utgång: svaret syns ett ögonblick (ingen rätt/fel-återkoppling i testet), sedan tonas kortet ut och nästa glider in. */
  const [chosen, setChosen] = useState<string | null | undefined>(undefined);
  async function answer(value: string | null) {
    if (locked.current) return;
    locked.current = true;
    haptics.selection();
    if (motionOk()) { setChosen(value); await wait(190); setChosen(undefined); }
    const item = items[answers.length];
    const next = [...answers, { clozeId: item.clozeId, answer: value }];
    setAnswers(next);
    if (next.length >= items.length) { void submit(next); return; }
    locked.current = false;
  }

  async function choose(rank: number) {
    if (courseId === undefined) return;
    setSaving(true); setSaveError('');
    try {
      await api.setStartRank(courseId, rank);
      void api.me().then(setMe).catch(() => undefined);
      nav('/');
    } catch (e) { setSaveError(message(e)); setSaving(false); }
  }

  const back = <div className="row"><Link to="/" className="icon-btn plain" aria-label="Tillbaka"><Back /></Link></div>;

  if (phase === 'intro') return (
    <main className="screen pl pl-start">
      {back}
      <div className="pl-intro">
        <div className="il-wrap"><IllusStairs /></div>
        <h1 className="title">Hitta din nivå</h1>
        <ul className="pl-facts">
          <li><span className="p-ico"><Icon name="clock" /></span><span>Cirka 20 flervalsfrågor, några minuter. Du får inget rätt eller fel efter varje fråga, och kan inte ändra ett svar när du valt.</span></li>
          <li><span className="p-ico"><Icon name="heart" /></span><span>Vet du inte, tryck <b>Vet inte</b>. Det är helt okej och ger en ärligare uppskattning än att gissa.</span></li>
        </ul>
        <p className="pl-note">Resultatet är en uppskattning av hur många ord du kan, inte ett facit. Testet påverkar inte dina repetitioner. Det kräver nät.</p>
      </div>
      <Button haptic="light" iconRight={<Arrow />} onClick={() => void start()}>Starta testet</Button>
    </main>
  );

  if (phase === 'loading' || phase === 'submitting') return (
    <main className="screen pl"><div className="center muted" role="status"><div className="il-wrap"><IllusStairs /></div>{phase === 'loading' ? 'Hämtar frågor…' : 'Räknar ut din nivå…'}</div></main>
  );

  if (phase === 'error') return (
    <main className="screen">
      {back}
      <div className="center pl-error">
        <LoadError tone={errorTone} message={error} onRetry={() => void (answers.length > 0 && answers.length >= items.length ? submit(answers) : start())} />
      </div>
    </main>
  );

  if (phase === 'result' && result) {
    const thin = hasThinBand(result.bands);
    const stepNow = Math.max(0, CEFR_STEPS.indexOf(result.cefr));
    return (
      <main className="screen pl pl-res">
        {back}
        <div className="pl-hero">
          <div className="pl-hero-main">
            <div className="eyebrow">Din uppskattade nivå</div>
            <div className="pl-est" data-testid="placement-estimate">{estimateText(result.estimatedVocabulary)}</div>
            <div className="pl-cefr" data-testid="placement-cefr">{cefrLabel(result.cefr)}</div>
            <ol className="pl-ladder" aria-hidden="true">
              {CEFR_STEPS.map((c, i) => <li key={c} className={i < stepNow ? 'done' : i === stepNow ? 'now' : ''}>{c}</li>)}
            </ol>
          </div>
          <span className="pl-hero-art" aria-hidden="true"><IllusStairs /></span>
          <Confetti />
        </div>

        {(result.partial || thin) && (
          <div className="notice" role="note" data-testid="placement-partial">För få frågor i något band, siffran är en nedre gräns.</div>
        )}

        <div className="card flat" style={{ gap: 12 }}>
          <h2 className="sec-title">Andel kända ord per frekvensband</h2>
          <div role="img" aria-label={bandsSummary(result.bands)} className="bandchart" data-testid="placement-bands">
            {result.bands.map((b) => (
              <div key={b.fromRank} className="bandrow" aria-hidden="true">
                <span className="bandlab">{bandRange(b)}</span>
                <span className="bandbar"><span style={{ width: `${bandPct(b)}%` }} /></span>
                <span className="bandval">{b.items === 0 ? '–' : `${bandPct(b)} %`}</span>
              </div>
            ))}
          </div>
          <div className="muted" style={{ fontSize: '0.7647rem' }}>{result.correct} av {result.items} rätt. Procenten är andelen ord du troligen kan i varje band, med gissningar avräknade.</div>
        </div>

        <p className="pl-fine">
          <Info />
          <span>Det här är en uppskattning från bara {result.items} frågor, så den kan avvika uppåt eller nedåt. Gör om testet när som helst om du vill följa utvecklingen.</span>
        </p>

        {saveError && <div className="notice" role="alert">{saveError}</div>}
        <div className="pl-actions">
          <Button disabled={saving} haptic="light" iconRight={<Arrow />} onClick={() => void choose(result.suggestedStartRank)} data-testid="placement-start">Börja på min nivå</Button>
          <small>{result.suggestedStartRank === 0 ? 'Nya ord börjar bland de vanligaste orden.' : `Nya ord börjar vid frekvensrang ${thousands(result.suggestedStartRank)}.`}</small>
          <Button variant="secondary" disabled={saving} onClick={() => void choose(0)}>Börja från början</Button>
        </div>
      </main>
    );
  }

  const item = items[answers.length];
  if (!item) return null;
  const prog = placementProgress(answers.length, items.length);
  return (
    <main className={`screen pl mo-stage${chosen !== undefined ? ' mo-leave' : ''}`} key={answers.length}>
      <div className="pl-top">
        <Link to="/" className="icon-btn plain" aria-label="Avbryt testet"><Close /></Link>
        <div className="bar" role="progressbar" aria-label="Framsteg i testet" aria-valuemin={0} aria-valuemax={prog.total} aria-valuenow={prog.done}><div style={{ width: `${prog.pct}%` }} /></div>
        <div className="pl-count" data-testid="placement-progress">{prog.text}</div>
      </div>
      <div className="pl-q">
        <div className="pl-card">
          <p className="sentence" lang="es">{item.before}<span className="gap" role="img" aria-label="lucka" lang="sv" style={{ minWidth: 96 }}>&nbsp;</span>{item.after}</p>
          <p className="translation" lang="en">{item.translation}</p>
        </div>
      </div>
      <div className="options" role="group" aria-label="Svarsalternativ">
        {item.options.map((o, i) => <button key={o} className={`option${chosen === o ? ' chosen' : ''}`} lang="es" style={{ ['--i' as string]: i }} onClick={() => void answer(o)}>{o}</button>)}
      </div>
      <Button variant="text" className="pl-skip" onClick={() => void answer(null)}>Vet inte</Button>
    </main>
  );
}
