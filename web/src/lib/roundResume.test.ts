import { beforeEach, describe, expect, it } from 'vitest';
import { kv } from '../platform';
import { clearRound, loadRound, MAX_AGE_MS, saveRound, type SavedRound } from './roundResume';
import type { Card } from './types';

const key = { mode: 'choice', collection: null, focus: null } as const;
const card = (id: number) => ({ clozeId: id }) as unknown as Card;
const round = (over: Partial<SavedRound> = {}): SavedRound => ({
  v: 1, userId: 'u1', ...key, cards: [card(1), card(2), card(3)], idx: 1, tally: ['good'], outcomes: [{ masteryBefore: 0 }], savedAt: 1_000_000, ...over,
});

beforeEach(() => { kv.remove('hueco.round.u1'); kv.remove('hueco.round.u2'); });

describe('roundResume: baslinje för prestationer (E6)', () => {
  it('baslinjen följer med den sparade rundan', () => {
    saveRound(round({ baseline: ['a', 'b'] }));
    expect(loadRound('u1', key, 1_000_500)?.baseline).toEqual(['a', 'b']);
  });
  it('äldre sparade rundor utan baslinje fungerar fortfarande', () => {
    saveRound(round());
    const r = loadRound('u1', key, 1_000_500);
    expect(r).not.toBeNull();
    expect(r?.baseline).toBeUndefined();
  });
  it('en trasig baslinje gör att rundan inte återupptas', () => {
    saveRound(round({ baseline: [1 as unknown as string] }));
    expect(loadRound('u1', key, 1_000_500)).toBeNull();
  });
});

describe('roundResume', () => {
  it('ger tillbaka en sparad runda för samma användare och nyckel', () => {
    saveRound(round());
    expect(loadRound('u1', key, 1_000_500)?.idx).toBe(1);
  });
  it('ger inte tillbaka den till en annan användare, ett annat läge, en annan samling eller annat fokus', () => {
    saveRound(round());
    expect(loadRound('u2', key, 1_000_500)).toBeNull();
    expect(loadRound('u1', { ...key, mode: 'type' }, 1_000_500)).toBeNull();
    saveRound(round());
    expect(loadRound('u1', { ...key, collection: 'top-1000' }, 1_000_500)).toBeNull();
    saveRound(round());
    expect(loadRound('u1', { ...key, focus: 'hard' }, 1_000_500)).toBeNull();
  });
  it('förfaller efter tre timmar och ignorerar tider i framtiden', () => {
    saveRound(round());
    expect(loadRound('u1', key, 1_000_000 + MAX_AGE_MS)).not.toBeNull();
    saveRound(round());
    expect(loadRound('u1', key, 1_000_000 + MAX_AGE_MS + 1)).toBeNull();
    saveRound(round());
    expect(loadRound('u1', key, 999_000)).toBeNull();
  });
  it('återupptar bara om det finns kort kvar och minst ett är besvarat', () => {
    saveRound(round({ idx: 0 }));
    expect(loadRound('u1', key, 1_000_500)).toBeNull();
    saveRound(round({ idx: 3 }));
    expect(loadRound('u1', key, 1_000_500)).toBeNull();
  });
  it('rensar en trasig post och kraschar inte', () => {
    kv.set('hueco.round.u1', '{inte json');
    expect(loadRound('u1', key, 1_000_500)).toBeNull();
    expect(kv.get('hueco.round.u1')).toBeNull();
  });
  it('clearRound tar bort rundan, och utan användare görs inget', () => {
    saveRound(round());
    clearRound('u1');
    expect(loadRound('u1', key, 1_000_500)).toBeNull();
    expect(() => clearRound(undefined)).not.toThrow();
    expect(loadRound(undefined, key)).toBeNull();
  });
});
