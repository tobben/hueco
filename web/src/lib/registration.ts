/**
 * Registreringsläge (`GET /auth/registration`) och felsvar vid registrering. Ren logik, utan nätverk, så att den går att prova.
 * Servern är alltid sanningen: klienten döljer och visar bara fält, den skyddar ingenting.
 */
export type RegistrationMode = 'open' | 'invite' | 'closed';

export const INVITE_REQUIRED = 'invite_required';
export const REGISTRATION_CLOSED = 'registration_closed';

export const INVITE_MSG = 'Inbjudningskoden saknas eller stämmer inte. Kontrollera koden och försök igen.';
export const CLOSED_MSG = 'Registreringen är stängd just nu.';

/** Tolkar serverns svar. Allt oväntat räknas som öppet: då visas formuläret och servern avgör vid sändning. */
export function parseMode(body: unknown): RegistrationMode {
  const m = (body as { mode?: unknown } | null)?.mode;
  return m === 'invite' || m === 'closed' ? m : 'open';
}

/** Visa fliken Skapa konto? Inte när registreringen är stängd. */
export function canRegister(mode: RegistrationMode): boolean {
  return mode !== 'closed';
}

/** Visa fältet Inbjudningskod? */
export function needsInviteCode(mode: RegistrationMode): boolean {
  return mode === 'invite';
}

/**
 * Läget efter ett felsvar vid registrering: servern kan ha ett annat läge än klienten trodde (läget ändrades, eller läget gick inte att läsa).
 * Null om felet inte säger något om läget.
 */
export function modeFromError(code: string | null): RegistrationMode | null {
  if (code === INVITE_REQUIRED) return 'invite';
  if (code === REGISTRATION_CLOSED) return 'closed';
  return null;
}

/** Svensk text för felkoderna, annars null (anroparen visar då serverns eget meddelande). */
export function registerErrorMessage(code: string | null): string | null {
  if (code === INVITE_REQUIRED) return INVITE_MSG;
  if (code === REGISTRATION_CLOSED) return CLOSED_MSG;
  return null;
}

/** Koden som skickas: utan omgivande blanksteg (klistras ofta in med), och null när fältet är tomt. */
export function cleanInviteCode(raw: string): string | null {
  const c = raw.trim();
  return c ? c : null;
}
