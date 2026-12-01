// Veckorapportens förslag (E15-07, ADR 0018): samma regler och texter som WeekReportService.Suggest på servern.
// Delade fall i tests/shared/week-suggestions.json körs mot båda (WeekSuggestionTests och src/mock-week.test.ts).

export const WEAK_GRAMMAR_BELOW_PCT = 75;
export const FREQUENT_ERROR_SHARE_PCT = 30;

const days = (n) => (n === 1 ? '1 dag' : `${n} dagar`);

/**
 * @param {number} dayIndex 0 = måndag … 6 = söndag (idag)
 * @param {boolean} playedToday
 * @param {number} playedDays spelade dagar i veckan hittills
 * @param {number} goal veckomålet 1–7
 * @param {{ name: string, collection: string, accuracyPct: number } | null} grammar svagaste grammatikpunkten
 * @param {{ kind: string, name: string, sharePct: number } | null} error vanligaste felklassen
 */
export function suggestWeek(dayIndex, playedToday, playedDays, goal, grammar, error) {
  const playableLeft = 7 - dayIndex - (playedToday ? 1 : 0);
  if (playedDays < goal && playedDays + playableLeft >= goal) {
    const need = goal - playedDays;
    return { kind: 'finish-week', text: `Öva ${days(need)} till i veckan så når du veckomålet.`, days: need, collection: null, errorKind: null };
  }
  if (playedDays < goal) {
    const next = Math.min(goal, Math.max(1, playedDays + 1));
    return { kind: 'days', text: `Nästa vecka: öva ${days(next)}. Ett litet steg framåt räcker.`, days: next, collection: null, errorKind: null };
  }
  if (grammar && grammar.accuracyPct < WEAK_GRAMMAR_BELOW_PCT)
    return { kind: 'grammar', text: `Nästa vecka: ta dig an ${grammar.name}. Du hade ${grammar.accuracyPct} % rätt de senaste 30 dagarna.`, days: null, collection: grammar.collection, errorKind: null };
  if (error && error.sharePct >= FREQUENT_ERROR_SHARE_PCT)
    return { kind: 'errors', text: `Nästa vecka: öva på ditt vanligaste fel, ${error.name.toLowerCase()} (${error.sharePct} % av dina fel).`, days: null, collection: null, errorKind: error.kind };
  if (goal < 7)
    return { kind: 'days', text: `Nästa vecka: prova ${days(goal + 1)}. Du nådde målet på ${days(goal)} den här veckan.`, days: goal + 1, collection: null, errorKind: null };
  return { kind: 'keep', text: 'Nästa vecka: fortsätt som nu och öva varje dag.', days: 7, collection: null, errorKind: null };
}
