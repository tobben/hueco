import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { accuracy, goalLine, levelFor, levelLabel, levelThreshold, roundReward, shieldNotice, shieldsHelp, toNextText, weekAria, weekDays, weekProgress } from './game';

interface Vectors {
  thresholds: { level: number; points: number }[];
  cases: { points: number; level: number; name: string; intoLevel: number; pointsToNext: number; pct: number }[];
}
/** Samma vektorer som servern testar (tests/shared/levels.json): klientens kurva och serverns får aldrig glida isär. */
const vectors = JSON.parse(readFileSync(fileURLToPath(new URL('../../../tests/shared/levels.json', import.meta.url)), 'utf8')) as Vectors;

describe('nivåkurvan', () => {
  it('trösklarna är desamma som serverns', () => {
    for (const t of vectors.thresholds) expect(levelThreshold(t.level), `nivå ${t.level}`).toBe(t.points);
  });

  it('gränsfallen (en poäng under, exakt på) och namnen är desamma som serverns', () => {
    for (const c of vectors.cases) {
      const l = levelFor(c.points);
      expect({ level: l.level, name: l.name, into: l.intoLevel, toNext: l.pointsToNext, pct: l.pct }, `${c.points} poäng`).toEqual({ level: c.level, name: c.name, into: c.intoLevel, toNext: c.pointsToNext, pct: c.pct });
    }
  });

  it('är snabb i början och långsammare senare, och negativa poäng är nivå 1', () => {
    const gap = (n: number) => levelThreshold(n + 1) - levelThreshold(n);
    expect(gap(1)).toBeLessThan(gap(5));
    expect(gap(5)).toBeLessThan(gap(30));
    expect(levelFor(-3).level).toBe(1);
  });

  it('skriver nivå och återstående poäng på svenska', () => {
    const l = levelFor(1058);   // nivå 5, 62 poäng till nivå 6
    expect(levelLabel(l)).toBe('Nivå 5 · Resenär');
    expect(toNextText(l)).toBe('62 poäng till nivå 6');
  });
});

const perDay = (dates: string[], played: string[]) => dates.map((date) => ({ date, count: played.includes(date) ? 5 : 0 }));
const range = (from: string, n: number) => Array.from({ length: n }, (_, i) => new Date(Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10) + i, 12)).toISOString().slice(0, 10));

describe('veckoprickar', () => {
  // Söndag 29 nov 2026 är dag 30; veckan börjar måndag 23 nov.
  const dates = range('2026-10-31', 30);

  it('sju dagar måndag till söndag, med spelade dagar markerade och framtiden separat', () => {
    const w = weekDays(perDay(dates, ['2026-11-23', '2026-11-25', '2026-11-29']));
    expect(w.map((d) => d.date)).toEqual(['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29']);
    expect(w.map((d) => d.played)).toEqual([true, false, true, false, false, false, true]);
    expect(w[6].today).toBe(true);
    expect(w.every((d) => !d.future)).toBe(true);
    expect(w.map((d) => d.short)).toEqual(['mån', 'tis', 'ons', 'tors', 'fre', 'lör', 'sön']);
  });

  it('veckan börjar på måndagen även när idag är en torsdag, och resten är framtid', () => {
    const mid = range('2026-10-28', 30);   // slutar 26 nov (torsdag)
    const w = weekDays(perDay(mid, ['2026-11-23', '2026-11-26']));
    expect(mid[mid.length - 1]).toBe('2026-11-26');
    expect(w[0].date).toBe('2026-11-23');
    expect(w.map((d) => d.future)).toEqual([false, false, false, false, true, true, true]);
    expect(w[3].today).toBe(true);
    expect(w[3].played).toBe(true);
  });

  it('en dag som räddats av streakskydd är inte spelad men markeras som räddad', () => {
    const w = weekDays(perDay(dates, ['2026-11-23', '2026-11-25']), ['2026-11-24']);
    expect(w[1]).toMatchObject({ played: false, saved: true });
    expect(weekProgress(w, 4).played).toBe(2);
  });

  it('texten räknar spelade dagar mot målet och målet begränsas till 1–7', () => {
    const w = weekDays(perDay(dates, ['2026-11-23', '2026-11-24', '2026-11-25']));
    expect(weekProgress(w, 4)).toMatchObject({ played: 3, goal: 4, reached: false, text: '3 av 4 dagar denna vecka' });
    expect(weekProgress(w, 3).reached).toBe(true);
    expect(weekProgress(w, 1).text).toBe('3 av 1 dag denna vecka');
    expect(weekProgress(w, 99).goal).toBe(7);
    expect(weekProgress(w, 0).goal).toBe(1);
  });

  it('textalternativet nämner varje dag och hur den gick, utan att bara förlita sig på färg', () => {
    const mid = range('2026-10-28', 30);   // slutar 26 nov
    const w = weekDays(perDay(mid, ['2026-11-23']), ['2026-11-24']);
    const t = weekAria(w);
    expect(t).toContain('Måndag: spelad');
    expect(t).toContain('Tisdag: räddad av streakskydd');
    expect(t).toContain('Onsdag: inte spelad');
    expect(t).toContain('Torsdag: inte spelad än');
    expect(t).toContain('Fredag: kommer');
  });

  it('tom lista ger inga dagar', () => {
    expect(weekDays([])).toEqual([]);
  });
});

