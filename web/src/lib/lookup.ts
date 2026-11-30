import { api, ApiError } from '../api';
import { kv } from '../platform';
import { thousands } from './format';
import { lookupKey } from './words';
import type { Lookup } from './types';

/** Så här många av de vanligaste orden räknas. Utanför det är ett ord "ovanligt" i vår lista. */
export const COMMON_WORDS = 20000;

const POS: Record<string, string> = {
  noun: 'substantiv', verb: 'verb', adj: 'adjektiv', adv: 'adverb', prep: 'preposition', pron: 'pronomen', conj: 'konjunktion',
  det: 'determinativ', art: 'artikel', num: 'räkneord', interj: 'interjektion', contraction: 'sammandragning', part: 'particip',
  particle: 'partikel', prop: 'egennamn', phrase: 'fras'
};

/** Ordklass på svenska ur ordbokens nyckel. Okänd nyckel visas som den är (aldrig tomt). */
export function dictPosLabel(key: string): string {
  return POS[key] ?? key;
}

const GENDER: Record<string, string> = { m: 'maskulinum', f: 'femininum', mf: 'maskulinum eller femininum', n: 'neutrum' };

export function genderLabel(g: string | null): string | null {
  return g ? (GENDER[g] ?? null) : null;
}

/** "substantiv · femininum", "verb". */
export function posLine(pos: string, gender: string | null): string {
  const g = genderLabel(gender);
  return g ? `${dictPosLabel(pos)} · ${g}` : dictPosLabel(pos);
}

/** "Vanligaste ord nr 250", eller att ordet är ovanligt när det saknas i topp 20 000. */
export function rankText(rank: number | null): string {
  return rank === null ? `Ovanligt ord (utanför de ${thousands(COMMON_WORDS)} vanligaste)` : `Vanligaste ord nr ${thousands(rank)}`;
}

/** Hur ordet hänger ihop med grundformen: ordbokens egen relation ("plural av casa") eller en allmän ("böjd form av vivir"). Null om ordet är grundformen. */
export function inflectionText(r: Pick<Lookup, 'inflectedFrom' | 'relation'>): string | null {
  if (!r.inflectedFrom) return null;
  return r.relation ?? `böjd form av ${r.inflectedFrom}`;
}

/** Begripligt fel på svenska. Aldrig serverns råtext eller en statuskod. */
export function lookupErrorMessage(e: unknown): { text: string; retry: boolean } {
  if (e instanceof ApiError) {
    if (e.network) return { text: 'Kan inte slå upp just nu. Ordslagning kräver nät.', retry: true };
    if (e.status === 404 && e.code === 'unknown_word') return { text: 'Det här ordet finns inte i ordboken.', retry: false };
    if (e.status === 429) return { text: 'Du slår upp för snabbt. Vänta en stund och försök igen.', retry: true };
    if (e.status === 401) return { text: 'Din session har gått ut. Logga in igen för att slå upp ord.', retry: false };
  }
  return { text: 'Kan inte slå upp just nu. Försök igen om en stund.', retry: true };
}

/** Ett uppslag eller att ordet inte finns. Fel (nät, gräns) cachas aldrig. */
export type LookupResult = { kind: 'found'; data: Lookup } | { kind: 'unknown' };

const cache = new Map<string, LookupResult>();

/** Slår upp ett ord. Svar (även "finns inte") kommer ihåg under sessionen så att ett ord inte slås upp två gånger. Kastar vid nät- och serverfel. */
export async function lookupWord(word: string): Promise<LookupResult> {
  const key = lookupKey(word);
  const hit = cache.get(key);
  if (hit) return hit;
  try {
    const result: LookupResult = { kind: 'found', data: await api.lookup(key) };
    cache.set(key, result);
    return result;
  } catch (e) {
    if (e instanceof ApiError && e.status === 404 && e.code === 'unknown_word') {
      cache.set(key, { kind: 'unknown' });
      return { kind: 'unknown' };
    }
    throw e;
  }
}

/** Töm minnet (vid utloggning och i tester). */
export function clearLookupCache(): void {
  cache.clear();
}

const MODE_KEY = 'hueco.lookupMode';

/** "Slå upp ord"-läget (stora tryckytor) är ett val per enhet. */
export function loadLookupMode(): boolean {
  return kv.get(MODE_KEY) === '1';   // kv faller tillbaka på minnet om lagringen är blockerad: valet gäller då bara den här visningen
}

export function saveLookupMode(on: boolean): void {
  kv.set(MODE_KEY, on ? '1' : '0');
}
