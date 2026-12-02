import { useSyncExternalStore } from 'react';

/**
 * Adaptiv layout (docs/DESIGN.md, "Varv 4B"). Brytpunkterna finns på två ställen som måste vara lika: här (för det som behöver veta det i JS, till
 * exempel vilka avsnitt i Inställningar som visas hopfällda) och i src/wide.css (där layouten ligger). `layout.test.ts` jämför dem.
 * Layouten själv räknas aldrig i JS: grid, flex och mediafrågor räcker.
 *
 *  - tablet (600 px): menyn blir en sidolist (kompakt), innehållet en centrerad kolumn. Det som gäller liggande telefon (låg höjd) ligger under `LANDSCAPE_SHORT`.
 *  - wide (900 px): tvåkolumnslayout på översiktsskärmarna, Inställningar med alla avsnitt öppna.
 *  - desktop (1200 px): utfälld sidomeny med text och sammanfattning, bredare kolumner.
 */
export const BP = { tablet: 600, wide: 900, desktop: 1200 } as const;
/** Låg höjd (liggande telefon, men också ett lågt webbläsarfönster): kompakt meny och kompakt runda. */
export const SHORT_HEIGHT = 500;

export const Q = {
  tablet: `(min-width: ${BP.tablet}px)`,
  wide: `(min-width: ${BP.wide}px)`,
  desktop: `(min-width: ${BP.desktop}px)`,
  landscapeShort: `(max-height: ${SHORT_HEIGHT - 1}px) and (min-width: ${BP.tablet}px)`,
  finePointer: '(hover: hover) and (pointer: fine)'
} as const;

/** Följer en mediafråga. Används för det som är semantik (inte layout): till exempel att hämta sammanfattningen i sidomenyn först när den syns. */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      if (typeof window === 'undefined' || !window.matchMedia) return () => undefined;
      const m = window.matchMedia(query);
      m.addEventListener('change', cb);
      return () => m.removeEventListener('change', cb);
    },
    () => (typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(query).matches),
    () => false
  );
}
