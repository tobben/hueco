import { kv } from '../platform';
import type { ServerOutcome } from './roundResult';
import type { Card, Rating } from './types';

/**
 * Återuppta en avbruten runda (E1-09). På telefon avbryts man ofta mitt i en runda (app byts, fliken laddas om);
 * då fortsätter man med samma kort i stället för att få en ny runda. En sparad runda per användare, så att den kan rensas
 * vid utloggning, och den förfaller efter tre timmar eftersom korten då kan vara inaktuella.
 */
export const MAX_AGE_MS = 3 * 60 * 60 * 1000;

/** Vilken runda det gäller: samma läge, samling och fokus som när den sparades. */
export interface RoundKey {
  mode: string;
  collection: string | null;
  focus: 'hard' | null;
  /** Dagens runda (E15-05). Saknas i rundor sparade före den: då false. */
  smart?: boolean;
  /** Träna ett felmönster (`?errorKind=`, ADR 0015). Saknas i rundor sparade före felanalysen: då null. */
  errorKind?: string | null;
}

export interface SavedRound extends RoundKey {
  v: 1;
  userId: string;
  cards: Card[];
  /** Index för kortet som ska visas härnäst. */
  idx: number;
  tally: Rating[];
  outcomes: ServerOutcome[];
  /** Accentläget när rundan hämtades (saknas i rundor sparade före E15: då förlåtande). */
  accents?: 'forgiving' | 'strict';
  savedAt: number;
  /**
   * Prestationer som var uppnådda när rundan började (E6). Sparas med rundan så att en återupptagen runda jämför mot samma baslinje
   * och firar det som uppnåddes före omladdningen. Saknas i äldre sparade rundor (valfritt, då gäller `achievementsSeen` ensam).
   */
  baseline?: string[];
}

const keyFor = (userId: string) => `hueco.round.${userId}`;

export function saveRound(r: SavedRound): void {
  try {
    kv.set(keyFor(r.userId), JSON.stringify(r));
  } catch {
    /* fullt eller blockerat: då återupptas inget, appen fungerar ändå */
  }
}

export function clearRound(userId: string | undefined): void {
  if (!userId) return;
  try {
    kv.remove(keyFor(userId));
  } catch {
    /* ignorera */
  }
}

/** Den sparade rundan om den hör till användaren och nyckeln, är färsk, och har kort kvar. Annars null (och en trasig post rensas). */
export function loadRound(userId: string | undefined, key: RoundKey, now = Date.now()): SavedRound | null {
  return read(userId, key, now, true);
}

/** Som <see cref="loadRound"/> men rör aldrig det sparade: Hem tittar på om en runda väntar utan att kasta en annan rund-typs sparade runda. */
export function peekRound(userId: string | undefined, key: RoundKey, now = Date.now()): SavedRound | null {
  return read(userId, key, now, false);
}

function read(userId: string | undefined, key: RoundKey, now: number, clear: boolean): SavedRound | null {
  if (!userId) return null;
  let raw: string | null = null;
  try {
    raw = kv.get(keyFor(userId));
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const r = JSON.parse(raw) as Partial<SavedRound>;
    const valid =
      r.v === 1 &&
      r.userId === userId &&
      r.mode === key.mode &&
      (r.collection ?? null) === key.collection &&
      (r.focus ?? null) === key.focus &&
      (r.smart ?? false) === (key.smart ?? false) &&
      (r.errorKind ?? null) === (key.errorKind ?? null) &&
      Array.isArray(r.cards) &&
      Array.isArray(r.tally) &&
      Array.isArray(r.outcomes) &&
      typeof r.idx === 'number' && Number.isInteger(r.idx) && r.idx > 0 && r.idx < r.cards.length &&
      (r.baseline === undefined || (Array.isArray(r.baseline) && r.baseline.every((x) => typeof x === 'string'))) &&
      typeof r.savedAt === 'number' && now - r.savedAt >= 0 && now - r.savedAt <= MAX_AGE_MS;
    if (valid) return r as SavedRound;
  } catch {
    /* trasig JSON: rensa nedan */
  }
  if (clear) clearRound(userId);
  return null;
}
