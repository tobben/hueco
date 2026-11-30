import { ApiError } from '../api';
import { NEEDS_NETWORK } from './learning';

/** Omfång för Anki-exporten (E2-10), som `scope` i `GET /me/export/anki`. */
export type AnkiScope = 'learned' | 'seen' | 'hard' | 'collection';

export const ANKI_SCOPES: { id: AnkiScope; label: string; hint: string }[] = [
  { id: 'learned', label: 'Inlärda ord', hint: 'Meningar du kan så bra att Hueco räknar dem som inlärda (samma som i Statistik).' },
  { id: 'seen', label: 'Alla kort jag övat', hint: 'Allt du har sett i Hueco, även sånt du fortfarande tränar på.' },
  { id: 'hard', label: 'Svåra ord', hint: 'De 200 kort som är svårast för dig just nu, som övningen Svåra ord.' },
  { id: 'collection', label: 'En hel samling', hint: 'Alla meningar i en samling, även sådana du inte övat än.' }
];

/** Filnamn ur svarshuvudet `Content-Disposition`, annars `hueco-anki-<datum>.txt` med enhetens lokala datum. Aldrig något med snedstreck. */
export function ankiFilename(disposition: string | null, now: Date = new Date()): string {
  const m = disposition ? /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition) : null;
  const name = m?.[1]?.trim();
  if (name && /^[\w.-]+$/.test(name)) return name;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `hueco-anki-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.txt`;
}

/** Antal kortrader i en exportfil (alla rader utom filhuvudets `#`-rader och tomma rader). */
export function countAnkiRows(text: string): number {
  return text.split('\n').filter((l) => l.length > 0 && !l.startsWith('#')).length;
}

/** Begripligt felmeddelande för exporten. 429: vänta; tomt omfång: inga kort; annars serverns egen text. */
export function ankiErrorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.network) return NEEDS_NETWORK;
    if (e.status === 429) {
      const secs = e.retryAfter;
      return secs && secs < 60 ? `Vänta ${secs} sekunder och försök igen. Exporten får göras en gång i minuten.` : 'Vänta en minut och försök igen. Exporten får göras en gång i minuten.';
    }
    if (e.status === 404 && e.code === 'nothing_to_export') return 'Inga kort att exportera.';
    if (e.status === 404) return 'Samlingen finns inte.';
    return e.message;
  }
  return 'Något gick fel. Försök igen.';
}
