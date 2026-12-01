import { describe, expect, it } from 'vitest';
import { FIRST_ROUND_PATH, FIRST_ROUND_SIZE, isFirstRun } from './firstRun';

const s = (o: { total?: number; streak?: number; learned?: number; reviewed?: number } = {}) => ({
  points: { total: o.total ?? 0, today: 0, week: 0 }, streak: o.streak ?? 0, learnedLemmas: o.learned ?? 0, today: { reviewed: o.reviewed ?? 0, dueRemaining: 0, newRemaining: 20 }
}) as unknown as Parameters<typeof isFirstRun>[0];

describe('förstagångsflödet', () => {
  it('ett helt nytt konto är i förstagångsläge', () => expect(isFirstRun(s())).toBe(true));
  it('allt som visar att något är besvarat avslutar det', () => {
    expect(isFirstRun(s({ total: 4 }))).toBe(false);
    expect(isFirstRun(s({ streak: 1 }))).toBe(false);
    expect(isFirstRun(s({ learned: 1 }))).toBe(false);
    expect(isFirstRun(s({ reviewed: 1 }))).toBe(false);
  });
  it('första rundan är kort och i Flerval', () => {
    expect(FIRST_ROUND_SIZE).toBeLessThanOrEqual(5);
    expect(FIRST_ROUND_PATH).toContain('/runda/choice');
  });
});
