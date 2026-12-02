import { describe, expect, it } from 'vitest';
import { APP_BUILD_TIME, buildDate, buildId, buildLabel } from './buildInfo';

describe('buildInfo', () => {
  it('tar UTC-datumet ur en ISO-tid, också nära midnatt med tidszonsförskjutning', () => {
    expect(buildDate('2026-11-30T23:59:59Z')).toBe('2026-11-30');
    expect(buildDate('2026-12-01T00:30:00+02:00')).toBe('2026-11-30');
  });
  it('ger null för saknat eller ogiltigt värde och "okänd byggtid" i etiketten', () => {
    expect(buildDate(null)).toBeNull();
    expect(buildDate('inte en tid')).toBeNull();
    expect(buildLabel(undefined)).toBe('okänd byggtid');
    expect(buildLabel('2026-11-30T10:00:00Z')).toBe('byggd 2026-11-30 (UTC)');
  });
  it('byggnummer ur byggtiden (UTC)', () => {
    expect(buildId('2026-12-02T14:15:09.000Z')).toBe('20261202.1415');
    expect(buildId(null)).toBeNull();
    expect(buildId('skräp')).toBeNull();
  });
  it('appens byggtid injiceras av Vite som en giltig ISO-tid', () => {
    expect(buildDate(APP_BUILD_TIME)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
