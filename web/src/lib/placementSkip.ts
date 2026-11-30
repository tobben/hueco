import { useSyncExternalStore } from 'react';
import { kv } from '../platform';

/**
 * "Hitta din nivå" visas högst upp på Hem tills testet är gjort eller avfärdat. Avfärdandet sparas per användare på enheten
 * (bara en bekvämlighet; `kv` tål blockerad lagring och faller då tillbaka på minnet).
 */
const KEY = (userId: string) => `hueco.placementSkipped.${userId}`;
const listeners = new Set<() => void>();

export function isPlacementSkipped(userId: string | null | undefined): boolean {
  return !!userId && kv.get(KEY(userId)) === '1';
}

export function skipPlacement(userId: string | null | undefined): void {
  if (!userId) return;
  kv.set(KEY(userId), '1');
  listeners.forEach((l) => l());
}

export function usePlacementSkipped(userId: string | null | undefined): boolean {
  return useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; },
    () => isPlacementSkipped(userId)
  );
}
