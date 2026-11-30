import { describe, expect, it, vi } from 'vitest';
import { protectionLevel, storageWarning } from './storageStatus';
import { reminderUi } from './reminders';
import { resolveFlag } from './flags';
import { api } from '../api';
import { enableReminder } from './reminders';

describe('protectionLevel', () => {
  const base = { ios: false, standalone: false, native: false, persisted: false };
  it('iPhone i Safari-flik är i riskzonen för 7-dagarsrensningen, installerad är skyddad', () => {
    expect(protectionLevel({ ...base, ios: true })).toBe('ios-at-risk');
    expect(protectionLevel({ ...base, ios: true, standalone: true })).toBe('protected');
  });
  it('beviljad beständig lagring och native-skal räknas som skyddade', () => {
    expect(protectionLevel({ ...base, persisted: true })).toBe('protected');
    expect(protectionLevel({ ...base, ios: true, native: true })).toBe('protected');
  });
  it('annan webbläsare utan skydd är "at-risk"', () => {
    expect(protectionLevel(base)).toBe('at-risk');
  });
});

describe('storageWarning', () => {
  const h = { kvDurable: true, asyncDurable: true, volatileAsyncItems: 0 };
  it('varnar för kön före inställningarna, och är tyst när allt sparas', () => {
    expect(storageWarning(h)).toBeNull();
    expect(storageWarning({ ...h, kvDurable: false })).toBe('settings');
    expect(storageWarning({ ...h, kvDurable: false, asyncDurable: false, volatileAsyncItems: 2 })).toBe('queue');
  });
});

describe('reminderUi (flöde bakom funktionsflagga)', () => {
  const base = { flag: true, serverAvailable: true as boolean | undefined, needsInstall: false, supported: true, permission: 'default', enabled: false };
  it('är dold när flaggan är av eller servern har push avstängt', () => {
    expect(reminderUi({ ...base, flag: false })).toBe('hidden');
    expect(reminderUi({ ...base, serverAvailable: false })).toBe('hidden');
  });
  it('på iPhone i en webbläsarflik visas förklaringen om hemskärmen', () => {
    expect(reminderUi({ ...base, needsInstall: true, supported: false })).toBe('needs-install');
  });
  it('olika lägen när installerad', () => {
    expect(reminderUi(base)).toBe('ready');
    expect(reminderUi({ ...base, enabled: true, permission: 'granted' })).toBe('on');
    expect(reminderUi({ ...base, permission: 'denied' })).toBe('blocked');
    expect(reminderUi({ ...base, supported: false })).toBe('unsupported');
  });
});

describe('resolveFlag', () => {
  it('enhetens val vinner över bygget, och bygget slår på för alla', () => {
    expect(resolveFlag(null, undefined)).toBe(false);
    expect(resolveFlag(null, 'true')).toBe(true);
    expect(resolveFlag('1', undefined)).toBe(true);
    expect(resolveFlag('0', 'true')).toBe(false);
    expect(resolveFlag('annat', 'false')).toBe(false);
  });
});

describe('enableReminder (iOS-ordningen: tillstånd först, server sist)', () => {
  const state = { enabled: false, time: '19:00', timeZone: 'Europe/Stockholm', pausedUntil: null, pushAvailable: true, vapidPublicKey: 'KEY', devices: 0 };
  const notif = (over: Record<string, unknown> = {}) => ({
    supported: () => true, needsInstall: () => false, permission: () => 'default' as const, requestPermission: vi.fn(async () => 'granted' as const),
    subscribe: vi.fn(async () => ({ endpoint: 'https://p/1', p256dh: 'P', auth: 'A' })), currentSubscription: async () => null, unsubscribe: async () => null, ...over
  });

  it('lyckas: ber om tillstånd, prenumererar med serverns nyckel, och sparar först sedan på servern', async () => {
    const order: string[] = [];
    vi.spyOn(api, 'reminders').mockResolvedValue(state);
    vi.spyOn(api, 'subscribePush').mockImplementation(async () => { order.push('subscribe'); });
    vi.spyOn(api, 'saveReminder').mockImplementation(async () => { order.push('save'); return state; });
    const n = notif();
    expect(await enableReminder('07:30', n)).toBe('enabled');
    expect(n.subscribe).toHaveBeenCalledWith('KEY');
    expect(order).toEqual(['subscribe', 'save']);
  });

  it('nekat tillstånd rör inte servern', async () => {
    vi.spyOn(api, 'reminders').mockResolvedValue(state);
    const sub = vi.spyOn(api, 'subscribePush').mockResolvedValue(undefined);
    const save = vi.spyOn(api, 'saveReminder').mockResolvedValue(state);
    expect(await enableReminder('07:30', notif({ requestPermission: async () => 'denied' }))).toBe('denied');
    expect(sub).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it('serverfel efter prenumerationen ger "failed" och slår inte på påminnelsen', async () => {
    vi.spyOn(api, 'reminders').mockResolvedValue(state);
    vi.spyOn(api, 'subscribePush').mockRejectedValue(new Error('500'));
    const save = vi.spyOn(api, 'saveReminder').mockResolvedValue(state);
    expect(await enableReminder('07:30', notif())).toBe('failed');
    expect(save).not.toHaveBeenCalled();
  });

  it('servern har push avstängt, eller prenumerationen gick inte', async () => {
    vi.spyOn(api, 'reminders').mockResolvedValue({ ...state, pushAvailable: false, vapidPublicKey: null });
    expect(await enableReminder('07:30', notif())).toBe('unavailable');
    vi.spyOn(api, 'reminders').mockResolvedValue(state);
    expect(await enableReminder('07:30', notif({ subscribe: async () => null }))).toBe('failed');
    expect(await enableReminder('07:30', notif({ supported: () => false }))).toBe('unsupported');
  });
});
