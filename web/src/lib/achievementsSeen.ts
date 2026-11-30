import { kv } from '../platform';
import type { Achievement } from './types';

/**
 * Vilka prestationer användaren redan har sett firas, per användare och kurs (bara en bekvämlighet på enheten; `kv` tål blockerad lagring).
 *
 * Servern härleder prestationerna ur historiken och minns inget om vad som visats. Därför:
 *  - Första gången på en enhet finns ingen lista. Då sparas det som redan är uppnått som "sett" utan firande (`seed`), annars skulle en
 *    gammal användare få hela samlingen firad på en gång (och en ny enhet likaså). Det sker när en runda börjar.
 *  - Efter rundan firas det som är uppnått men inte sett, och blir sett.
 *  - Vid utloggning rensas listan (`clearSeen`, se leaveAccount.ts). Nästa runda efter inloggning seedar då om, så inget gammalt firas igen.
 */
const KEY = (userId: string, courseId: number) => `hueco.achievements.seen.${userId}.${courseId}`;

/** Sett-listan, eller null om den aldrig sparats på den här enheten. */
export function getSeen(userId: string, courseId: number): Set<string> | null {
  const raw = kv.get(KEY(userId, courseId));
  if (raw === null) return null;
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? new Set(v.filter((x): x is string => typeof x === 'string')) : null;
  } catch {
    return null;
  }
}

export function setSeen(userId: string, courseId: number, ids: Iterable<string>): void {
  kv.set(KEY(userId, courseId), JSON.stringify([...new Set(ids)]));
}

export const earnedIds = (items: Achievement[]): string[] => items.filter((a) => a.earned).map((a) => a.id);

/** Före en runda: finns ingen lista än sparas det uppnådda som sett (utan firande). */
export function seedSeen(userId: string, courseId: number, items: Achievement[]): void {
  if (getSeen(userId, courseId) === null) setSeen(userId, courseId, earnedIds(items));
}

/**
 * Efter en runda: de nya (uppnådda och varken sedda eller med i rundans baslinje) som ska firas, och de markeras som sedda.
 * `baseline` är det som var uppnått när rundan började (sparas med rundan, så den följer med en återupptagen runda).
 * Saknas både sett-lista och baslinje (offline vid rundans start) seedas listan i stället och ingenting firas.
 */
export function takeNew(userId: string, courseId: number, items: Achievement[], baseline: string[] | null = null): Achievement[] {
  const seen = getSeen(userId, courseId);
  if (seen === null && baseline === null) { setSeen(userId, courseId, earnedIds(items)); return []; }
  const known = new Set([...(seen ?? []), ...(baseline ?? [])]);
  const fresh = items.filter((a) => a.earned && !known.has(a.id));
  setSeen(userId, courseId, [...known, ...fresh.map((a) => a.id)]);
  return fresh;
}

/** Rensar sett-listan för användaren, för alla angivna kurser. */
export function clearSeen(userId: string, courseIds: number[]): void {
  for (const id of courseIds) kv.remove(KEY(userId, id));
}
