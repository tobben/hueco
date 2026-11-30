import { beforeEach, describe, expect, it, vi } from 'vitest';

const { api, ApiError, refreshTokens } = await import('../api');
const { clearAuth, getActiveCourseId, getAuth, isLoggedIn, setMe, setTokens } = await import('./auth');

const user = { id: 'u1', email: 'a@b.se', displayName: 'Tobias', role: 'user' };
const tokens = (n: number) => ({ accessToken: `access-${n}`, expiresAt: '2099-01-01T00:00:00Z', refreshToken: `refresh-${n}`, user });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

interface Call { url: string; method: string; auth: string; body: unknown }
/** Fejkad server: access-N är giltig bara om N === `valid`. Refresh roterar. */
function fakeServer(opts: { refreshStatus?: number; refreshFails?: boolean; newTokenRejected?: boolean } = {}) {
  const calls: Call[] = [];
  const server = { valid: 1, next: 2, calls, refreshes: 0, usedRefresh: new Set<string>() };
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, method: init?.method ?? 'GET', auth: headers.get('Authorization') ?? '', body });
    if (url.endsWith('/auth/refresh')) {
      server.refreshes++;
      if (opts.refreshFails) throw new TypeError('offline');
      await new Promise((r) => setTimeout(r, 15)); // gör att samtidiga anrop hinner dela löftet
      if (opts.refreshStatus) return json({ error: 'nej' }, opts.refreshStatus);
      if (server.usedRefresh.has(body.refreshToken)) return json({ error: 'återanvänd' }, 401);
      server.usedRefresh.add(body.refreshToken);
      const issued = server.next++;
      if (!opts.newTokenRejected) server.valid = issued;
      return json(tokens(issued));
    }
    if (url.includes('/auth/')) return json({ error: 'fel' }, 401);
    if (headers.get('Authorization') !== `Bearer access-${server.valid}`) return json({ error: 'utgången' }, 401);
    if (url.includes('/session')) return json({ cards: [], today: { dueRemaining: 0, newRemaining: 0 } });
    if (url.includes('/me') && init?.method === 'DELETE') return body.password === 'rätt-lösenord' ? new Response(null, { status: 204 }) : json({ error: 'Fel lösenord' }, 403);
    return json([]);
  });
  return server;
}

beforeEach(() => {
  vi.restoreAllMocks();
  clearAuth();
  setTokens(tokens(1));
});

describe('v1-anrop', () => {
  it('använder /api/v1 och bearer-token, aldrig X-Api-Key', async () => {
    const s = fakeServer();
    await api.collections();
    expect(s.calls[0].url).toBe('/api/v1/collections');
    expect(s.calls[0].auth).toBe('Bearer access-1');
  });

  it('skickar ?course= när aktiv kurs är känd, annars inte', async () => {
    const s = fakeServer();
    await api.stats();
    await api.stats(true);
    await api.session('type', 5, 'top-1000');
    setMe({ ...user, courses: [{ id: 7, name: 'Spanska', targetLanguage: 'es', supportLanguage: 'en', startRank: 0, estimatedVocabulary: null, cefr: null, placementAt: null }], activeCourseId: 7, emailVerified: true });
    expect(getActiveCourseId()).toBe(7);
    await api.stats();
    await api.stats(true);
    await api.collections();
    await api.session('choice', 10);
    await api.session('choice', 10, 'a b');
    expect(s.calls.map((c) => c.url)).toEqual([
      '/api/v1/stats',
      '/api/v1/stats?progress=true',
      '/api/v1/session?mode=type&size=5&collection=top-1000',
      '/api/v1/stats?course=7',
      '/api/v1/stats?course=7&progress=true',
      '/api/v1/collections?course=7',
      '/api/v1/session?mode=choice&size=10&course=7',
      '/api/v1/session?mode=choice&size=10&collection=a%20b&course=7'
    ]);
  });
});

