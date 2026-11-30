/**
 * Installation på hemskärmen (PWA). Webbläsarna är olika: Android/Chrome skickar `beforeinstallprompt` som vi kan spara och
 * visa som en egen knapp, medan iOS Safari aldrig erbjuder något och användaren måste göra det själv via Dela-menyn.
 */

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // egen knapp i stället för webbläsarens minibanner
    deferred = e as InstallPromptEvent;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    notify();
  });
}

export function userAgent(): string {
  try {
    return (globalThis as { navigator?: { userAgent?: string } }).navigator?.userAgent ?? '';
  } catch {
    return '';
  }
}

/** iPadOS 13+ utger sig för att vara en Mac; skillnaden är multitouch. */
export function isTouchMac(): boolean {
  try {
    const n = (globalThis as { navigator?: { platform?: string; maxTouchPoints?: number } }).navigator;
    return n?.platform === 'MacIntel' && (n.maxTouchPoints ?? 0) > 1;
  } catch {
    return false;
  }
}

export const install = {
  /** Har webbläsaren erbjudit en riktig installationsprompt som vi kan visa? */
  canPrompt: () => deferred !== null,
  /** Visar installationsdialogen. Returnerar utfallet, eller `unavailable` om ingen prompt finns. */
  async prompt(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
    const d = deferred;
    if (!d) return 'unavailable';
    deferred = null; // en prompt kan bara användas en gång
    notify();
    try {
      await d.prompt();
      return (await d.userChoice).outcome;
    } catch {
      return 'dismissed';
    }
  },
  onChange(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};
