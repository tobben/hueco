import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '../api';
import { AdminTabs } from '../components/AdminTabs';
import { Back } from '../components/Icons';
import { useAuth } from '../lib/auth';
import { thousands } from '../lib/format';
import { actionErrorMessage } from '../lib/learning';
import { dateLabel } from '../lib/vocabProgress';
import type { AdminMetrics as Metrics } from '../lib/types';
import '../components/feedback.css';

/** Procent med ett decimaltecken på svenska, eller tankstreck när ingen hunnit så långt. */
export const pctCell = (v: number | null | undefined) => (v == null ? '–' : `${String(Math.round(v * 10) / 10).replace('.', ',')} %`);
export const minutesCell = (v: number) => `${String(Math.round(v * 10) / 10).replace('.', ',')} min`;

/**
 * Produktmätning för ägaren (E14-12, ADR 0027): aktiva användare, retention för registreringskohorter och mediantid per vecka. Bara aggregat; varken e-post,
 * namn eller id finns i svaret. Bara för rollen admin (servern är den som avgör, det här är bara vänligt).
 */
export function AdminMetrics() {
  const role = useAuth().me?.role;
  const [data, setData] = useState<Metrics | null>(null);
  const [error, setError] = useState('');
  const [forbidden, setForbidden] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try { setData(await api.adminMetrics()); }
    catch (e) {
      if (e instanceof ApiError && e.status === 403) setForbidden(true);
      else setError(actionErrorMessage(e));
    }
  }, []);
  useEffect(() => { if (role === 'admin') void load(); }, [role, load]);

  const back = <div className="row" style={{ gap: 8 }}><Link to="/installningar" className="icon-btn plain" aria-label="Tillbaka"><Back /></Link><h1 className="title">Mått</h1></div>;

  if (role !== undefined && role !== 'admin' || forbidden) return (
    <main className="screen">
      {back}
      <div className="center">
        <div className="notice" role="alert" data-testid="admin-forbidden">Den här sidan är bara för administratörer. Du har inte behörighet att se den.</div>
        <Link to="/" className="btn-primary" style={{ maxWidth: 240 }}>Till startsidan</Link>
      </div>
    </main>
  );

  const r = data?.retention;
  return (
    <main className="screen" style={{ gap: 14 }}>
      {back}
      <AdminTabs current="metrics" />
      {error && <div className="notice" role="alert">{error}</div>}
      {!data && !error && <div className="muted" role="status">Hämtar…</div>}
      {data && r && (
        <div className="am-page" data-testid="admin-metrics">
          <p className="muted st-small am-note">Bara summor och medianer. Inget som pekar ut en person. Dagar och veckor räknas i UTC; demokontot och gammal data är borta.</p>

          <section className="card" aria-labelledby="am-active">
            <h2 className="sec-title" id="am-active">Aktiva användare</h2>
            <div className="tiles" data-testid="am-active">
              <div className="tile"><b>{thousands(data.active.day1)}</b><span>senaste dygnet</span></div>
              <div className="tile"><b>{thousands(data.active.day7)}</b><span>7 dagar</span></div>
              <div className="tile"><b>{thousands(data.active.day30)}</b><span>30 dagar</span></div>
            </div>
            <p className="muted st-small">{thousands(data.totalUsers)} registrerade totalt. Aktiv = minst ett svar i perioden.</p>
          </section>

          <section className="card" aria-labelledby="am-ret">
            <h2 className="sec-title" id="am-ret">Retention, senaste 90 dagarnas nya användare</h2>
            <div className="tiles" data-testid="am-retention">
              {([['dag 1', r.d1], ['dag 7', r.d7], ['dag 30', r.d30]] as const).map(([label, p]) => (
                <div className="tile" key={label}><b>{pctCell(p.pct)}</b><span>{label} ({p.returned} av {p.eligible})</span></div>
              ))}
            </div>
            <p className="muted st-small">Andel som svarade just dag N efter registreringen, av dem som hunnit så långt.</p>
            <table className="am-table" data-testid="am-cohorts">
              <caption className="sr-only">Retention per registreringsvecka, nyast först.</caption>
              <thead><tr><th scope="col">Vecka</th><th scope="col">Nya</th><th scope="col">Dag 1</th><th scope="col">Dag 7</th><th scope="col">Dag 30</th></tr></thead>
              <tbody>
                {data.cohorts.length === 0 && <tr><td colSpan={5}>Inga nya användare ännu.</td></tr>}
                {data.cohorts.map((c) => (
                  <tr key={c.weekStart}><th scope="row">{dateLabel(c.weekStart)}</th><td>{c.size}</td><td>{pctCell(c.d1)}</td><td>{pctCell(c.d7)}</td><td>{pctCell(c.d30)}</td></tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="card" aria-labelledby="am-study">
            <h2 className="sec-title" id="am-study">Studietid per vecka</h2>
            <p className="muted st-small">Median bland dem som övade veckan. Varje svar räknas högst två minuter.</p>
            <table className="am-table" data-testid="am-study">
              <caption className="sr-only">Mediantid per aktiv användare och vecka, äldst först.</caption>
              <thead><tr><th scope="col">Vecka från</th><th scope="col">Aktiva</th><th scope="col">Median</th></tr></thead>
              <tbody>
                {data.studyWeeks.map((w) => <tr key={w.weekStart}><th scope="row">{dateLabel(w.weekStart)}</th><td>{w.activeUsers}</td><td>{w.activeUsers === 0 ? '–' : minutesCell(w.medianMinutes)}</td></tr>)}
              </tbody>
            </table>
          </section>
        </div>
      )}
    </main>
  );
}
