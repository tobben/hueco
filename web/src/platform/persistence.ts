import { kv } from './storage';

/**
 * Beständig lagring. iOS Safari rensar all webbdata (IndexedDB, localStorage, cache) för sajter som inte besökts på ~7 dagar,
 * men inte för appar som lagts på hemskärmen. `navigator.storage.persist()` ber webbläsaren att inte rensa; Safari beviljar
 * det (iOS 17+) i praktiken bara för installerade appar. Anropet är ofarligt men kan visa en fråga i Firefox, så det görs först
 * när det finns något värdefullt att skydda (ett köat svar) eller appen redan är installerad.
 */
export type PersistResult = 'granted' | 'denied' | 'unsupported';

interface StorageManagerLike {
  persist?: () => Promise<boolean>;
  persisted?: () => Promise<boolean>;
  estimate?: () => Promise<{ usage?: number; quota?: number }>;
}

const ASKED_KEY = 'hueco.persist.asked';

function manager(): StorageManagerLike | undefined {
  try {
    return (globalThis as { navigator?: { storage?: StorageManagerLike } }).navigator?.storage;
  } catch {
    return undefined;
  }
}

let inflight: Promise<PersistResult> | null = null;

export const persistence = {
  supported: (): boolean => typeof manager()?.persist === 'function',

  /** Är lagringen redan markerad som beständig? */
  async isPersisted(): Promise<boolean> {
    try {
      return (await manager()?.persisted?.()) === true;
    } catch {
      return false;
    }
  },

  /**
   * Ber om beständig lagring. Frågar högst en gång per session när svaret var ja, och högst en gång per dygn annars
   * (Safari svarar nej direkt utan fråga, så en omprövning efter installation är billig).
   */
  request(now: number = Date.now()): Promise<PersistResult> {
    const m = manager();
    if (!m?.persist) return Promise.resolve('unsupported');
    if (inflight) return inflight;
    const last = Number(kv.get(ASKED_KEY) ?? 0);
    inflight = (async () => {
      try {
        if (await m.persisted?.()) return 'granted';
        if (last && now - last < 24 * 3600 * 1000 && now >= last) return 'denied';
        kv.set(ASKED_KEY, String(now));
        return (await m.persist!()) ? 'granted' : 'denied';
      } catch {
        return 'unsupported';
      } finally {
        setTimeout(() => { inflight = null; }, 0);
      }
    })();
    return inflight;
  },

  /** Använd och tillgänglig lagring i byte, om webbläsaren berättar. */
  async estimate(): Promise<{ usage: number; quota: number } | null> {
    try {
      const e = await manager()?.estimate?.();
      return e && typeof e.quota === 'number' ? { usage: e.usage ?? 0, quota: e.quota } : null;
    } catch {
      return null;
    }
  }
};
