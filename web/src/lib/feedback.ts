import { useEffect, useState } from 'react';
import { ApiError } from '../api';
import { NEEDS_NETWORK } from './learning';

/**
 * "Ge feedback": en rad till den som bygger appen. Fyra sorter, ett textfält, och skärm och appversion följer med (aldrig något annat).
 * Allt öppnas via `openFeedback()` från vilken skärm som helst; ett enda ark (`FeedbackHost` i App) tar emot anropet. Inget skickas utan att
 * användaren trycker "Skicka", och texten sparas aldrig utanför minnet (en halvskriven text finns kvar tills sidan laddas om).
 */
export const FEEDBACK_MAX = 2000;

export type FeedbackKind = 'bug' | 'idea' | 'content' | 'praise';

export const FEEDBACK_KINDS: { id: FeedbackKind; label: string; hint: string }[] = [
  { id: 'bug', label: 'Något är fel', hint: 'Något fungerar inte eller ser fel ut.' },
  { id: 'idea', label: 'Idé', hint: 'Något som borde finnas eller vara annorlunda.' },
  { id: 'content', label: 'Innehåll', hint: 'Fel ord, fel mening eller något som saknas.' },
  { id: 'praise', label: 'Tack', hint: 'Något som är bra.' }
];

/** Vad feedbacken gäller, om det går att säga: meningen eller ordet man tittade på. */
export interface FeedbackTarget {
  /** Förvald sort. */
  kind?: FeedbackKind;
  clozeId?: number | null;
  word?: string | null;
  /** Rubrik som förklarar varifrån man kom ("Fel i ordboken?"). */
  title?: string;
}

const EVENT = 'hueco:feedback';
let draft = '';
let draftKind: FeedbackKind | null = null;

/** Öppnar feedbackarket. Säkert att anropa var som helst; inget händer om arket inte är monterat (till exempel utloggad). */
export function openFeedback(target: FeedbackTarget = {}): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<FeedbackTarget>(EVENT, { detail: target }));
}

/** Den halvskrivna texten (minnet, inte lagring). */
export const feedbackDraft = () => ({ text: draft, kind: draftKind });
export function setFeedbackDraft(text: string, kind: FeedbackKind | null): void { draft = text; draftKind = kind; }
export const clearFeedbackDraft = () => setFeedbackDraft('', null);

/** Hos `FeedbackHost`: det öppna arkets mål, eller null när det är stängt. */
export function useFeedbackRequests(): [FeedbackTarget | null, () => void] {
  const [target, setTarget] = useState<FeedbackTarget | null>(null);
  useEffect(() => {
    const on = (e: Event) => setTarget((e as CustomEvent<FeedbackTarget>).detail ?? {});
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  return [target, () => setTarget(null)];
}

/** Rutten som skickas med: bara sökvägen (ingen söksträng, inget fragment). */
export const feedbackRoute = (): string => (typeof location === 'undefined' ? '/' : location.pathname);

export function feedbackErrorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.network) return `${NEEDS_NETWORK} Din text finns kvar, så du kan skicka när du är online igen.`;
    if (e.status === 429) return 'Du har skickat många meddelanden den här timmen. Försök igen om en stund. Din text finns kvar.';
    return e.message;
  }
  return 'Något gick fel. Försök igen. Din text finns kvar.';
}

/** Klientens egen kontroll innan något skickas (servern kontrollerar på nytt). Returnerar ett felmeddelande eller null. */
export function validateFeedback(kind: FeedbackKind | null, text: string): string | null {
  if (!kind) return 'Välj vad det gäller först.';
  const t = text.trim();
  if (!t) return 'Skriv något först.';
  if (t.length > FEEDBACK_MAX) return `Meddelandet får vara högst ${FEEDBACK_MAX} tecken.`;
  if (/<\s*\/?\s*[a-zA-Z!?]/.test(t)) return 'Skriv vanlig text, utan HTML-taggar.';
  return null;
}
