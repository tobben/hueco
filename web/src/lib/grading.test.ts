import { describe, expect, it } from 'vitest';
import { deriveRating, gradeAnswer, levenshtein, stripAccents } from './grading';

describe('gradeAnswer', () => {
  it('exakt svar är correct, oavsett skiftläge och blanksteg', () => {
    expect(gradeAnswer('está', 'está')).toBe('correct');
    expect(gradeAnswer('  Está ', 'está')).toBe('correct');
  });
  it('NFC-normaliserar (a + kombinerande accent = á)', () => {
    expect(gradeAnswer('está', 'está')).toBe('correct');
  });
  it('saknad accent ger accent', () => {
    expect(gradeAnswer('esta', 'está')).toBe('accent');
    expect(gradeAnswer('ESTA', 'está')).toBe('accent');
  });
  it('ñ är inte en accent', () => {
    expect(gradeAnswer('ano', 'año')).toBe('almost');
  });
  it('Levenshtein 1 ger almost, 2 ger wrong', () => {
    expect(gradeAnswer('levantarm', 'levantarme')).toBe('almost');
    expect(gradeAnswer('levantar', 'levantarme')).toBe('wrong');
  });
  it('tomt svar är shown', () => {
    expect(gradeAnswer('', 'está')).toBe('shown');
    expect(gradeAnswer(null, 'está')).toBe('shown');
    expect(gradeAnswer('   ', 'está')).toBe('shown');
  });
});

describe('deriveRating', () => {
  it('fel och visa svaret ger again', () => {
    expect(deriveRating('wrong', 'type', 1000, false)).toBe('again');
    expect(deriveRating('shown', 'choice', 1000, false)).toBe('again');
  });
  it('accent och almost ger hard', () => {
    expect(deriveRating('accent', 'type', 1000, false)).toBe('hard');
    expect(deriveRating('almost', 'type', 1000, false)).toBe('hard');
  });
  it('ledtråd eller över 15 s ger hard', () => {
    expect(deriveRating('correct', 'type', 2000, true)).toBe('hard');
    expect(deriveRating('correct', 'choice', 15001, false)).toBe('hard');
  });
  it('easy bara i skriv/lyssna under 4 s utan ledtråd', () => {
    expect(deriveRating('correct', 'type', 3999, false)).toBe('easy');
    expect(deriveRating('correct', 'listen', 3000, false)).toBe('easy');
    expect(deriveRating('correct', 'type', 4000, false)).toBe('good');
  });
  it('flerval ger aldrig easy', () => {
    expect(deriveRating('correct', 'choice', 500, false)).toBe('good');
  });
});

describe('hjälpfunktioner', () => {
  it('levenshtein', () => {
    expect(levenshtein('kitten', 'sitting')).toBe(3);
    expect(levenshtein('', 'abc')).toBe(3);
  });
  it('stripAccents behåller ñ', () => {
    expect(stripAccents('pingüino')).toBe('pinguino');
    expect(stripAccents('señor')).toBe('señor');
  });
});
