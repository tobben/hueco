import { kv } from '../platform';

/**
 * Statistik på smal skärm (varv 6A): fyra flikar i stället för en lång rullning. Fliken nås via ?flik=… och minns per enhet (`kv`, tål blockerad
 * lagring). På bred skärm (900 px och uppåt) visas allt samtidigt och flikarna är dolda (CSS), så valet påverkar bara mobilen.
 */
export const STATS_TABS = [
  { id: 'oversikt', label: 'Översikt' },
  { id: 'framsteg', label: 'Framsteg' },
  { id: 'prestationer', label: 'Prestationer' },
  { id: 'svagheter', label: 'Svagheter' }
] as const;
export type StatsTab = (typeof STATS_TABS)[number]['id'];
export const STATS_TAB_KEY = 'hueco.stats.tab';

export const isStatsTab = (v: unknown): v is StatsTab => STATS_TABS.some((t) => t.id === v);

/** Flik ur URL:en, annars den senast valda på enheten, annars Översikt. */
export function initialStatsTab(param: string | null): StatsTab {
  if (isStatsTab(param)) return param;
  try { const v = kv.get(STATS_TAB_KEY); if (isStatsTab(v)) return v; } catch { /* lagring blockerad */ }
  return 'oversikt';
}

export function rememberStatsTab(tab: StatsTab): void {
  try { kv.set(STATS_TAB_KEY, tab); } catch { /* lagring blockerad */ }
}
