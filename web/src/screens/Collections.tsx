import { useEffect, useState } from 'react';
import { api } from '../api';
import { Shell } from '../components/Shell';
import { LoadError } from '../components/LoadError';
import { CollectionProgress } from '../components/CollectionProgress';
import { roundQuery, setActiveCollection, useActiveCollection } from '../lib/activeCollection';
import { thousands } from '../lib/format';
import { splitName } from '../lib/grammar';
import type { CollectionInfo } from '../lib/types';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useSettings } from '../lib/settings';

export function Collections() {
  const [cols, setCols] = useState<CollectionInfo[] | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const nav = useNavigate();
  const { mode } = useSettings();
  const courseId = useAuth().me?.activeCourseId;
  const active = useActiveCollection();
  const mine = (cols ?? []).find((c) => c.kind === 'personal');
  const vocabulary = (cols ?? []).filter((c) => c.kind !== 'grammar' && c.kind !== 'personal');
  const grammar = (cols ?? []).filter((c) => c.kind === 'grammar');
  const train = (slug: string) => { setActiveCollection(slug); nav(`/runda/${mode}${roundQuery(slug)}`); };
  useEffect(() => {
    setError(false);
    api.collections().then(setCols).catch(() => setError(true));
  }, [courseId, attempt]);
  return (
    <Shell tall>
      <h1 className="title">Samlingar</h1>
      {active && (
        <div className="active-chip">
          <span className="chip">Övar: {cols?.find((c) => c.slug === active)?.name ?? active}</span>
          <button className="btn-text" onClick={() => setActiveCollection(null)}>Alla samlingar</button>
        </div>
      )}
      {error && !cols && <LoadError message="Kunde inte hämta samlingarna. Kontrollera nätet och försök igen." onRetry={() => setAttempt((n) => n + 1)} />}
      {cols && (
        <section className="coll-section" data-testid="mywords-section" aria-label="Mina ord">
          {mine ? <CollectionCard c={mine} active={active === mine.slug} onTrain={train} manage /> : (
            <div className="card" data-testid="coll-mina-ord-empty" style={{ gap: 8, padding: 16 }}>
              <h3 style={{ fontSize: '0.9412rem', fontWeight: 600 }}>Mina ord</h3>
              <div className="muted" style={{ fontSize: '0.8235rem', lineHeight: 1.45 }}>Spara ord från ordboken (tryck på ett ord efter ett svar) och träna just de orden här.</div>
              <Link className="btn-ghost" to="/mina-ord" style={{ minHeight: 44 }}>Så sparar du ord</Link>
            </div>
          )}
        </section>
      )}
      {vocabulary.length > 0 && (
        <section aria-labelledby={grammar.length > 0 ? 'vocab-h' : undefined} data-testid="vocabulary-section" className="coll-section">
          {grammar.length > 0 && <h2 className="sec-title" id="vocab-h">Ordförråd</h2>}
          {vocabulary.map((c) => <CollectionCard key={c.slug} c={c} active={active === c.slug} onTrain={train} />)}
        </section>
      )}
      {grammar.length > 0 && (
        <section aria-labelledby="gram-h" data-testid="grammar-section" className="coll-section">
          <h2 className="sec-title" id="gram-h">Grammatik</h2>
          <p className="muted" style={{ fontSize: '0.7647rem', lineHeight: 1.5, margin: 0 }}>Öva böjning och grammatiska val. Varje spår har sina egna meningar, och felen visas som svagpunkter i Statistik.</p>
          {grammar.map((c) => <CollectionCard key={c.slug} c={c} active={active === c.slug} onTrain={train} />)}
        </section>
      )}
      {cols && (
        <section aria-labelledby="conj-h" data-testid="conj-section" className="coll-section">
          <h2 className="sec-title" id="conj-h">Böj verbet</h2>
          <ConjugateCard />
        </section>
      )}
      {cols && cols.length === 0 && <p className="muted" data-testid="coll-empty">Inga samlingar finns än. En samling är en grupp meningar att öva på. Under tiden väljer Dagens runda på Hem åt dig.</p>}
    </Shell>
  );
}

/** Böj verbet (ADR 0017): en egen övning, inte en samling. Därför ett eget avsnitt efter grammatikspåren, inte ett spår bland dem. */
function ConjugateCard() {
  return (
    <div className="card" data-testid="conj-card" style={{ gap: 8, padding: 16 }}>
      <div style={{ fontSize: '0.8235rem', lineHeight: 1.45 }}>Skriv rätt form av ett verb i ett visst tempus och en viss person, till exempel <span lang="es">hablar</span>, pretérito indefinido, <span lang="es">nosotros</span>. Accenten räknas.</div>
      <Link className="btn-ghost" to="/bojning" style={{ minHeight: 44 }}>Öva böjning</Link>
    </div>
  );
}

function CollectionCard({ c, active, onTrain, manage }: { c: CollectionInfo; active: boolean; onTrain: (slug: string) => void; manage?: boolean }) {
  const pct = c.total ? Math.round((c.learned / c.total) * 100) : 0;
  const grammar = c.kind === 'grammar';
  return (
    <div className="card" data-testid={`coll-${c.slug}`} style={{ gap: 12, padding: 16, borderColor: active ? 'var(--accent)' : undefined }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h3 style={{ fontSize: '0.9412rem', fontWeight: 600 }}>
            {grammar ? splitName(c.name).map((p, i) => <span key={i} {...(p.es ? { lang: 'es' } : { lang: 'sv' })}>{p.text}</span>) : c.name}
          </h3>
          {c.description && <div style={{ fontSize: '0.8235rem', lineHeight: 1.45, marginTop: 2 }} lang="sv" data-testid="coll-desc">{c.description}</div>}
          <div className="muted" style={{ fontSize: '0.7647rem', marginTop: 2 }}>inlärda {thousands(c.learned)} av {thousands(c.total)} meningar · {pct} %</div>
        </div>
        {active && <span className="pill">Vald</span>}
      </div>
      <CollectionProgress learned={c.learned} seen={c.seen} total={c.total} />
      <div className="muted" style={{ fontSize: '0.7647rem' }}>Sedda {thousands(c.seen)}</div>
      <button className="btn-ghost" style={{ minHeight: 44 }} onClick={() => onTrain(c.slug)} disabled={manage && c.total === 0}>{manage ? 'Träna dessa ord' : 'Träna bara den här'}</button>
      {manage && c.total === 0 && <div className="muted" style={{ fontSize: '0.7647rem' }}>Inga meningar med dina ord än.</div>}
      {manage && <Link className="btn-text" to="/mina-ord" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>Visa och ta bort ord</Link>}
    </div>
  );
}
