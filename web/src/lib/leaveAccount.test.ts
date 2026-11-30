import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// queue.ts skickar window-event; node har ingen window.
(globalThis as unknown as { window: EventTarget }).window = new EventTarget();

const { kv } = await import('../platform');
const { getActiveCollection, setActiveCollection } = await import('./activeCollection');
const { clearAuth, getAuth, setMe, setTokens } = await import('./auth');
const { keptNotice, leaveAccount } = await import('./leaveAccount');
const { cacheGet, cacheSet, enqueue, purgeUser, queueSize, sessionCacheKey } = await import('./queue');
const { loadRound, saveRound } = await import('./roundResume');
const { getSeen, setSeen } = await import('./achievementsSeen');

const tokens = (id: string) => ({
  accessToken: `access-${id}`,
  expiresAt: '2099-01-01T00:00:00Z',
  refreshToken: `refresh-${id}`,
  user: { id, email: `${id}@x.se`, displayName: id, role: 'user' }
});
const me = (id: string, course = 1) => ({
  id, email: `${id}@x.se`, displayName: id, role: 'user',
  courses: [{ id: course, name: 'Spanska', targetLanguage: 'es', supportLanguage: 'en', startRank: 0, estimatedVocabulary: null, cefr: null, placementAt: null }],
  activeCourseId: course, emailVerified: true
});
const body = (id: number) => ({ clozeId: id, mode: 'type' as const, answer: 'x', elapsedMs: 1000, hintUsed: false, clientId: `c${id}`, answeredAt: '2026-11-29T20:00:00Z' });
const review = (id: number, userId: string) => ({ id: `c${id}`, kind: 'review' as const, body: body(id), createdAt: id, userId });
const okReview = () => new Response(JSON.stringify({ verdict: 'correct', rating: 'good', correctAnswer: 'x', nextDueAt: '2026-12-01T00:00:00Z', intervalDays: 2 }), { status: 200 });
const key = { mode: 'choice', collection: null, focus: null } as const;
const round = (userId: string) => ({ v: 1 as const, userId, ...key, cards: [{ clozeId: 1 }, { clozeId: 2 }, { clozeId: 3 }] as never[], idx: 1, tally: ['good' as const], outcomes: [{ masteryBefore: 0 }] as never[], savedAt: Date.now() });

/** Servern: svarar 204 på utloggning, 200 på svar. */
function server(opts: { online?: boolean } = {}) {
  const calls: string[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    const u = String(url);
    if (opts.online === false) throw new TypeError('offline');
    calls.push(u);
    if (u.endsWith('/auth/logout') || u.endsWith('/auth/logout-all')) return new Response(null, { status: 204 });
    return okReview();
  });
  return calls;
}

async function signInWithLocalData(id: string) {
  setTokens(tokens(id));
  setMe(me(id));
  await cacheSet(sessionCacheKey('type', id, 1), { cards: [1, 2] });
  saveRound(round(id));
  setActiveCollection('top-1000', { userId: id, courseId: 1 });
}

beforeEach(async () => {
  vi.restoreAllMocks();
  clearAuth();
  for (const u of ['u1', 'u2']) await purgeUser(u);
});

