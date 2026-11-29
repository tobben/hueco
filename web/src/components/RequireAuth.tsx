import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { returnPathAfterLogin, useAuth } from '../lib/auth';
import { useEmailBlocked } from '../lib/gate';

export const VERIFY_GATE_PATH = '/bekrafta-din-epost';

/** Skyddar en rutt: utloggade skickas till inloggningen och tillbaka hit efteråt. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const loc = useLocation();
  const blocked = useEmailBlocked();
  if (!auth.user) return <Navigate to="/logga-in" replace state={{ from: returnPathAfterLogin(loc.pathname + loc.search) }} />;
  // Servern kräver bekräftad e-post: allt utom spärrskärmen är låst tills adressen är bekräftad.
  if (blocked && loc.pathname !== VERIFY_GATE_PATH) return <Navigate to={VERIFY_GATE_PATH} replace />;
  return <>{children}</>;
}
