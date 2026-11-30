import { useState, useSyncExternalStore } from 'react';
import { updates } from '../platform';

/**
 * "Ny version finns". Laddar aldrig om av sig själv mitt i en runda: användaren väljer. Halvfärdiga rundor sparas efter varje svar
 * (lib/roundResume) och tas upp igen efter omladdningen, och osynkade svar ligger kvar i offline-kön.
 */
export function UpdateBanner() {
  const { available } = useSyncExternalStore(updates.onChange, updates.getState, updates.getState);
  const [busy, setBusy] = useState(false);
  if (!available) return null;
  return (
    <div className="verify calm" role="status" data-testid="update-banner">
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="t">Ny version av Hueco finns</div>
        <div className="d">Uppdatera när det passar. Dina framsteg och svar som väntar finns kvar.</div>
        <div className="actions">
          <button className="btn-text verify-btn" disabled={busy} onClick={() => { setBusy(true); void updates.apply().finally(() => setBusy(false)); }}>Uppdatera nu</button>
          <button className="btn-text verify-btn" onClick={() => updates.dismiss()}>Senare</button>
        </div>
      </div>
    </div>
  );
}
