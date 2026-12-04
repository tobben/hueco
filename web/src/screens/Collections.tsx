import { useEffect, useState } from 'react';
import { api } from '../api';
import { Shell } from '../components/Shell';
import { LoadError } from '../components/LoadError';
import { CollectionProgress } from '../components/CollectionProgress';
import { Ico, trackIcon } from '../components/Icons2C';
import { roundQuery, setActiveCollection, useActiveCollection } from '../lib/activeCollection';
import { thousands } from '../lib/format';
import { splitName } from '../lib/grammar';
import { LEVELS, lessonFor, trackOfCollection } from '../lib/grammarLessons';
import { GrammarLessonSheet } from '../components/GrammarLesson';
import type { CollectionInfo, WeakPoint } from '../lib/types';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useSettings } from '../lib/settings';
import { Chevron } from '../components/Icons';
import { Badge, Button, Card, EmptyState, ListRow, ProgressRing, Skeleton, reducedMotion } from '../ui';
import { Info } from '../components/Icons';
import { useContentSeeding } from '../lib/contentSeeding';
import { haptics } from '../platform';
import './collections.css';

/** Under den här träffsäkerheten (procent, senaste 30 dagarna) märks ett grammatikspår som svag punkt. */
const WEAK_BELOW = 80;
/** Så många grammatikspår syns innan resten fälls ut. */
const GRAM_PREVIEW = 3;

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
  // Tom databas: servern laddar in innehållet i bakgrunden. Visa det i stället för tomma samlingar och hämta om när det är klart.
  const seeding = useContentSeeding(cols !== null && vocabulary.length === 0 && grammar.length === 0, () => setAttempt((n) => n + 1));
  const train = (slug: string) => { haptics.impact('light'); setActiveCollection(slug); nav(`/runda/${mode}${roundQuery(slug)}`); };
  useEffect(() => {
    setError(false);
    api.collections().then(setCols).catch(() => setError(true));
    api.weakPoints().then((w) => setWeak(w ?? [])).catch(() => setWeak([]));
  }, [courseId, attempt]);
  const weakBy = new Map(weak.filter((w) => w.accuracyPct != null && w.accuracyPct < WEAK_BELOW).map((w) => [w.collection, w.accuracyPct as number]));

  // Grammatikspåren är tio: tre syns direkt (den valda, sedan de svagaste, sedan i fast ordning), resten fälls ihop.
  const [showAll, setShowAll] = useState(false);
  /** Förklaringsarket (ADR 0026) för ett spår, öppnat från ett spårkort. */
  const [lesson, setLesson] = useState<string | null>(null);
  /** Progressionskartan hoppar till ett spårs kort: fäller ut listan och rullar dit. */
  const jumpTo = (slug: string) => {
    haptics.selection();
    setShowAll(true);
    setTimeout(() => document.querySelector(`[data-testid="coll-${slug}"]`)?.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' }), 50);
  };
  const folded = grammar.length > GRAM_PREVIEW && !showAll;
  const previewSlugs = new Set<string>();
  if (active && grammar.some((g) => g.slug === active)) previewSlugs.add(active);
  for (const w of weak) { if (previewSlugs.size >= GRAM_PREVIEW) break; if (weakBy.has(w.collection) && grammar.some((g) => g.slug === w.collection)) previewSlugs.add(w.collection); }
  for (const g of grammar) { if (previewSlugs.size >= GRAM_PREVIEW) break; previewSlugs.add(g.slug); }
  const shownGrammar = folded ? grammar.filter((g) => previewSlugs.has(g.slug)) : grammar;

  return (
    <Shell tall wide>
      <header className="coll-head">
        <h1 className="title">Samlingar</h1>
        <p className="muted coll-lead">Ditt bibliotek. Välj en samling att öva på.</p>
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
        <div className="coll-quick">
          <section data-testid="mywords-section" aria-label="Mina ord">
            {mine ? (
              <ListRow data-testid={`coll-${mine.slug}`} to="/mina-ord" icon={<Ico name="bookmark" />}
                title="Mina ord"
                subtitle={mine.total === 0 ? `${mine.description ?? 'Dina sparade ord'}. Inga meningar med dina ord än.` : `${mine.description ?? 'Dina sparade ord'} · inlärda ${thousands(mine.learned)} av ${thousands(mine.total)} meningar`}
                aria-label={`Mina ord: ${mine.description ?? 'sparade ord'}. Visa, träna och ta bort ord.`} />
            ) : (
              <ListRow data-testid="coll-mina-ord-empty" to="/mina-ord" icon={<Ico name="bookmark" />} title="Mina ord"
                subtitle="Spara ord från ordboken och träna just dem." aria-label="Mina ord: spara ord från ordboken och träna just de orden. Så sparar du ord." />
            )}
          </section>
          <section aria-labelledby="conj-h" data-testid="conj-section">
            <h2 className="sr-only" id="conj-h">Böj verbet</h2>
            <ListRow data-testid="conj-card" to="/bojning" icon={<Ico name="verb" />} title="Böj verbet"
              subtitle={<>Skriv rätt form, till exempel <span lang="es">hablar</span> och <span lang="es">nosotros</span>. Accenten räknas.</>}
              aria-label="Öva böjning: Böj verbet. Skriv rätt form av ett verb i ett visst tempus och en viss person." />
          </section>
        </div>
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
          <p className="muted coll-note">Böjning och grammatiska val, ett spår i taget i läroplansordning från A2 till B2. Svaga punkter visas också i Statistik.</p>
          <GrammarMap tracks={grammar} onJump={jumpTo} />
          <div className="coll-list" id="gram-list">
            {shownGrammar.map((c) => <CollectionCard key={c.slug} c={c} step={grammar.indexOf(c) + 1} steps={grammar.length} active={active === c.slug} onTrain={train} onLesson={setLesson} weakPct={weakBy.get(c.slug)} />)}
          </div>
          {grammar.length > GRAM_PREVIEW && (
            <button type="button" className="coll-more" data-testid="gram-toggle" aria-expanded={showAll} aria-controls="gram-list" onClick={() => { haptics.selection(); setShowAll((v) => !v); }}>
              {showAll ? 'Visa färre' : `Visa alla ${grammar.length}`}<span className="coll-more-chev" aria-hidden="true"><Chevron /></span>
            </button>
          )}
        </section>
      )}
      {lesson && <GrammarLessonSheet tag={lesson} onClose={() => setLesson(null)} />}
      {seeding && (
        <EmptyState data-testid="coll-seeding" title="Innehållet laddas in">
          Det tar någon minut. Samlingarna dyker upp här av sig själva när det är klart.
        </EmptyState>
      )}
      {cols && cols.length === 0 && !seeding && <p className="muted" data-testid="coll-empty">Inga samlingar finns än. En samling är en grupp meningar att öva på. Under tiden väljer Dagens runda på Hem åt dig.</p>}
    </Shell>
  );
}

