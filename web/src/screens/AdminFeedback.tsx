import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '../api';
import { AdminTabs } from '../components/AdminTabs';
import { Back } from '../components/Icons';
import { useAuth } from '../lib/auth';
import { FEEDBACK_KINDS } from '../lib/feedback';
import { actionErrorMessage } from '../lib/learning';
import type { AdminFeedbackPage } from '../lib/types';
import '../components/feedback.css';

const kindLabel = (id: string) => FEEDBACK_KINDS.find((k) => k.id === id)?.label ?? id;

/** Feedback från användare, nyast först, sidindelad. Bara för rollen admin (servern är den som avgör, det här är bara vänligt). */
export function AdminFeedback() {
  const role = useAuth().me?.role;
  const [handled, setHandled] = useState(false);
  const [kind, setKind] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AdminFeedbackPage | null>(null);
  const [error, setError] = useState('');
  const [forbidden, setForbidden] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setError('');
    try { setData(await api.adminFeedback({ kind, handled, page })); }
    catch (e) {
      if (e instanceof ApiError && e.status === 403) setForbidden(true);
      else setError(actionErrorMessage(e));
      setData((d) => d ?? { items: [], total: 0, page, pageSize: 20, unhandled: 0 });
    }
  }, [kind, handled, page]);

  useEffect(() => { if (role === 'admin') void load(); }, [role, load]);

  async function markHandled(id: number) {
    setBusyId(id); setError('');
    try { await api.adminFeedbackHandled(id); await load(); } catch (e) { setError(actionErrorMessage(e)); }
    finally { setBusyId(null); }
  }

  const back = <div className="row" style={{ gap: 8 }}><Link to="/installningar" className="icon-btn plain" aria-label="Tillbaka"><Back /></Link><h1 className="title">Feedback</h1></div>;

  if (role !== undefined && role !== 'admin' || forbidden) return (
    <main className="screen">
      {back}
      <div className="center">
        <div className="notice" role="alert" data-testid="admin-forbidden">Den här sidan är bara för administratörer. Du har inte behörighet att se den.</div>
        <Link to="/" className="btn-primary" style={{ maxWidth: 240 }}>Till startsidan</Link>
      </div>
    </main>
  );

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  return (
    <main className="screen" style={{ gap: 14 }}>
      {back}
      <AdminTabs current="feedback" />
      <div className="seg two" role="group" aria-label="Visa feedback">
        <button aria-pressed={!handled} onClick={() => { setHandled(false); setPage(1); }}>Nya{data ? ` (${data.unhandled})` : ''}</button>
        <button aria-pressed={handled} onClick={() => { setHandled(true); setPage(1); }}>Hanterade</button>
      </div>
      <div className="fb-admin-filter" role="group" aria-label="Sort">
        <button className="btn-chip" aria-pressed={kind === null} onClick={() => { setKind(null); setPage(1); }}>Alla</button>
        {FEEDBACK_KINDS.map((k) => <button key={k.id} className="btn-chip" aria-pressed={kind === k.id} onClick={() => { setKind(k.id); setPage(1); }}>{k.label}</button>)}
      </div>
      {error && <div className="notice" role="alert">{error}</div>}
      {data === null && <div className="muted" role="status">Hämtar…</div>}
      {data !== null && data.items.length === 0 && !error && <div className="muted" data-testid="admin-empty">{handled ? 'Ingen hanterad feedback.' : 'Ingen ny feedback. Bra jobbat.'}</div>}
      <ul className="admin-list" data-testid="admin-feedback-list">
        {(data?.items ?? []).map((f) => (
          <li key={f.id} className="card admin-card" data-testid="admin-feedback">
            <div className="fb-admin-meta">
              <span className="chip">{kindLabel(f.kind)}</span>
              <span className="muted">{new Date(f.createdAt).toLocaleString('sv-SE', { dateStyle: 'medium', timeStyle: 'short' })}</span>
              {f.from && <span className="muted">från {f.from}</span>}
            </div>
            <p className="fb-admin-msg" data-testid="admin-feedback-text">{f.message}</p>
            <div className="fb-admin-meta muted">
              {f.context.route && <span>Skärm: {f.context.route}</span>}
              {f.context.build && <span>Version: {f.context.build}</span>}
              {f.context.device && <span>{f.context.device}</span>}
              {f.context.word && <span>Ord: <span lang="es">{f.context.word}</span></span>}
              {f.context.clozeId != null && <span>Mening: {f.context.clozeId}</span>}
            </div>
            {!f.handled && (
              <div className="admin-actions">
                <button className="btn-ghost" style={{ minHeight: 44 }} disabled={busyId === f.id} onClick={() => void markHandled(f.id)}>Markera som hanterad</button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {pages > 1 && (
        <div className="row" style={{ gap: 10, justifyContent: 'space-between' }}>
          <button className="btn-ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>Föregående</button>
          <span className="muted" role="status">Sida {page} av {pages}</span>
          <button className="btn-ghost" disabled={page >= pages} onClick={() => setPage(page + 1)}>Nästa</button>
        </div>
      )}
    </main>
  );
}
