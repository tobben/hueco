import { describe, expect, it, vi } from 'vitest';
import { createHaptics } from './haptics';

describe('haptik', () => {
  it('är en no-op på iOS-webben, även om vibrate skulle finnas', () => {
    const vibrate = vi.fn(() => true);
    const h = createHaptics({ vibrate, iosWeb: true, reducedMotion: () => false });
    h.impact('heavy'); h.notification('success'); h.selection();
    expect(vibrate).not.toHaveBeenCalled();
    expect(h.supported).toBe(false);
  });

  it('är en no-op när ingenting finns (dator, äldre webbläsare)', () => {
    const h = createHaptics({});
    expect(() => { h.impact(); h.notification('error'); h.selection(); }).not.toThrow();
    expect(h.supported).toBe(false);
  });

  it('vibrerar kort på Android-webben', () => {
    const vibrate = vi.fn(() => true);
    const h = createHaptics({ vibrate, iosWeb: false, reducedMotion: () => false });
    h.impact('light');
    h.notification('success');
    expect(vibrate).toHaveBeenNthCalledWith(1, 8);
    expect(vibrate).toHaveBeenNthCalledWith(2, [10, 40, 10]);
    expect(h.supported).toBe(true);
  });

  it('respekterar reducerad rörelse', () => {
    const vibrate = vi.fn(() => true);
    const cap = { impact: vi.fn(), notification: vi.fn(), selectionChanged: vi.fn() };
    const h = createHaptics({ vibrate, capacitor: { getPlatform: () => 'ios', Plugins: { Haptics: cap } }, reducedMotion: () => true });
    h.impact(); h.notification('warning'); h.selection();
    expect(vibrate).not.toHaveBeenCalled();
    expect(cap.impact).not.toHaveBeenCalled();
    expect(cap.notification).not.toHaveBeenCalled();
    expect(cap.selectionChanged).not.toHaveBeenCalled();
    expect(h.supported).toBe(false);
  });

  it('kopplas till Capacitor Haptics när appen är paketerad (och föredrar det framför vibrate)', () => {
    const vibrate = vi.fn(() => true);
    const cap = { impact: vi.fn(async () => undefined), notification: vi.fn(async () => undefined), selectionChanged: vi.fn(async () => undefined) };
    const h = createHaptics({ vibrate, capacitor: { getPlatform: () => 'ios', Plugins: { Haptics: cap } }, iosWeb: true, reducedMotion: () => false });
    h.impact('medium'); h.notification('error'); h.selection();
    expect(cap.impact).toHaveBeenCalledWith({ style: 'MEDIUM' });
    expect(cap.notification).toHaveBeenCalledWith({ type: 'ERROR' });
    expect(cap.selectionChanged).toHaveBeenCalledTimes(1);
    expect(vibrate).not.toHaveBeenCalled();
    expect(h.supported).toBe(true);
  });

  it('ett fel i pluginet eller en avvisad promise kraschar aldrig appen', async () => {
    const cap = { impact: vi.fn(() => { throw new Error('nej'); }), notification: vi.fn(() => Promise.reject(new Error('nej'))) };
    const h = createHaptics({ capacitor: { getPlatform: () => 'ios', Plugins: { Haptics: cap } } });
    expect(() => { h.impact(); h.notification('success'); }).not.toThrow();
    await new Promise((r) => setTimeout(r, 0));
  });

  it('Capacitor "web" räknas inte som paketerad app', () => {
    const cap = { impact: vi.fn() };
    const vibrate = vi.fn(() => true);
    const h = createHaptics({ vibrate, capacitor: { getPlatform: () => 'web', Plugins: { Haptics: cap } } });
    h.impact();
    expect(cap.impact).not.toHaveBeenCalled();
    expect(vibrate).toHaveBeenCalled();
  });
});
