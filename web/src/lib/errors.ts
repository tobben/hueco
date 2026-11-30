/**
 * Dina vanligaste fel (ADR 0015): texter och små hjälpare för avsnittet i Statistik. Ren logik utan React, så att den testas i vitest.
 * Namn och förklaringar av felklasserna kommer från servern (`/stats/errors`); här bara det som är klientens: meningar om antal, skärmläsartext,
 * vilket läge "Träna det här" startar i och stapelns bredd.
 */
import type { ErrorExample, ErrorKindStat, Mode } from './types';

/** Så många fel krävs innan något visas. Servern skickar värdet (`minErrors`); detta är reserven för tomt läge när svaret saknas. */
export const MIN_ERRORS = 10;

/** "1 fel" / "12 fel" (samma ord i singular och plural). */
export const errorCount = (n: number): string => `${n} fel`;

/** Raden under klassens namn, i text och inte bara som stapel: "12 fel · 34 % av dina fel". */
export function kindSummary(k: Pick<ErrorKindStat, 'count' | 'sharePct'>): string {
  return `${errorCount(k.count)} · ${k.sharePct} % av dina fel`;
}

/** Stapelns bredd i procent: andelen, men minst 2 % så att en liten klass syns som en stapel. */
export const barWidth = (sharePct: number): number => Math.min(100, Math.max(2, sharePct));

/** Meningen med luckan som en rad, till exempel `Ella ___ rápido.` (luckan som tre understreck). */
export const exampleSentence = (e: Pick<ErrorExample, 'before' | 'after'>): string => `${e.before}___${e.after}`.replace(/\s+/g, ' ').trim();

/** Tomt läge: förklarar kravet och hur många som hittills räknats. */
export function emptyText(total: number, minErrors: number, days: number): string {
  const sofar = total === 0 ? 'Inga fel har räknats än.' : `Hittills ${errorCount(total)}.`;
  return `Här visas dina vanligaste fel när du har gjort minst ${minErrors} fel de senaste ${days} dagarna. ${sofar} Felen sorteras i grupper som accent, stavfel och fel böjning. Svar från före den här funktionen räknas inte.`;
}

/**
 * Läget "Träna det här" startar i. Accent- och stavfel övas bara genom att skriva (Flerval visar rätt stavning), så de startar i Skriv;
 * övriga följer användarens vanliga läge, men Lyssna och Diktamen ger meningar utan att fånga felet och ersätts av Skriv.
 */
export function trainMode(kind: string, preferred: Mode): Mode {
  if (kind === 'accent' || kind === 'typo') return 'type';
  return preferred === 'choice' || preferred === 'type' ? preferred : 'type';
}
