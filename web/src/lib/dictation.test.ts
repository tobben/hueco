import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { deriveDictationRating, dictationHint, gradeDictation } from './dictation';
import { deriveRating, fastBelowMs, slowAfterMs } from './grading';

interface Case { name: string; reference: string; target: string; given: string | null; verdict: string; matches: string; targetMatch: string | null }

/** Samma fall som servern (tests/Cloze.Tests/Core/DictationGradingTests.cs): klientens rättning ska ge exakt samma utfall. */
const cases = JSON.parse(readFileSync(fileURLToPath(new URL('../../../tests/shared/dictation-cases.json', import.meta.url)), 'utf8')) as Case[];

const letters = (m: string[]) => m.map((x) => (x === 'exact' ? 'E' : x === 'accent' ? 'A' : 'M')).join('');

describe('gradeDictation speglar servern', () => {
  it('har minst 30 gemensamma fall', () => { expect(cases.length).toBeGreaterThanOrEqual(30); });

  it.each(cases.map((c) => [c.name, c] as const))('%s', (_n, c) => {
    const start = c.reference.indexOf(c.target);
    const g = gradeDictation(c.given, c.reference, Math.max(0, start), start < 0 ? 0 : c.target.length);
    expect(g.verdict).toBe(c.verdict);
    expect(letters(g.matches)).toBe(c.matches);
    expect(g.target === null ? null : g.target === 'exact' ? 'E' : g.target === 'accent' ? 'A' : 'M').toBe(c.targetMatch);
  });
});

describe('gräns och jämförelse', () => {
  const ten = 'uno dos tres cuatro cinco seis siete ocho nueve diez';
  it('80 % är inklusive och räknas mot den större meningen', () => {
    expect(gradeDictation('uno dos tres cuatro cinco seis siete ocho xx yy', ten).verdict).toBe('almost');
    expect(gradeDictation('uno dos tres cuatro cinco seis siete xx yy zz', ten).verdict).toBe('wrong');
    expect(gradeDictation(`${ten} a b`, ten).verdict).toBe('almost');
    expect(gradeDictation(`${ten} a b c`, ten).verdict).toBe('wrong');
  });
  it('felstavning är ett fel ord, till skillnad från Skriv', () => {
    expect(gradeDictation('Quiero levantarmo', 'Quiero levantarme').verdict).toBe('wrong');
  });
  it('markerar ord med fel accent i både din text och exemplet', () => {
    const g = gradeDictation('donde esta la casa', '¿Dónde está la casa?');
    expect(g.given.filter((t) => t.accent).map((t) => t.text)).toEqual(['donde', 'esta']);
    expect(g.reference.filter((t) => t.accent).map((t) => t.text)).toEqual(['Dónde', 'está']);
    expect(g.verdict).toBe('accent');
  });
  it('markerar extra och saknade ord', () => {
    const g = gradeDictation('Ayer fui con mi hermana pequeña al mercado', 'Ayer fui con mi hermana al mercado');
    expect(g.given.filter((t) => t.status === 'extra').map((t) => t.text)).toEqual(['pequeña']);
    expect(g.reference.every((t) => t.status === 'hit')).toBe(true);
  });
});

describe('betyg', () => {
  const ref = 'Mañana tengo que levantarme temprano para el tren.';
  const rate = (given: string | null, ms: number, hint = false) => {
    const g = gradeDictation(given, ref, ref.indexOf('levantarme'), 'levantarme'.length);
    return deriveDictationRating(g, ms, hint);
  };
  it('tiden skalas med meningens ord (8 ord: easy under 14,5 s, svårt över 43 s)', () => {
    expect(rate(ref, 14_499)).toBe('easy');
    expect(rate(ref, 14_500)).toBe('good');
    expect(rate(ref, 43_000)).toBe('good');
    expect(rate(ref, 43_001)).toBe('hard');
    expect(rate(ref, 5_000, true)).toBe('hard');
  });
  it('fel mening eller visad text ger again, ett fel ord ger hard', () => {
    expect(rate('Manana tengo que levantarme temprano para el tren', 2_000)).toBe('hard');
    expect(rate('levantarme', 2_000)).toBe('again');   // målordet rätt men meningen fel
    expect(rate(null, 2_000)).toBe('again');
  });
  it('fel målord ger aldrig bättre än hard', () => {
    expect(rate('Mañana tengo que levantarmo temprano para el tren', 1_000)).toBe('hard');
    const g = gradeDictation(ref, ref, ref.indexOf('levantarme'), 10);
    expect(deriveDictationRating({ ...g, target: 'missed' }, 1_000, false)).toBe('hard');
  });
  it('övriga lägen skalar inte', () => {
    expect(slowAfterMs('type', 10)).toBe(15_000);
    expect(fastBelowMs('choice', 10)).toBe(4_000);
    expect(deriveRating('correct', 'type', 5_000, false, 10)).toBe('good');
    expect(slowAfterMs('dictate', 8)).toBe(43_000);
  });
});

describe('ledtråd', () => {
  it('första bokstaven i varje ord', () => {
    expect(dictationHint('¿Dónde está la casa?')).toEqual(['D', 'e', 'l', 'c']);
    expect(dictationHint('')).toEqual([]);
  });
});
