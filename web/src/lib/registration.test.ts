import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { canRegister, cleanInviteCode, CLOSED_MSG, INVITE_MSG, modeFromError, needsInviteCode, parseMode, registerErrorMessage } from './registration';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

afterEach(() => vi.restoreAllMocks());

describe('registreringsläge', () => {
  it('parseMode läser läget och faller tillbaka på öppet vid allt oväntat', () => {
    expect(parseMode({ mode: 'invite' })).toBe('invite');
    expect(parseMode({ mode: 'closed' })).toBe('closed');
    expect(parseMode({ mode: 'open' })).toBe('open');
    for (const bad of [null, undefined, {}, { mode: 'x' }, { mode: 3 }, 'invite', []]) expect(parseMode(bad)).toBe('open');
  });

  it('fliken visas utom när registreringen är stängd, och fältet bara i invite', () => {
    expect(['open', 'invite', 'closed'].map((m) => canRegister(m as never))).toEqual([true, true, false]);
    expect(['open', 'invite', 'closed'].map((m) => needsInviteCode(m as never))).toEqual([false, true, false]);
  });

  it('felkoderna ger svenska meddelanden och rättar klientens bild av läget', () => {
    expect(registerErrorMessage('invite_required')).toBe(INVITE_MSG);
    expect(registerErrorMessage('registration_closed')).toBe(CLOSED_MSG);
    expect(registerErrorMessage('annat')).toBeNull();
    expect(registerErrorMessage(null)).toBeNull();
    expect(modeFromError('invite_required')).toBe('invite');
    expect(modeFromError('registration_closed')).toBe('closed');
    expect(modeFromError(null)).toBeNull();
  });

  it('cleanInviteCode trimmar och ger null för tomt', () => {
    expect(cleanInviteCode('  abc-123 \n')).toBe('abc-123');
    expect(cleanInviteCode('   ')).toBeNull();
    expect(cleanInviteCode('')).toBeNull();
  });
});

describe('api: registrering med kod', () => {
  it('register skickar inviteCode (trimmad) eller null, och koden hamnar inte i konsolen', async () => {
    const bodies: unknown[] = [];
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_u, init) => {
      bodies.push(JSON.parse(String(init?.body)));
      return json({ error: 'x', code: 'invite_required' }, 403);
    });
    await expect(api.register('a@b.se', 'långtlösenord', 'T', '  hemlig-kod-123 ')).rejects.toMatchObject({ status: 403, code: 'invite_required', message: INVITE_MSG });
    await expect(api.register('a@b.se', 'långtlösenord', 'T')).rejects.toMatchObject({ code: 'invite_required' });
    expect(bodies[0]).toMatchObject({ inviteCode: 'hemlig-kod-123' });
    expect(bodies[1]).toMatchObject({ inviteCode: null });
    expect(JSON.stringify([...log.mock.calls, ...err.mock.calls])).not.toContain('hemlig-kod-123');
  });

  it('register: registration_closed ger texten om stängd registrering', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json({ error: 'Registreringen är stängd.', code: 'registration_closed' }, 403));
    await expect(api.register('a@b.se', 'långtlösenord', 'T')).rejects.toMatchObject({ status: 403, code: 'registration_closed', message: CLOSED_MSG });
  });

  it('registrationMode hämtar läget utan token och faller tillbaka på öppet om servern inte svarar', async () => {
    const calls: { url: string; auth: string | null }[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (u, init) => {
      calls.push({ url: String(u), auth: new Headers(init?.headers).get('Authorization') });
      return json({ mode: 'invite' });
    });
    expect(await api.registrationMode()).toBe('invite');
    expect(calls[0].url).toMatch(/\/api\/v1\/auth\/registration$/);
    expect(calls[0].auth).toBeNull();

    vi.restoreAllMocks();
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
    expect(await api.registrationMode()).toBe('open');
    vi.restoreAllMocks();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json({ error: 'x' }, 500));
    expect(await api.registrationMode()).toBe('open');
  });
});
