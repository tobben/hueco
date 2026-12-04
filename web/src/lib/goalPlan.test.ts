import { describe, expect, it } from 'vitest';
import { PLAN_FOR_MINUTES, THEMES, TIMES, applyAnswers, isMinutes, isTheme, parseLocal, planLine, planSpoken, shouldAsk } from './goalPlan';
import type { ServerSettings } from './types';

const base: ServerSettings = {
  newPerDay: 20, maxReviewsPerDay: 200, targetRetention: 0.9, preferredVoice: 'es-ES-ElviraNeural', timeZone: 'Europe/Stockholm',
  roundSize: 10, maxReviewsPerRound: 50, dailyGoalPoints: 100, accents: 'forgiving', weeklyDays: 4, goalTheme: null, dailyMinutes: null, dialect: null
};

describe('mål och plan: mappning från svar till inställningar', () => {
  it('fyra mål och tre tider, alla med giltiga serverns värden', () => {
    expect(THEMES.map((t) => t.id)).toEqual(['resa', 'jobb', 'vanner', 'skoj']);
    expect(TIMES.map((t) => t.id)).toEqual([5, 10, 20]);
    for (const m of [5, 10, 20] as const) {
      const p = PLAN_FOR_MINUTES[m];
      expect(p.roundSize).toBeGreaterThanOrEqual(5); expect(p.roundSize).toBeLessThanOrEqual(50);   // som servern
      expect(p.weeklyDays).toBeGreaterThanOrEqual(1); expect(p.weeklyDays).toBeLessThanOrEqual(7);
      expect(p.dailyGoalPoints).toBeGreaterThan(0); expect(p.dailyGoalPoints).toBeLessThanOrEqual(10000);
    }
  });
  it('mer tid ger större poängmål och rundor, men färre dagar', () => {
    const a = PLAN_FOR_MINUTES[5], b = PLAN_FOR_MINUTES[10], c = PLAN_FOR_MINUTES[20];
    expect(a.dailyGoalPoints).toBeLessThan(b.dailyGoalPoints); expect(b.dailyGoalPoints).toBeLessThan(c.dailyGoalPoints);
    expect(a.roundSize).toBeLessThan(b.roundSize); expect(b.roundSize).toBeLessThan(c.roundSize);
    expect(a.weeklyDays).toBeGreaterThan(b.weeklyDays); expect(b.weeklyDays).toBeGreaterThan(c.weeklyDays);
  });
  it('10 minuter är samma som dagens standardvärden', () => {
    expect(PLAN_FOR_MINUTES[10]).toEqual({ dailyGoalPoints: base.dailyGoalPoints, roundSize: base.roundSize, weeklyDays: base.weeklyDays });
  });
  it('tid sätter poängmål, rundstorlek, veckodagar och minuter; resten är orört', () => {
    const n = applyAnswers(base, { theme: 'resa', minutes: 20 });
    expect(n).toEqual({ ...base, goalTheme: 'resa', dailyMinutes: 20, dailyGoalPoints: 200, roundSize: 20, weeklyDays: 3 });
  });
  it('bara mål: inställningarna rörs inte; bara tid: målet rörs inte; inga svar: ingenting', () => {
    expect(applyAnswers(base, { theme: 'jobb' })).toEqual({ ...base, goalTheme: 'jobb' });
    expect(applyAnswers({ ...base, goalTheme: 'skoj' }, { minutes: 5 })).toMatchObject({ goalTheme: 'skoj', dailyMinutes: 5, roundSize: 8 });
    expect(applyAnswers(base, {})).toEqual(base);
  });
  it('typvakterna', () => {
    expect(isTheme('resa')).toBe(true); expect(isTheme('Resa')).toBe(false); expect(isTheme(null)).toBe(false);
    expect(isMinutes(10)).toBe(true); expect(isMinutes(7)).toBe(false); expect(isMinutes('10')).toBe(false);
  });
});

describe('mål och plan: planraden', () => {
  it('visar tid, dagar och mål', () => {
    expect(planLine({ dailyMinutes: 10, weeklyDays: 4, dailyGoalPoints: 100, goalTheme: 'resa' })).toBe('Plan: 10 min/dag · 4 dagar/vecka · mål: Resa');
    expect(planLine({ dailyMinutes: 20, weeklyDays: 1, dailyGoalPoints: 200, goalTheme: 'vanner' })).toBe('Plan: 20 min/dag · 1 dag/vecka · mål: Familj och vänner');
    expect(planLine({ dailyMinutes: 5, weeklyDays: 5, dailyGoalPoints: 60, goalTheme: 'skoj' })).toBe('Plan: 5 min/dag · 5 dagar/vecka · mål: för skojs skull');
  });
  it('utan valda minuter visas poängmålet, utan mål utelämnas det', () => {
    expect(planLine({ dailyMinutes: null, weeklyDays: 4, dailyGoalPoints: 100, goalTheme: null })).toBe('Plan: 100 poäng/dag · 4 dagar/vecka');
    expect(planLine({ dailyMinutes: null, weeklyDays: 4, dailyGoalPoints: 0, goalTheme: null })).toBe('Plan: 4 dagar/vecka');
  });
  it('null när servern inte svarat', () => { expect(planLine(null)).toBeNull(); });
  it('uppläsningen skriver ut orden', () => {
    expect(planSpoken('Plan: 10 min/dag · 4 dagar/vecka · mål: Resa')).toBe('Plan: 10 minuter per dag · 4 dagar per vecka · mål: Resa');
  });
});

describe('mål och plan: lokalt minne', () => {
  it('ofrågad som standard, och ogiltigt innehåll ger ofrågad', () => {
    expect(shouldAsk(parseLocal(null))).toBe(true);
    expect(shouldAsk(parseLocal('inte json'))).toBe(true);
    expect(shouldAsk(parseLocal('{"asked":"ja"}'))).toBe(true);
  });
  it('besvarad eller överhoppad frågas inte igen; svaren och väntande plockas ut', () => {
    expect(shouldAsk(parseLocal('{"asked":true}'))).toBe(false);
    expect(parseLocal('{"asked":true,"theme":"jobb","minutes":10,"pending":true}')).toEqual({ asked: true, theme: 'jobb', minutes: 10, pending: true });
    expect(parseLocal('{"asked":true,"theme":"x","minutes":7}')).toEqual({ asked: true, theme: undefined, minutes: undefined, pending: false });
  });
});
