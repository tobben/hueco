import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '../api';
import { AdminTabs } from '../components/AdminTabs';
import { Back } from '../components/Icons';
import { useAuth } from '../lib/auth';
import { actionErrorMessage, reasonLabel } from '../lib/learning';
import type { AdminReport } from '../lib/types';

/** Rapporterade meningar, grupperade per mening. Bara för rollen admin (servern är den som avgör, det här är bara vänligt). */
export function AdminReports() {
  const role = useAuth().me?.role;
  const [resolved, setResolved] = useState(false);
  const [items, setItems] = useState<AdminReport[] | null>(null);
  const [error, setError] = useState('');
  const [forbidden, setForbidden] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setItems(null); setError('');
    try { setItems(await api.adminReports(resolved)); }
    catch (e) {
      if (e instanceof ApiError && e.status === 403) setForbidden(true);
      else setError(actionErrorMessage(e));
      setItems([]);
    }
  }, [resolved]);

  // Roll som inte (ännu) är admin i profilen: fråga inte ens servern.
  useEffect(() => { if (role === 'admin') void load(); }, [role, load]);

  async function act(id: number, run: () => Promise<void>) {
    setBusyId(id); setError('');
    try { await run(); await load(); } catch (e) { setError(actionErrorMessage(e)); }
    finally { setBusyId(null); }
  }

  const back = <div className="row" style={{ gap: 8 }}><Link to="/installningar" className="icon-btn plain" aria-label="Tillbaka"><Back /></Link><h1 className="title">Rapporter</h1></div>;

  if (role !== undefined && role !== 'admin' || forbidden) return (
    <main className="screen">
      {back}
      <div className="center">
        <div className="notice" role="alert" data-testid="admin-forbidden">Den här sidan är bara för administratörer. Du har inte behörighet att se den.</div>
        <Link to="/" className="btn-primary" style={{ maxWidth: 240 }}>Till startsidan</Link>
      </div>
    </main>
  );

  return (
    <main className="screen" style={{ gap: 14 }}>
      {back}
      <AdminTabs current="reports" />
      <div className="seg two" role="group" aria-label="Visa rapporter">
        <button aria-pressed={!resolved} onClick={() => setResolved(false)}>Att hantera</button>
        <button aria-pressed={resolved} onClick={() => setResolved(true)}>Hanterade</button>
      </div>
      {error && <div className="notice" role="alert">{error}</div>}
      {items === null && <div className="muted" role="status">Hämtar…</div>}
      {items !== null && items.length === 0 && !error && <div className="muted" data-testid="admin-empty">{resolved ? 'Inga hanterade rapporter.' : 'Inga rapporter att hantera. Bra jobbat.'}</div>}
      <ul className="admin-list" data-testid="admin-list">
        {(items ?? []).map((r) => (
          <li key={r.clozeId} className="card admin-card" data-testid="admin-report">
            <div className="serif" style={{ fontSize: '1.0588rem', lineHeight: 1.4 }}>{r.sentenceWithGap}</div>
            <div className="muted" style={{ fontSize: '0.8235rem' }}>Rätt ord: <b style={{ color: 'var(--text)' }}>{r.answer}</b> · {r.translation}</div>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <span className="chip">{r.reports} {r.reports === 1 ? 'rapport' : 'rapporter'}</span>
              {Object.entries(r.reasons).map(([k, n]) => <span className="chip" key={k}>{reasonLabel(k)}: {n}</span>)}
              {r.disabled && <span className="chip" style={{ borderColor: 'var(--bad-border)', color: 'var(--bad)' }}>Avstängd för alla</span>}
            </div>
            {r.suggestions.length > 0 && (
              <div data-testid="admin-suggestions">
                <h2 className="sec-title" style={{ fontSize: '0.8235rem', margin: '4px 0' }}>Föreslagna alternativ</h2>
                <ul className="admin-comments" aria-label="Föreslagna alternativ">
                  {r.suggestions.map((s) => (
                    <li key={s.answer} className="row" style={{ gap: 8, justifyContent: 'space-between', flexWrap: 'wrap' }}>
                      <span><b lang="es">{s.answer}</b> <span className="muted">({s.reports} {s.reports === 1 ? 'rapport' : 'rapporter'})</span></span>
                      {!resolved && <button className="btn-ghost" style={{ minHeight: 44 }} disabled={busyId === r.clozeId} onClick={() => void act(r.clozeId, () => api.adminAddAlternative(r.clozeId, s.answer))}>
                        Godkänn som alternativ<span className="sr-only">: {s.answer}</span>
                      </button>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {r.alternatives.length > 0 && (
              <div className="muted" style={{ fontSize: '0.8235rem' }} data-testid="admin-alternatives">
                Godtagna alternativ:{' '}
                {r.alternatives.map((a) => (
                  <span key={a} className="chip" style={{ marginRight: 6 }}>
                    <span lang="es">{a}</span>
                    <button className="btn-text" style={{ minHeight: 44, minWidth: 44 }} disabled={busyId === r.clozeId} aria-label={`Ta bort alternativet ${a}`} onClick={() => void act(r.clozeId, () => api.adminRemoveAlternative(r.clozeId, a))}>×</button>
                  </span>
                ))}
              </div>
            )}
            {r.comments.length > 0 && (
              <ul className="admin-comments" aria-label="Kommentarer">{r.comments.map((c, i) => <li key={i}>“{c}”</li>)}</ul>
            )}
            <div className="muted" style={{ fontSize: '0.7059rem' }}>Senast {new Date(r.latestAt).toLocaleString('sv-SE', { dateStyle: 'medium', timeStyle: 'short' })}</div>
            <div className="admin-actions">
              {!resolved && <button className="btn-ghost" disabled={busyId === r.clozeId} onClick={() => void act(r.clozeId, () => api.adminResolve(r.clozeId))}>Markera som hanterad</button>}
              <button className="btn-ghost" disabled={busyId === r.clozeId} onClick={() => void act(r.clozeId, () => api.adminSetDisabled(r.clozeId, !r.disabled))}>
                {r.disabled ? 'Slå på igen' : 'Stäng av meningen för alla'}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}