describe('utloggning rensar användarens data på enheten (L3)', () => {
  it('rensar cachade rundor, sparad halvfärdig runda och vald samling, men inte en annan användares', async () => {
    server();
    await cacheSet(sessionCacheKey('type', 'u2', 1), { cards: [9] });
    saveRound(round('u2'));
    await signInWithLocalData('u1');

    const r = await leaveAccount(false);

    expect(r.kept).toBe(0);
    expect(getAuth().user).toBeNull();
    expect(kv.get('hueco.auth')).toBeNull();
    expect(await cacheGet(sessionCacheKey('type', 'u1', 1))).toBeUndefined();
    expect(loadRound('u1', key)).toBeNull();
    expect(kv.get('hueco.round.u1')).toBeNull();
    expect(getActiveCollection({ userId: 'u1', courseId: 1 })).toBeNull();
    // en annan användares data på samma enhet rörs inte
    expect(await cacheGet(sessionCacheKey('type', 'u2', 1))).toBeDefined();
    expect(kv.get('hueco.round.u2')).not.toBeNull();
  });

  it('rensar sedda prestationer (E6) för användaren och alla hens kurser, men inte en annan användares', async () => {
    server();
    setSeen('u2', 1, ['first-correct']);
    await signInWithLocalData('u1');
    setSeen('u1', 1, ['first-correct', 'streak-3']);
    setSeen('u1', 0, ['x']);

    await leaveAccount(false);

    expect(getSeen('u1', 1)).toBeNull();
    expect(getSeen('u1', 0)).toBeNull();
    expect(getSeen('u2', 1)).toEqual(new Set(['first-correct']));
  });

  it('skickar osynkade svar först när nätet finns, så inget blir kvar', async () => {
    const calls = server();
    await signInWithLocalData('u1');
    await enqueue(review(1, 'u1'));
    await enqueue(review(2, 'u1'));

    const r = await leaveAccount(false);

    expect(r.kept).toBe(0);
    expect(await queueSize('u1')).toBe(0);
    const order = calls.map((c) => (c.endsWith('/reviews') ? 'review' : 'logout'));
    expect(order).toEqual(['review', 'review', 'logout']);         // svaren skickades FÖRE utloggningen (token är då giltig)
  });

  it('behåller osynkade svar när nätet saknas, rensar allt annat och berättar hur många som väntar', async () => {
    server({ online: false });
    await signInWithLocalData('u1');
    await enqueue(review(1, 'u1'));
    await enqueue(review(2, 'u1'));
    await enqueue(review(3, 'u2'));

    const r = await leaveAccount(false);       // vanlig utloggning klarar offline

    expect(r.kept).toBe(2);
    expect(keptNotice(r.kept)).toContain('2 svar');
    expect(await queueSize('u1')).toBe(2);       // kvar
    expect(await queueSize('u2')).toBe(1);       // andras orörda
    expect(await cacheGet(sessionCacheKey('type', 'u1', 1))).toBeUndefined();
    expect(kv.get('hueco.round.u1')).toBeNull();
    expect(getAuth().user).toBeNull();
  });

  it('de kvarlämnade svaren skickas när samma konto loggar in igen, men aldrig under ett annat konto', async () => {
    server({ online: false });
    await signInWithLocalData('u1');
    await enqueue(review(1, 'u1'));
    await leaveAccount(false);

    const calls = server();
    const { flushQueue } = await import('./queue');
    setTokens(tokens('u2'));
    await flushQueue();
    expect(calls.filter((c) => c.endsWith('/reviews'))).toHaveLength(0);   // u2 skickar inte u1:s svar
    expect(await queueSize('u1')).toBe(1);

    setTokens(tokens('u1'));
    expect(await flushQueue()).toBe(1);
    expect(await queueSize('u1')).toBe(0);
  });

  it('"Logga ut överallt" synkar först, anropar servern och rensar på samma sätt', async () => {
    const calls = server();
    await signInWithLocalData('u1');
    await enqueue(review(1, 'u1'));

    const r = await leaveAccount(true);

    expect(r.kept).toBe(0);
    expect(calls.map((c) => c.split('/api/v1')[1])).toEqual(['/reviews', '/auth/logout-all']);
    expect(kv.get('hueco.round.u1')).toBeNull();
    expect(getAuth().user).toBeNull();
  });

  it('"Logga ut överallt" utan nät ändrar ingenting lokalt (felet visas, användaren är kvar inloggad med sina data)', async () => {
    server({ online: false });
    await signInWithLocalData('u1');
    await enqueue(review(1, 'u1'));

    await expect(leaveAccount(true)).rejects.toThrow();

    expect(getAuth().user?.id).toBe('u1');
    expect(await queueSize('u1')).toBe(1);
    expect(kv.get('hueco.round.u1')).not.toBeNull();
  });

  it('purgeUser utan keepQueue (kontoradering) tar fortfarande bort kön', async () => {
    await enqueue(review(7, 'u1'));
    await purgeUser('u1');
    expect(await queueSize('u1')).toBe(0);
  });

  it('keptNotice är tom när inget blev kvar', () => {
    expect(keptNotice(0)).toBeUndefined();
    expect(keptNotice(1)).toContain('1 svar');
  });
});
