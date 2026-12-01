import { describe, expect, it } from 'vitest';
import { HOW_WE_COUNT_FOOT, HOW_WE_COUNT_ROWS, nearlyText, periodAccuracyText } from './accuracy';
import { accuracyText } from './grammar';

describe('träffsäkerhetens texter (ADR 0020)', () => {
  it('förklarar rätt, nästan och fel i den ordningen, med accenten i grammatiken som nästan', () => {
    expect(HOW_WE_COUNT_ROWS.map((r) => r.label)).toEqual(['Rätt', 'Nästan', 'Fel']);
    expect(HOW_WE_COUNT_ROWS[1].text).toMatch(/stavfel/);
    expect(HOW_WE_COUNT_ROWS[1].text).toMatch(/grammatiklucka/);
    expect(HOW_WE_COUNT_FOOT).toMatch(/samma regler/i);
  });

  it('nästan som ord, tomt när inget var nästan', () => {
    expect(nearlyText(0)).toBe('');
    expect(nearlyText(1)).toBe('1 svar var nästan rätt');
    expect(nearlyText(4)).toBe('4 svar var nästan rätt');
  });

  it('periodens träffsäkerhet i felstatistiken, inget när servern inte ger någon procent', () => {
    expect(periodAccuracyText(null, 4, 0)).toBeNull();
    expect(periodAccuracyText(72, 180, 0)).toBe('72 % rätt av 180 svar');
    expect(periodAccuracyText(72, 180, 12)).toBe('72 % rätt av 180 svar, 12 nästan rätt');
  });

  it('svaga punkter visar nästan bredvid procenten', () => {
    expect(accuracyText(6, 10)).toBe('60 % rätt, 6 av 10 svar');
    expect(accuracyText(6, 10, 3)).toBe('60 % rätt, 6 av 10 svar, 3 nästan');
  });
});
