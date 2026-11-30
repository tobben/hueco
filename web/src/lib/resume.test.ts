import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';

(globalThis as unknown as { window: EventTarget }).window = new EventTarget();

const { createLifecycle } = await import('../platform');
const { ensureFreshToken, startAppLifecycle, TOKEN_SKEW_MS } = await import('./resume');

const NOW = Date.parse('2026-11-30T12:00:00Z');
const at = (ms: number) => new Date(NOW + ms).toISOString();

describe('ensureFreshToken (token efter lång frånvaro)', () => {
  const run = (expiresAt: string, refresh: () => Promise<boolean>, refreshToken = 'r') =>
    ensureFreshToken(NOW, { auth: () => ({ refreshToken, expiresAt }), refresh });

  it('en giltig token lämnas orörd (ingen onödig förnyelse, refresh-token roteras inte i onödan)', async () => {
    const refresh = vi.fn(async () => true);
    expect(await run(at(10 * 60_000), refresh)).toBe('fresh');
    expect(refresh).not.toHaveBeenCalled();
  });

  it('en utgången eller snart utgående token förnyas', async () => {
    const refresh = vi.fn(async () => true);
    expect(await run(at(-3 * 3600_000), refresh)).toBe('refreshed');            // appen låg i bakgrunden i timmar
    expect(await run(at(TOKEN_SKEW_MS - 1), refresh)).toBe('refreshed');        // inom marginalen
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('servern nekar förnyelsen: utloggad. Inget nät: offline, och inloggningen behålls', async () => {
    expect(await run(at(-1), async () => false)).toBe('signed-out');
    expect(await run(at(-1), async () => { throw new Error('Kan inte nå servern'); })).toBe('offline');
  });

  it('utan refresh-token eller med oläsligt utgångsdatum', async () => {
    const refresh = vi.fn(async () => true);
    expect(await run(at(60_000_000), refresh, '')).toBe('signed-out');
    expect(refresh).not.toHaveBeenCalled();
    expect(await run('', refresh)).toBe('refreshed');                           // okänt datum: förnya hellre än att gissa
  });
});

describe('startAppLifecycle (iOS suspend/resume)', () => {
  function rig(over: Parameters<typeof startAppLifecycle>[0] = {}) {
    const win = new EventTarget();
    const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    let t = 0;
    const lc = createLifecycle({ win, doc, now: () => t });
    const calls: string[] = [];
    let timer: (() => void) | null = null;
    const stop = startAppLifecycle({
      lc,
      ensureToken: async () => { calls.push('token'); return 'fresh'; },
      flush: async () => { calls.push('flush'); },
      loadMe: async () => { calls.push('me'); },
      checkUpdate: async () => { calls.push('update'); },
      stopAudio: () => calls.push('stopAudio'),
      visible: () => doc.visibilityState !== 'hidden',
      setInterval: (fn) => { timer = fn; return 1; },
      clearInterval: () => { timer = null; },
      ...over
    });
    return {
      calls, stop, tick: () => timer?.(), hasTimer: () => timer !== null,
      hide() { doc.visibilityState = 'hidden'; doc.dispatchEvent(new Event('visibilitychange')); },
      show(away = 0) { t += away; doc.visibilityState = 'visible'; doc.dispatchEvent(new Event('visibilitychange')); },
      visible: (v: boolean) => { doc.visibilityState = v ? 'visible' : 'hidden'; }
    };
  }
  const settle = () => new Promise((r) => setTimeout(r, 0));

  it('vid återupptagning: förnya token, töm kön och kolla efter ny version, i den ordningen', async () => {
    const r = rig();
    r.hide();
    r.show(60_000);
    await settle();
    expect(r.calls).toEqual(['stopAudio', 'token', 'flush', 'update']);
  });

  it('efter lång frånvaro hämtas kontoprofilen om innan kön töms', async () => {
    const r = rig();
    r.hide();
    r.show(2 * 3600_000);
    await settle();
    expect(r.calls).toEqual(['stopAudio', 'token', 'me', 'flush', 'update']);
  });

  it('utloggad eller utan nät töms inte kön (den ligger kvar orörd), men versionskollen görs', async () => {
    const out = rig({ ensureToken: async () => 'signed-out' });
    out.hide(); out.show(3_600_000); await settle();
    expect(out.calls).toEqual(['stopAudio', 'update']);
    const off = rig({ ensureToken: async () => 'offline' });
    off.hide(); off.show(3_600_000); await settle();
    expect(off.calls).toEqual(['stopAudio', 'update']);
  });

  it('ett fel i ett steg stoppar inte nästa återupptagning', async () => {
    let n = 0;
    const r = rig({ flush: async () => { if (n++ === 0) throw new Error('boom'); r.calls.push('flush'); } });
    r.hide(); r.show(1000); await settle();
    r.hide(); r.show(5000); await settle();
    expect(r.calls.filter((c) => c === 'flush')).toHaveLength(1);
  });

  it('en pågående återupptagning delas: ingen dubbel tömning av kön', async () => {
    let release!: () => void;
    const gate = new Promise<void>((res) => { release = res; });
    const flush = vi.fn(async () => gate);
    const r = rig({ flush });
    r.hide(); r.show(5000);
    await settle();
    r.hide(); r.show(5000);                   // en andra återupptagning medan den första väntar
    await settle();
    expect(flush).toHaveBeenCalledOnce();
    release();
    await settle();
  });

  it('kollar efter ny version med jämna mellanrum, men bara medan appen är synlig', async () => {
    const r = rig();
    r.tick();
    expect(r.calls).toEqual(['update']);
    r.visible(false);
    r.tick();
    expect(r.calls).toEqual(['update']);
  });

  it('stopp avregistrerar allt', async () => {
    const r = rig();
    r.stop();
    expect(r.hasTimer()).toBe(false);
    r.hide(); r.show(60_000); await settle();
    expect(r.calls).toEqual([]);
  });
});
