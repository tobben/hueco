import { api, ApiError } from '../api';
import { kv } from '../platform';
import { thousands } from './format';
import { lookupParam } from './words';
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

/**
 * Ett uppslag, eller att ordet inte gick att slå upp. `unknown` har serverns vänliga svar (hint och förslag) i `data`; det saknas bara när en äldre server
 * svarade 404 unknown_word. Ett namn, ett tal och en sammandragning är `found` (servern säger vad det är i `data.kind`).
 */
export type LookupResult = { kind: 'found'; data: Lookup } | { kind: 'unknown'; data?: Lookup };

const cache = new Map<string, LookupResult>();

/**
 * Slår upp ett ord. `start`: ordet börjar en mening (en stor bokstav säger då inget om namn, ADR 0023). Svar (även "finns inte") kommer ihåg under
 * sessionen så att ett ord inte slås upp två gånger. Kastar vid nät- och serverfel, som aldrig cachas.
 */
export async function lookupWord(word: string, start = false): Promise<LookupResult> {
  const param = lookupParam(word);
  const key = param === param.toLocaleLowerCase('es') ? param : `${param}|${start ? 1 : 0}`;
  const hit = cache.get(key);
  if (hit) return hit;
  try {
    const data = await api.lookup(param, start);
    const result: LookupResult = data.found === false ? { kind: 'unknown', data } : { kind: 'found', data };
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

/** Vad arket visar för ett svar (ADR 0023). Ren funktion, så att den vänliga vyn går att prova utan webbläsare. */
export type SheetView =
  | { type: 'entry'; data: Lookup; save: boolean }
  | { type: 'special'; label: 'Tal' | 'Namn'; note: string | null; title: string }
  | { type: 'unknown'; title: string; hint: string; suggestions: string[]; canReport: boolean; wiktionary: true };

const DEFAULT_HINT = 'Kontrollera stavningen, eller prova ordets grundform. Det kan vara ett namn eller ett ovanligt ord.';

/**
 * Ett okänt ord är aldrig en återvändsgränd: rubrik, tips, högst fyra förslag och (när uppslaget hör till en mening) möjlighet att rapportera ordet.
 * En äldre server (404 unknown_word utan data) ger standardtipset och inga förslag. Länken till Wiktionary finns alltid.
 */
export function sheetView(result: LookupResult, shown: string, canReport: boolean): SheetView {
  if (result.kind === 'unknown') {
    return {
      type: 'unknown', title: unknownTitle(shown), hint: result.data?.hint?.trim() || DEFAULT_HINT,
      suggestions: [...new Set(result.data?.suggestions ?? [])].filter((x) => x !== shown).slice(0, 4), canReport, wiktionary: true
    };
  }
  const d = result.data;
  if (d.kind === 'number') return { type: 'special', label: 'Tal', note: d.note, title: shown };
  if (d.kind === 'name') return { type: 'special', label: 'Namn', note: d.note, title: d.lemma || shown };
  return { type: 'entry', data: d, save: d.kind !== 'contraction' };
}

/** Rubriken för ett ord som inte gick att slå upp. */
export function unknownTitle(word: string): string {
  return `Hittar inte ”${word}”.`;
}

/** Sammansatta ord (dímelo, del): delarna som en rad, "di + me + lo". */
export function partsLine(parts: { form: string }[] | null | undefined): string | null {
  return parts && parts.length > 0 ? parts.map((p) => p.form).join(' + ') : null;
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
