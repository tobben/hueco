import { describe, expect, it } from 'vitest';
import { roundQuery } from './activeCollection';
import { barWidth, emptyText, errorCount, exampleSentence, kindSummary, trainMode } from './errors';
import { sessionCacheKey } from './queue';
import { loadRound, saveRound, type SavedRound } from './roundResume';

describe('Dina vanligaste fel (ADR 0015): texter och hjälpare', () => {
  it('antal och andel står som text, inte bara som stapel', () => {
    expect(errorCount(1)).toBe('1 fel');
    expect(kindSummary({ count: 12, sharePct: 34 })).toBe('12 fel · 34 % av dina fel');
  });

  it('stapeln är minst 2 % bred och högst 100 %', () => {
    expect(barWidth(0)).toBe(2);
    expect(barWidth(1)).toBe(2);
    expect(barWidth(64)).toBe(64);
    expect(barWidth(140)).toBe(100);
  });

  it('meningen med luckan visas med tre understreck och enkla blanksteg', () => {
    expect(exampleSentence({ before: 'Ella ', after: ' rápido.' })).toBe('Ella ___ rápido.');
    expect(exampleSentence({ before: '', after: ' es mía.' })).toBe('___ es mía.');
    expect(exampleSentence({ before: '¿Dónde ', after: '  mi  libro?' })).toBe('¿Dónde ___ mi libro?');
  });

  it('tomt läge förklarar gränsen, perioden och att gamla svar inte räknas', () => {
    const t0 = emptyText(0, 10, 30);
    expect(t0).toContain('minst 10 fel');
    expect(t0).toContain('30 dagarna');
    expect(t0).toContain('Inga fel har räknats än');
    expect(t0).toContain('före den här funktionen');
    expect(emptyText(7, 10, 90)).toContain('Hittills 7 fel');
  });

  it('accent och stavfel tränas i Skriv; övriga i användarens läge, men aldrig Lyssna, Översätt eller Diktamen', () => {
    expect(trainMode('accent', 'choice')).toBe('type');
    expect(trainMode('typo', 'choice')).toBe('type');
    expect(trainMode('tense', 'choice')).toBe('choice');
    expect(trainMode('tense', 'type')).toBe('type');
    expect(trainMode('person', 'listen')).toBe('type');
    expect(trainMode('wrong', 'dictate')).toBe('type');
    expect(trainMode('other-word', 'translate')).toBe('type');
  });

  it('rundans sökväg bär errorKind som eget fält, utan att röra collection och focus', () => {
    expect(roundQuery(null, { errorKind: 'accent' })).toBe('?errorKind=accent');
    expect(roundQuery('top-1000')).toBe('?collection=top-1000');
    expect(roundQuery('top-1000', { focus: 'hard' })).toBe('?collection=top-1000&focus=hard');
    expect(roundQuery(null)).toBe('');
    expect(roundQuery(null, { errorKind: 'ser-estar' })).toBe('?errorKind=ser-estar');
  });

  it('förhämtade rundor för olika felklasser blandas aldrig ihop (och inte med vanliga rundor)', () => {
    const k = (e?: string) => sessionCacheKey('type', 'u1', 1, null, null, false, false, e);
    expect(k('accent')).not.toBe(k('typo'));
    expect(k('accent')).not.toBe(k());
    expect(k()).toBe(sessionCacheKey('type', 'u1', 1, null, null, false));   // oförändrad nyckel utan felklass
    expect(sessionCacheKey('type', 'u1', 1, null, null, false, true)).not.toBe(k('accent'));   // Dagens runda och felträning blandas aldrig ihop
  });
});

describe('en avbruten felträningsrunda återupptas bara för samma felklass', () => {
  const base = { v: 1, userId: 'u1', cards: [{}, {}], idx: 1, tally: [], outcomes: [], savedAt: 1_000_000 } as unknown as SavedRound;
  it('errorKind är en del av rundans nyckel', () => {
    saveRound({ ...base, mode: 'type', collection: null, focus: null, errorKind: 'accent' });
    expect(loadRound('u1', { mode: 'type', collection: null, focus: null, errorKind: 'accent' }, 1_000_500)?.idx).toBe(1);
    saveRound({ ...base, mode: 'type', collection: null, focus: null, errorKind: 'accent' });
    expect(loadRound('u1', { mode: 'type', collection: null, focus: null, errorKind: 'typo' }, 1_000_500)).toBeNull();
    saveRound({ ...base, mode: 'type', collection: null, focus: null, errorKind: 'accent' });
    expect(loadRound('u1', { mode: 'type', collection: null, focus: null }, 1_000_500)).toBeNull();   // en vanlig runda ska inte ta över en felträning
    // Rundor sparade före felanalysen (saknar fältet) matchar en vanlig runda.
    saveRound({ ...base, mode: 'type', collection: null, focus: null });
    expect(loadRound('u1', { mode: 'type', collection: null, focus: null }, 1_000_500)?.idx).toBe(1);
    expect(loadRound('u1', { mode: 'type', collection: null, focus: null, errorKind: null }, 1_000_500)?.idx).toBe(1);
  });
});
