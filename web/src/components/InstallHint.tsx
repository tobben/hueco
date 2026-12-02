import { useEffect, useState } from 'react';
import { install, isStandalone, isTouchMac, platformName, userAgent } from '../platform';
import { dismiss, installKind, isDismissed } from '../lib/installHint';
import { Icon } from '../ui';

/**
 * Kort om att lägga appen på hemskärmen (PWA). Visas bara när det går att göra något åt det, och försvinner när appen är installerad
 * eller tipset avfärdats ("Inte nu", eller krysset). På iPhone finns ingen installationsknapp, så där visas stegen i Safari som tre
 * numrerade rader med den riktiga ikonen i varje: Dela, Lägg till på hemskärmen, Lägg till.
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
    <div className="tip calm verify" role="region" aria-label="Lägg till på hemskärmen" data-testid="install-hint">
      <div className="tip-ico"><Icon name="home" /></div>
      <div className="tip-body">
        <div className="tip-t">Lägg Hueco på hemskärmen</div>
        {kind === 'ios' && (
          <>
            <ol className="steps">
              <li><span>Tryck på <b>Dela</b> i Safari</span><span className="step-ico"><Icon name="share" /></span></li>
              <li><span>Välj <b>Lägg till på hemskärmen</b></span><span className="step-ico"><Icon name="add-square" /></span></li>
              <li><span>Tryck <b>Lägg till</b></span><span className="step-ico"><Icon name="check" /></span></li>
            </ol>
            <p className="tip-why">Då öppnas Hueco som en vanlig app, och dina framsteg på enheten skyddas: Safari rensar annars data efter en veckas uppehåll.</p>
          </>
        )}
        {kind === 'android' && <div className="tip-d">Öppna webbläsarens meny (<b>⋮</b>) och välj <b>Installera app</b> eller <b>Lägg till på startskärmen</b>.</div>}
        {kind === 'prompt' && <div className="tip-d">Installera Hueco så öppnas den i helskärm, som en vanlig app, och fungerar även med dåligt nät.</div>}
        <div className="tip-actions">
          {kind === 'prompt' && <button className="btn-primary sm" onClick={() => void doInstall()} disabled={busy}>Installera</button>}
          <button className="btn-text verify-btn" onClick={close}>Inte nu</button>
        </div>
      </div>
    </div>
  );
}
