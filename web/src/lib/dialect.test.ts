import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getSpeechDialect, kv, setSpeechDialect } from '../platform';

const settings = vi.fn();
const saveSettings = vi.fn();
vi.mock('../api', () => ({ api: { settings: (...a: unknown[]) => settings(...a), saveSettings: (...a: unknown[]) => saveSettings(...a) } }));

import { DIALECTS, adoptServerDialect, applyLocalDialect, dialectLabel, isDialect, loadDialect, saveDialect, syncDialect } from './dialect';

const KEY = 'hueco.dialect.';   // inget inloggat konto i testet: tomt användar-id

beforeEach(() => {
  kv.remove(KEY);
  setSpeechDialect(null);
  settings.mockReset(); saveSettings.mockReset();
});

describe('dialekt (ADR 0025)', () => {
  it('tre dialekter med svenska namn, och bara dem är giltiga', () => {
    expect(DIALECTS.map((d) => d.id)).toEqual(['es-ES', 'es-MX', 'es-AR']);
    expect(DIALECTS.map((d) => d.label)).toEqual(['Spanien', 'Latinamerika', 'Argentina']);
    expect(isDialect('es-AR')).toBe(true);
    expect(isDialect('es')).toBe(false);
    expect(isDialect(null)).toBe(false);
    expect(dialectLabel(null)).toBe('Spanien');
    expect(dialectLabel('es-AR')).toBe('Argentina');
  });

  it('standard är es-ES; ett ogiltigt värde i talsyntesen blir es-ES', () => {
    expect(getSpeechDialect()).toBe('es-ES');
    setSpeechDialect('es-MX'); expect(getSpeechDialect()).toBe('es-MX');
    setSpeechDialect('xx' as never); expect(getSpeechDialect()).toBe('es-ES');
  });

  it('saveDialect sparar lokalt, byter talsyntesen direkt och skickar ovanpå serverns inställningar', async () => {
    settings.mockResolvedValue({ roundSize: 12, dialect: null });
    saveSettings.mockImplementation(async (s: unknown) => s);
    const r = await saveDialect('es-AR');
    expect(loadDialect()).toBe('es-AR');
    expect(getSpeechDialect()).toBe('es-AR');
    expect(saveSettings).toHaveBeenCalledWith({ roundSize: 12, dialect: 'es-AR' });
    expect(r).toMatchObject({ dialect: 'es-AR' });
  });

  it('offline: valet består lokalt, saveDialect kastar inte, och syncDialect skickar det senare', async () => {
    settings.mockRejectedValue(new Error('offline'));
    expect(await saveDialect('es-MX')).toBeNull();
    expect(loadDialect()).toBe('es-MX');
    expect(getSpeechDialect()).toBe('es-MX');
    settings.mockReset(); saveSettings.mockReset();
    settings.mockResolvedValue({ dialect: null });
    saveSettings.mockImplementation(async (s: unknown) => s);
    expect(await syncDialect({ dialect: null })).toMatchObject({ dialect: 'es-MX' });
    expect(await syncDialect({ dialect: 'es-AR' })).toBeNull();   // servern har redan ett val: servern vinner
    expect(await syncDialect(null)).toBeNull();
  });

  it('serverns val vinner och sparas lokalt; utan serverval gäller det lokala', () => {
    adoptServerDialect({ dialect: 'es-AR' });
    expect(loadDialect()).toBe('es-AR'); expect(getSpeechDialect()).toBe('es-AR');
    kv.set(KEY, 'es-MX');
    adoptServerDialect({ dialect: null });
    expect(getSpeechDialect()).toBe('es-MX');
    kv.remove(KEY);
    expect(applyLocalDialect()).toBeNull();
    expect(getSpeechDialect()).toBe('es-ES');
  });

  it('ett trasigt lokalt värde ignoreras', () => {
    kv.set(KEY, 'klingon');
    expect(loadDialect()).toBeNull();
  });
});
