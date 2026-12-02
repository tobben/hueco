/**
 * Statistik och Vecka, varv 2B: texter och sortering för den nya "så går det för mig"-skärmen. Ren logik utan React (testas i statsView.test.ts).
 * Siffrorna kommer oförändrade från servern; här görs de till vanliga svenska meningar utan jargong.
 */
import { thousands } from './format';
import { coverageHeadline, nextGoal, type Coverage } from './coverage';
import type { Achievement, Goal, Stats, WeekReport } from './types';

/** Ringen mot nästa mål: hur långt täckningen kommit av nästa tröskel (80, 90, 95 %). Alla mål nådda = 100. */
export function goalRingPct(c: Pick<Coverage, 'pct' | 'goals'>): number {
  const next = nextGoal(c as Coverage);
  if (!next) return 100;
  return Math.max(0, Math.min(100, Math.round((c.pct / next.targetPct) * 100)));
}

/** En mening som sammanfattar läget. Inga uttryck som "lemman" eller "frekvens". */
export function summaryText(s: Pick<Stats, 'learnedLemmas' | 'learnedThisWeek' | 'coverage'>): string {
  if (s.learnedLemmas === 0) return 'Du har inte lärt dig några ord än. Gör en första runda, så börjar siffrorna röra sig.';
  const words = `${thousands(s.learnedLemmas)} ord`;
  const c = s.coverage;
  let text = c
    ? `Du kan nu ${words} och förstår ${coverageHeadline(c.pct)} av orden i vanlig talad spanska.`
    : `Du kan nu ${words}.`;
  if (c && !nextGoal(c)) text += ' Du har nått alla målen. Snyggt.';
  if (s.learnedThisWeek > 0) text += ` Den här veckan lärde du dig ${thousands(s.learnedThisWeek)} nya ord.`;
  // Ett icke-brytande mellanslag före %, så att procenttecknet aldrig hamnar ensamt på en rad.
  return text.replace(/ %/g, '\u00a0%');
}

/** Dagens mål som ring: null när inget mål är satt. */
export function goalRing(g: Goal): { pct: number; text: string; reached: boolean } | null {
  if (g.target <= 0) return null;
  const pct = Math.min(100, Math.round((g.points / g.target) * 100));
  return { pct, reached: g.reached, text: `${thousands(g.points)} av ${thousands(g.target)} poäng` };
}

/** Prestationer, senast uppnådda först (utan datum efter dem med), därefter de låsta med mest gjort först. */
export function sortAchievements(items: Achievement[]): Achievement[] {
  const earned = items.filter((a) => a.earned).sort((a, b) => (b.earnedOn ?? '').localeCompare(a.earnedOn ?? ''));
  const locked = items.filter((a) => !a.earned).sort((a, b) => (b.target > 0 ? b.progress / b.target : 0) - (a.target > 0 ? a.progress / a.target : 0));
  return [...earned, ...locked];
}

/** Andel av en prestation som är klar, 0–100. */
export const achievementPct = (a: Pick<Achievement, 'progress' | 'target' | 'earned'>): number => (a.earned ? 100 : a.target > 0 ? Math.round((100 * a.progress) / a.target) : 0);

/** Rubriken på veckorapporten: ett varmt, ärligt omdöme utan jämförelse med andra. */
export function weekHeadline(r: Pick<WeekReport, 'hasData' | 'inProgress' | 'playedDays' | 'goalDays'>, name: string): string {
  const who = name.trim() ? `, ${name.trim()}` : '';
  if (!r.hasData) return r.inProgress ? `Dags att börja${who}` : `En lugn vecka${who}`;
  if (r.playedDays >= r.goalDays) return `Fin vecka${who}`;
  if (r.playedDays >= Math.ceil(r.goalDays / 2)) return `Bra jobbat${who}`;
  return `Ett steg i taget${who}`;
}

/** Första ordet i visningsnamnet. */
export const firstName = (displayName: string | null | undefined): string => (displayName ?? '').trim().split(/\s+/)[0] ?? '';
