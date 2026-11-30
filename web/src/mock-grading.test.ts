import { describe, expect, it } from 'vitest';
// @ts-expect-error mocken är vanlig .mjs utan typer
import { grade, gradeDictation, rate, wordsOf } from '../dev-mock/grading.mjs';
import { gradingCases as cases } from './lib/gradingCases';

/**
 * Mockens rättning (dev-mock/grading.mjs) körs mot samma delade fall som servern och klienten. Mocken driver e2e-skripten,
 * så om den glider från servern testar e2e fel sak.
 */
describe('mockens rättning speglar servern (delade fall)', () => {
  it.each(cases.map((c) => [c.name, c] as const))('%s', (_n, c) => {
    let verdict: string, lenient: boolean, meaningChanged: boolean, alternative: string | null, rating: string;
    if (c.mode === 'dictate') {
      const g = gradeDictation(c.given, c.reference, 0, 0, c.accents);
      verdict = g.verdict; lenient = g.lenient; meaningChanged = g.meaningChanged; alternative = null;
      rating = rate(verdict, 'dictate', c.elapsedMs, c.hint, Math.max(1, g.refWords), lenient);
    } else {
      const g = grade(c.given, c.expected, c.mode, c.reference ?? undefined, { accents: c.accents, known: new Set(c.known), alternatives: c.mode === 'choice' ? [] : c.alternatives, accentsMatter: c.accentsMatter === true });
      verdict = g.verdict; lenient = g.lenient; meaningChanged = g.meaningChanged; alternative = g.alternative;
      rating = rate(verdict, c.mode, c.elapsedMs, c.hint, Math.max(1, wordsOf(c.given).length), lenient);
    }
    expect(verdict).toBe(c.verdict);
    expect(rating).toBe(c.rating);
    if (c.verdict === 'accent') { expect(lenient).toBe(c.lenient); expect(meaningChanged).toBe(c.meaningChanged); }
    if (c.verdict === 'alternative') expect(alternative).toBe(c.alternative);
  });
});
