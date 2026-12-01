import type { Stats } from './types';

/**
 * Förstagångsflödet (ADR 0019). Ett konto utan ett enda besvarat kort (inga poäng, ingen streak, inga inlärda ord, inget svar idag)
 * ser en enkel startsida med ett stort "Börja". Allt annat (läge, samlingar, bannrar, hemskärmstips) väntar tills första rundan är klar.
 */
export const FIRST_ROUND_SIZE = 5;

export function isFirstRun(s: Pick<Stats, 'points' | 'streak' | 'learnedLemmas' | 'today'>): boolean {
  return s.points.total === 0 && s.streak === 0 && s.learnedLemmas === 0 && s.today.reviewed === 0;
}

/** Första rundan: några få meningar i Flerval (fyra alternativ, ingen tangentbordsinmatning), utan val av läge eller samling. */
export const FIRST_ROUND_PATH = '/runda/choice?first=1';
