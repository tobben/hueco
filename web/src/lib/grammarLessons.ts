import { kv } from '../platform';
import { getAuth } from './auth';
import data from '../data/grammarLessons.json';

/**
 * Lärarförklaringarna per grammatikspår (ADR 0026). Texterna ligger som data i `src/data/grammarLessons.json`, inte i komponenterna.
 * Spanska ord står mellan *stjärnor* (se `splitMarked` i `grammar.ts`). Ren logik utan React, så att den testas i vitest.
 */
export interface GrammarLesson {
  /** 3–6 korta rader på svenska. */
  lines: string[];
  /** Tre exempel med översättning. */
  examples: { es: string; sv: string }[];
  /** Raden "Vanligt misstag". */
  mistake: string;
}

const LESSONS = data.lessons as Record<string, GrammarLesson>;

/** Förklaringen för ett spår (`preteritum`, inte `gram-preteritum`), eller null om spåret saknar en. */
export function lessonFor(tag: string | null | undefined): GrammarLesson | null {
  return tag ? (LESSONS[tag] ?? null) : null;
}

/** Spåret (`preteritum`) för en samling (`gram-preteritum`), eller null om samlingen inte är ett grammatikspår. */
export function trackOfCollection(slug: string | null | undefined): string | null {
  return slug && slug.startsWith('gram-') ? slug.slice(5) : null;
}

export const lessonTags = (): string[] => Object.keys(LESSONS);

/** Har eleven sett förklaringen? Sparas lokalt per användare: det är en bekvämlighet (arket visas själv första gången), inget som måste bevaras. */
const seenKey = (userId: string, tag: string) => `hueco.gramLesson:${userId}:${tag}`;

export function lessonSeen(tag: string, userId: string | undefined = getAuth().user?.id): boolean {
  if (!userId) return true;
  try { return kv.get(seenKey(userId, tag)) === '1'; } catch { return true; }
}

export function markLessonSeen(tag: string, userId: string | undefined = getAuth().user?.id) {
  if (!userId) return;
  try { kv.set(seenKey(userId, tag), '1'); } catch { /* ignorera */ }
}

/**
 * Ska förklaringen visas av sig själv överst i rundan? Ja i spårets första runda: samlingen är ett grammatikspår som har en förklaring och eleven
 * har inte stängt den förut. Dagens runda och vanliga rundor har ingen vald samling och visar den aldrig. Returnerar spåret eller null.
 */
export function shouldAutoShowLesson(collection: string | null | undefined, userId: string | undefined = getAuth().user?.id): string | null {
  const tag = trackOfCollection(collection);
  if (!tag || !lessonFor(tag)) return null;
  return lessonSeen(tag, userId) ? null : tag;
}

/** Nivåerna i läroplanen, i ordning (progressionskartan i Samlingar). */
export const LEVELS = ['A2', 'B1', 'B2'] as const;
