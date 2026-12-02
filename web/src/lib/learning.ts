import { ApiError } from '../api';
import { thousands } from './format';
import type { Goal, PlacementBandResult } from './types';

/** Gemensamt för allt som kräver nät och aldrig köas (placeringstest, AI-förklaring, anteckning, dölj, rapportera). */
export const NEEDS_NETWORK = 'Det här kräver nät. Anslut och försök igen, det sparas inte i kö.';

/** "≈ 3 500 ord": uppskattningen avrundas till närmaste 50 och tusental skrivs med mellanrum. */
export function estimateText(n: number): string {
  return `≈ ${thousands(Math.round(n / 50) * 50)} ord`;
}

export const CEFR_LABEL: Record<string, string> = {
  A1: 'A1, nybörjare', A2: 'A2, grundläggande', B1: 'B1, mellannivå', B2: 'B2, god mellannivå', C1: 'C1, avancerad', C2: 'C2, mycket avancerad'
};
export const cefrLabel = (c: string) => CEFR_LABEL[c] ?? c;

export const bandRange = (b: Pick<PlacementBandResult, 'fromRank' | 'toRank'>) => `${thousands(b.fromRank)}–${thousands(b.toRank)}`;
/** Andel kända ord i ett band, som heltal i procent. */
export const bandPct = (b: Pick<PlacementBandResult, 'knownShare'>) => Math.round(Math.max(0, Math.min(1, b.knownShare)) * 100);

/** Textalternativ till stapeldiagrammet: samma information som staplarna, utan färg. */
export function bandsSummary(bands: PlacementBandResult[]): string {
  return bands
    .map((b) => (b.items === 0 ? `ord ${bandRange(b)}: inga frågor` : `ord ${bandRange(b)}: ${bandPct(b)} % kända (${b.correct} av ${b.items})`))
    .join('. ');
}

/** Bandet är för litet för att vara tillförlitligt när det saknar frågor. */
export const hasThinBand = (bands: PlacementBandResult[]) => bands.some((b) => b.items < 2);

export interface PlacementProgress { done: number; total: number; text: string; pct: number }
export function placementProgress(done: number, total: number): PlacementProgress {
  return { done, total, text: `${Math.min(done + 1, total)} av ${total}`, pct: total ? Math.round((done / total) * 100) : 0 };
}

/** Dagens mål som text. Null när inget mål är satt (target 0): då visas ingenting. */
export function goalText(g: Goal): { label: string; pct: number; reached: boolean } | null {
  if (g.target <= 0) return null;
  const pct = Math.min(100, Math.round((g.points / g.target) * 100));
  return { label: `Dagens mål: ${thousands(g.points)} av ${thousands(g.target)} poäng`, pct, reached: g.reached };
}

export const NOTE_MAX = 500;
export const REPORT_COMMENT_MAX = 300;
export const noteLeft = (text: string) => NOTE_MAX - text.length;

/** Tydligt svenskt felmeddelande för en misslyckad AI-förklaring. */
export function explainErrorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.network) return NEEDS_NETWORK;
    if (e.status === 429 && e.code === 'limit_reached') return 'Dagens gräns är nådd. Redan hämtade förklaringar går att läsa.';
    if (e.status === 429) return e.message || 'Många förklaringar skapas just nu. Försök igen om en liten stund.'; // global_limit_reached, busy
    if (e.status === 501) return 'AI-förklaringar är avstängda just nu.';
    if (e.status === 502) return 'Förklaringen kunde inte skapas just nu. Försök igen om en stund, det räknas inte mot dagens gräns.';
    return e.message;
  }
  return 'Något gick fel. Försök igen.';
}

/** Felmeddelande för anteckning, dölj och rapportera. */
export function actionErrorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.network) return NEEDS_NETWORK;
    if (e.status === 429) return 'Du har rapporterat många meningar idag. Försök igen i morgon.';
    return e.message;
  }
  return 'Något gick fel. Försök igen.';
}

export const REPORT_REASONS: { id: 'bad-sentence' | 'wrong-translation' | 'wrong-audio' | 'other'; label: string }[] = [
  { id: 'bad-sentence', label: 'Konstig eller felaktig mening' },
  { id: 'wrong-translation', label: 'Fel översättning' },
  { id: 'wrong-audio', label: 'Fel eller dåligt uttal' },
  { id: 'other', label: 'Något annat' }
];
export const reasonLabel = (id: string) =>
  id === 'alternative-answer' ? 'Mitt svar borde godkännas' : id === 'unknown-word' ? 'Ordet saknas i ordboken' : REPORT_REASONS.find((r) => r.id === id)?.label ?? id;
