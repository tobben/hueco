import { getActiveCourseId, getAuth } from './auth';
import type { UserWord } from './types';

/**
 * Minnescache över vilka grundformer användaren har sparat (Mina ord), per användare och kurs. Ordbladet frågar "är det här ordet sparat?"
 * varje gång det öppnas; utan cachen hämtades hela listan (upp till ~85 KB) varje gång. Cachen lever bara i minnet (en omladdning hämtar om)
 * och har en kort livslängd ifall ordlistan ändras från en annan enhet. Spara och ta bort uppdaterar den direkt (api.ts), och Mina ord-skärmen
 * fyller den med listan den ändå hämtat.
 */
export const SAVED_WORDS_TTL_MS = 5 * 60_000;

interface Entry { at: number; lemmas: Set<string> }

const cache = new Map<string, Entry>();
const inflight = new Map<string, Promise<Entry>>();

const norm = (s: string) => s.normalize('NFC').toLowerCase();
const keyOf = () => `${getAuth().user?.id ?? ''}:${getActiveCourseId() ?? 0}`;
const fresh = (e: Entry | undefined, now: number): e is Entry => !!e && now - e.at < SAVED_WORDS_TTL_MS;

/** Fyller cachen med en lista som just hämtats (Mina ord-skärmen). */
export function primeSavedWords(words: readonly Pick<UserWord, 'lemma'>[], now = Date.now()): void {
  const key = keyOf();
  inflight.delete(key);
  cache.set(key, { at: now, lemmas: new Set(words.map((w) => norm(w.lemma))) });
}

/** Ordet har sparats: uppdatera cachen om den finns (annars hämtas listan, med ordet, nästa gång). */
export function noteWordSaved(lemma: string): void {
  const key = keyOf();
  inflight.delete(key);   // en läsning som startade före ändringen kan sakna ordet
  cache.get(key)?.lemmas.add(norm(lemma));
}

export function noteWordRemoved(lemma: string): void {
  const key = keyOf();
  inflight.delete(key);
  cache.get(key)?.lemmas.delete(norm(lemma));
}

/** Tömmer allt (utloggning). */
export function clearSavedWords(): void {
  cache.clear();
  inflight.clear();
}

/**
 * Är grundformen sparad? Svarar ur cachen när den är färsk, annars hämtas listan med `load` (samtidiga frågor delar ett anrop).
 * Ett fel kastas vidare och cachas inte.
 */
export async function isWordSaved(lemma: string, load: () => Promise<{ words: readonly Pick<UserWord, 'lemma'>[] }>, now = Date.now()): Promise<boolean> {
  const key = keyOf();
  const hit = cache.get(key);
  if (fresh(hit, now)) return hit.lemmas.has(norm(lemma));
  let p = inflight.get(key);
  if (!p) {
    const mine: Promise<Entry> = load().then((r) => {
      const entry = { at: now, lemmas: new Set(r.words.map((w) => norm(w.lemma))) };
      if (inflight.get(key) === mine) { cache.set(key, entry); inflight.delete(key); }   // en ändring under hämtningen kastar svaret
      return entry;
    }, (e) => { if (inflight.get(key) === mine) inflight.delete(key); throw e; });
    inflight.set(key, mine);
    p = mine;
  }
  return (await p).lemmas.has(norm(lemma));
}
