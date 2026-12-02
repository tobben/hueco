import { beforeEach, describe, expect, it } from 'vitest';
import { kv } from '../platform';
import { accountAgeDays, dismissSupport, isSupportDismissed, practiceDays, shouldShowSupportNudge, supportOf, SUPPORT_DISMISS_KEY, type NudgeInput } from './support';

const DAY = 864e5;
const NOW = Date.parse('2026-12-02T12:00:00Z');
const ago = (days: number) => new Date(NOW - days * DAY).toISOString();
const support = { url: 'https://ko-fi.com/hueco', label: 'Stötta Hueco' };

/** Statistik med `active` dagar med svar bland de senaste 30. */
function stats(active: number, over: Partial<NudgeInput['stats'] & object> = {}): NonNullable<NudgeInput['stats']> {
  return {
    points: { total: 4000, today: 0 } as never, streak: 3, learnedLemmas: 120, today: { reviewed: 0, dueRemaining: 5, newRemaining: 5 },
    perDay: Array.from({ length: 30 }, (_, i) => ({ date: `2026-11-${String(i + 1).padStart(2, '0')}`, count: i < active ? 7 : 0 })),
    ...over
  };
}
const input = (over: Partial<NudgeInput> = {}): NudgeInput => ({ support, createdAt: ago(20), stats: stats(12), dismissed: false, now: NOW, ...over });

describe('supportOf', () => {
  it('null när adressen saknas, är tom eller inte https', () => {
    expect(supportOf(null)).toBeNull();
    expect(supportOf({ supportUrl: null })).toBeNull();
    expect(supportOf({ supportUrl: '  ' })).toBeNull();
    expect(supportOf({ supportUrl: 'http://ko-fi.com/hueco' })).toBeNull();
    expect(supportOf({ supportUrl: 'javascript:alert(1)' })).toBeNull();
    expect(supportOf({ supportUrl: 'https://x.se/' + 'a'.repeat(300) })).toBeNull();
  });
  it('https ger adress och standardtext, eller serverns text', () => {
    expect(supportOf({ supportUrl: 'https://ko-fi.com/hueco' })).toEqual({ url: 'https://ko-fi.com/hueco', label: 'Stötta Hueco' });
    expect(supportOf({ supportUrl: 'https://ko-fi.com/hueco', supportLabel: 'Bjud på kaffe' })?.label).toBe('Bjud på kaffe');
  });
});

describe('kontots ålder och övade dagar', () => {
  it('räknar hela dagar och tål saknat eller ogiltigt datum', () => {
    expect(accountAgeDays(ago(14), NOW)).toBe(14);
    expect(accountAgeDays(new Date(NOW - 13.9 * DAY).toISOString(), NOW)).toBe(13);
    expect(accountAgeDays(undefined, NOW)).toBe(0);
    expect(accountAgeDays('inte ett datum', NOW)).toBe(0);
    expect(accountAgeDays(new Date(NOW + DAY).toISOString(), NOW)).toBe(0);
  });
  it('räknar dagar med minst ett svar', () => {
    expect(practiceDays(stats(10).perDay)).toBe(10);
    expect(practiceDays(undefined)).toBe(0);
  });
});

describe('synlighetsregeln för raden på Hem', () => {
  it('visas vid 14 dagar och 10 övade dagar', () => {
    expect(shouldShowSupportNudge(input({ createdAt: ago(14), stats: stats(10) }))).toBe(true);
  });
  it('visas inte före 14 dagar (13 dagar gammalt konto)', () => {
    expect(shouldShowSupportNudge(input({ createdAt: ago(13), stats: stats(30) }))).toBe(false);
  });
  it('visas inte vid färre än 10 övade dagar (9)', () => {
    expect(shouldShowSupportNudge(input({ stats: stats(9) }))).toBe(false);
  });
  it('visas inte när adressen saknas (funktionen av)', () => {
    expect(shouldShowSupportNudge(input({ support: null }))).toBe(false);
  });
  it('visas inte när den avfärdats', () => {
    expect(shouldShowSupportNudge(input({ dismissed: true }))).toBe(false);
  });
  it('visas inte när kontots ålder är okänd', () => {
    expect(shouldShowSupportNudge(input({ createdAt: null }))).toBe(false);
    expect(shouldShowSupportNudge(input({ createdAt: undefined }))).toBe(false);
  });
  it('visas aldrig i förstagångsläget, hur många dagar det än står i statistiken', () => {
    const fresh = stats(12, { points: { total: 0, today: 0 } as never, streak: 0, learnedLemmas: 0, today: { reviewed: 0, dueRemaining: 0, newRemaining: 5 } });
    expect(shouldShowSupportNudge(input({ stats: fresh }))).toBe(false);
  });
  it('visas inte innan statistiken har hämtats', () => {
    expect(shouldShowSupportNudge(input({ stats: null }))).toBe(false);
  });
});

describe('avfärdad permanent per enhet', () => {
  beforeEach(() => kv.remove(SUPPORT_DISMISS_KEY));
  it('minns avfärdandet i kv och börjar som ej avfärdad', () => {
    expect(isSupportDismissed()).toBe(false);
    dismissSupport();
    expect(isSupportDismissed()).toBe(true);
    expect(kv.get(SUPPORT_DISMISS_KEY)).toBe('1');
  });
});
