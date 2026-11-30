import { beforeEach, describe, expect, it } from 'vitest';
import { kv } from '../platform';
import { clearSeen, earnedIds, getSeen, seedSeen, setSeen, takeNew } from './achievementsSeen';
import type { Achievement } from './types';

const ach = (id: string, earned: boolean): Achievement => ({ id, name: id, description: '', earned, earnedOn: null, progress: earned ? 1 : 0, target: 1 });

beforeEach(() => {
  for (const u of ['u1', 'u2']) for (const c of [0, 1, 2]) kv.remove(`hueco.achievements.seen.${u}.${c}`);
});

describe('sedda prestationer (E6)', () => {
  it('första gången finns ingen lista; seed sparar det uppnådda som sett utan firande', () => {
    expect(getSeen('u1', 1)).toBeNull();
    seedSeen('u1', 1, [ach('a', true), ach('b', false)]);
    expect(getSeen('u1', 1)).toEqual(new Set(['a']));
  });

  it('seed skriver inte över en befintlig lista', () => {
    setSeen('u1', 1, ['a']);
    seedSeen('u1', 1, [ach('a', true), ach('b', true)]);
    expect(getSeen('u1', 1)).toEqual(new Set(['a']));
  });

  it('en ny prestation firas en gång och minns sedan', () => {
    seedSeen('u1', 1, [ach('a', true), ach('b', false)]);
    const items = [ach('a', true), ach('b', true)];
    expect(takeNew('u1', 1, items).map((a) => a.id)).toEqual(['b']);
    expect(takeNew('u1', 1, items)).toEqual([]);            // omladdning: inget nytt
    expect(getSeen('u1', 1)).toEqual(new Set(['a', 'b']));
  });

  it('utan lista (offline vid rundans start) seedas den och inget firas, så inget gammalt firas i onödan', () => {
    expect(takeNew('u1', 1, [ach('a', true)])).toEqual([]);
    expect(getSeen('u1', 1)).toEqual(new Set(['a']));
  });

  it('en återupptagen runda jämför mot den sparade baslinjen: det som uppnåddes före omladdningen firas, en gång', () => {
    // Enheten har ingen sett-lista (seedningen hann aldrig före omladdningen), men rundans baslinje finns.
    const items = [ach('a', true), ach('b', true)];
    expect(takeNew('u1', 1, items, ['a']).map((x) => x.id)).toEqual(['b']);
    expect(takeNew('u1', 1, items, ['a'])).toEqual([]);
  });

  it('en baslinje hindrar firande av sådant som redan var uppnått vid rundans start', () => {
    setSeen('u1', 1, []);
    expect(takeNew('u1', 1, [ach('a', true)], ['a'])).toEqual([]);
  });

  it('låsta prestationer firas inte', () => {
    setSeen('u1', 1, []);
    expect(takeNew('u1', 1, [ach('a', false)])).toEqual([]);
  });

  it('är per användare och per kurs', () => {
    setSeen('u1', 1, ['a']);
    expect(getSeen('u2', 1)).toBeNull();
    expect(getSeen('u1', 2)).toBeNull();
  });

  it('en skadad lagring tolkas som att listan saknas', () => {
    kv.set('hueco.achievements.seen.u1.1', '{trasig');
    expect(getSeen('u1', 1)).toBeNull();
    kv.set('hueco.achievements.seen.u1.1', '{"a":1}');
    expect(getSeen('u1', 1)).toBeNull();
  });

  it('clearSeen rensar användarens kurser men inte någon annans', () => {
    setSeen('u1', 1, ['a']);
    setSeen('u1', 2, ['a']);
    setSeen('u2', 1, ['a']);
    clearSeen('u1', [1, 2]);
    expect(getSeen('u1', 1)).toBeNull();
    expect(getSeen('u1', 2)).toBeNull();
    expect(getSeen('u2', 1)).toEqual(new Set(['a']));
  });

  it('earnedIds listar bara uppnådda', () => {
    expect(earnedIds([ach('a', true), ach('b', false), ach('c', true)])).toEqual(['a', 'c']);
  });
});
