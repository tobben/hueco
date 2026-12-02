import { kv } from '../platform';

/**
 * Funktionsflaggor. Ny funktionalitet som inte är klar för alla ligger bakom en flagga:
 * byggvariabeln `VITE_FEATURE_<NAMN>=true|false` slår på/av den för alla, och en enskild enhet kan slå på/av den med
 * `kv`-nyckeln `hueco.flag.<namn>` ('1' eller '0'), till exempel från konsolen vid test. Utan något av dem gäller standardvärdet.
 *
 * `push` (dagliga påminnelser, ADR 0013) är PÅ som standard: valet visas bara när servern själv rapporterar `pushAvailable=true`
 * (`Push__Enabled` med VAPID-nycklar), annars är det dolt. `VITE_FEATURE_PUSH=false` eller `hueco.flag.push = 0` stänger av det helt.
 */
export type FlagName = 'push' | 'supportNudge';

/** `supportNudge`: den diskreta donationsraden på Hem (S2). På som standard, men visas bara när servern har `Support__Url` och villkoren i lib/support.ts är uppfyllda. */
const DEFAULTS: Record<FlagName, boolean> = { push: true, supportNudge: true };

export function resolveFlag(override: string | null, buildValue: string | undefined, fallback = false): boolean {
  if (override === '1') return true;
  if (override === '0') return false;
  if (buildValue === 'true') return true;
  if (buildValue === 'false') return false;
  return fallback;
}

export function flag(name: FlagName): boolean {
  let override: string | null = null;
  try { override = kv.get(`hueco.flag.${name}`); } catch { /* ignorera */ }
  const env = import.meta.env as Record<string, string | undefined>;
  return resolveFlag(override, env[`VITE_FEATURE_${name.toUpperCase()}`], DEFAULTS[name]);
}
