import { useEffect, useState } from 'react';
import { api } from '../api';
import { Shell } from '../components/Shell';
import { LoadError } from '../components/LoadError';
import { CollectionProgress } from '../components/CollectionProgress';
import { Ico, trackIcon } from '../components/Icons2C';
import { roundQuery, setActiveCollection, useActiveCollection } from '../lib/activeCollection';
import { thousands } from '../lib/format';
import { splitName } from '../lib/grammar';
import type { CollectionInfo, WeakPoint } from '../lib/types';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useSettings } from '../lib/settings';
import { Badge, Button, Card, ListRow, ProgressRing, Skeleton } from '../ui';
import { haptics } from '../platform';
import './collections.css';

/** Under den här träffsäkerheten (procent, senaste 30 dagarna) märks ett grammatikspår som svag punkt. */
const WEAK_BELOW = 80;

export function Collections() {
  const [cols, setCols] = useState<CollectionInfo[] | null>(null);
  const [weak, setWeak] = useState<WeakPoint[]>([]);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const nav = useNavigate();
  const { mode } = useSettings();
  const courseId = useAuth().me?.activeCourseId;
  const active = useActiveCollection();
  const mine = (cols ?? []).find((c) => c.kind === 'personal');
  const vocabulary = (cols ?? []).filter((c) => c.kind !== 'grammar' && c.kind !== 'personal');
  const grammar = (cols ?? []).filter((c) => c.kind === 'grammar');
  const train = (slug: string) => { haptics.impact('light'); setActiveCollection(slug); nav(`/runda/${mode}${roundQuery(slug)}`); };
  useEffect(() => {
    setError(false);
    api.collections().then(setCols).catch(() => setError(true));
    api.weakPoints().then((w) => setWeak(w ?? [])).catch(() => setWeak([]));
  }, [courseId, attempt]);
  const weakBy = new Map(weak.filter((w) => w.accuracyPct != null && w.accuracyPct < WEAK_BELOW).map((w) => [w.collection, w.accuracyPct as number]));
  // Svagaste först: spåret med lägst träffsäkerhet (listan kommer sorterad stigande från servern).
  const weakest = weak.find((w) => w.accuracyPct != null && w.accuracyPct < WEAK_BELOW && grammar.some((g) => g.slug === w.collection));

  return (
    <Shell tall>
      <header className="coll-head">
        <h1 className="title">Samlingar</h1>
        <p className="muted coll-lead">Ditt bibliotek. Välj en samling att öva på, eller låt Dagens runda på Hem välja åt dig.</p>
      </header>
      {active && (
        <div className="active-chip coll-active" data-testid="coll-active-bar">
          <span className="chip"><span className="muted coll-active-l">Övar just nu</span><span className="coll-active-n">{cols?.find((c) => c.slug === active)?.name ?? active}</span></span>
          <button className="btn-text" onClick={() => setActiveCollection(null)}>Alla samlingar</button>
        </div>
      )}
      {error && !cols && <LoadError message="Kunde inte hämta samlingarna. Kontrollera nätet och försök igen." onRetry={() => setAttempt((n) => n + 1)} />}
      {!cols && !error && <CollectionsSkeleton />}
      {cols && (
        <section className="coll-section" data-testid="mywords-section" aria-label="Mina ord">
          {mine ? <CollectionCard c={mine} active={active === mine.slug} onTrain={train} manage /> : (
            <Card tone="flat" className="coll-shortcut" data-testid="coll-mina-ord-empty">
              <div className="coll-sc-head">
                <span className="coll-plate"><Ico name="bookmark" /></span>
                <div className="coll-main"><h2 className="coll-name">Mina ord</h2></div>
              </div>
              <div className="muted coll-desc">Spara ord från ordboken (tryck på ett ord efter ett svar) och träna just de orden här.</div>
              <Button to="/mina-ord" variant="secondary">Så sparar du ord</Button>
            </Card>
          )}
        </section>
      )}
      {cols && (
        <section aria-labelledby="conj-h" data-testid="conj-section" className="coll-section">
          <h2 className="sec-title coll-h" id="conj-h">Böj verbet</h2>
          <ConjugateCard />
        </section>
      )}
      {vocabulary.length > 0 && (
        <section aria-labelledby="vocab-h" data-testid="vocabulary-section" className="coll-section">
          <h2 className="sec-title coll-h" id="vocab-h">Ordförråd</h2>
          {vocabulary.map((c) => <CollectionCard key={c.slug} c={c} active={active === c.slug} onTrain={train} />)}
        </section>
      )}
      {grammar.length > 0 && (
        <section aria-labelledby="gram-h" data-testid="grammar-section" className="coll-section">
          <h2 className="sec-title coll-h" id="gram-h">Grammatik</h2>
          <p className="muted coll-note">Öva böjning och grammatiska val. Varje spår har sina egna meningar, och felen visas som svagpunkter i Statistik.</p>
          {weakest && (
            <ListRow data-testid="coll-weakest" icon={<Ico name="goal" />} title={<>Svagaste först: <span lang="es">{weakest.name}</span></>} subtitle={`${weakest.accuracyPct} % rätt de senaste 30 dagarna`}
              trailing={<Badge tone="warn">Träna</Badge>} onClick={() => train(weakest.collection)} aria-label={`Svagaste först: ${weakest.name}, ${weakest.accuracyPct} procent rätt. Träna spåret.`} />
          )}
          {grammar.map((c) => <CollectionCard key={c.slug} c={c} active={active === c.slug} onTrain={train} weakPct={weakBy.get(c.slug)} />)}
        </section>
      )}
      {cols && cols.length === 0 && <p className="muted" data-testid="coll-empty">Inga samlingar finns än. En samling är en grupp meningar att öva på. Under tiden väljer Dagens runda på Hem åt dig.</p>}
    </Shell>
  );
}

