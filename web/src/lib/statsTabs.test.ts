import { beforeEach, describe, expect, it } from 'vitest';
import { kv } from '../platform';
import { initialStatsTab, isStatsTab, rememberStatsTab, STATS_TAB_KEY } from './statsTabs';

describe('statsTabs', () => {
  beforeEach(() => kv.remove(STATS_TAB_KEY));
  it('känner igen flikar', () => { expect(isStatsTab('framsteg')).toBe(true); expect(isStatsTab('x')).toBe(false); expect(isStatsTab(null)).toBe(false); });
  it('standard är Översikt', () => { expect(initialStatsTab(null)).toBe('oversikt'); });
  it('URL vinner över det sparade, ogiltig URL faller tillbaka på det sparade', () => {
    rememberStatsTab('svagheter');
    expect(initialStatsTab('prestationer')).toBe('prestationer');
    expect(initialStatsTab('skräp')).toBe('svagheter');
    expect(initialStatsTab(null)).toBe('svagheter');
  });
});
