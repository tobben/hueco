import { createStore, del, get, keys, set } from 'idb-keyval';

/**
 * Lagring. Allt som rör webbläsarens lagring går hit så att en native-app kan byta implementation
 * (till exempel Capacitor Preferences och SQLite) utan att resten av koden ändras.
 */

/** Liten synkron nyckel/värde-lagring för inställningar och tokens. */
export interface KeyValueStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

/** Asynkron lagring för större data (offline-kö, cachade rundor). */
export interface AsyncStore {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

const memory = new Map<string, string>();

function ls(): Storage | null {
  try {
    const s = (globalThis as { localStorage?: Storage }).localStorage;
    return s ?? null;
  } catch {
    return null; // åtkomst nekad (privat läge, blockerad lagring)
  }
}

/** Faller tillbaka på minnet om `localStorage` saknas eller kastar, så appen fungerar men glömmer vid omstart. */
export const kv: KeyValueStore = {
  get(key) {
    try {
      const s = ls();
      if (s) return s.getItem(key);
    } catch {
      /* använd minnet */
    }
    return memory.get(key) ?? null;
  },
  set(key, value) {
    try {
      const s = ls();
      if (s) {
        s.setItem(key, value);
        return;
      }
    } catch {
      /* använd minnet */
    }
    memory.set(key, value);
  },
  remove(key) {
    try {
      ls()?.removeItem(key);
    } catch {
      /* ignorera */
    }
    memory.delete(key);
  }
};

/** Skapar en namngiven asynkron lagring (en IndexedDB-databas med ett objektförråd). */
export function asyncStore(dbName: string, storeName: string): AsyncStore {
  let store: ReturnType<typeof createStore> | undefined;
  const st = () => (store ??= createStore(dbName, storeName));
  return {
    get: <T>(key: string) => get<T>(key, st()),
    set: (key, value) => set(key, value, st()),
    del: (key) => del(key, st()),
    keys: async () => (await keys<string>(st())).map(String)
  };
}