function CollectionsSkeleton() {
  return (
    <div role="status" className="coll-section">
      <span className="sr-only">Hämtar samlingarna…</span>
      <Skeleton h={168} r={28} /><Skeleton h={168} r={28} /><Skeleton h={168} r={28} />
    </div>
  );
}

/** Böj verbet (ADR 0017): en egen övning, inte en samling. Därför ett eget avsnitt, inte ett spår bland grammatikspåren. */
function ConjugateCard() {
  return (
    <Card tone="hero" className="coll-shortcut" data-testid="conj-card">
      <div className="coll-sc-head">
        <span className="coll-plate"><Ico name="verb" /></span>
        <div className="coll-main"><div className="coll-name">Skriv rätt form</div></div>
      </div>
      <div className="coll-desc">Skriv rätt form av ett verb i ett visst tempus och en viss person, till exempel <span lang="es">hablar</span>, pretérito indefinido, <span lang="es">nosotros</span>. Accenten räknas.</div>
      <Button to="/bojning" variant="secondary">Öva böjning</Button>
    </Card>
  );
}

function CollectionCard({ c, active, onTrain, manage, weakPct }: { c: CollectionInfo; active: boolean; onTrain: (slug: string) => void; manage?: boolean; weakPct?: number }) {
  const pct = c.total ? Math.round((c.learned / c.total) * 100) : 0;
  const grammar = c.kind === 'grammar';
  const personal = c.kind === 'personal';
  const stats = <div className="muted coll-stats">inlärda {thousands(c.learned)} av {thousands(c.total)} meningar · {pct} % · Sedda {thousands(c.seen)}</div>;
  return (
    <Card className={`coll-card${active ? ' on' : ''}${grammar ? ' compact' : ''}`} data-testid={`coll-${c.slug}`} data-active={active || undefined}>
      <div className="coll-top">
        <ProgressRing value={pct} size={grammar ? 48 : 56} stroke={6}>
          {grammar ? <Ico name={trackIcon(c.slug)} size={20} /> : personal ? <Ico name="bookmark" size={22} /> : <span className="coll-pct">{pct}<small>%</small></span>}
        </ProgressRing>
        <div className="coll-main">
          <h3 className="coll-name">
            {grammar ? splitName(c.name).map((p, i) => <span key={i} {...(p.es ? { lang: 'es' } : { lang: 'sv' })}>{p.text}</span>) : c.name}
          </h3>
          {c.description && <div className="coll-desc" lang="sv" data-testid="coll-desc">{c.description}</div>}
          {!grammar && stats}
        </div>
        {active && <Badge tone="accent">Vald</Badge>}
      </div>
      {weakPct != null && <div><Badge tone="warn">Svag punkt · {weakPct} % rätt</Badge></div>}
      {grammar ? (
        <div className="coll-foot">
          <div className="coll-prog"><CollectionProgress learned={c.learned} seen={c.seen} total={c.total} />{stats}</div>
          <Button variant="secondary" className="coll-train short" aria-label="Träna bara den här" onClick={() => onTrain(c.slug)}>Träna</Button>
        </div>
      ) : (
        <>
          <CollectionProgress learned={c.learned} seen={c.seen} total={c.total} />
          <Button variant="secondary" full className="coll-train" onClick={() => onTrain(c.slug)} disabled={manage && c.total === 0}>{manage ? 'Träna dessa ord' : 'Träna bara den här'}</Button>
        </>
      )}
      {manage && c.total === 0 && <div className="muted coll-stats">Inga meningar med dina ord än.</div>}
      {manage && <Button to="/mina-ord" variant="text">Visa och ta bort ord</Button>}
    </Card>
  );
}
