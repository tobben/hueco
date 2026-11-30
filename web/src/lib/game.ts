import type { Level, Stats } from './types';
import { thousands } from './format';

/**
 * Spelkänsla (E6): nivåer, veckoprickar, streakskydd och rundans belöning. Ren logik utan React, så den går att testa.
 * Servern är facit för nivå och streak (`stats.level`, `stats.shields`); kurvan finns här också för att kunna räkna ut nivån
 * *före* en runda ur totalen efter (rundans sammanfattning). Samma vektorer (tests/shared/levels.json) testas på båda sidor.
 */

/** Poäng som krävs för nivå `level` (nivå 1 = 0). Samma formel som servern: 5 · avrunda(20 · (n−1)^1,5). */
export function levelThreshold(level: number): number {
  if (level <= 1) return 0;
  const n = level - 1;
  return 5 * Math.round(20 * (n * Math.sqrt(n)));
}

export function levelName(level: number): string {
  return level < 5 ? 'Nybörjare' : level < 10 ? 'Resenär' : level < 20 ? 'Samtalspartner' : level < 35 ? 'Berättare' : 'Mästare';
}

export function levelFor(points: number): Level {
  const p = Math.max(0, Math.floor(points));
  let level = 1;
  while (levelThreshold(level + 1) <= p) level++;
  const start = levelThreshold(level);
  const next = levelThreshold(level + 1);
  return {
    level, name: levelName(level), points: p, intoLevel: p - start, pointsToNext: next - p,
    nextLevel: level + 1, nextName: levelName(level + 1), nextLevelAt: next, pct: Math.floor((100 * (p - start)) / (next - start))
  };
}

/** "Nivå 5 · Resenär". */
export const levelLabel = (l: Pick<Level, 'level' | 'name'>) => `Nivå ${l.level} · ${l.name}`;
/** "62 poäng till nivå 6". */
export const toNextText = (l: Pick<Level, 'pointsToNext' | 'nextLevel'>) => `${thousands(l.pointsToNext)} poäng till nivå ${l.nextLevel}`;

// ---------------------------------------------------------------- vecka

export interface WeekDay {
  date: string;
  /** "Måndag". */
  name: string;
  /** "mån". */
  short: string;
  played: boolean;
  /** Ett streakskydd räddade den här dagen (den räknas inte som spelad). */
  saved: boolean;
  today: boolean;
  /** Dagen har inte kommit än. */
  future: boolean;
}

const NAMES = ['Måndag', 'Tisdag', 'Onsdag', 'Torsdag', 'Fredag', 'Lördag', 'Söndag'];
const SHORT = ['mån', 'tis', 'ons', 'tors', 'fre', 'lör', 'sön'];

/** Veckodag 0 = måndag för ett lokalt datum `YYYY-MM-DD` (räknat utan tidszon, så sommartid spelar ingen roll). */
function mondayIndex(date: string): number {
  const dow = new Date(`${date}T12:00:00Z`).getUTCDay();
  return (dow + 6) % 7;
}