/** Progressionskartan: spåren i läroplansordning, grupperade på nivå (A2 till B2). Varje steg hoppar till spårets kort. */
function GrammarMap({ tracks, onJump }: { tracks: CollectionInfo[]; onJump: (slug: string) => void }) {
  const groups = LEVELS.map((lv) => ({ level: lv, items: tracks.map((t, i) => ({ t, n: i + 1 })).filter((x) => x.t.level === lv) })).filter((g) => g.items.length > 0);
  if (groups.length === 0) return null;
  return (
    <nav aria-label="Läroplan: grammatikspåren från A2 till B2" className="gmap" data-testid="gram-map">
      <ol className="gmap-levels">
        {groups.map((g) => (
          <li key={g.level} className="gmap-level" data-testid={`gmap-${g.level}`}>
            <span className="gmap-lv">{g.level}</span>
            <ol className="gmap-steps">
              {g.items.map(({ t, n }) => {
                const pct = t.total ? Math.round((t.learned / t.total) * 100) : 0;
                return (
                  <li key={t.slug}>
                    <button type="button" className="gmap-step" data-testid={`gmap-step-${t.slug}`} onClick={() => onJump(t.slug)}
                      aria-label={`Steg ${n}, ${t.name}, nivå ${g.level}, ${pct} procent inlärda`}>
                      <span className="gmap-n" aria-hidden="true">{n}</span>
                      <span className="gmap-name" aria-hidden="true">{splitName(t.name).map((p, i) => <span key={i} lang={p.es ? 'es' : 'sv'}>{p.text}</span>)}</span>
                      <span className="gmap-pct" aria-hidden="true">{pct} %</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </li>
        ))}
      </ol>
    </nav>
  );
}

function CollectionsSkeleton() {
  return (
    <div role="status" className="coll-section">
      <span className="sr-only">Hämtar samlingarna…</span>
      <Skeleton h={64} r={20} /><Skeleton h={64} r={20} /><Skeleton h={132} r={28} /><Skeleton h={132} r={28} />
    </div>
  );
}

function CollectionCard({ c, active, onTrain, weakPct, step, steps, onLesson }: { c: CollectionInfo; active: boolean; onTrain: (slug: string) => void; weakPct?: number; step?: number; steps?: number; onLesson?: (tag: string) => void }) {
  const pct = c.total ? Math.round((c.learned / c.total) * 100) : 0;
  const grammar = c.kind === 'grammar';
  const tag = trackOfCollection(c.slug);
  const hasLesson = grammar && !!lessonFor(tag);
  return (
    <Card className={`coll-card${active ? ' on' : ''}`} data-testid={`coll-${c.slug}`} data-active={active || undefined}>
      <div className="coll-top">
        <ProgressRing value={pct} size={52} stroke={5}>
          {grammar ? <Ico name={trackIcon(c.slug)} size={20} /> : <span className="coll-pct">{pct}<small>%</small></span>}
        </ProgressRing>
        <div className="coll-main">
          <h3 className="coll-name">
            {grammar ? splitName(c.name).map((p, i) => <span key={i} {...(p.es ? { lang: 'es' } : { lang: 'sv' })}>{p.text}</span>) : c.name}
          </h3>
          {grammar && c.level && step && <div className="muted coll-step" data-testid="coll-step">{c.level} · steg {step} av {steps}</div>}
          {(active || weakPct != null) && (
            <div className="coll-badges">
              {active && <Badge tone="accent">Vald</Badge>}
              {weakPct != null && <Badge tone="warn">Svag punkt · {weakPct} % rätt</Badge>}
            </div>
          )}
        </div>
        <Button variant="secondary" className="coll-train short" aria-label="Träna bara den här" onClick={() => onTrain(c.slug)}>Träna</Button>
      </div>
      {c.description && <div className="coll-desc" lang="sv" data-testid="coll-desc">{c.description}</div>}
      {hasLesson && tag && onLesson && (
        <button type="button" className="lesson-link" data-testid="lesson-link" onClick={() => onLesson(tag)} aria-label={`Förklaring: ${c.name}`}>
          <Info width={18} height={18} aria-hidden="true" />Förklaring
        </button>
      )}
      <div className="coll-prog">
        <CollectionProgress learned={c.learned} seen={c.seen} total={c.total} />
        <div className="muted coll-stats">inlärda {thousands(c.learned)} av {thousands(c.total)} meningar · sedda {thousands(c.seen)}</div>
      </div>
    </Card>
  );
}
