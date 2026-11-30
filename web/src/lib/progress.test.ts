import { describe, expect, it } from 'vitest';
import { barChart, GEOMETRY, hasProgress, learnedAria, learnedChange, lineChart, pointsAria, signed, tableRows, weekLabel, type Week } from './progress';

const mk = (learned: number[], points: number[] = learned.map(() => 0)): Week[] =>
  learned.map((l, i) => ({ weekStart: `2026-${String(9 + Math.floor(i / 4)).padStart(2, '0')}-${String(7 + (i % 4) * 7).padStart(2, '0')}`, learnedLemmas: l, points: points[i] }));

describe('framstegsdiagram: ren logik', () => {
  it('weekLabel tolkar datumet utan tidszon', () => {
    expect(weekLabel('2026-11-23')).toBe('23 nov');
    expect(weekLabel('2027-01-04')).toBe('4 jan');
  });

  it('tom historik: ingenting att visa, ingen förändring, linjen läggs mitt i diagrammet', () => {
    const w = mk(Array(12).fill(0));
    expect(hasProgress(w)).toBe(false);
    expect(learnedChange(w)).toBe(0);
    const c = lineChart(w);
    expect(c.flat).toBe(true);
    expect(new Set(c.points.map((p) => p.y)).size).toBe(1);
    expect(barChart(w).bars.every((b) => b.height === 0)).toBe(true);
    expect(hasProgress([])).toBe(false);
    expect(learnedChange([])).toBeNull();
    expect(lineChart([]).points).toEqual([]);
  });

  it('en enda vecka med data: en punkt, ingen förändring att visa', () => {
    const w = mk([5]);
    expect(learnedChange(w)).toBeNull();
    expect(lineChart(w).points).toHaveLength(1);
    expect(tableRows(w)[0].change).toBeNull();
  });

  it('linjen går från lägsta värdet längst ner till högsta längst upp, vänster till höger', () => {
    const w = mk([100, 110, 130, 130, 120, 140, 150, 150, 150, 160, 170, 200]);
    const c = lineChart(w);
    expect(c.min).toBe(100);
    expect(c.max).toBe(200);
    expect(c.points[0].x).toBe(GEOMETRY.left);
    expect(c.points[11].x).toBe(GEOMETRY.width - GEOMETRY.right);
    expect(c.points[0].y).toBe(GEOMETRY.height - GEOMETRY.bottom);
    expect(c.points[11].y).toBe(GEOMETRY.top);
    expect(c.path.startsWith('M')).toBe(true);
    expect(c.path.split('L')).toHaveLength(12);
  });

  it('staplar börjar på noll, får minst 2 px när de har poäng och håller sig inom diagrammet', () => {
    const w = mk(Array(12).fill(1), [0, 0, 1, 500, 0, 0, 0, 0, 0, 0, 40, 100]);
    const { bars, max } = barChart(w);
    expect(max).toBe(500);
    expect(bars[0].height).toBe(0);
    expect(bars[2].height).toBeGreaterThanOrEqual(2);
    expect(bars[3].height).toBe(GEOMETRY.height - GEOMETRY.top - GEOMETRY.bottom);
    expect(bars[11].current).toBe(true);
    expect(bars.filter((b) => b.current)).toHaveLength(1);
    for (const b of bars) { expect(b.x).toBeGreaterThanOrEqual(GEOMETRY.left); expect(b.x + b.width).toBeLessThanOrEqual(GEOMETRY.width - GEOMETRY.right); }
  });

  it('tabellen räknar förändring mot veckan före och markerar den pågående veckan', () => {
    const rows = tableRows(mk([10, 14, 12]));
    expect(rows.map((r) => r.change)).toEqual([null, 4, -2]);
    expect(rows.map((r) => r.current)).toEqual([false, false, true]);
  });

  it('signed använder riktigt minustecken och tusentalsavgränsare', () => {
    expect(signed(18)).toBe('+18');
    expect(signed(-4)).toBe('−4');
    expect(signed(0)).toBe('±0');
    expect(signed(1234).replace(/\s/g, '')).toBe('+1234');
  });

  it('textalternativen nämner första och sista värdet och pekar på tabellen', () => {
    const w = mk([100, 120], [5, 9]);
    expect(learnedAria(w)).toContain('100');
    expect(learnedAria(w)).toContain('120');
    expect(learnedAria(w)).toContain('tabellen');
    expect(pointsAria(w)).toContain('bästa veckan 9');
  });
});
