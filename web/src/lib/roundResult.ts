import type { ReviewResponse } from './types';

/**
 * Resultatet av ett svar i rundan, med det servern ger (poäng, behärskning efter). Klientens egen rättning känner
 * varken poäng eller nivå efter svaret, så de är `undefined` tills serverns svar kommer (och för alltid om det
 * köas offline). Då visas inget i stället för en gissning.
 */
export interface ServerOutcome {
  points?: number;
  masteryBefore: number;
  masteryAfter?: number;
}

export const MASTERY_STEPS = [25, 50, 75, 100] as const;

export function applyServerReview(masteryBefore: number, s: Pick<ReviewResponse, 'points' | 'masteryPct'>): ServerOutcome {
  return { points: s.points, masteryBefore, masteryAfter: s.masteryPct };
}

export function applyKnown(masteryBefore: number, masteryPct: number): ServerOutcome {
  // "Kan redan" ger ingen poäng.
  return { masteryBefore, masteryAfter: masteryPct };
}

export interface RoundSummary {
  points: number;
  /** Antal kort som steg i nivå. */
  levelUps: number;
  /** Antal kort vars svar ännu inte bekräftats av servern (köade offline). */
  unconfirmed: number;
}

export function summarizeRound(outcomes: ServerOutcome[]): RoundSummary {
  let points = 0;
  let levelUps = 0;
  let unconfirmed = 0;
  for (const o of outcomes) {
    if (o.masteryAfter === undefined) {
      unconfirmed++;
      continue;
    }
    points += o.points ?? 0;
    if (o.masteryAfter > o.masteryBefore) levelUps++;
  }
  return { points, levelUps, unconfirmed };
}

/** Text för skärmläsare och för den som inte ser färg: "Behärskning 50 % (upp från 25 %)". */
export function masteryText(before: number, after: number | undefined): string {
  if (after === undefined) return `Behärskning ${before} %`;
  if (after > before) return `Behärskning ${after} % (upp från ${before} %)`;
  if (after < before) return `Behärskning ${after} % (ner från ${before} %)`;
  return `Behärskning ${after} % (oförändrad)`;
}
