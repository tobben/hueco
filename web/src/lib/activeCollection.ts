import { useSyncExternalStore } from 'react';
import { kv } from '../platform';
import { getAuth } from './auth';

/**
 * Vald samling ("Övar: …"). Sparas lokalt per användare och kurs, så att den inte läcker mellan konton på samma enhet.
 * Ingen vald samling (null) betyder alla samlingar.
 */
const PREFIX = 'hueco.collection';

export interface Scope {
  userId: string;
  /** null = kursen är ännu okänd (profilen är inte hämtad). */
  courseId: number | null;
}

/** Den inloggade användaren och aktiva kursen, eller null om ingen är inloggad. */
export function currentScope(): Scope | null {
  const a = getAuth();
  return a.user ? { userId: a.user.id, courseId: a.me?.activeCourseId ?? null } : null;
}

export const activeCollectionKey = (s: Scope) => `${PREFIX}:${s.userId}:${s.courseId ?? 0}`;

const listeners = new Set<() => void>();

export function getActiveCollection(scope: Scope | null = currentScope()): string | null {
  if (!scope) return null;
  try {
    return kv.get(activeCollectionKey(scope)) || null;
  } catch {
    return null;
  }
}

export function setActiveCollection(slug: string | null, scope: Scope | null = currentScope()) {
  if (!scope) return;
  try {
    if (slug) kv.set(activeCollectionKey(scope), slug);
    else kv.remove(activeCollectionKey(scope));
  } catch {
    /* ignorera */
  }
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

/** Vald samling för den inloggade användaren och aktiva kursen. Komponenten bör även följa `useAuth()` så att den uppdateras vid kontobyte. */
export function useActiveCollection(): string | null {
  return useSyncExternalStore(subscribe, () => getActiveCollection(), () => null);
}

/** Söksträng för en runda: `?collection=slug`, `focus=hard` (extra övning på svåra ord), `smart` (Dagens runda) eller `errorKind=slug` (träna ett felmönster, ADR 0015), eller tom. */
export function roundQuery(collection: string | null | undefined, extra?: { focus?: 'hard'; smart?: boolean; errorKind?: string }): string {
  // Dagens runda väljer själv vad som övas: samling och fokus hör inte till den.
  if (extra?.smart) return '?smart=1';
  const parts: string[] = [];
  if (collection) parts.push(`collection=${encodeURIComponent(collection)}`);
  if (extra?.focus) parts.push(`focus=${extra.focus}`);
  if (extra?.errorKind) parts.push(`errorKind=${encodeURIComponent(extra.errorKind)}`);
  const s = parts.join('&');
  return s ? `?${s}` : '';
}
