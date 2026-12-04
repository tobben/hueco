import { describe, expect, it } from 'vitest';
import { thousands } from './format';
import { approx, chartAria, chartFor, dateLabel, dayNumber, headline, tableRows, understandText, vocabChange } from './vocabProgress';
import type { ProgressPoint } from './types';

const pt = (date: string, estimatedVocab: number, coveragePct: number | null = null): ProgressPoint => ({ date, knownLemmas: estimatedVocab, estimatedVocab, coveragePct, retentionPct: null, studyMinutes: 0 });

describe('vocabProgress', () => {
  it('räknar dagar utan tidszonsfel över sommartidsbyte och årsskifte', () => {
    expect(dayNumber('2026-03-30') - dayNumber('2026-03-28')).toBe(2);
    expect(dayNumber('2027-01-01') - dayNumber('2026-12-31')).toBe(1);
    expect(dateLabel('2026-11-09')).toBe('9 nov');
  });

  it('avrundar uppskattningen så att den inte ser exakt ut', () => {
    expect([approx(7), approx(99), approx(104), approx(1453), approx(12349)]).toEqual([7, 99, 100, 1450, 12350]);
  });

  it('väljer den senaste bilden som är minst 30 dagar äldre', () => {
    const series = [pt('2026-09-01', 900), pt('2026-10-20', 1200), pt('2026-10-28', 1330), pt('2026-11-29', 1450)];
    expect(vocabChange(series)).toEqual({ delta: 120, days: 32 });
  });

  it('visar ändringen på kortare tid när historiken är kort, och ingen under en vecka', () => {
    expect(vocabChange([pt('2026-11-17', 1000), pt('2026-11-29', 1035)])).toEqual({ delta: 35, days: 12 });
    expect(vocabChange([pt('2026-11-25', 1000), pt('2026-11-29', 1035)])).toBeNull();
    expect(vocabChange([pt('2026-11-29', 1000)])).toBeNull();
    expect(vocabChange([])).toBeNull();
  });

  it('rubriken följer mönstret "~1 450 ord du kan · +120 senaste månaden"', () => {
    const h = headline([pt('2026-10-20', 1330), pt('2026-11-29', 1453)]);
    expect(h?.words).toBe(`~${thousands(1450)} ord du kan`);
    expect(h?.change).toBe('+120 senaste månaden');
    expect(h?.text).toBe(`~${thousands(1450)} ord du kan · +120 senaste månaden`);
    expect(headline([pt('2026-11-29', 80)])?.text).toBe('~80 ord du kan');
    expect(headline([])).toBeNull();
    expect(headline([pt('2026-10-20', 1500), pt('2026-11-29', 1400)])?.change).toBe('−100 senaste månaden');
  });

  it('meningen om täckning finns bara när data finns', () => {
    expect(understandText([pt('2026-11-29', 100, 62.3)])).toBe('Om texten du läser: du förstår ungefär 62 % av orden i vanlig text.');
    expect(understandText([pt('2026-11-29', 100, 7.46)])).toContain('7,5 %');
    expect(understandText([pt('2026-11-29', 100, null)])).toBeNull();
    expect(understandText([pt('2026-11-29', 100, 0)])).toBeNull();
    expect(understandText([])).toBeNull();
  });

  it('diagrammet placerar punkterna efter datum och ryms i ritytan', () => {
    const c = chartFor([pt('2026-11-01', 1000), pt('2026-11-02', 1100), pt('2026-11-11', 1500)]);
    expect(c.min).toBe(1000);
    expect(c.max).toBe(1500);
    const xs = c.points.map((p) => p.x);
    expect(xs[0]).toBe(38);
    expect(xs[2]).toBe(310);
    expect((xs[1] - xs[0]) / (xs[2] - xs[0])).toBeCloseTo(0.1, 1);   // en av tio dagar
    expect(c.points[0].y).toBeGreaterThan(c.points[2].y);            // högre värde ligger högre upp
    expect(c.path.startsWith('M38 ')).toBe(true);
    for (const p of c.points) { expect(p.x).toBeGreaterThanOrEqual(0); expect(p.x).toBeLessThanOrEqual(320); expect(p.y).toBeGreaterThanOrEqual(0); expect(p.y).toBeLessThanOrEqual(128); }
  });

  it('en platt serie ritas mitt i diagrammet och textalternativet nämner början, slutet och antalet dagar', () => {
    const c = chartFor([pt('2026-11-01', 500), pt('2026-11-20', 500)]);
    expect(c.flat).toBe(true);
    expect(c.points[0].y).toBe(c.points[1].y);
    const aria = chartAria([pt('2026-11-01', 1000), pt('2026-11-20', 1500)]);
    expect(aria).toContain('2 dagar');
    expect(aria).toContain('1 nov');
    expect(aria).toContain('20 nov');
    expect(aria).toContain(thousands(1500));
  });

  it('tabellen har en rad per dag i samma ordning', () => {
    expect(tableRows([pt('2026-11-01', 1004), pt('2026-11-02', 1110)]).map((r) => [r.date, r.estimate])).toEqual([['1 nov', 1000], ['2 nov', 1110]]);
  });
});
