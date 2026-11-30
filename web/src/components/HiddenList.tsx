import { useEffect, useState } from 'react';
import { api } from '../api';
import { actionErrorMessage } from '../lib/learning';
import type { HiddenCloze } from '../lib/types';

/** Dolda meningar med "Visa igen". Kräver nät. */
export function HiddenList() {
  const [items, setItems] = useState<HiddenCloze[] | null>(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);

  useEffect(() => {
    api.hidden().then(setItems).catch((e) => { setItems([]); setError(actionErrorMessage(e)); });
  }, []);

  async function show(id: number) {
    setBusyId(id); setError('');
    try {
      await api.unhide(id);
      setItems((l) => (l ?? []).filter((h) => h.clozeId !== id));
    } catch (e) { setError(actionErrorMessage(e)); }
    finally { setBusyId(null); }
  }

  return (
    <div className="sub-section" data-testid="hidden-list">
      <h3 className="sec-title" id="hidden-h">Dolda meningar</h3>
      {items === null && <div className="muted" role="status">Hämtar…</div>}
      {items !== null && items.length === 0 && !error && <div className="muted" style={{ fontSize: '0.8235rem' }}>Du har inte dolt några meningar.</div>}
      {items !== null && items.length > 0 && (
        <ul className="hidden-items" aria-labelledby="hidden-h">
          {items.map((h) => (
            <li key={h.clozeId}>
              <span className="serif" style={{ fontSize: '0.9412rem', lineHeight: 1.4 }}>{h.before}<b>{h.answer}</b>{h.after}</span>
              <button className="btn-ghost" style={{ minHeight: 44 }} disabled={busyId === h.clozeId} onClick={() => void show(h.clozeId)}
                aria-label={`Visa igen: ${h.before}${h.answer}${h.after}`}>Visa igen</button>
            </li>
          ))}
        </ul>
      )}
      {error && <div className="notice" role="alert">{error}</div>}
    </div>
  );
}
