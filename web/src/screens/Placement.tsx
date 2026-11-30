import { useCallback, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, ApiError } from '../api';
import { Arrow, Back, Close, Info } from '../components/Icons';
import { setMe, useAuth } from '../lib/auth';
import { thousands } from '../lib/format';
import { bandPct, bandRange, bandsSummary, cefrLabel, estimateText, hasThinBand, NEEDS_NETWORK, placementProgress } from '../lib/learning';
import type { PlacementItem, PlacementResult } from '../lib/types';

type Phase = 'intro' | 'loading' | 'question' | 'submitting' | 'result' | 'error';

function message(e: unknown): string {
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
      if (p.items.length === 0) { setError('Det finns inga osedda meningar att testa dig på just nu.'); setPhase('error'); return; }
      setItems(p.items); setAnswers([]); locked.current = false;
      setPhase('question');
    } catch (e) { setError(message(e)); setPhase('error'); }
  }, []);

  const submit = useCallback(async (all: { clozeId: number; answer: string | null }[]) => {
    setPhase('submitting'); setError('');
    try {
      const r = await api.submitPlacement(all);
      setResult(r);
      // Profilen får den nya uppskattningen så att startsidans "Hitta din nivå" försvinner.
      void api.me().then(setMe).catch(() => undefined);
      setPhase('result');
    } catch (e) { setError(message(e)); setPhase('error'); }
  }, []);

  function answer(value: string | null) {
    if (locked.current) return;
    locked.current = true;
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
    <div className="screen">
      {back}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 16, justifyContent: 'center' }}>
        <h1 className="title">Hitta din nivå</h1>
        <p style={{ lineHeight: 1.5 }}>Cirka 20 flervalsfrågor, några minuter. Du får inget rätt eller fel efter varje fråga, och kan inte ändra ett svar när du valt.</p>
        <p style={{ lineHeight: 1.5 }}>Vet du inte, tryck <b>Vet inte</b>. Det är helt okej och ger en ärligare uppskattning än att gissa.</p>
        <p className="muted" style={{ lineHeight: 1.5, fontSize: '0.8235rem' }}>Resultatet är en uppskattning av hur många ord du kan, inte ett facit. Testet påverkar inte dina repetitioner. Det kräver nät.</p>
      </div>
      <button className="btn-primary" onClick={() => void start()}>Starta testet <Arrow /></button>
    </div>
  );

  if (phase === 'loading' || phase === 'submitting') return (
    <div className="screen"><div className="center muted" role="status">{phase === 'loading' ? 'Hämtar frågor…' : 'Räknar ut din nivå…'}</div></div>
  );

  if (phase === 'error') return (
    <div className="screen">
      {back}
      <div className="center">
        <div className="notice" role="alert">{error}</div>
        {answers.length > 0 && answers.length >= items.length
          ? <button className="btn-primary" style={{ maxWidth: 260 }} onClick={() => void submit(answers)}>Skicka svaren igen</button>
          : <button className="btn-primary" style={{ maxWidth: 260 }} onClick={() => void start()}>Försök igen</button>}
      </div>
    </div>
  );

  if (phase === 'result' && result) {
    const thin = hasThinBand(result.bands);
    return (
      <div className="screen" style={{ gap: 18 }}>
        {back}
        <div>
          <div className="eyebrow">Din uppskattade nivå</div>
          <div className="big-num" style={{ fontSize: '2.5882rem', marginTop: 6 }} data-testid="placement-estimate">{estimateText(result.estimatedVocabulary)}</div>
          <div style={{ fontSize: '1.0588rem', marginTop: 4 }} data-testid="placement-cefr">{cefrLabel(result.cefr)}</div>
        </div>

        {(result.partial || thin) && (
          <div className="notice" role="note" data-testid="placement-partial">För få frågor i något band, siffran är en nedre gräns.</div>
        )}

        <div className="card" style={{ gap: 12 }}>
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

        <p className="muted" style={{ fontSize: '0.8235rem', lineHeight: 1.5 }}>
          <Info style={{ verticalAlign: '-4px', marginRight: 6 }} />
          Det här är en uppskattning från bara {result.items} frågor, så den kan avvika uppåt eller nedåt. Gör om testet när som helst om du vill följa utvecklingen.
        </p>

        {saveError && <div className="notice" role="alert">{saveError}</div>}
        <div style={{ flex: 1 }} />
        <button className="btn-primary" disabled={saving} onClick={() => void choose(result.suggestedStartRank)}>Börja på min nivå <Arrow /></button>
        <div className="muted" style={{ fontSize: '0.7647rem', textAlign: 'center', marginTop: -8 }}>Nya ord börjar vid frekvensrang {thousands(result.suggestedStartRank)}.</div>
        <button className="btn-ghost" style={{ width: '100%' }} disabled={saving} onClick={() => void choose(0)}>Börja från början</button>
      </div>
    );
  }

  const item = items[answers.length];
  if (!item) return null;
  const prog = placementProgress(answers.length, items.length);
  return (
    <div className="screen" key={answers.length}>
      <div className="row" style={{ gap: 12 }}>
        <Link to="/" className="icon-btn plain" aria-label="Avbryt testet"><Close /></Link>
        <div className="bar" style={{ flex: 1 }} role="progressbar" aria-label="Framsteg i testet" aria-valuemin={0} aria-valuemax={prog.total} aria-valuenow={prog.done}><div style={{ width: `${prog.pct}%` }} /></div>
        <div className="muted" style={{ fontSize: '0.7647rem', minWidth: 48, textAlign: 'right' }} data-testid="placement-progress">{prog.text}</div>
      </div>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 20 }}>
        <p className="sentence" lang="es">{item.before}<span className="gap" role="img" aria-label="lucka" lang="sv" style={{ minWidth: 120 }}>&nbsp;</span>{item.after}</p>
        <p className="translation" lang="en">{item.translation}</p>
      </div>
      <div className="options" role="group" aria-label="Svarsalternativ">
        {item.options.map((o) => <button key={o} className="option" lang="es" onClick={() => answer(o)}>{o}</button>)}
      </div>
      <button className="btn-text" style={{ marginTop: 14, minHeight: 44 }} onClick={() => answer(null)}>Vet inte</button>
    </div>
  );
}
