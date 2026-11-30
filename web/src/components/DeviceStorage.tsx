import { useEffect, useState } from 'react';
import { persistence } from '../platform';
import { useProtection, useStorageHealth } from '../lib/storageStatus';

/**
 * Status för lagringen på den här enheten, i Inställningar. Förklarar vänligt varför en installerad app skyddar framsteg på iPhone:
 * Safari rensar webbdata för sajter som inte besökts på en vecka, men inte för appar på hemskärmen.
 */
export function DeviceStorage() {
  const { level, standalone } = useProtection();
  const health = useStorageHealth();
  const [usage, setUsage] = useState<string>('');
  useEffect(() => {
    void persistence.estimate().then((e) => { if (e) setUsage(`${(e.usage / 1048576).toFixed(1)} MB av ${Math.round(e.quota / 1048576)} MB`); });
  }, []);

  return (
    <section className="sub-section" aria-labelledby="devstore-h" data-testid="device-storage">
      <h3 className="sec-title" id="devstore-h">Lagring på den här enheten</h3>
      {level === 'protected' && <p style={{ margin: 0 }}>{standalone ? 'Hueco är installerad på hemskärmen, så din data på enheten rensas inte av webbläsaren.' : 'Webbläsaren har lovat att inte rensa Hueco-data.'}</p>}
      {level === 'ios-at-risk' && <p style={{ margin: 0 }}>Safari rensar data för webbplatser som inte öppnats på en vecka. Lägg Hueco på hemskärmen (Dela, sedan Lägg till på hemskärmen) så skyddas dina framsteg och svar som väntar på synk. Dina framsteg finns också på servern.</p>}
      {level === 'at-risk' && <p style={{ margin: 0 }}>Webbläsaren kan rensa Hueco-data om enheten får ont om utrymme. Installera appen för att skydda den. Dina framsteg finns också på servern.</p>}
      {(!health.kvDurable || !health.asyncDurable) && <p style={{ margin: 0 }} role="status">Just nu sparas inget varaktigt på enheten (privat läge eller full lagring).</p>}
      {usage && <p style={{ margin: 0, opacity: 0.8 }}>Använt: {usage}.</p>}
    </section>
  );
}
