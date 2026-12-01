import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// queue.ts skickar window-event; node har ingen window.
(globalThis as unknown as { window: EventTarget }).window = new EventTarget();

const { asyncStore } = await import('../platform');
const { clearAuth, setTokens } = await import('./auth');
const { cacheGet, cacheSet, enqueue, flushQueue, purgeUser, queueSize, queueTimers, sessionCacheKey } = await import('./queue');

const tokens = (id: string) => ({
  accessToken: `access-${id}`,
  expiresAt: '2099-01-01T00:00:00Z',
  refreshToken: `refresh-${id}`,
  user: { id, email: `${id}@x.se`, displayName: id, role: 'user' }
});
const login = (id: string) => setTokens(tokens(id));

const body = (id: number) => ({ clozeId: id, mode: 'type' as const, answer: 'x', elapsedMs: 1000, hintUsed: false, clientId: `c${id}`, answeredAt: '2026-11-29T20:00:00Z' });
const review = (id: number, userId: string, createdAt = id) => ({ id: `c${id}`, kind: 'review' as const, body: body(id), createdAt, userId });
const ok = () => new Response(JSON.stringify({ verdict: 'correct', rating: 'good', correctAnswer: 'x', nextDueAt: '2026-12-01T00:00:00Z', intervalDays: 2 }), { status: 200 });

describe('förhämtad runda per samling', () => {
  it('nyckeln skiljer samlingar åt, och "alla samlingar" skiljs från en vald', () => {
    const all = sessionCacheKey('type', 'u1', 1);
    const one = sessionCacheKey('type', 'u1', 1, 'top-1000');
    const other = sessionCacheKey('type', 'u1', 1, 'top-5000');
    expect(new Set([all, one, other]).size).toBe(3);
    expect(sessionCacheKey('type', 'u1', 1, null)).toBe(all);
    expect(sessionCacheKey('type', 'u1', 1, undefined)).toBe(all);
    expect(one).toBe('u1:1:session:type:top-1000');
  });

  it('en runda ur en samling hamnar inte under en annan samlings nyckel', async () => {
    await cacheSet(sessionCacheKey('type', 'u2', 1, 'top-1000'), { cards: [1] });
    expect(await cacheGet(sessionCacheKey('type', 'u2', 1, 'top-5000'))).toBeUndefined();
    expect(await cacheGet(sessionCacheKey('type', 'u2', 1))).toBeUndefined();
    expect(await cacheGet(sessionCacheKey('type', 'u2', 1, 'top-1000'))).toEqual({ cards: [1] });
    await purgeUser('u2');
  });
});

