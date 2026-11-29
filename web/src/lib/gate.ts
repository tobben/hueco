import { useSyncExternalStore } from 'react';

/**
 * Spärr för obekräftad e-post. Servern svarar 403 med `code: "email_not_verified"` på allt utom profilen och kontoflödena när
 * `Auth:RequireVerifiedEmail` är på. API-klienten sätter då spärren, och `RequireAuth` skickar användaren till
 * "bekräfta din e-post"-skärmen tills profilen visar `emailVerified`.
 */
export const EMAIL_NOT_VERIFIED = 'email_not_verified';

let blocked = false;
const listeners = new Set<() => void>();

function set(v: boolean) {
  if (blocked === v) return;
  blocked = v;
  listeners.forEach((l) => l());
}

export const markEmailBlocked = () => set(true);
export const clearEmailBlock = () => set(false);
export const isEmailBlocked = () => blocked;

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useEmailBlocked(): boolean {
  return useSyncExternalStore(subscribe, isEmailBlocked, isEmailBlocked);
}
