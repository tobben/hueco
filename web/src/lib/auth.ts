import { useSyncExternalStore } from 'react';
import { kv } from '../platform';
import type { AuthResponse, Me, User } from './types';

/**
 * Inloggningstillstånd: tokens, användaren och kontoprofilen (`GET /me`).
 * Sparas via plattformsadaptern så att man förblir inloggad efter omstart, och så att en native-app kan
 * byta ut lagringen mot något säkrare (Keychain/Keystore) utan att koden ändras.
 */
export interface AuthState {
  accessToken: string;
  expiresAt: string;
  refreshToken: string;
  user: User | null;
  me: Me | null;
}

const KEY = 'hueco.auth';
const EMPTY: AuthState = { accessToken: '', expiresAt: '', refreshToken: '', user: null, me: null };

function load(): AuthState {
  try {
    const raw = kv.get(KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<AuthState>;
      if (typeof p.refreshToken === 'string' && p.user && typeof p.user.id === 'string') {
        return { ...EMPTY, ...p } as AuthState;
      }
    }
  } catch {
    /* trasig lagring: börja om utloggad */
  }
  return { ...EMPTY };
}

let state: AuthState = load();
/** Sant efter ett medvetet "Logga ut" eller radering: nästa inloggning ska då börja på Hem, inte där man var. */
let explicitSignOut = false;
const listeners = new Set<() => void>();

function commit(next: AuthState) {
  state = next;
  try {
    if (next.user) kv.set(KEY, JSON.stringify(next));
    else kv.remove(KEY);
  } catch {
    /* ignorera */
  }
  listeners.forEach((l) => l());
}

export function getAuth(): AuthState {
  return state;
}

export function isLoggedIn(): boolean {
  return !!state.user && !!state.refreshToken;
}

/** Sparar ett svar från register, login eller refresh. Behåller kontoprofilen om det är samma användare. */
export function setTokens(r: AuthResponse) {
  explicitSignOut = false;
  const same = state.user?.id === r.user.id;
  commit({
    accessToken: r.accessToken,
    expiresAt: r.expiresAt,
    refreshToken: r.refreshToken,
    user: r.user,
    me: same ? state.me : null
  });
}

export function setMe(me: Me) {
  if (state.user?.id !== me.id) return;
  commit({ ...state, me, user: { id: me.id, email: me.email, displayName: me.displayName, role: me.role } });
}

/** Rensar inloggningen, till exempel när servern nekar förnyelse (sessionen har gått ut). Man hamnar sedan tillbaka där man var efter inloggning. */
export function clearAuth() {
  commit({ ...EMPTY });
}

/** Medveten utloggning (Logga ut, Logga ut överallt, radera konto). Nästa inloggning börjar på Hem. */
export function signOut() {
  explicitSignOut = true;
  clearAuth();
}

/** Dit man ska skickas efter inloggning: sidan man ville till, eller Hem efter en medveten utloggning. */
export function returnPathAfterLogin(requested: string): string {
  return explicitSignOut ? '/' : requested;
}

/** Kurs som innehållsanrop gäller för (`?course=`). Okänd tills `/me` har hämtats. */
export function getActiveCourseId(): number | undefined {
  return state.me?.activeCourseId ?? undefined;
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useAuth(): AuthState {
  return useSyncExternalStore(subscribe, getAuth, getAuth);
}
