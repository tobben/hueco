import { useEffect, useState } from 'react';
import { install, isStandalone, isTouchMac, platformName, userAgent } from '../platform';
import { dismiss, installKind, isDismissed } from '../lib/installHint';
import { Home } from './Icons';

/**
 * Diskret tips om att lägga appen på hemskärmen (PWA). Visas bara när det går att göra något åt det, och försvinner när appen är
 * installerad eller tipset avfärdats. På iPhone finns ingen installationsknapp, så där beskrivs stegen i Safari.
 */
export function InstallHint() {
  const [, force] = useState(0);
  const [hidden, setHidden] = useState(isDismissed());
  const [busy, setBusy] = useState(false);
  useEffect(() => install.onChange(() => force((n) => n + 1)), []);

  const kind = hidden ? null : installKind({
    userAgent: userAgent(), touchMac: isTouchMac(), standalone: isStandalone(), isWeb: platformName() === 'web', canPrompt: install.canPrompt(),
  });
  if (!kind) return null;

  const close = () => { dismiss(); setHidden(true); };
  async function doInstall() {
    setBusy(true);
    const outcome = await install.prompt();
    setBusy(false);
    if (outcome === 'accepted') close();
  }

  return (
    <div className="verify calm" role="region" aria-label="Lägg till på hemskärmen" data-testid="install-hint">
      <Home />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="t">Lägg Hueco på hemskärmen</div>
        <div className="d">
          {kind === 'ios' && <>Tryck på <b>Dela</b> (rutan med pilen uppåt) i Safari och välj <b>Lägg till på hemskärmen</b>. Då öppnas Hueco i helskärm, som en vanlig app, och dina framsteg på enheten skyddas: Safari rensar annars data för sajter som inte öppnats på en vecka.</>}
          {kind === 'android' && <>Öppna webbläsarens meny (<b>⋮</b>) och välj <b>Installera app</b> eller <b>Lägg till på startskärmen</b>.</>}
          {kind === 'prompt' && <>Installera Hueco så öppnas den i helskärm, som en vanlig app, och fungerar även med dåligt nät.</>}
        </div>
        <div className="actions">
          {kind === 'prompt' && <button className="btn-text verify-btn" onClick={() => void doInstall()} disabled={busy}>Installera</button>}
          <button className="btn-text verify-btn" onClick={close}>Inte nu</button>
        </div>
      </div>
    </div>
  );
}
