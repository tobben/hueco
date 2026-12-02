import { describe, expect, it } from 'vitest';
import { authErrorMessage, validateLoginEmail } from './authMessages';

describe('authMessages', () => {
  it('nätfel och för många försök blir vänlig svenska', () => {
    expect(authErrorMessage({ message: 'x', network: true })).toMatch(/online/);
    expect(authErrorMessage({ message: 'x', status: 429, retryAfter: 30 })).toBe('För många försök. Vänta 30 sekunder och försök igen.');
    expect(authErrorMessage({ message: 'x', status: 429, retryAfter: 300 })).toMatch(/5 minuter/);
    expect(authErrorMessage({ message: 'Fel e-post eller lösenord.', status: 401 })).toBe('Fel e-post eller lösenord.');
  });
  it('e-post: tom och ogiltig ger olika råd', () => {
    expect(validateLoginEmail(' ')).toMatch(/Skriv/);
    expect(validateLoginEmail('abc')).toMatch(/ser inte riktig ut/);
    expect(validateLoginEmail('a@b.se')).toBeNull();
  });
});
