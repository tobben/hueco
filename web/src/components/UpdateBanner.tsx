import { useEffect, useState, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router-dom';
import { isRoundRoute, updates } from '../platform';
import { ACTIVATE_RETRY_MS, appUpdate } from '../lib/appUpdate';

/**
 * Ny version (ADR 0022). Är det säkert tas den i bruk av sig själv, utan tryck: här vid byte av sida (rundan lämnad) och med jämna
 * mellanrum (osparad text skickad). Banner syns bara medan en runda pågår, eftersom det är den enda gången en väntande version stannar kvar;
 * "Uppdatera nu" är den manuella vägen. Halvfärdiga rundor sparas efter varje svar (lib/roundResume) och osynkade svar ligger i offline-kön
 * (IndexedDB), så ingenting tappas.
 */
export function UpdateBanner() {
  const { available } = useSyncExternalStore(updates.onChange, updates.getState, updates.getState);
  const { pathname } = useLocation();
  const [busy, setBusy] = useState(false);

  // Försök ta i bruk när en version börjar vänta, vid varje sidbyte och med jämna mellanrum.
  useEffect(() => {
    if (!available) return;
    appUpdate.tryActivate();
    const t = setInterval(() => appUpdate.tryActivate(), ACTIVATE_RETRY_MS);
    return () => clearInterval(t);
  }, [available, pathname]);

  if (!available || !isRoundRoute(pathname)) return null;
  return (
    <div className="verify calm" role="status" data-testid="update-banner">
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="t">Ny version väntar: uppdateras när rundan är klar</div>
        <div className="d">Dina framsteg och svar som väntar finns kvar.</div>
        <div className="actions">
          <button className="btn-text verify-btn" disabled={busy} onClick={() => { setBusy(true); void updates.apply().finally(() => setBusy(false)); }}>Uppdatera nu</button>
        </div>
      </div>
    </div>
  );
}
