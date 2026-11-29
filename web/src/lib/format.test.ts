import { describe, expect, it } from 'vitest';
import { frequencyLabel, intervalText, milestone } from './format';

describe('format', () => {
  it('milstolpe rundar upp till 500', () => {
    expect(milestone(1248)).toBe(1500);
    expect(milestone(1500)).toBe(2000);
    expect(milestone(0)).toBe(500);
  });
  it('intervalltext', () => {
    expect(intervalText(1)).toBe('1 dag');
    expect(intervalText(2)).toBe('2 dagar');
    expect(intervalText(60)).toBe('2 månader');
  });
  it('frekvens', () => {
    expect(frequencyLabel(30)).toBe('topp 50');
    expect(frequencyLabel(99999)).toContain('utanför');
  });
});
