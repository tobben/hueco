import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './fonts.css';
import './styles.css';
import './auth.css';
import './onboarding.css';
import './shell.css';
import './motion.css';
import './brand.css';
import './polish.css';
import './wide.css';
import './webkit.css';
import { applyTheme, getSettings } from './lib/settings';
import { audioGate, bootActivate, domDirty, registerServiceWorker, shouldActivateNow } from './platform';
import { appUpdate } from './lib/appUpdate';

applyTheme(getSettings());
// Ljud låses upp av första trycket (iOS kräver gest). Ingenting spelas hörbart.
audioGate.install();

// Service workern registreras med updateViaCache:'none' (platform/updates). Väntar redan en ny version från förra gången och det är säkert
// (kallstart: ingenting är pågående), tas den i bruk och sidan laddas om innan första målningen. Annars renderas appen direkt (högst 1,5 s väntan).
async function start() {
  const registered = registerServiceWorker();
  const reloading = await Promise.race([
    bootActivate((lastReloadAt) => shouldActivateNow({ route: window.location.pathname, dirty: domDirty(document), hiddenMs: Infinity, lastReloadAt })),
    new Promise<boolean>((r) => setTimeout(() => r(false), 1500))
  ]);
  if (reloading) return;
  createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
  // Kallstart: kolla efter ny version, tidigast när registreringen är klar.
  void registered.then(() => appUpdate.check(0));
}
void start();
