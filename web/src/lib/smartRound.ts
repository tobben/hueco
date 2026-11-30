import type { Card, Stats } from './types';

/**
 * "Dagens runda" (E15-05, ADR 0016): servern väljer blandningen (`GET /session?smart=true`), klienten visar vad den innehåller
 * och om dagens mål är nått. Ren logik här så att den går att testa utan DOM.
 */

export interface PlanCounts {
  total: number;
  /** Repetitioner (kort som setts förut), utom svaga punkter. */
  repeat: number;
  /** Kort ur en svag grammatikpunkt. */
  weak: number;
  /** Nya ord (frekvensord och sparade ord som inte setts förut). */
  fresh: number;
}

/** Fördelar kortens skäl i tre ömsesidigt uteslutande grupper, så att siffrorna alltid summerar till antalet kort. */
export function planCounts(cards: Pick<Card, 'reason' | 'isNew'>[]): PlanCounts {
  const weak = cards.filter((c) => c.reason === 'weak').length;
  const fresh = cards.filter((c) => c.reason !== 'weak' && c.isNew).length;
  return { total: cards.length, repeat: cards.length - weak - fresh, weak, fresh };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "6 repetitioner, 2 svaga punkter, 2 nya ord". Tom sträng för en tom runda. Grupper utan kort utelämnas. */
export function planText(c: PlanCounts): string {
  return [
    c.repeat > 0 ? plural(c.repeat, 'repetition', 'repetitioner') : '',
    c.weak > 0 ? plural(c.weak, 'svag punkt', 'svaga punkter') : '',
    c.fresh > 0 ? plural(c.fresh, 'nytt ord', 'nya ord') : ''
  ].filter(Boolean).join(', ');
}

/**
 * Är dagens mål klart? Med ett poängmål är det målet (`goal.reached`); utan mål räknas dagen som klar när en hel runda är spelad
 * (minst `roundSize` svar idag).
 */
export function goalDone(stats: Pick<Stats, 'goal' | 'today'>, roundSize: number): boolean {
  if (stats.goal.target > 0) return stats.goal.reached;
  return stats.today.reviewed >= Math.max(1, roundSize);
}

/** Texten på Hems stora knapp. `remaining` är antal kort kvar i en påbörjad (sparad) runda. */
export function smartButtonText(o: { cards: number | null; done: boolean; remaining: number | null }): string {
  if (o.remaining && o.remaining > 0) return `Fortsätt dagens runda · ${o.remaining} kvar`;
  const base = o.done ? 'En runda till' : 'Dagens runda';
  return o.cards ? `${base} · ${o.cards} kort` : base;
}
