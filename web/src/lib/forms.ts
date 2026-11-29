/** Validering i klienten för kontoformulär. Servern är alltid sanningen; det här ger snabb och tydlig återkoppling. */
export const MIN_PASSWORD = 10;
const MAX_PASSWORD = 200;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateEmail(email: string): string | null {
  const e = email.trim();
  if (!e) return 'Skriv din e-postadress.';
  if (e.length > 254 || !EMAIL.test(e)) return 'Ogiltig e-postadress.';
  return null;
}

export function validateNewPassword(password: string): string | null {
  if (password.length < MIN_PASSWORD) return `Lösenordet måste vara minst ${MIN_PASSWORD} tecken.`;
  if (password.length > MAX_PASSWORD) return 'Lösenordet är för långt.';
  return null;
}

/** Nytt lösenord och upprepningen. Returnerar första felet, annars null. */
export function validatePasswordPair(password: string, repeat: string): string | null {
  return validateNewPassword(password) ?? (password !== repeat ? 'Lösenorden är inte likadana.' : null);
}