describe('förnyelse av token', () => {
  it('förnyar vid 401 och gör om anropet med den nya token', async () => {
    const s = fakeServer();
    s.valid = 2; s.next = 3; // servern har redan gått vidare: access-1 är utgången
    s.usedRefresh.clear();
    await expect(api.collections()).resolves.toEqual([]);
    expect(s.refreshes).toBe(1);
    expect(s.calls.filter((c) => c.url.endsWith('/collections')).map((c) => c.auth)).toEqual(['Bearer access-1', 'Bearer access-3']);
    expect(getAuth().accessToken).toBe('access-3');
  });

  it('samtidiga anrop delar EN förnyelse så att refresh-token inte används två gånger', async () => {
    const s = fakeServer();
    s.valid = 99; // access-1 är utgången
    s.next = 100;
    const r = await Promise.all([api.stats(), api.collections(), api.session('type', 10), api.settings(), api.about()]);
    expect(r).toHaveLength(5);
    expect(s.refreshes).toBe(1);
    expect(s.calls.filter((c) => c.url.endsWith('/auth/refresh'))[0].body).toEqual({ refreshToken: 'refresh-1' });
    expect(isLoggedIn()).toBe(true);
  });

  it('roterar: nästa förnyelse använder den nya refresh-token', async () => {
    const s = fakeServer();
    s.valid = 50; s.next = 51;
    await api.stats();
    s.valid = 80; s.next = 81; // utgången igen
    await api.stats();
    const bodies = s.calls.filter((c) => c.url.endsWith('/auth/refresh')).map((c) => (c.body as { refreshToken: string }).refreshToken);
    expect(bodies).toEqual(['refresh-1', 'refresh-51']);
  });

  it('loggar ut och kastar tydligt fel när servern nekar förnyelsen', async () => {
    const s = fakeServer({ refreshStatus: 401 });
    s.valid = 9;
    const e = await api.stats().catch((x) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect(e.status).toBe(401);
    expect(e.message).toMatch(/logga in igen/i);
    expect(isLoggedIn()).toBe(false);
    expect(getAuth().refreshToken).toBe('');
  });

  it('försöker bara en gång: 401 igen efter förnyelse loggar ut', async () => {
    const s = fakeServer({ newTokenRejected: true });
    s.valid = 99; // servern godkänner varken access-1 eller den nyutfärdade
    s.next = 5;
    await expect(api.stats()).rejects.toMatchObject({ status: 401 });
    expect(s.refreshes).toBe(1);
    expect(isLoggedIn()).toBe(false);
  });

  it('behåller inloggningen vid nätverksfel under förnyelse', async () => {
    const s = fakeServer({ refreshFails: true });
    s.valid = 9;
    const e = await api.stats().catch((x) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect(e.network).toBe(true);
    expect(isLoggedIn()).toBe(true);
    expect(getAuth().refreshToken).toBe('refresh-1');
  });

  it('refreshTokens utan refresh-token returnerar false utan nätanrop', async () => {
    const f = vi.spyOn(globalThis, 'fetch');
    clearAuth();
    await expect(refreshTokens()).resolves.toBe(false);
    expect(f).not.toHaveBeenCalled();
  });
});

describe('konto', () => {
  it('login: 401 ger ett tydligt svenskt fel och skickar ingen token', async () => {
    const s = fakeServer();
    clearAuth();
    await expect(api.login('a@b.se', 'fel')).rejects.toMatchObject({ status: 401, message: 'Fel e-postadress eller lösenord.' });
    expect(s.calls[0].auth).toBe('');
    expect(s.refreshes).toBe(0);
  });

  it('register: 409 och 400 mappas till begripliga fel', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json({ error: 'x' }, 409));
    await expect(api.register('a@b.se', 'långtlösenord', 'T')).rejects.toMatchObject({ status: 409, message: expect.stringMatching(/redan ett konto/) });
    vi.restoreAllMocks();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json({ error: 'x' }, 400));
    await expect(api.register('a', 'kort', 'T')).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/minst 10/) });
  });

  it('register skickar e-post, lösenord och visningsnamn', async () => {
    const s = fakeServer();
    vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async (_u, init) => { s.calls.push({ url: 'x', method: 'POST', auth: '', body: JSON.parse(String(init?.body)) }); return json(tokens(1), 201); });
    const r = await api.register('a@b.se', 'långtlösenord', 'Tobias');
    expect(r.user.displayName).toBe('Tobias');
    expect(s.calls[0].body).toEqual({ email: 'a@b.se', password: 'långtlösenord', displayName: 'Tobias', inviteCode: null });
  });

  it('deleteMe: fel lösenord ger 403 och ett tydligt fel, utan förnyelse och utan utloggning', async () => {
    const s = fakeServer();
    await expect(api.deleteMe('fel')).rejects.toMatchObject({ status: 403, message: 'Fel lösenord. Kontot är inte raderat.' });
    expect(s.refreshes).toBe(0); // 403 är inte en tokenfråga: ingen gissning, ingen förnyelse
    expect(isLoggedIn()).toBe(true);
  });

  it('deleteMe, changePassword och changeEmail: ett 403 med kod är en spärr som servern förklarar, inte "fel lösenord"', async () => {
    fakeServer();
    const forbidden = () => json({ error: 'Den åtgärden är avstängd för det här kontot.', code: 'some_block' }, 403);
    for (const call of [() => api.deleteMe('x'), () => api.changePassword('x', 'yyyyyyyyyyyy'), () => api.changeEmail('a@b.se', 'x')]) {
      vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async () => forbidden());
      await expect(call()).rejects.toMatchObject({ status: 403, message: 'Den åtgärden är avstängd för det här kontot.' });
    }
    expect(isLoggedIn()).toBe(true);
  });

  it('deleteMe: rätt lösenord ger 204', async () => {
    const s = fakeServer();
    await expect(api.deleteMe('rätt-lösenord')).resolves.toBeUndefined();
    expect(s.calls.at(-1)).toMatchObject({ method: 'DELETE', body: { password: 'rätt-lösenord' } });
  });

  it('deleteMe: 401 går den vanliga förnyelsevägen och lyckas med den nya token', async () => {
    const s = fakeServer();
    s.valid = 7; s.next = 8; // access-token utgången
    await expect(api.deleteMe('rätt-lösenord')).resolves.toBeUndefined();
    expect(s.refreshes).toBe(1);
  });

  it('deleteMe: 401 med nekad förnyelse betyder utgången session, inte fel lösenord', async () => {
    const s = fakeServer({ refreshStatus: 401 });
    s.valid = 7;
    await expect(api.deleteMe('rätt-lösenord')).rejects.toMatchObject({ status: 401, message: expect.stringMatching(/logga in igen/i) });
    expect(isLoggedIn()).toBe(false);
  });

  it('403 på andra anrop förnyar inte heller', async () => {
    const s = fakeServer();
    vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async () => json({ error: 'förbjuden' }, 403));
    await expect(api.stats()).rejects.toMatchObject({ status: 403 });
    expect(s.refreshes).toBe(0);
    expect(isLoggedIn()).toBe(true);
  });

  it('logout offline kastar inte', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
    await expect(api.logout('refresh-1')).resolves.toBeUndefined();
  });

  it('exportMe returnerar en blob', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{"a":1}', { status: 200 }));
    const blob = await api.exportMe();
    expect(await blob.text()).toBe('{"a":1}');
  });
});

