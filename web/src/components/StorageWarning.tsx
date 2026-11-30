import { storageWarning, useStorageHealth } from '../lib/storageStatus';

/**
 * Varning när enhetens lagring inte tar emot något varaktigt (Safaris privata läge, full lagring). Appen fortsätter fungera, men
 * svar som väntar på synk finns då bara i minnet: användaren ska veta det i stället för att tappa dem tyst.
 */
export function StorageWarning() {
  const health = useStorageHealth();
  const kind = storageWarning(health);
  if (!kind) return null;
  return (
    <div className="verify warn" role="alert" data-testid="storage-warning">
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="t">Din enhet kan inte spara data just nu</div>
        <div className="d">
          {kind === 'queue'
            ? <>{health.volatileAsyncItems > 0 ? `${health.volatileAsyncItems} svar väntar bara i minnet. ` : ''}Se till att ha nätet på och håll appen öppen tills de skickats. Privat surfning eller full lagring gör att Safari inte låter Hueco spara.</>
            : <>Inloggning och inställningar sparas bara tills du stänger appen. Öppna Hueco i en vanlig flik, eller lägg den på hemskärmen.</>}
        </div>
      </div>
    </div>
  );
}
