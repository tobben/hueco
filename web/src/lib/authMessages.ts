/** Vänliga texter för kontoformulären: aldrig statuskoder eller jargong. Ren logik, provad i authMessages.test.ts. */
export interface ErrorLike { message: string; status?: number; network?: boolean; retryAfter?: number | null }

export function authErrorMessage(e: ErrorLike): string {
  if (e.network) return 'Vi når inte servern just nu. Kontrollera att du är online och försök igen.';
  if (e.status === 429) {
    const s = e.retryAfter ?? 0;
    return s > 0 ? `För många försök. Vänta ${s < 90 ? `${s} sekunder` : `${Math.ceil(s / 60)} minuter`} och försök igen.` : 'För många försök. Vänta en liten stund och försök igen.';
  }
  return e.message;
}

export function validateLoginEmail(email: string): string | null {
  const e = email.trim();
  if (!e) return 'Skriv din e-postadress.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return 'Adressen ser inte riktig ut. Kontrollera att den har både @ och en punkt.';
  return null;
}
