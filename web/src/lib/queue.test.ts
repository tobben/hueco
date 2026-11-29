import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// queue.ts skickar window-event; node har ingen window.
(globalThis as unknown as { window: EventTarget }).window = new EventTarget();

const { enqueue, flushQueue, queueSize } = await import('./queue');

const body = (id: number) => ({ clozeId: id, mode: 'type' as const, answer: 'x', elapsedMs: 1000, hintUsed: false, clientId: `c${id}`, answeredAt: '2026-11-29T20:00:00Z' });
const ok = () => new Response(JSON.stringify({ verdict: 'correct', rating: 'good', correctAnswer: 'x', nextDueAt: '2026-12-01T00:00:00Z', intervalDays: 2 }), { status: 200 });

describe('offline-kö', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => ok());
    await flushQueue();
  });

  it('töms i ordning när nätet fungerar', async () => {
    const calls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_u, init) => { calls.push(JSON.parse(String(init?.body)).clientId); return ok(); });
    await enqueue({ id: 'c2', kind: 'review', body: body(2), createdAt: 2 });
    await enqueue({ id: 'c1', kind: 'review', body: body(1), createdAt: 1 });
    expect(await queueSize()).toBe(2);
    expect(await flushQueue()).toBe(2);
    expect(calls).toEqual(['c1', 'c2']);
    expect(await queueSize()).toBe(0);
  });

  it('behåller kön vid nätverksfel', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
    await enqueue({ id: 'c3', kind: 'review', body: body(3), createdAt: 3 });
    expect(await flushQueue()).toBe(0);
    expect(await queueSize()).toBe(1);
  });

  it('kastar objekt som servern nekar (4xx)', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{"error":"nej"}', { status: 404 }));
    await enqueue({ id: 'c4', kind: 'known', clozeId: 999, createdAt: 4 });
    await flushQueue();
    expect(await queueSize()).toBe(0);
  });
});
