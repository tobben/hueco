import { kv } from '../platform';

/**
 * Funktionsflaggor. Ny funktionalitet som inte är klar för alla (till exempel påminnelser, ADR 0013) ligger bakom en flagga:
 * byggvariabeln `VITE_FEATURE_<NAMN>=true` slår på den för alla, och en enskild enhet kan slå på/av den med
 * `kv`-nyckeln `hueco.flag.<namn>` ('1' eller '0'), till exempel från konsolen vid test.
 */
export type FlagName = 'push';

export function resolveFlag(override: string | null, buildValue: string | undefined): boolean {
  if (override === '1') return true;
  if (override === '0') return false;
  return buildValue === 'true';
}

export function flag(name: FlagName): boolean {
  let override: string | null = null;
  try { override = kv.get(`hueco.flag.${name}`); } catch { /* ignorera */ }
  const env = import.meta.env as Record<string, string | undefined>;
  return resolveFlag(override, env[`VITE_FEATURE_${name.toUpperCase()}`]);
}
