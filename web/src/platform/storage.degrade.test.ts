import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * iOS-robusthet för lagringen: QuotaExceeded, Safaris privata läge och IndexedDB som tappar anslutningen.
 * idb-keyval ersätts av ett förråd som testet kan få att misslyckas.
 */
const idb = vi.hoisted(() => {
  const data = new Map<string, unknown>();
  const ctl = { setFailures: [] as unknown[], getError: null as unknown, openCount: 0 };
  return { data, ctl };
});

vi.mock('idb-keyval', () => ({
  createStore: () => { idb.ctl.openCount++; return {}; },
  get: async (k: string) => { if (idb.ctl.getError) throw idb.ctl.getError; return idb.data.get(k); },
  set: async (k: string, v: unknown) => { const f = idb.ctl.setFailures.shift(); if (f) throw f; idb.data.set(k, v); },
  del: async (k: string) => { idb.data.delete(k); },
  keys: async () => [...idb.data.keys()]
}));

const { asyncStore, kv, storageHealth, isQuotaError } = await import('./storage');

const quota = () => Object.assign(new Error('full'), { name: 'QuotaExceededError', code: 22 });

beforeEach(() => {
  idb.data.clear();
  idb.ctl.setFailures = [];
  idb.ctl.getError = null;
  idb.ctl.openCount = 0;
  storageHealth.reset();
});
afterEach(() => vi.unstubAllGlobals());

describe('kv: QuotaExceeded och privat läge', () => {
  function limitedStorage(capacity: number) {
    const m = new Map<string, string>();
    return {
      m,
      api: {
        getItem: (k: string) => m.get(k) ?? null,
        setItem: (k: string, v: string) => { if (!m.has(k) && m.size >= capacity) throw quota(); m.set(k, v); },
        removeItem: (k: string) => void m.delete(k)
      }
    };
  }

  it('en nekad skrivning hamnar i minnet, läses tillbaka och markerar lagringen som icke-varaktig', () => {
    const ls = limitedStorage(1);
    vi.stubGlobal('localStorage', ls.api);
    kv.set('a', '1');
    expect(storageHealth.get().kvDurable).toBe(true);
    expect(() => kv.set('b', '2')).not.toThrow();       // full: Safari kastar QuotaExceededError
    expect(kv.get('b')).toBe('2');
    expect(ls.m.has('b')).toBe(false);
    expect(storageHealth.get().kvDurable).toBe(false);
  });

  it('läser aldrig ett gammalt värde i localStorage när den nyare skrivningen bara finns i minnet', () => {
    const ls = limitedStorage(1);
    vi.stubGlobal('localStorage', ls.api);
    kv.set('tok', 'gammal');
    ls.api.setItem = () => { throw quota(); };         // nu full
    kv.set('tok', 'ny');
    expect(kv.get('tok')).toBe('ny');
  });

  it('återhämtar sig när skrivningen lyckas igen och meddelar lyssnare vid varje ändring', () => {
    const ls = limitedStorage(0);
    vi.stubGlobal('localStorage', ls.api);
    const seen: boolean[] = [];
    const off = storageHealth.onChange(() => seen.push(storageHealth.get().kvDurable));
    kv.set('x', '1');
    expect(seen).toEqual([false]);
    const full = ls.api.setItem;
    ls.api.setItem = (k: string, v: string) => void ls.m.set(k, v);
    kv.set('x', '2');
    expect(kv.get('x')).toBe('2');
    expect(ls.m.get('x')).toBe('2');
    expect(storageHealth.get().kvDurable).toBe(true);
    expect(seen).toEqual([false, true]);
    off();
    ls.api.setItem = full;
  });

  it('remove tar bort även det som bara finns i minnet', () => {
    vi.stubGlobal('localStorage', limitedStorage(0).api);
    kv.set('x', '1');
    kv.remove('x');
    expect(kv.get('x')).toBeNull();
    expect(storageHealth.get().kvDurable).toBe(true);
  });
});

describe('asyncStore: IndexedDB nekar', () => {
  it('vid full lagring frigörs utrymme via onQuotaExceeded och skrivningen görs om (inget tappas)', async () => {
    const freed = vi.fn(async () => { idb.data.delete('cache-1'); });
    idb.data.set('cache-1', 'stor');
    const s = asyncStore('t', 'q', { onQuotaExceeded: freed });
    idb.ctl.setFailures = [quota()];
    expect(await s.set('svar', { n: 1 })).toBe(true);
    expect(freed).toHaveBeenCalledOnce();
    expect(idb.data.get('svar')).toEqual({ n: 1 });
    expect(storageHealth.get().asyncDurable).toBe(true);
  });

  it('om det är fullt även efter städning ligger posten kvar i minnet och hälsan varnar', async () => {
    const s = asyncStore('t', 'q2', { onQuotaExceeded: async () => undefined });
    idb.ctl.setFailures = [quota(), quota()];
    expect(await s.set('svar', { n: 2 })).toBe(false);
    expect(await s.get('svar')).toEqual({ n: 2 });          // fortfarande läsbar
    expect(await s.keys()).toEqual(['svar']);               // och med i kön
    expect(storageHealth.get()).toMatchObject({ asyncDurable: false, volatileAsyncItems: 1 });
    // Lagringen funkar igen: samma nyckel skrivs om och varningen släcks.
    expect(await s.set('svar', { n: 2 })).toBe(true);
    expect(storageHealth.get()).toMatchObject({ asyncDurable: true, volatileAsyncItems: 0 });
    expect(idb.data.get('svar')).toEqual({ n: 2 });
  });

  it('Safaris privata läge / tappad anslutning: ett fel öppnar databasen på nytt en gång innan minnet används', async () => {
    const s = asyncStore('t', 'q3');
    idb.ctl.setFailures = [Object.assign(new Error('Connection to Indexed Database server lost'), { name: 'UnknownError' })];
    expect(await s.set('k', 1)).toBe(true);
    expect(idb.ctl.openCount).toBe(2);                       // öppnades om
    expect(idb.data.get('k')).toBe(1);
  });

  it('en förråd som aldrig går att läsa kastar inte: get ger undefined, keys ger det som finns i minnet', async () => {
    const s = asyncStore('t', 'q4', { onQuotaExceeded: async () => undefined });
    idb.ctl.setFailures = [quota(), quota()];
    await s.set('a', 1);
    idb.ctl.getError = new Error('nej');
    expect(await s.get('finns-inte')).toBeUndefined();
    expect(await s.get('a')).toBe(1);
  });

  it('del tar bort posten ur minnet också, så en osynkad post inte spökar kvar', async () => {
    const s = asyncStore('t', 'q5', { onQuotaExceeded: async () => undefined });
    idb.ctl.setFailures = [quota(), quota()];
    await s.set('a', 1);
    await s.del('a');
    expect(await s.keys()).toEqual([]);
    expect(storageHealth.get().volatileAsyncItems).toBe(0);
  });
});

describe('isQuotaError', () => {
  it('känner igen Safari, Chrome och Firefox', () => {
    expect(isQuotaError({ name: 'QuotaExceededError' })).toBe(true);
    expect(isQuotaError({ name: 'NS_ERROR_DOM_QUOTA_REACHED' })).toBe(true);
    expect(isQuotaError({ code: 22 })).toBe(true);
    expect(isQuotaError(new Error('annat'))).toBe(false);
    expect(isQuotaError(null)).toBe(false);
  });
});