describe('streakskydd', () => {
  const dates = range('2026-10-31', 30);
  const stats = (savedDays: string[], count = 0) => ({ perDay: perDay(dates, []), shields: { count, max: 2, daysToNext: 3, savedDays } });

  it('visar notisen när ett skydd räddade i går, och inte när det var längre sedan', () => {
    expect(shieldNotice(stats(['2026-11-28']))).toBe('Ett streakskydd räddade din streak i går.');
    expect(shieldNotice(stats(['2026-11-20']))).toBeNull();
    expect(shieldNotice(stats([]))).toBeNull();
  });

  it('flera skyddade dagar i följd fram till i går slås ihop, utan skuldbeläggning', () => {
    expect(shieldNotice(stats(['2026-11-27', '2026-11-28']))).toBe('2 streakskydd räddade din streak de senaste 2 dagarna.');
  });

  it('förklarar hur man tjänar skydd', () => {
    expect(shieldsHelp({ count: 1, max: 2, daysToNext: 3, savedDays: [] })).toContain('Nästa skydd om 3 dagar i rad.');
    expect(shieldsHelp({ count: 2, max: 2, daysToNext: 3, savedDays: [] })).toContain('alla skydd du kan spara');
    expect(shieldsHelp({ count: 0, max: 2, daysToNext: 1, savedDays: [] })).toContain('om 1 dag i rad');
  });
});

describe('rundans belöning', () => {
  it('räknar nivån före ur totalen efter och rundans poäng', () => {
    const r = roundReward(1058, 34);   // före: 1024 (nivå 5)
    expect(r.levelBefore.level).toBe(5);
    expect(r.levelAfter.level).toBe(5);
    expect(r.leveledUp).toBe(false);
    expect(r.levelAfter.pointsToNext).toBe(62);
    expect(r.fromPct).toBe(r.levelBefore.pct);
    expect(r.toPct).toBeGreaterThan(r.fromPct);
  });

  it('en ny nivå flaggas och baren börjar om från noll', () => {
    const r = roundReward(1130, 34);   // före: 1096 (nivå 5), efter: nivå 6 (1120)
    expect(r.leveledUp).toBe(true);
    expect(r.levelAfter.level).toBe(6);
    expect(r.fromPct).toBe(0);
  });

  it('en runda utan poäng ändrar ingenting', () => {
    const r = roundReward(500, 0);
    expect(r.leveledUp).toBe(false);
    expect(r.fromPct).toBe(r.toPct);
  });

  it('träffsäkerhet och dagens mål är lugna texter', () => {
    expect(accuracy(10, 1)).toEqual({ pct: 90, text: '9 av 10 utan miss (90 %)' });
    expect(accuracy(0, 0)).toBeNull();
    expect(goalLine({ target: 100, points: 40, reached: false })).toBe('Dagens mål: 40 av 100 poäng.');
    expect(goalLine({ target: 100, points: 120, reached: true })).toBe('Dagens mål är nått.');
    expect(goalLine({ target: 0, points: 0, reached: false })).toBeNull();
  });
});
