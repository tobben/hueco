import { afterEach, describe, expect, it, vi } from 'vitest';

const { clearEmailBlock, isEmailBlocked, markEmailBlocked } = await import('./gate');
const { api, ApiError } = await import('../api');
const { clearAuth, setTokens } = await import('./auth');

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const tokens = { accessToken: 'a', expiresAt: '2099-01-01T00:00:00Z', refreshToken: 'r', user: { id: 'u1', email: 'a@b.se', displayName: 'T', role: 'user' } };

afterEach(() => { vi.restoreAllMocks(); clearEmailBlock(); });

describe('spärr för obekräftad e-post', () => {
  it('sätts när servern svarar 403 med email_not_verified, och felet bär koden', async () => {
    clearAuth(); setTokens(tokens);
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ error: 'Bekräfta din e-postadress först.', code: 'email_not_verified' }, 403));
    expect(isEmailBlocked()).toBe(false);
    const err = await api.stats().catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(403);
    expect(err.code).toBe('email_not_verified');
    expect(err.message).toBe('Bekräfta din e-postadress först.');
    expect(isEmailBlocked()).toBe(true);
  });

  it('sätts inte av ett vanligt 403 (annan kod)', async () => {
    clearAuth(); setTokens(tokens);
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ error: 'Förbjudet', code: null }, 403));
    await api.stats().catch(() => undefined);
    expect(isEmailBlocked()).toBe(false);
  });

  it('kan sättas och lyftas', () => {
    markEmailBlocked();
    expect(isEmailBlocked()).toBe(true);
    clearEmailBlock();
    expect(isEmailBlocked()).toBe(false);
  });

  it('radera konto: 403 med spärr-koden är INTE "fel lösenord", men vanligt 403 är det', async () => {
    clearAuth(); setTokens(tokens);
    const spy = vi.spyOn(globalThis, 'fetch');
    spy.mockResolvedValueOnce(json({ error: 'Bekräfta din e-postadress först.', code: 'email_not_verified' }, 403));
    const gated = await api.deleteMe('x').catch((e) => e);
    expect(gated.message).toBe('Bekräfta din e-postadress först.');
    clearEmailBlock();
    spy.mockResolvedValueOnce(json({ error: 'Fel lösenord.', code: null }, 403));
    const wrong = await api.deleteMe('x').catch((e) => e);
    expect(wrong.message).toBe('Fel lösenord. Kontot är inte raderat.');
  });
});
