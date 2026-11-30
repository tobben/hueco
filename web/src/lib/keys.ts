/** Tangentbordsgenvägar i en runda (E1-10). Ren logik, så att den går att testa utan webbläsare. */

export type ChoiceKey = { type: 'pick'; index: number } | { type: 'play' } | { type: 'reveal' };

/** Är fokus i något man skriver text i? Då ska inga genvägar tolka tangenterna. */
export function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  const tag = el.tagName.toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable === true;
}

/**
 * Flerval: 1–9 väljer alternativ (om det finns), mellanslag spelar upp meningen, 0 visar svaret.
 * Returnerar null när tangenten inte är en genväg (eller när modifierare eller textfält är inblandade).
 */
export function choiceKeyAction(
  e: { key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; repeat?: boolean; target?: EventTarget | null },
  optionCount: number,
  hasAudio: boolean,
): ChoiceKey | null {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return null;
  if (isTypingTarget(e.target ?? null)) return null;
  if (e.key === ' ') return hasAudio ? { type: 'play' } : null;
  if (e.key === '0') return { type: 'reveal' };
  if (/^[1-9]$/.test(e.key)) {
    const index = Number(e.key) - 1;
    return index < optionCount ? { type: 'pick', index } : null;
  }
  return null;
}