function addDays(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * De sju dagarna måndag–söndag i den pågående veckan, ur serverns dagsdiagram (30 dagar, sista = idag, serverns datum).
 * En vecka är alltid med i de 30 dagarna (en vecka är högst sju). Okända dagar före diagrammets början räknas som ej spelade.
 */
export function weekDays(perDay: { date: string; count: number }[], savedDays: string[] = []): WeekDay[] {
  const today = perDay[perDay.length - 1]?.date;
  if (!today) return [];
  const monday = addDays(today, -mondayIndex(today));
  const counts = new Map(perDay.map((d) => [d.date, d.count]));
  const saved = new Set(savedDays);
  return NAMES.map((name, i) => {
    const date = addDays(monday, i);
    return { date, name, short: SHORT[i], played: (counts.get(date) ?? 0) > 0, saved: saved.has(date), today: date === today, future: date > today };
  });
}

export interface WeekProgress { played: number; goal: number; reached: boolean; text: string }

/** "3 av 4 dagar denna vecka". Dagar som ett skydd räddade räknas inte som spelade. */
export function weekProgress(days: WeekDay[], goal: number): WeekProgress {
  const played = days.filter((d) => d.played).length;
  const g = Math.max(1, Math.min(7, goal));
  return { played, goal: g, reached: played >= g, text: `${played} av ${g} ${g === 1 ? 'dag' : 'dagar'} denna vecka` };
}

/** Textalternativ till prickarna: varje dag med sin status. */
export function weekAria(days: WeekDay[]): string {
  return days
    .map((d) => `${d.name}: ${d.played ? 'spelad' : d.saved ? 'räddad av streakskydd' : d.future ? 'kommer' : d.today ? 'inte spelad än' : 'inte spelad'}`)
    .join('. ');
}

// ---------------------------------------------------------------- streakskydd

/** Antal skyddade dagar i följd som slutar i går (0 om i går inte räddades). */
function protectedRunEndingYesterday(perDay: { date: string }[], savedDays: string[]): number {
  const today = perDay[perDay.length - 1]?.date;
  if (!today) return 0;
  const saved = new Set(savedDays);
  let n = 0;
  for (let d = addDays(today, -1); saved.has(d); d = addDays(d, -1)) n++;
  return n;
}

/** Diskret notis när ett skydd förbrukats i går ("Ett streakskydd räddade din streak i går"), annars null. Aldrig skuldbeläggande. */
export function shieldNotice(stats: Pick<Stats, 'perDay' | 'shields'>): string | null {
  const n = protectedRunEndingYesterday(stats.perDay, stats.shields.savedDays);
  if (n === 0) return null;
  return n === 1 ? 'Ett streakskydd räddade din streak i går.' : `${n} streakskydd räddade din streak de senaste ${n} dagarna.`;
}

/** "Streakskydd: 1". */
export const shieldsText = (s: Pick<Stats['shields'], 'count'>) => `Streakskydd: ${s.count}`;

/** Förklaring till den som undrar: hur man tjänar skydd. */
export function shieldsHelp(s: Stats['shields']): string {
  return `Du tjänar ett streakskydd för var 7:e dag i rad (högst ${s.max} sparade). Missar du en dag används ett skydd automatiskt och din streak fortsätter. ${
    s.count >= s.max ? 'Du har alla skydd du kan spara.' : `Nästa skydd om ${s.daysToNext} ${s.daysToNext === 1 ? 'dag' : 'dagar'} i rad.`
  }`;
}

export const dayWord = (n: number) => `${n} ${n === 1 ? 'dag' : 'dagar'}`;

// ---------------------------------------------------------------- rundans belöning

export interface RoundReward {
  /** Poäng i rundan som servern bekräftat. */
  points: number;
  levelBefore: Level;
  levelAfter: Level;
  leveledUp: boolean;
  /** Var nivåbaren börjar (0 vid ny nivå, annars föregående procent) och slutar. */
  fromPct: number;
  toPct: number;
}

/** Nivåframsteg för en runda ur totalen efter rundan och rundans poäng. */
export function roundReward(totalAfter: number, roundPoints: number): RoundReward {
  const levelAfter = levelFor(totalAfter);
  const levelBefore = levelFor(Math.max(0, totalAfter - roundPoints));
  const leveledUp = levelAfter.level > levelBefore.level;
  return { points: roundPoints, levelBefore, levelAfter, leveledUp, fromPct: leveledUp ? 0 : levelBefore.pct, toPct: levelAfter.pct };
}

/** "9 av 10 utan miss (90 %)". Träffsäkerhet = andel svar som inte blev missade. */
export function accuracy(total: number, missed: number): { pct: number; text: string } | null {
  if (total <= 0) return null;
  const right = total - missed;
  const pct = Math.round((100 * right) / total);
  return { pct, text: `${right} av ${total} utan miss (${pct} %)` };
}

/** Dagens mål i sammanfattningen: lugn text, aldrig en förebråelse. */
export function goalLine(goal: Stats['goal']): string | null {
  if (goal.target <= 0) return null;
  if (goal.reached) return 'Dagens mål är nått.';
  return `Dagens mål: ${thousands(goal.points)} av ${thousands(goal.target)} poäng.`;
}
