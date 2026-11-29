import { describe, expect, it } from 'vitest';
import { MIN_PASSWORD, validateEmail, validateNewPassword, validatePasswordPair } from './forms';

describe('validateEmail', () => {
  it.each(['a@b.se', ' tobias@example.com ', 'förnamn.efternamn+test@sub.domän.se'])('godtar %s', (e) => {
    expect(validateEmail(e)).toBeNull();
  });
  it.each(['', '   ', 'inte-en-adress', 'a@b', '@b.se', 'a b@c.se', 'a@@b.se'])('avvisar "%s"', (e) => {
    expect(validateEmail(e)).not.toBeNull();
  });
  it('avvisar för långa adresser', () => {
    expect(validateEmail(`${'a'.repeat(250)}@b.se`)).toMatch(/Ogiltig/);
  });
});

describe('lösenord', () => {
  it(`kräver minst ${MIN_PASSWORD} tecken`, () => {
    expect(validateNewPassword('x'.repeat(MIN_PASSWORD - 1))).toMatch(new RegExp(`minst ${MIN_PASSWORD}`));
    expect(validateNewPassword('x'.repeat(MIN_PASSWORD))).toBeNull();
  });
  it('avvisar orimligt långa lösenord', () => {
    expect(validateNewPassword('x'.repeat(201))).toMatch(/för långt/);
  });
  it('kräver att upprepningen är likadan, och kontrollerar längden först', () => {
    expect(validatePasswordPair('kort', 'kort')).toMatch(/minst/);
    expect(validatePasswordPair('ett-langt-losenord', 'ett-annat-langt-losenord')).toMatch(/inte likadana/);
    expect(validatePasswordPair('ett-langt-losenord', 'ett-langt-losenord')).toBeNull();
  });
  it('räknar tecken, inte byte (åäö räknas som ett)', () => {
    expect(validateNewPassword('åäöåäöåäöå')).toBeNull();
  });
});
