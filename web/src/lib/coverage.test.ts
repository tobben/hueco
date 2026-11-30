import { describe, expect, it } from 'vitest';

const plain = (s: string) => s.replace(/\s/g, ' ');   // thousands() skriver icke-brytande mellanslag
import { CURVE, coverageAria, coverageHeadline, coverageLead, curveGeometry, goalText, nextGoal, pctText, xFor, yFor, type Coverage } from './coverage';

const cov = (over: Partial<Coverage> = {}): Coverage => ({
  pct: 62.4, learnedLemmas: 1250, ofTop: 20000,
  goals: [
    { targetPct: 80, words: 2470, missing: 1220, reached: false },
    { targetPct: 90, words: 6990, missing: 5740, reached: false },
    { targetPct: 95, words: 11900, missing: 10650, reached: false }
  ],
  curve: [{ words: 100, pct: 49.1 }, { words: 1000, pct: 71.3 }, { words: 5000, pct: 87.5 }, { words: 20000, pct: 100 }],
  ...over
});

describe('coverageHeadline', () => {
  it('"ca 62 %" avrundat, med icke-brytande mellanslag inte krav men aldrig "ca 100 %" före exakt 100', () => {
    expect(coverageHeadline(62.4)).toBe('ca 62 %');
    expect(coverageHeadline(62.5)).toBe('ca 63 %');
    expect(coverageHeadline(0.4)).toBe('ca 0 %');
    expect(coverageHeadline(99.6)).toBe('ca 99 %');   // inte "ca 100 %" när det saknas ord
    expect(coverageHeadline(100)).toBe('100 %');
  });
});

describe('texter', () => {
  it('ingen inlärning ger en uppmaning, annars en ärlig förklaring att det är en uppskattning', () => {
    expect(coverageLead(0)).toMatch(/inga inlärda ord/);
    expect(coverageLead(40)).toMatch(/uppskattning, inte ett test/);
  });

  it('avståndet till varje mål, och "nått" när det är nått', () => {
    expect(plain(goalText(cov().goals[1]))).toBe('90 %: ungefär de 6 990 vanligaste orden. Du saknar 5 740 av dem.');
    expect(goalText({ targetPct: 80, words: 2470, missing: 0, reached: true })).toMatch(/^80 %: nått/);
  });

  it('nästa mål är det första som inte är nått, och inget när alla är nådda', () => {
    expect(nextGoal(cov())!.targetPct).toBe(80);
    const done = cov({ pct: 96, goals: cov().goals.map((g) => ({ ...g, reached: true, missing: 0 })) });
    expect(nextGoal(done)).toBeNull();
    const second = cov({ goals: [{ ...cov().goals[0], reached: true }, cov().goals[1], cov().goals[2]] });
    expect(nextGoal(second)!.targetPct).toBe(90);
  });

  it('textalternativet till diagrammet nämner kurvan och var du är', () => {
    const t = plain(coverageAria(cov()));
    expect(t).toMatch(/^Diagram:/);
    expect(t).toContain('1 000 ord ger 71,3 %');
    expect(t).toContain('20 000 ord ger 100 %');
    expect(t).toContain('Du kan 1 250 av dem och täcker ca 62 %');
  });

  it('decimalkomma', () => {
    expect(pctText(62.5)).toBe('62,5');
    expect(pctText(100)).toBe('100');
  });
});

describe('diagrammets geometri', () => {
  it('x är logaritmisk och håller sig i ramen, y är 0 % längst ner och 100 % högst upp', () => {
    expect(xFor(50, 20000)).toBe(CURVE.left);
    expect(xFor(20000, 20000)).toBe(CURVE.width - CURVE.right);
    expect(xFor(1, 20000)).toBe(CURVE.left);          // färre än 50 ord klipps vid vänsterkanten
    expect(xFor(999999, 20000)).toBe(CURVE.width - CURVE.right);
    expect(xFor(1000, 20000)).toBeGreaterThan(xFor(100, 20000));
    expect(yFor(0)).toBe(CURVE.height - CURVE.bottom);
    expect(yFor(100)).toBe(CURVE.top);
    expect(yFor(150)).toBe(CURVE.top);
    expect(yFor(-5)).toBe(CURVE.height - CURVE.bottom);
  });

  it('kurvan går från vänster till höger och uppåt; pricken är du; målen ligger i procentordning', () => {
    const g = curveGeometry(cov());
    expect(g.path.startsWith('M')).toBe(true);
    expect(g.points.map((p) => p.x)).toEqual([...g.points.map((p) => p.x)].sort((a, b) => a - b));
    expect(g.points.map((p) => p.y)).toEqual([...g.points.map((p) => p.y)].sort((a, b) => b - a));
    expect(g.you.words).toBe(1250);
    expect(g.you.y).toBeGreaterThan(g.points.find((p) => p.words === 1000)!.y - 30);
    expect(g.goals.map((x) => x.pct)).toEqual([80, 90, 95]);
    expect(g.goals[0].y).toBeGreaterThan(g.goals[2].y);
  });
});