describe('byta lösenord och e-post', () => {
  const calls = () => (globalThis.fetch as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls;

  it('ersätter lagrade tokens med den nya sessionen, så att den här enheten inte loggas ut', async () => {
    setMe({ ...user, courses: [{ id: 1, name: 'Spanska', targetLanguage: 'es', supportLanguage: 'en', startRank: 0, estimatedVocabulary: null, cefr: null, placementAt: null }], activeCourseId: 1, emailVerified: true });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(tokens(5)));
    const before = getAuth().refreshToken;

    await api.changePassword('gammalt-losenord', 'nytt-langt-losenord');

    const [url, init] = calls()[0];
    expect(url).toBe('/api/v1/me/change-password');
    expect(JSON.parse(String(init.body))).toEqual({ currentPassword: 'gammalt-losenord', newPassword: 'nytt-langt-losenord' });
    expect(before).toBe('refresh-1');
    expect(getAuth().accessToken).toBe('access-5');
    expect(getAuth().refreshToken).toBe('refresh-5');
    expect(isLoggedIn()).toBe(true);
    expect(getAuth().me?.activeCourseId).toBe(1);   // profilen behålls (samma användare)
  });

  it('fel nuvarande lösenord (403): tydligt meddelande, tokens oförändrade, fortfarande inloggad', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ error: 'Fel lösenord.', code: null }, 403));
    const err = await api.changePassword('fel', 'nytt-langt-losenord').catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(403);
    expect(err.message).toBe('Fel nuvarande lösenord.');
    expect(getAuth().accessToken).toBe('access-1');
    expect(isLoggedIn()).toBe(true);
  });

  it('för kort nytt lösenord (400): serverns text visas', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ error: 'Lösenordet måste vara minst 10 tecken.', code: null }, 400));
    const err = await api.changePassword('gammalt', 'kort').catch((e) => e);
    expect(err.message).toBe('Lösenordet måste vara minst 10 tecken.');
    expect(getAuth().accessToken).toBe('access-1');
  });

  it('byt e-post: 204 lyckas, 403 = fel lösenord, 409 = upptagen, 400 = serverns text', async () => {
    const spy = vi.spyOn(globalThis, 'fetch');
    spy.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(api.changeEmail('ny@b.se', 'losenord-123')).resolves.toBeUndefined();
    expect(JSON.parse(String(calls()[0][1].body))).toEqual({ newEmail: 'ny@b.se', password: 'losenord-123' });

    spy.mockResolvedValueOnce(json({ error: 'Fel lösenord.', code: null }, 403));
    expect((await api.changeEmail('ny@b.se', 'x').catch((e) => e)).message).toBe('Fel lösenord.');
    spy.mockResolvedValueOnce(json({ error: 'E-postadressen används redan.', code: null }, 409));
    expect((await api.changeEmail('ny@b.se', 'x').catch((e) => e)).message).toBe('Den adressen används redan.');
    spy.mockResolvedValueOnce(json({ error: 'Det är redan din e-postadress.', code: null }, 400));
    expect((await api.changeEmail('a@b.se', 'x').catch((e) => e)).message).toBe('Det är redan din e-postadress.');
  });
});

