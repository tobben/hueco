import { createStore, del, get, keys, set } from 'idb-keyval';

/**
 * Lagring. Allt som rör webbläsarens lagring går hit så att en native-app kan byta implementation
 * (till exempel Capacitor Preferences och SQLite) utan att resten av koden ändras.
 *
 * iOS-robusthet: Safari kan neka skrivning (privat läge, QuotaExceededError, IndexedDB som tappar anslutningen när appen
 * suspenderats). Då degraderar lagret till minnet i stället för att kasta, och `storageHealth` berättar det så att appen
 * kan varna ("dina svar sparas bara tills du stänger appen") i stället för att tappa data tyst.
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
  /** Sparar. Returnerar true om värdet är varaktigt lagrat, false om det bara ligger i minnet (lagringen nekade). Kastar aldrig. */
  set(key: string, value: unknown): Promise<boolean>;
  del(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

export interface AsyncStoreOptions {
  /** Anropas vid QuotaExceeded, innan ett andra försök: frigör utrymme (till exempel cachade rundor). */
  onQuotaExceeded?: () => Promise<void>;
}

// ---------- hälsa ----------

export interface StorageHealth {
  /** Sparas inställningar och inloggning varaktigt? False = bara i minnet (privat läge, full lagring). */
  kvDurable: boolean;
  /** Sparas offline-kö och cache varaktigt i IndexedDB? */
  asyncDurable: boolean;
  /** Antal poster som just nu bara finns i minnet och försvinner om appen stängs. */
  volatileAsyncItems: number;
}

let health: StorageHealth = { kvDurable: true, asyncDurable: true, volatileAsyncItems: 0 };
const healthListeners = new Set<() => void>();

function setHealth(patch: Partial<StorageHealth>) {
  const next = { ...health, ...patch };
  if (next.kvDurable === health.kvDurable && next.asyncDurable === health.asyncDurable && next.volatileAsyncItems === health.volatileAsyncItems) return;
  health = next; // ny identitet bara vid verklig ändring (passar useSyncExternalStore)
  healthListeners.forEach((l) => l());
}

export const storageHealth = {
  get: (): StorageHealth => health,
  onChange(fn: () => void): () => void {
    healthListeners.add(fn);
    return () => healthListeners.delete(fn);
  },
  /** Bara för tester. */
  reset() {
    memory.clear();
    volatileCounts.clear();
    setHealth({ kvDurable: true, asyncDurable: true, volatileAsyncItems: 0 });
  }
};

export function isQuotaError(e: unknown): boolean {
  const x = e as { name?: string; code?: number } | null;
  return !!x && (x.name === 'QuotaExceededError' || x.name === 'NS_ERROR_DOM_QUOTA_REACHED' || x.code === 22 || x.code === 1014);
}

// ---------- kv ----------

/** Nycklar vars senaste skrivning inte kom till localStorage. Läses före localStorage så att man aldrig ser ett äldre värde. */
const memory = new Map<string, string>();

function ls(): Storage | null {
  try {
    const s = (globalThis as { localStorage?: Storage }).localStorage;
    return s ?? null;
  } catch {
    return null; // åtkomst nekad (privat läge, blockerad lagring)
  }
}

export const kv: KeyValueStore = {
  get(key) {
    if (memory.has(key)) return memory.get(key) ?? null;
    try {
      const s = ls();
      if (s) return s.getItem(key);
    } catch {
      /* ingen läsning möjlig */
    }
    return null;
  },
  set(key, value) {
    try {
      const s = ls();
      if (s) {
        s.setItem(key, value);
        memory.delete(key); // lyckades: localStorage är sanningen igen
        if (memory.size === 0) setHealth({ kvDurable: true });
        return;
      }
    } catch {
      /* QuotaExceeded eller nekad åtkomst: använd minnet */
    }
    memory.set(key, value);
    setHealth({ kvDurable: false });
  },
  remove(key) {
    try {
      ls()?.removeItem(key);
    } catch {
      /* ignorera */
    }
    memory.delete(key);
    if (memory.size === 0) setHealth({ kvDurable: true });
  }
};

// ---------- asyncStore ----------

const volatileCounts = new Map<string, number>();

/** Skapar en namngiven asynkron lagring (en IndexedDB-databas med ett objektförråd). Faller tillbaka på minnet om IndexedDB nekar. */
export function asyncStore(dbName: string, storeName: string, options: AsyncStoreOptions = {}): AsyncStore {
  let store: ReturnType<typeof createStore> | undefined;
  const st = () => (store ??= createStore(dbName, storeName));
  const mem = new Map<string, unknown>();
  const id = `${dbName}/${storeName}`;
  const track = () => {
    if (mem.size) volatileCounts.set(id, mem.size); else volatileCounts.delete(id);
    let n = 0;
    for (const c of volatileCounts.values()) n += c;
    setHealth({ volatileAsyncItems: n, asyncDurable: n === 0 });
  };

  /** Safari tappar ibland anslutningen efter suspendering ("Connection to Indexed Database server lost"): öppna om en gång. */
  async function attempt<T>(fn: (s: ReturnType<typeof createStore>) => Promise<T>): Promise<T> {
    try {
      return await fn(st());
    } catch (e) {
      if (isQuotaError(e)) throw e;
      store = undefined;
      return await fn(st());
    }
  }

  return {
    async get<T>(key: string) {
      if (mem.has(key)) return mem.get(key) as T;
      try {
        return await attempt((s) => get<T>(key, s));
      } catch {
        return undefined;
      }
    },
    async set(key, value) {
      try {
        try {
          await attempt((s) => set(key, value, s));
        } catch (e) {
          if (!isQuotaError(e) || !options.onQuotaExceeded) throw e;
          await options.onQuotaExceeded();
          await attempt((s) => set(key, value, s));
        }
        if (mem.delete(key)) track();
        return true;
      } catch {
        mem.set(key, value); // bättre i minnet än inte alls: kön töms i den här sessionen
        track();
        return false;
      }
    },
    async del(key) {
      if (mem.delete(key)) track();
      try {
        await attempt((s) => del(key, s));
      } catch {
        /* inget att radera om lagringen inte går att nå */
      }
    },
    async keys() {
      let stored: string[] = [];
      try {
        stored = (await attempt((s) => keys<string>(s))).map(String);
      } catch {
        /* bara minnet */
      }
      return [...new Set([...stored, ...mem.keys()])];
    }
  };
}
