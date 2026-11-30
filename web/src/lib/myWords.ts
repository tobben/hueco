import { ApiError } from '../api';
import { thousands } from './format';
import type { UserWord } from './types';

/** Samlingens id i `/collections` och `/session?collection=` (ADR 0014). */
export const MY_WORDS = 'mina-ord';

/** "1 mening", "12 meningar", eller att ordet saknar meningar. */
export function sentencesText(n: number): string {
  if (n <= 0) return 'Inga meningar än';
  return n === 1 ? '1 mening' : `${thousands(n)} meningar`;
}

/** Begripligt fel på svenska. Aldrig serverns råtext eller en statuskod. */
export function myWordsErrorMessage(e: unknown, what: 'save' | 'remove' | 'load' = 'save'): string {
  if (e instanceof ApiError) {
    if (e.network) return what === 'load' ? 'Kan inte hämta dina ord just nu. Det kräver nät.' : 'Kan inte spara just nu. Det kräver nät.';
    if (e.status === 409 && e.code === 'words_limit') return 'Du har sparat så många ord som får plats (500). Ta bort några i Mina ord först.';
    if (e.status === 404 && e.code === 'unknown_word') return 'Det här ordet finns inte i ordboken och kan inte sparas.';
    if (e.status === 429) return 'Du gör det för snabbt. Vänta en stund och försök igen.';
    if (e.status === 401) return 'Din session har gått ut. Logga in igen.';
  }
  return what === 'remove' ? 'Kunde inte ta bort ordet. Försök igen om en stund.' : 'Något gick fel. Försök igen om en stund.';
}

/** Om en lista sparade ord innehåller en grundform, utan hänsyn till versaler. */
export function hasLemma(words: readonly Pick<UserWord, 'lemma'>[], lemma: string): boolean {
  const l = lemma.normalize('NFC').toLowerCase();
  return words.some((w) => w.lemma.normalize('NFC').toLowerCase() === l);
}

/** Summan av meningar i listan: 0 betyder att "Träna dessa" inte har något att visa. */
export function totalSentences(words: readonly Pick<UserWord, 'sentences'>[]): number {
  return words.reduce((n, w) => n + w.sentences, 0);
}
