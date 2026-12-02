import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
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
import { audioGate, updates } from './platform';

applyTheme(getSettings());
// Ljud låses upp av första trycket (iOS kräver gest). Ingenting spelas hörbart.
audioGate.install();
// 'prompt': en ny version laddas ned i bakgrunden men tas i bruk först när användaren väljer (ingen omladdning mitt i en runda).
const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() { updates.markAvailable(updateSW); },
  onRegisteredSW(_url, registration) { updates.setRegistration(registration); }
});
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
