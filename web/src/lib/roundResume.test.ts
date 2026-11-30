import { beforeEach, describe, expect, it } from 'vitest';
import { kv } from '../platform';
import { clearRound, loadRound, MAX_AGE_MS, peekRound, saveRound, type SavedRound } from './roundResume';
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

describe('roundResume: Dagens runda (E15-05)', () => {
  const smart = { ...key, smart: true };
  it('en sparad Dagens runda återupptas bara som Dagens runda, och en vanlig runda aldrig som den', () => {
    saveRound(round({ smart: true }));
    expect(loadRound('u1', smart, 1_000_500)?.idx).toBe(1);
    expect(loadRound('u1', key, 1_000_500)).toBeNull();      // vanlig runda med samma läge: får inte ta över Dagens runda
    saveRound(round({ smart: true }));
    expect(loadRound('u1', { ...smart, mode: 'type' }, 1_000_500)).toBeNull();
    saveRound(round());
    expect(loadRound('u1', smart, 1_000_500)).toBeNull();    // och tvärtom
  });
  it('rundor sparade före Dagens runda (utan smart) är vanliga rundor', () => {
    saveRound(round());
    expect(loadRound('u1', key, 1_000_500)?.smart).toBeUndefined();
  });
});

describe('roundResume: peekRound', () => {
  it('visar en sparad runda utan att röra den, även när nyckeln inte stämmer', () => {
    saveRound(round({ smart: true }));
    expect(peekRound('u1', { ...key, smart: true }, 1_000_500)?.idx).toBe(1);
    expect(peekRound('u1', key, 1_000_500)).toBeNull();                       // annan rund-typ: null ...
    expect(loadRound('u1', { ...key, smart: true }, 1_000_500)?.idx).toBe(1);  // ... men den sparade rundan finns kvar
  });
});
