export type PlatformName = 'web' | 'ios' | 'android';

interface CapacitorLike {
  getPlatform?: () => string;
}

/** Vilken plattform körs vi på? `ios`/`android` när appen är paketerad med Capacitor, annars `web`. */
export function platformName(): PlatformName {
  const cap = (globalThis as { Capacitor?: CapacitorLike }).Capacitor;
  const p = cap?.getPlatform?.();
  return p === 'ios' || p === 'android' ? p : 'web';
}

/** Körs appen installerad (hemskärm/helskärm) i stället för i en webbläsarflik? */
export function isStandalone(): boolean {
  if (platformName() !== 'web') return true;
  try {
    const g = globalThis as { matchMedia?: (q: string) => { matches: boolean }; navigator?: { standalone?: boolean } };
    if (g.matchMedia?.('(display-mode: standalone)').matches) return true;
    return g.navigator?.standalone === true; // iOS Safari
  } catch {
    return false;
  }
}

export const env = {
  get platform(): PlatformName {
    return platformName();
  },
  isStandalone
};
