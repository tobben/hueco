import { describe, expect, it } from 'vitest';
import { ApiError } from '../api';
import { MY_WORDS, hasLemma, myWordsErrorMessage, sentencesText, totalSentences } from './myWords';

describe('Mina ord: texter och hjälpfunktioner', () => {
  it('samlingens id är det servern använder', () => {
    expect(MY_WORDS).toBe('mina-ord');
  });

  it('antal meningar sägs på svenska, och noll är ett tydligt besked', () => {
    expect(sentencesText(0)).toBe('Inga meningar än');
    expect(sentencesText(1)).toBe('1 mening');
    expect(sentencesText(3)).toBe('3 meningar');
  });

  it('felen blir begriplig svenska utan statuskoder eller serverns råtext', () => {
    expect(myWordsErrorMessage(new ApiError('x', 0, true))).toBe('Kan inte spara just nu. Det kräver nät.');
    expect(myWordsErrorMessage(new ApiError('x', 0, true), 'load')).toBe('Kan inte hämta dina ord just nu. Det kräver nät.');
    expect(myWordsErrorMessage(new ApiError('Du kan spara högst 500 ord.', 409, false, 'words_limit'))).toContain('500');
    expect(myWordsErrorMessage(new ApiError('x', 404, false, 'unknown_word'))).toBe('Det här ordet finns inte i ordboken och kan inte sparas.');
    expect(myWordsErrorMessage(new ApiError('x', 429))).toContain('för snabbt');
    expect(myWordsErrorMessage(new ApiError('x', 401))).toContain('session');
    expect(myWordsErrorMessage(new ApiError('Servern svarade 500.', 500), 'remove')).toBe('Kunde inte ta bort ordet. Försök igen om en stund.');
    expect(myWordsErrorMessage(new Error('boom'))).toBe('Något gick fel. Försök igen om en stund.');
  });

  it('ett ord räknas som sparat oavsett versaler och accentens skrivsätt', () => {
    const words = [{ lemma: 'Madrid' }, { lemma: 'cuál' }];
    expect(hasLemma(words, 'madrid')).toBe(true);
    expect(hasLemma(words, 'cuál')).toBe(true);   // NFD
    expect(hasLemma(words, 'casa')).toBe(false);
    expect(hasLemma([], 'casa')).toBe(false);
  });

  it('"Träna dessa" har bara något att visa om minst ett ord har meningar', () => {
    expect(totalSentences([])).toBe(0);
    expect(totalSentences([{ sentences: 0 }, { sentences: 0 }])).toBe(0);
    expect(totalSentences([{ sentences: 0 }, { sentences: 4 }, { sentences: 1 }])).toBe(5);
  });
});
