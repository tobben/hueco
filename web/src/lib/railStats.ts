import { useEffect, useSyncExternalStore } from 'react';
import { api } from '../api';
import { useAuth } from './auth';
import type { Stats } from './types';

/**
 * Sammanfattningen längst ner i sidomenyn (streak och nivå) på bred skärm. Den hämtas bara när menyn är en sidolist (aldrig på telefon) och delas mellan
 * skärmarna: ett kort cacheminne gör att nästa skärm visar den direkt, och Hem och Statistik lämnar sin färska statistik via `noteStats`.
 */
const TTL_MS = 30_000;
let cache: { userId: string; at: number; stats: Stats } | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function noteStats(userId: string | undefined, stats: Stats): void {
  if (!userId) return;
  cache = { userId, at: Date.now(), stats };
  emit();
}

export function clearRailStats(): void { cache = null; emit(); }

const subscribe = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };

export function useRailStats(enabled: boolean): Stats | null {
  const userId = useAuth().user?.id;
  const snap = useSyncExternalStore(subscribe, () => cache, () => null);
  useEffect(() => {
    if (!enabled || !userId) return;
    if (cache && cache.userId === userId && Date.now() - cache.at < TTL_MS) return;
    let live = true;
    api.stats().then((s) => { if (live) noteStats(userId, s); }).catch(() => undefined);
    return () => { live = false; };
  }, [enabled, userId]);
  return enabled && snap && snap.userId === userId ? snap.stats : null;
}
