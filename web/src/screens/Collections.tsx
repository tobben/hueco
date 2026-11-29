import { useEffect, useState } from 'react';
import { api } from '../api';
import { Shell } from '../components/Shell';
import { thousands } from '../lib/format';
import type { CollectionInfo } from '../lib/types';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useSettings } from '../lib/settings';

export function Collections() {
  const [cols, setCols] = useState<CollectionInfo[] | null>(null);
  const [error, setError] = useState('');
  const nav = useNavigate();
  const { mode } = useSettings();
  const courseId = useAuth().me?.activeCourseId;
  useEffect(() => {
    api.collections().then(setCols).catch((e: Error) => setError(e.message));
  }, [courseId]);
  return (
    <Shell tall>
      <h1 className="title">Samlingar</h1>
      {error && <div className="notice" role="alert">{error}</div>}
      {cols?.map((c) => {
        const pct = c.total ? Math.round((c.seen / c.total) * 100) : 0;
        return (
          <div className="card" key={c.slug} style={{ gap: 12, padding: 16 }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontSize: 16, fontWeight: 600 }}>{c.name}</div>
                <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>{thousands(c.seen)} av {thousands(c.total)} meningar · {pct} %</div>
              </div>
            </div>
            <div className="bar"><div style={{ width: `${pct}%` }} /></div>
            <button className="btn-ghost" style={{ height: 44 }} onClick={() => nav(`/runda/${mode}?collection=${encodeURIComponent(c.slug)}`)}>Träna bara den här</button>
          </div>
        );
      })}
      {cols && cols.length === 0 && <p className="muted">Inga samlingar importerade än.</p>}
    </Shell>
  );
}
