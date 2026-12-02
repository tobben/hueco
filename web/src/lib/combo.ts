import type { Rating } from './types';

/** Antal rätt i rad längst bak i rundan (good/easy räknas som rätt; hard och again bryter raden). Kombon visas från 3 (se Round/RoundFeedback). */
export function comboOf(tally: Rating[]): number {
  let n = 0;
  for (let i = tally.length - 1; i >= 0 && (tally[i] === 'good' || tally[i] === 'easy'); i--) n++;
  return n;
}

/** Flamman tänds från tre rätt i rad. */
export const COMBO_MIN = 3;
