import { kv } from '../platform';

/**
 * Vilken installationshjälp ska visas? (Ren logik, så att den går att testa med olika användaragenter.)
 *  - `ios`: Safari på iPhone/iPad, där man måste använda Dela-menyn.
 *  - `prompt`: webbläsaren har erbjudit en riktig installationsknapp (Android/Chrome, Edge, desktop).
 *  - `android`: Android utan prompt, då visas hur man gör i menyn.
 *  - `null`: ingen hjälp (redan installerad, native-app, eller en dator utan prompt).
 */
export type InstallKind = 'ios' | 'prompt' | 'android' | null;

export interface InstallContext {
  userAgent: string;
  /** iPad som utger sig för att vara en Mac. */
  touchMac?: boolean;
  standalone: boolean;
  /** Är det en webbläsarflik (inte en Capacitor-app)? */
  isWeb: boolean;
  canPrompt: boolean;
}

export function installKind(c: InstallContext): InstallKind {
  if (!c.isWeb || c.standalone) return null;
  if (c.canPrompt) return 'prompt';
  const ua = c.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || !!c.touchMac;
  if (ios) {
    // Bara Safari kan lägga till på hemskärmen på iOS < 16.4; i andra webbläsare (Chrome/Firefox/Edge på iOS, och appar med
    // inbyggd webbvy) finns Dela-menyn men stegen skiljer sig. Vi visar dem ändå, men inte i en inbyggd webbvy utan Safari.
    return /Safari/.test(ua) || /CriOS|FxiOS|EdgiOS/.test(ua) ? 'ios' : null;
  }
  if (/Android/.test(ua)) return 'android';
  return null;
}

const KEY = 'hueco.installHint.dismissed';
/** Har användaren avfärdat tipset? Då visas det inte igen (på den här enheten). */
export function isDismissed(): boolean {
  try { return kv.get(KEY) === '1'; } catch { return false; }
}
export function dismiss(): void {
  try { kv.set(KEY, '1'); } catch { /* ignorera */ }
}
