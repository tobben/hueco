import { describe, expect, it } from 'vitest';
// @ts-expect-error mocken är vanlig .mjs utan typer
import { classifyError, compareMorph, ERROR_KINDS, grade, norm } from '../dev-mock/grading.mjs';
import { errorCases } from './lib/errorCases';

/**
 * Mockens felklassificering (dev-mock/grading.mjs) körs mot samma delade fall som servern (ErrorClassifierTests, tests/shared/error-cases.json).
 * Mocken driver e2e-skripten för "Dina vanligaste fel": glider den från servern testar e2e fel sak.
 */
describe('mockens felklasser speglar servern (delade fall)', () => {
  it('fallen är många nog och täcker alla klasser', () => {
    expect(errorCases.length).toBeGreaterThanOrEqual(40);
    const kinds = new Set(errorCases.map((c) => c.kind));
    for (const [k] of ERROR_KINDS as [string][]) expect(kinds.has(k), `klassen ${k} saknar delat fall`).toBe(true);
    expect(kinds.has(null)).toBe(true);
  });

  it.each(errorCases.map((c) => [c.name, c] as const))('%s', (_n, c) => {
    const known = new Set(c.known.map((w) => norm(w)));
    const g = grade(c.given, c.expected, c.mode, c.expected, { accents: c.accents, known, alternatives: c.mode === 'choice' ? [] : c.alternatives, accentsMatter: c.accentsMatter });
    const kind = classifyError(c.mode, g.verdict, c.given, c.expected, {
      lemma: c.lemma, morph: c.morph, grammarTag: c.grammarTag,
      givenKnown: c.mode === 'choice' || (c.given != null && known.has(norm(c.given))), forms: c.forms
    });
    expect(kind).toBe(c.kind);
  });

  it('compareMorph: tempus före person, saknad böjning ger ingenting', () => {
    expect(compareMorph('Mood=Ind|Tense=Pres|Person=3|Number=Sing', 'Mood=Ind|Tense=Past|Person=1|Number=Plur')).toBe('tense');
    expect(compareMorph('Mood=Ind|Tense=Pres|Person=3|Number=Sing', 'Mood=Ind|Tense=Pres|Person=1|Number=Sing')).toBe('person');
    expect(compareMorph('Mood=Ind|Tense=Imp|Person=1/3|Number=Sing', 'Mood=Ind|Tense=Imp|Person=3|Number=Sing')).toBeNull();
    expect(compareMorph(null, 'Mood=Ind')).toBeNull();
    expect(compareMorph('', '')).toBeNull();
  });
});
