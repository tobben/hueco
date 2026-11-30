import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// queue.ts skickar window-event; node har ingen window.
(globalThis as unknown as { window: EventTarget }).window = new EventTarget();

const { persistence } = await import('../platform');
const { setTokens } = await import('./auth');
const { enqueue, flushQueue, FLUSH_STALE_MS, purgeUser, queueSize } = await import('./queue');

const login = (id: string) => setTokens({
  accessToken: `access-${id}`, expiresAt: '2099-01-01T00:00:00Z', refreshToken: `refresh-${id}`,
  user: { id, email: `${id}@x.se`, displayName: id, role: 'user' }
});
const body = (id: number) => ({ clozeId: id, mode: 'type' as const, answer: 'x', elapsedMs: 1000, hintUsed: false, clientId: `c${id}`, answeredAt: '2026-11-29T20:00:00Z' });
const review = (id: number, userId: string) => ({ id: `c${id}`, kind: 'review' as const, body: body(id), createdAt: id, userId });
const ok = () => new Response(JSON.stringify({ verdict: 'correct', rating: 'good', correctAnswer: 'x', nextDueAt: '2026-12-01T00:00:00Z', intervalDays: 2 }), { status: 200 });

describe('offline-kö på iOS: suspendering, dubbelskick och beständig lagring', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => ok());
    for (const u of ['u1', 'u2']) await purgeUser(u);
    login('u1');
    await flushQueue();
  });

  it('enqueue meddelar om svaret lagrats varaktigt och ber då om beständig lagring (iOS rensar annars efter ~7 dagar)', async () => {
    const ask = vi.spyOn(persistence, 'request').mockResolvedValue('denied');
    expect(await enqueue(review(90, 'u1'))).toBe(true);
    expect(ask).toHaveBeenCalledOnce();
  });

  it('samtidiga tömningar (visibilitychange + pageshow + online) skickar varje svar en gång', async () => {
    await enqueue(review(91, 'u1'));
    await enqueue(review(92, 'u1'));
    const f = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => ok());
    const results = await Promise.all([flushQueue(), flushQueue(), flushQueue()]);
    expect(results.sort()).toEqual([0, 0, 2]);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('en tömning som frysts av iOS (hängande fetch) ersätts av en ny efter en stund, med samma clientId så att servern avvisar dubbletten', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-30T12:00:00Z'));
    await enqueue(review(93, 'u1'));
    await enqueue(review(94, 'u1'));
    const bodies: string[] = [];
    let release!: (r: Response) => void;
    vi.spyOn(globalThis, 'fetch')
      .mockImplementationOnce(() => new Promise<Response>((res) => { release = res; }))   // appen fryses mitt i första anropet
      .mockImplementation(async (_u, init) => { bodies.push(JSON.parse(String(init?.body)).clientId); return ok(); });
    const frozen = flushQueue();
    await new Promise((r) => setTimeout(r, 20));
    expect(await flushQueue()).toBe(0);                        // för tidigt: den första kan fortfarande leva
    vi.setSystemTime(new Date(Date.now() + FLUSH_STALE_MS + 1000));
    expect(await flushQueue()).toBe(2);                        // återupptagning efter lång paus: ny tömning tar över
    expect(bodies).toEqual(['c93', 'c94']);                    // samma clientId som det frysta anropet: idempotent på servern
    release(ok());                                             // den frysta vaknar
    await frozen;
    expect(await queueSize()).toBe(0);
    expect(bodies).toEqual(['c93', 'c94']);                    // den frysta fortsatte inte med fler anrop
  });

  it('en resume utan nät (Safari: "Load failed") lämnar svaret kvar i kön, och nästa resume med nät skickar det', async () => {
    await enqueue(review(95, 'u1'));
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => { throw new TypeError('Load failed'); });
    expect(await flushQueue()).toBe(0);
    expect(await queueSize()).toBe(1);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => ok());
    expect(await flushQueue()).toBe(1);
  });
});
