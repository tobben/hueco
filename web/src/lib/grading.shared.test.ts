import { describe, expect, it } from 'vitest';
import { deriveRating, gradeAnswerFull, words } from './grading';
import { gradeDictation } from './dictation';
import { gradingCases, type GradingCase } from './gradingCases';
import type { Rating, Verdict } from './types';

/**
 * Samma fall som servern (tests/Cloze.Tests/Core/GradingSharedCasesTests.cs) och mocken (src/mock-grading.test.ts):
 * stavfel, andra ord, accentlägen, betydelsepar och alternativ ska ge samma verdict och betyg överallt.
 */
const cases = gradingCases;
type Case = GradingCase;

/** Klientens rättning av ett delat fall. Klienten har ordlistan som `known` och (i testet, men aldrig i appen) alternativen. */
export function gradeCase(c: Case): { verdict: Verdict; lenient: boolean; meaningChanged: boolean; alternative: string | null; rating: Rating } {
  if (c.mode === 'dictate') {
    const g = gradeDictation(c.given, c.reference!, 0, 0, c.accents);
    return { verdict: g.verdict, lenient: g.lenient, meaningChanged: g.accentChangesMeaning, alternative: null, rating: deriveRating(g.verdict, 'dictate', c.elapsedMs, c.hint, Math.max(1, g.refWords), g.lenient) };
  }
  const g = gradeAnswerFull(c.given, c.expected, c.mode, c.reference ?? undefined, { accents: c.accents, known: c.known, alternatives: c.mode === 'choice' ? [] : c.alternatives, accentsMatter: c.accentsMatter === true });
  return { verdict: g.verdict, lenient: g.lenient, meaningChanged: g.meaningChanged, alternative: g.alternative, rating: deriveRating(g.verdict, c.mode, c.elapsedMs, c.hint, Math.max(1, words(c.given).length), g.lenient) };
}

describe('klientens rättning speglar servern (delade fall)', () => {
  it('har minst 60 gemensamma fall', () => { expect(cases.length).toBeGreaterThanOrEqual(60); });

  it.each(cases.map((c) => [c.name, c] as const))('%s', (_n, c) => {
    const got = gradeCase(c);
    expect(got.verdict).toBe(c.verdict);
    expect(got.rating).toBe(c.rating);
    // Detaljerna betyder bara något för respektive verdict.
    if (c.verdict === 'accent') {
      expect(got.lenient).toBe(c.lenient);
      expect(got.meaningChanged).toBe(c.meaningChanged);
    }
    if (c.verdict === 'alternative') expect(got.alternative).toBe(c.alternative);
  });
});
