import { useEffect, useState } from 'react';
import { api } from '../api';
import { Shell } from '../components/Shell';
import { LoadError } from '../components/LoadError';
import { CollectionProgress } from '../components/CollectionProgress';
import { roundQuery, setActiveCollection, useActiveCollection } from '../lib/activeCollection';
import { thousands } from '../lib/format';
import type { CollectionInfo } from '../lib/types';
import { useNavigate } from 'react-router-dom';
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
      {cols?.map((c) => {
        const pct = c.total ? Math.round((c.learned / c.total) * 100) : 0;
        const isActive = active === c.slug;
        return (
          <div className="card" key={c.slug} style={{ gap: 12, padding: 16, borderColor: isActive ? 'var(--accent)' : undefined }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontSize: 16, fontWeight: 600 }}>{c.name}</div>
                <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>inlärda {thousands(c.learned)} av {thousands(c.total)} meningar · {pct} %</div>
              </div>
              {isActive && <span className="pill">Vald</span>}
            </div>
            <CollectionProgress learned={c.learned} seen={c.seen} total={c.total} />
            <div className="muted" style={{ fontSize: 13 }}>Sedda {thousands(c.seen)}</div>
            <button className="btn-ghost" style={{ height: 44 }} onClick={() => { setActiveCollection(c.slug); nav(`/runda/${mode}${roundQuery(c.slug)}`); }}>Träna bara den här</button>
          </div>
        );
      })}
      {cols && cols.length === 0 && <p className="muted">Inga samlingar importerade än.</p>}
    </Shell>
  );
}
