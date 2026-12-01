import { describe, expect, it } from 'vitest';
import { thousands } from './format';
import {
  accuracyDelta, achievementsCount, answersDelta, coverageText, daysOfGoal, decimal, emptyText, goalText, newWordsText, reportDays, shortDate, streakText,
  suggestionAction, suggestionMode, weakErrorText, weakGrammarText, weekRange
} from './week';

describe('veckorapporten (ADR 0018): texter och hjälpare', () => {
  it('veckointervallet skrivs som rena datum, även över månads- och årsskifte', () => {
    expect(weekRange('2026-11-23', '2026-11-29')).toBe('23–29 november');
    expect(weekRange('2026-11-30', '2026-12-06')).toBe('30 november – 6 december');
    expect(weekRange('2026-12-28', '2027-01-03')).toBe('28 december – 3 januari');
    expect(shortDate('2026-03-29')).toBe('29 mar');
  });

  it('riktningen står i ord, inte bara i pil', () => {
    expect(answersDelta(142, 124, 'förra veckan')).toEqual({ dir: 'up', arrow: '↑', text: '18 fler än förra veckan' });
    expect(answersDelta(10, 22, 'förra veckan')).toEqual({ dir: 'down', arrow: '↓', text: '12 färre än förra veckan' });
    expect(answersDelta(7, 7, 'veckan före')).toEqual({ dir: 'same', arrow: '→', text: 'lika många som veckan före' });
    expect(answersDelta(1500, 0, 'förra veckan').text).toBe(`${thousands(1500)} fler än förra veckan`);
  });

  it('träffsäkerhet jämförs i procentenheter och saknas när någon vecka har för få svar', () => {
    expect(accuracyDelta(78, 73, 'förra veckan')).toEqual({ dir: 'up', arrow: '↑', text: '5 procentenheter upp från förra veckan (73 %)' });
    expect(accuracyDelta(70, 71, 'förra veckan')?.text).toBe('1 procentenhet ner från förra veckan (71 %)');
    expect(accuracyDelta(80, 80, 'förra veckan')?.text).toBe('oförändrad från förra veckan (80 %)');
    expect(accuracyDelta(80, null, 'förra veckan')).toBeNull();
    expect(accuracyDelta(null, 80, 'förra veckan')).toBeNull();
  });

  it('veckomålet: nått, kvar (pågående) eller missat (avslutad)', () => {
    expect(daysOfGoal(3, 4)).toBe('3 av 4 dagar');
    expect(daysOfGoal(1, 1)).toBe('1 av 1 dag');
    expect(goalText({ playedDays: 4, goalDays: 4, inProgress: true })).toBe('Veckomålet är nått.');
    expect(goalText({ playedDays: 3, goalDays: 4, inProgress: true })).toBe('1 dag kvar till veckomålet.');
    expect(goalText({ playedDays: 1, goalDays: 4, inProgress: false })).toBe('Veckomålet nåddes inte, 3 dagar saknades.');
  });

  it('dagarna får namn och "idag" är sista dagen som kommit, bara i pågående vecka', () => {
    const days = ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29'].map((date, i) => ({ date, played: i === 0, saved: i === 1, future: i > 2 }));
    const now = reportDays(days, true);
    expect(now.map((d) => d.short)).toEqual(['mån', 'tis', 'ons', 'tors', 'fre', 'lör', 'sön']);
    expect(now.filter((d) => d.today).map((d) => d.name)).toEqual(['Onsdag']);
    expect(reportDays(days.map((d) => ({ ...d, future: false })), false).some((d) => d.today)).toBe(false);
  });

  it('nya ord, täckning, streak och prestationer', () => {
    expect(newWordsText(0, true)).toBe('Inga nya ord än');
    expect(newWordsText(0, false)).toBe('Inga nya ord');
    expect(newWordsText(1, false)).toBe('1 nytt ord');
    expect(newWordsText(12, false)).toBe('12 nya ord');
    expect(decimal(0.4)).toBe('0,4');
    expect(coverageText(0.43)).toBe('+0,4 procentenheter av vanlig text');
    expect(coverageText(-0.2)).toBe('−0,2 procentenheter av vanlig text');
    expect(coverageText(1)).toBe('+1,0 procentenhet av vanlig text');
    expect(coverageText(0.01)).toBe('knappt någon förändring');
    expect(coverageText(0)).toBe('ingen förändring');
    expect(coverageText(null)).toBeNull();
    expect(streakText(5, true)).toBe('Streak nu: 5 dagar');
    expect(streakText(1, false)).toBe('Streak vid veckans slut: 1 dag');
    expect(achievementsCount(1)).toBe('1 prestation');
    expect(achievementsCount(3)).toBe('3 prestationer');
  });

  it('svagaste punkter och tomt läge', () => {
    expect(weakGrammarText('Pretérito indefinido', 62)).toBe('Pretérito indefinido: 62 % rätt de senaste 30 dagarna');
    expect(weakErrorText('Saknad accent', 12, 40, 30)).toBe('Saknad accent: 12 av 40 fel (30 %) de senaste 30 dagarna');
    expect(emptyText(true)).toContain('inte övat den här veckan än');
    expect(emptyText(false)).toContain('Du övade inte den veckan');
  });

  it('förslagets övning: accent och stavfel i Skriv, annars användarens läge (Lyssna och Diktamen blir Skriv)', () => {
    expect(suggestionMode({ errorKind: 'accent' }, 'choice')).toBe('type');
    expect(suggestionMode({ errorKind: 'typo' }, 'listen')).toBe('type');
    expect(suggestionMode({ errorKind: 'tense' }, 'choice')).toBe('choice');
    expect(suggestionMode({ errorKind: 'tense' }, 'dictate')).toBe('type');
    expect(suggestionMode({ errorKind: null }, 'listen')).toBe('listen');
    expect(suggestionAction({ collection: 'gram-preteritum', errorKind: null })).toBe('Träna det här');
    expect(suggestionAction({ collection: null, errorKind: 'accent' })).toBe('Träna det här');
    expect(suggestionAction({ collection: null, errorKind: null })).toBe('Starta en runda');
  });
});
