import { kv } from '../platform';
import { api } from '../api';
import { getAuth } from './auth';
import type { ServerSettings } from './types';

/**
 * Mål och plan (ADR 0024). Efter första rundan får användaren två lätta frågor ("Vad vill du med spanskan?", "Hur mycket tid har du per dag?").
 * Svaren sätter vettiga standardvärden i de befintliga inställningarna (dagligt poängmål, veckodagar, rundstorlek) och ett mål-tema som servern
 * använder i Dagens runda. Ren logik här så att den går att testa utan DOM.
 */

export type GoalTheme = 'resa' | 'jobb' | 'vanner' | 'skoj';
export type DailyMinutes = 5 | 10 | 20;

export const THEMES: { id: GoalTheme; label: string; short: string }[] = [
  { id: 'resa', label: 'Resa', short: 'Resa' },
  { id: 'jobb', label: 'Jobb eller studier', short: 'Jobb/studier' },
  { id: 'vanner', label: 'Prata med familj och vänner', short: 'Familj och vänner' },
  { id: 'skoj', label: 'Bara för skojs skull', short: 'För skojs skull' }
];

export const TIMES: { id: DailyMinutes; label: string }[] = [
  { id: 5, label: '5 min' },
  { id: 10, label: '10 min' },
  { id: 20, label: '20 min eller mer' }
];

/** Det tiden sätter i de befintliga inställningarna. Siffrorna räknar med ungefär 10 poäng och en halv minut per kort. Kortare pass oftare, längre pass färre dagar. */
export interface PlanSettings { dailyGoalPoints: number; roundSize: number; weeklyDays: number }
export const PLAN_FOR_MINUTES: Record<DailyMinutes, PlanSettings> = {
  5: { dailyGoalPoints: 60, roundSize: 8, weeklyDays: 5 },
  10: { dailyGoalPoints: 100, roundSize: 10, weeklyDays: 4 },
  20: { dailyGoalPoints: 200, roundSize: 20, weeklyDays: 3 }
};

export const isTheme = (v: unknown): v is GoalTheme => THEMES.some((t) => t.id === v);
export const isMinutes = (v: unknown): v is DailyMinutes => v === 5 || v === 10 || v === 20;
export const themeShort = (id: GoalTheme): string => THEMES.find((t) => t.id === id)!.short;

/** Svaren (båda valfria) som en uppdatering av serverns inställningar. Utelämnade svar rör ingenting. */
export function applyAnswers(cur: ServerSettings, a: { theme?: GoalTheme; minutes?: DailyMinutes }): ServerSettings {
  const next: ServerSettings = { ...cur };
  if (a.theme) next.goalTheme = a.theme;
  if (a.minutes) { Object.assign(next, PLAN_FOR_MINUTES[a.minutes], { dailyMinutes: a.minutes }); }
  return next;
}

/** "Plan: 10 min/dag · 4 dagar/vecka · mål: Resa". Delar utan värde utelämnas; null när det inte finns något att visa. Dagligt poängmål 0 = inget mål. */
export function planLine(s: Pick<ServerSettings, 'dailyMinutes' | 'weeklyDays' | 'dailyGoalPoints' | 'goalTheme'> | null): string | null {
  if (!s) return null;
  const parts: string[] = [];
  if (isMinutes(s.dailyMinutes)) parts.push(`${s.dailyMinutes} min/dag`);
  else if (s.dailyGoalPoints > 0) parts.push(`${s.dailyGoalPoints} poäng/dag`);
  if (s.weeklyDays) parts.push(`${s.weeklyDays} ${s.weeklyDays === 1 ? 'dag' : 'dagar'}/vecka`);
  if (isTheme(s.goalTheme) && s.goalTheme !== 'skoj') parts.push(`mål: ${themeShort(s.goalTheme)}`);
  else if (s.goalTheme === 'skoj') parts.push('mål: för skojs skull');
  return parts.length ? `Plan: ${parts.join(' · ')}` : null;
}

/** Hur planen skrivs ut för skärmläsare: samma som `planLine`, men med hela ord. */
export const planSpoken = (line: string): string => line.replace('min/dag', 'minuter per dag').replace('/dag', ' per dag').replace('/vecka', ' per vecka');

// ---- lokal minnesanteckning (kv) -------------------------------------------------------------------------------------------------------------

/** Per konto, så att en delad enhet frågar varje konto en gång. */
const key = (): string => `hueco.goalPlan.${getAuth().user?.id ?? ''}`;

/** Det som sparats lokalt: att frågorna är besvarade eller överhoppade (så de inte visas igen), svaren, och om de ännu inte nått servern. */
export interface LocalGoal { asked: boolean; theme?: GoalTheme; minutes?: DailyMinutes; pending?: boolean }

export function parseLocal(raw: string | null): LocalGoal {
  if (!raw) return { asked: false };
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    return { asked: v.asked === true, theme: isTheme(v.theme) ? v.theme : undefined, minutes: isMinutes(v.minutes) ? v.minutes : undefined, pending: v.pending === true };
  } catch { return { asked: false }; }
}

export function loadLocal(): LocalGoal {
  try { return parseLocal(kv.get(key())); } catch { return { asked: false }; }
}

export function saveLocal(g: LocalGoal): void {
  try { kv.set(key(), JSON.stringify(g)); } catch { /* bara en bekvämlighet per enhet */ }
}

/** Frågorna visas bara en gång per enhet: efter besvarade eller överhoppade är de klara. */
export const shouldAsk = (g: LocalGoal): boolean => !g.asked;

/**
 * Sparar svaren: lokalt först (så att de inte går förlorade offline) och sedan på servern, ovanpå serverns nuvarande inställningar.
 * Misslyckas anropet ligger svaren kvar som väntande och skickas vid nästa `syncPending`. Kastar aldrig.
 */
export async function saveAnswers(a: { theme?: GoalTheme; minutes?: DailyMinutes }): Promise<ServerSettings | null> {
  const local = { asked: true, theme: a.theme, minutes: a.minutes, pending: !!(a.theme || a.minutes) };
  saveLocal(local);
  if (!local.pending) return null;
  try {
    const saved = await api.saveSettings(applyAnswers(await api.settings(), a));
    saveLocal({ ...local, pending: false });
    return saved;
  } catch { return null; }
}

/** Skickar svar som inte nått servern (offline vid första försöket). Anropas när Hem läser inställningarna. */
export async function syncPending(): Promise<ServerSettings | null> {
  const g = loadLocal();
  if (!g.pending) return null;
  return saveAnswers({ theme: g.theme, minutes: g.minutes });
}