describe('publika flöden (länkar i mejl)', () => {
  const lastCall = () => {
    const c = (globalThis.fetch as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls.at(-1)!;
    return { url: c[0], init: c[1], auth: new Headers(c[1].headers).get('Authorization') };
  };

  it('skickas utan token, till rätt adress och med rätt kropp', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(null, { status: 204 }));
    await api.forgotPassword('a@b.se');
    expect(lastCall().url).toBe('/api/v1/auth/forgot-password');
    expect(lastCall().auth).toBeNull();
    expect(JSON.parse(String(lastCall().init.body))).toEqual({ email: 'a@b.se' });

    await api.resetPassword('tok', 'nytt-langt-losenord');
    expect(lastCall().url).toBe('/api/v1/auth/reset-password');
    expect(JSON.parse(String(lastCall().init.body))).toEqual({ token: 'tok', newPassword: 'nytt-langt-losenord' });

    await api.verifyEmail('tok2');
    expect(lastCall().url).toBe('/api/v1/auth/verify-email');
    await api.confirmEmailChange('tok3');
    expect(lastCall().url).toBe('/api/v1/auth/confirm-email-change');
    expect(lastCall().auth).toBeNull();
  });

  it('en ogiltig länk (400 invalid_token) ger samma tydliga text och exponerar koden', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json({ error: 'servertext', code: 'invalid_token' }, 400));
    for (const call of [() => api.verifyEmail('x'), () => api.resetPassword('x', 'nytt-langt-losenord'), () => api.confirmEmailChange('x')]) {
      const err = await call().catch((e) => e);
      expect(err).toBeInstanceOf(ApiError);
      expect(err.code).toBe('invalid_token');
      expect(err.message).toBe('Länken är ogiltig eller har gått ut.');
    }
  });

  it('för svagt lösenord vid återställning (400 utan kod) visar serverns text och är inte ett länkfel', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ error: 'Lösenordet måste vara minst 10 tecken.', code: null }, 400));
    const err = await api.resetPassword('tok', 'kort').catch((e) => e);
    expect(err.code).toBeNull();
    expect(err.message).toBe('Lösenordet måste vara minst 10 tecken.');
  });

  it('upptagen adress vid bekräftelse (409) ger en tydlig text', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ error: 'E-postadressen används redan.', code: null }, 409));
    expect((await api.confirmEmailChange('x').catch((e) => e)).message).toBe('Den adressen hann bli upptagen. Välj en annan i Inställningar.');
  });

  it('nätverksfel är ett nätverksfel (inte ett länkfel)', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
    const err = await api.forgotPassword('a@b.se').catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.network).toBe(true);
  });

  it('skicka om verifiering kräver inloggning och går till rätt adress', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(null, { status: 204 }));
    await api.resendVerification();
    expect(lastCall().url).toBe('/api/v1/auth/resend-verification');
    expect(lastCall().init.method).toBe('POST');
    expect(lastCall().auth).toBe('Bearer access-1');
  });
});

describe('session utan size', () => {
  it('utelämnar size så att servern använder rundstorleken ur inställningarna', async () => {
    const s = fakeServer();
    await api.session('type');
    await api.session('choice', undefined, 'top-1000');
    await api.session('choice', undefined, null);
    expect(s.calls.map((c) => c.url)).toEqual([
      '/api/v1/session?mode=type',
      '/api/v1/session?mode=choice&collection=top-1000',
      '/api/v1/session?mode=choice'
    ]);
  });
});
