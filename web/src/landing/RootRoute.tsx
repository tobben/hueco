import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { RequireAuth } from '../components/RequireAuth';
import { useAuth } from '../lib/auth';
import { isStandalone, rootView } from './logic';

/** Landningssidan är en egen chunk: den inloggade delen av appen laddar den aldrig. */
const LandingPage = lazy(() => import('./LandingPage'));

/**
 * Rutten `/`. Inloggad: Hem (`home`, med samma inloggningsskydd och e-postspärr som förut). Utloggad besökare i webbläsaren: landningssidan.
 * Utloggad i en installerad app (standalone): direkt till inloggningen, eftersom den som redan installerat appen inte behöver övertygas.
 * `home` skickas in som element så att den här filen inte ändras när Hem laddas på annat sätt.
 */
export function RootRoute({ home }: { home: ReactNode }) {
  const loggedIn = !!useAuth().user;
  const view = rootView(loggedIn, isStandalone());
  if (view === 'home') return <RequireAuth>{home}</RequireAuth>;
  if (view === 'login') return <Navigate to="/logga-in" replace />;
  return <Suspense fallback={<div aria-hidden="true" style={{ minHeight: '100dvh' }} />}><LandingPage /></Suspense>;
}
