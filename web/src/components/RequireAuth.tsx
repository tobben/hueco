import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { returnPathAfterLogin, useAuth } from '../lib/auth';

/** Skyddar en rutt: utloggade skickas till inloggningen och tillbaka hit efteråt. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const loc = useLocation();
  if (!auth.user) return <Navigate to="/logga-in" replace state={{ from: returnPathAfterLogin(loc.pathname + loc.search) }} />;
  return <>{children}</>;
}