describe('offline-kö', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => ok());
    for (const u of ['u1', 'u2', 'u3']) await purgeUser(u);
    login('u1');
    await flushQueue(); // tömmer eventuella legacy-poster
  });

  it('obekräftad e-post (403 email_not_verified) kastar inte bort köade svar: de väntar tills adressen är bekräftad', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ error: 'Bekräfta din e-postadress först.', code: 'email_not_verified' }), { status: 403 }));
    await enqueue(review(1, 'u1'));
    await enqueue(review(2, 'u1'));
    expect(await flushQueue()).toBe(0);
    expect(await queueSize()).toBe(2);            // kvar, inte bortkastade
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => ok());
    expect(await flushQueue()).toBe(2);           // skickas när spärren är lyft
    expect(await queueSize()).toBe(0);
  });

  it('ett vanligt 403 (inte spärren) kastas bort som övriga 4xx', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ error: 'Nej', code: null }), { status: 403 }));
    await enqueue(review(9, 'u1'));
    await flushQueue();
    expect(await queueSize()).toBe(0);
  });

  it('töms i ordning när nätet fungerar', async () => {
    const calls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_u, init) => { calls.push(JSON.parse(String(init?.body)).clientId); return ok(); });
    await enqueue(review(2, 'u1'));
    await enqueue(review(1, 'u1'));
    expect(await queueSize()).toBe(2);
    expect(await flushQueue()).toBe(2);
    expect(calls).toEqual(['c1', 'c2']);
    expect(await queueSize()).toBe(0);
  });

  it('skickar med den inloggade användarens token', async () => {
    const auth: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_u, init) => { auth.push(new Headers(init?.headers).get('Authorization') ?? ''); return ok(); });
    await enqueue(review(10, 'u1'));
    await flushQueue();
    expect(auth).toEqual(['Bearer access-u1']);
  });

  it('behåller kön vid nätverksfel', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
    await enqueue(review(3, 'u1'));
    expect(await flushQueue()).toBe(0);
    expect(await queueSize()).toBe(1);
  });

  it('kastar objekt som servern nekar (4xx)', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{"error":"nej"}', { status: 404 }));
    await enqueue({ id: 'c4', kind: 'known', clozeId: 999, createdAt: 4, userId: 'u1' });
    await flushQueue();
    expect(await queueSize()).toBe(0);
  });

  it.each([408, 425])('behåller svaret vid övergående %i (tidsgräns i en proxy) i stället för att kasta det', async (status) => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{"error":"senare"}', { status }));
    await enqueue(review(40, 'u1'));
    expect(await flushQueue()).toBe(0);
    expect(await queueSize()).toBe(1);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => ok());
    expect(await flushQueue()).toBe(1);
    expect(await queueSize()).toBe(0);
  });

  it('skickar ingenting när ingen är inloggad, och behåller kön', async () => {
    const f = vi.spyOn(globalThis, 'fetch');
    await enqueue(review(5, 'u1'));
    clearAuth();
    expect(await flushQueue()).toBe(0);
    expect(f).not.toHaveBeenCalled();
    login('u1');
    expect(await queueSize('u1')).toBe(1);
    expect(await flushQueue()).toBe(1);
  });

  it('skickar aldrig en annan användares poster, och rör dem inte', async () => {
    const seen: { auth: string; id: string }[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_u, init) => {
      seen.push({ auth: new Headers(init?.headers).get('Authorization') ?? '', id: JSON.parse(String(init?.body)).clientId });
      return ok();
    });
    await enqueue(review(21, 'u1'));
    await enqueue(review(22, 'u2'));

    login('u2');
    expect(await flushQueue()).toBe(1);
    expect(seen).toEqual([{ auth: 'Bearer access-u2', id: 'c22' }]);
    expect(await queueSize('u1')).toBe(1); // u1:s svar ligger kvar

    login('u1');
    expect(await flushQueue()).toBe(1);
    expect(seen[1]).toEqual({ auth: 'Bearer access-u1', id: 'c21' });
  });

  it('räknar bara den inloggade användarens poster', async () => {
    await enqueue(review(31, 'u1'));
    await enqueue(review(32, 'u2'));
    await enqueue(review(33, 'u2'));
    expect(await queueSize()).toBe(1);
    expect(await queueSize('u2')).toBe(2);
    expect(await queueSize('ingen')).toBe(0);
  });

  describe('429 (för många anrop)', () => {
    const limited = (retryAfter?: string) =>
      new Response(JSON.stringify({ error: 'För många anrop.', code: 'rate_limited' }), {
        status: 429,
        headers: retryAfter ? { 'Retry-After': retryAfter } : {}
      });

    it('väntar Retry-After och skickar samma svar igen i stället för att kasta det', async () => {
      const waits: number[] = [];
      vi.spyOn(queueTimers, 'wait').mockImplementation(async (ms) => { waits.push(ms); });
      let n = 0;
      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => (++n === 1 ? limited('2') : ok()));
      await enqueue(review(60, 'u1'));

      expect(await flushQueue()).toBe(1);
      expect(waits).toEqual([2000]);
      expect(n).toBe(2);
      expect(await queueSize()).toBe(0);
    });

    it('en kö på 100 svar töms helt och i ordning även när servern bromsar var 40:e anrop', async () => {
      const waits: number[] = [];
      vi.spyOn(queueTimers, 'wait').mockImplementation(async (ms) => { waits.push(ms); });
      const accepted: string[] = [];
      let inWindow = 0;
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (_u, init) => {
        if (inWindow >= 40) { inWindow = 0; return limited('3'); } // nytt fönster efter väntan
        inWindow++;
        accepted.push(JSON.parse(String(init?.body)).clientId);
        return ok();
      });
      for (let i = 1; i <= 100; i++) await enqueue(review(1000 + i, 'u1', i));

      expect(await flushQueue()).toBe(100);
      expect(accepted).toEqual(Array.from({ length: 100 }, (_, i) => `c${1001 + i}`)); // inget tappat, ingen dubblett, i ordning
      expect(waits).toEqual([3000, 3000]);
      expect(await queueSize()).toBe(0);
    });

    it('saknas Retry-After används en rimlig standard, och för långa värden kapas', async () => {
      const waits: number[] = [];
      vi.spyOn(queueTimers, 'wait').mockImplementation(async (ms) => { waits.push(ms); });
      const answers = [limited(), limited('9999'), ok()];
      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => answers.shift()!);
      await enqueue(review(70, 'u1'));
      expect(await flushQueue()).toBe(1);
      expect(waits).toEqual([5000, 65000]);
    });

    it('ger upp för den här gången om servern fortsätter bromsa, men behåller svaret i kön', async () => {
      vi.spyOn(queueTimers, 'wait').mockImplementation(async () => undefined);
      const f = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => limited('1'));
      await enqueue(review(80, 'u1'));
      await enqueue(review(81, 'u1'));

      expect(await flushQueue()).toBe(0);
      expect(f).toHaveBeenCalledTimes(6); // första försöket och fem omförsök, sedan stopp (rör inte nästa post)
      expect(await queueSize()).toBe(2);  // ingenting bortkastat

      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => ok());
      expect(await flushQueue()).toBe(2);
    });
  });

  it('kastar poster utan användare (från före konton) i stället för att gissa ägare', async () => {
    const f = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => ok());
    await asyncStore('hueco', 'queue').set('legacy1', { id: 'legacy1', kind: 'review', body: body(40), createdAt: 1 });
    await flushQueue();
    expect(f).not.toHaveBeenCalled();
    expect(await asyncStore('hueco', 'queue').get('legacy1')).toBeUndefined();
  });

  it('purgeUser tar bort användarens kö och cachade rundor men inte andras', async () => {
    await enqueue(review(51, 'u2'));
    await enqueue(review(52, 'u3'));
    await cacheSet(sessionCacheKey('type', 'u2', 1), { cards: [] });
    await cacheSet(sessionCacheKey('type', 'u3', 1), { cards: [] });
    await purgeUser('u2');
    expect(await queueSize('u2')).toBe(0);
    expect(await cacheGet(sessionCacheKey('type', 'u2', 1))).toBeUndefined();
    expect(await queueSize('u3')).toBe(1);
    expect(await cacheGet(sessionCacheKey('type', 'u3', 1))).toBeDefined();
  });

  it('cache-nyckeln skiljer på användare, kurs och läge', () => {
    const a = sessionCacheKey('type', 'u1', 1);
    expect(new Set([a, sessionCacheKey('type', 'u2', 1), sessionCacheKey('type', 'u1', 2), sessionCacheKey('choice', 'u1', 1)]).size).toBe(4);
  });
});
