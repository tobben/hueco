import { describe, expect, it } from 'vitest';
import { achievementPct, firstName, goalRing, goalRingPct, sortAchievements, summaryText, weekHeadline } from './statsView';

const cov = (pct: number, reached: number[] = []) => ({
  pct, learnedLemmas: 100, ofTop: 20000, curve: [],
  goals: [80, 90, 95].map((t, i) => ({ targetPct: t, words: 1000 * (i + 1), missing: reached.includes(t) ? 0 : 500, reached: reached.includes(t) }))
});

describe('statsView', () => {
  it('ringen mot nästa mål', () => {
    expect(goalRingPct(cov(40))).toBe(50);
    expect(goalRingPct(cov(84, [80]))).toBe(93);
    expect(goalRingPct(cov(96, [80, 90, 95]))).toBe(100);
  });
  it('sammanfattningen är vanlig svenska', () => {
    const t = summaryText({ learnedLemmas: 1254, learnedThisWeek: 18, coverage: cov(68) });
    expect(t).toMatch(/Du kan nu 1.254 ord/);
    expect(t).toContain('ca 68\u00a0%');
    expect(t).toContain('lärde du dig 18 nya ord');
    expect(/lemma|frekvens|korpus/i.test(t)).toBe(false);
    expect(summaryText({ learnedLemmas: 0, learnedThisWeek: 0, coverage: null })).toContain('inte lärt dig några ord än');
    expect(summaryText({ learnedLemmas: 5, learnedThisWeek: 0, coverage: null })).toBe('Du kan nu 5 ord.');
  });
  it('dagens mål', () => {
    expect(goalRing({ points: 0, target: 0, reached: false })).toBeNull();
    expect(goalRing({ points: 150, target: 100, reached: true })).toEqual({ pct: 100, reached: true, text: '150 av 100 poäng' });
  });
  it('prestationer: senaste först, sedan närmast låsta', () => {
    const a = (id: string, earned: boolean, earnedOn: string | null, progress = 0, target = 1) => ({ id, name: id, description: '', earned, earnedOn, progress, target });
    const sorted = sortAchievements([a('l1', false, null, 1, 10), a('old', true, '2026-01-01'), a('l2', false, null, 8, 10), a('new', true, '2026-11-30'), a('undated', true, null)]).map((x) => x.id);
    expect(sorted).toEqual(['new', 'old', 'undated', 'l2', 'l1']);
    expect(achievementPct(a('x', false, null, 3, 12))).toBe(25);
    expect(achievementPct(a('x', true, null))).toBe(100);
  });
  it('veckans rubrik', () => {
    expect(weekHeadline({ hasData: true, inProgress: true, playedDays: 4, goalDays: 4 }, 'Tobias')).toBe('Fin vecka, Tobias');
    expect(weekHeadline({ hasData: true, inProgress: false, playedDays: 2, goalDays: 4 }, 'Tobias')).toBe('Bra jobbat, Tobias');
    expect(weekHeadline({ hasData: true, inProgress: false, playedDays: 1, goalDays: 4 }, '')).toBe('Ett steg i taget');
    expect(weekHeadline({ hasData: false, inProgress: true, playedDays: 0, goalDays: 4 }, 'Tobias')).toBe('Dags att börja, Tobias');
    expect(firstName('Tobias Karlsson')).toBe('Tobias');
  });
});
