/**
 * Veckorapporten (E15-07, ADR 0018): texter och små hjälpare för skärmen /vecka. Ren logik utan React, så att den testas i vitest.
 * Servern skickar siffror (och förslagets mening); här görs de till meningar där riktningen står i ord ("fler", "färre", "upp", "ner"),
 * inte bara i pil eller färg: pilen är dekoration, texten är innehållet.
 */
import type { WeekDay } from './game';
import { thousands } from './format';
import type { Mode, WeekReport, WeekReportDay, WeekSuggestion } from './types';

export type WeekOffset = 0 | -1 | -2;

export const OFFSETS: { offset: WeekOffset; label: string; long: string; prev: string }[] = [
  { offset: 0, label: 'Den här', long: 'Den här veckan', prev: 'förra veckan' },
  { offset: -1, label: 'Förra', long: 'Förra veckan', prev: 'veckan före' },
  { offset: -2, label: 'Veckan före', long: 'Veckan före förra', prev: 'veckan före' },
];

const MONTHS = ['januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december'];
const SHORT_MONTHS = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const NAMES = ['Måndag', 'Tisdag', 'Onsdag', 'Torsdag', 'Fredag', 'Lördag', 'Söndag'];
const SHORT = ['mån', 'tis', 'ons', 'tors', 'fre', 'lör', 'sön'];

const parts = (d: string) => d.split('-').map(Number) as [number, number, number];

/** "23–29 november" eller "30 november – 6 december". Rena datum, så webbläsarens tidszon spelar ingen roll. */
export function weekRange(start: string, end: string): string {
  const [, m1, d1] = parts(start);
  const [, m2, d2] = parts(end);
  return m1 === m2 ? `${d1}–${d2} ${MONTHS[m1 - 1]}` : `${d1} ${MONTHS[m1 - 1]} – ${d2} ${MONTHS[m2 - 1]}`;
}

/** "23 nov". */
export function shortDate(d: string): string {
  const [, m, day] = parts(d);
  return `${day} ${SHORT_MONTHS[m - 1]}`;
}

/** Decimal med komma: 0.4 -> "0,4". */
export const decimal = (n: number, digits = 1): string => n.toFixed(digits).replace('.', ',');

export const daysWord = (n: number): string => (n === 1 ? 'dag' : 'dagar');

/** Veckans dagar som `WeekDots` vill ha dem. "Idag" är sista dagen som inte är framtid, i pågående vecka. */
export function reportDays(days: WeekReportDay[], inProgress: boolean): WeekDay[] {
  const lastNotFuture = inProgress ? days.filter((d) => !d.future).length - 1 : -1;
  return days.map((d, i) => ({ date: d.date, name: NAMES[i], short: SHORT[i], played: d.played, saved: d.saved, today: i === lastNotFuture, future: d.future }));
}

/** "3 av 4 dagar". */
export const daysOfGoal = (played: number, goal: number): string => `${played} av ${goal} ${daysWord(goal)}`;

/** Meningen om veckomålet: nått, hur långt kvar, eller (avslutad vecka) hur nära. */
export function goalText(r: Pick<WeekReport, 'playedDays' | 'goalDays' | 'inProgress'>): string {
  if (r.playedDays >= r.goalDays) return 'Veckomålet är nått.';
  const left = r.goalDays - r.playedDays;
  return r.inProgress ? `${left} ${daysWord(left)} kvar till veckomålet.` : `Veckomålet nåddes inte, ${left} ${daysWord(left)} saknades.`;
}

export interface Delta {
  /** Riktning: upp, ner eller lika. Visas som ord; pilen är dekoration. */
  dir: 'up' | 'down' | 'same';
  arrow: '↑' | '↓' | '→';
  /** Hela meningen, till exempel "18 fler än förra veckan". */
  text: string;
}

/** Jämförelse av antal svar: "18 fler än förra veckan", "12 färre än förra veckan", "lika många som förra veckan". */
export function answersDelta(now: number, prev: number, prevName: string): Delta {
  if (now === prev) return { dir: 'same', arrow: '→', text: `lika många som ${prevName}` };
  if (now > prev) return { dir: 'up', arrow: '↑', text: `${thousands(now - prev)} fler än ${prevName}` };
  return { dir: 'down', arrow: '↓', text: `${thousands(prev - now)} färre än ${prevName}` };
}

/** Jämförelse av träffsäkerhet i procentenheter: "5 procentenheter upp från förra veckan (73 %)". Null när någon av veckorna saknar siffra. */
export function accuracyDelta(now: number | null, prev: number | null, prevName: string): Delta | null {
  if (now === null || prev === null) return null;
  const d = now - prev;
  if (d === 0) return { dir: 'same', arrow: '→', text: `oförändrad från ${prevName} (${prev} %)` };
  const unit = Math.abs(d) === 1 ? 'procentenhet' : 'procentenheter';
  return d > 0
    ? { dir: 'up', arrow: '↑', text: `${d} ${unit} upp från ${prevName} (${prev} %)` }
    : { dir: 'down', arrow: '↓', text: `${-d} ${unit} ner från ${prevName} (${prev} %)` };
}

/** Nya ord: "5 nya ord" / "1 nytt ord" / "Inga nya ord än". */
export function newWordsText(n: number, inProgress: boolean): string {
  if (n === 0) return inProgress ? 'Inga nya ord än' : 'Inga nya ord';
  return n === 1 ? '1 nytt ord' : `${thousands(n)} nya ord`;
}

/**
 * Täckningsändring i procentenheter av vanlig text: "+0,4 procentenheter", "−0,2 procentenheter" eller "knappt någon förändring" under 0,05.
 * Servern skickar två decimaler; en decimal visas. Null när kursen saknar frekvensdata (då visas inget).
 */
export function coverageText(change: number | null): string | null {
  if (change === null) return null;
  const rounded = Math.round(Math.abs(change) * 10) / 10;
  if (rounded === 0) return change === 0 ? 'ingen förändring' : 'knappt någon förändring';
  return `${change > 0 ? '+' : '−'}${decimal(rounded)} ${rounded === 1 ? 'procentenhet' : 'procentenheter'} av vanlig text`;
}

/** "Streak vid veckans slut: 5 dagar" (pågående vecka: "Streak nu"). */
export function streakText(streak: number, inProgress: boolean): string {
  return `${inProgress ? 'Streak nu' : 'Streak vid veckans slut'}: ${streak} ${daysWord(streak)}`;
}

/** Prestationer: "2 prestationer" / "1 prestation". */
export const achievementsCount = (n: number): string => `${n} ${n === 1 ? 'prestation' : 'prestationer'}`;

/** "Pretérito indefinido: 62 % rätt de senaste 30 dagarna". */
export const weakGrammarText = (name: string, accuracyPct: number): string => `${name}: ${accuracyPct} % rätt de senaste 30 dagarna`;

/** "Saknad accent: 12 av 40 fel (30 %) de senaste 30 dagarna". */
export const weakErrorText = (name: string, count: number, total: number, sharePct: number): string => `${name}: ${count} av ${total} fel (${sharePct} %) de senaste 30 dagarna`;

/** Tomt läge. */
export function emptyText(inProgress: boolean): string {
  return inProgress
    ? 'Du har inte övat den här veckan än. En runda på någon minut räcker för att komma igång.'
    : 'Du övade inte den veckan. Det händer: en ny vecka är en ny chans.';
}

/** Läge för förslagets övning: accent och stavfel övas bara i Skriv (som "Träna det här" i Statistik); övriga följer användarens läge men Lyssna och Diktamen ersätts av Skriv. */
export function suggestionMode(s: Pick<WeekSuggestion, 'errorKind'>, preferred: Mode): Mode {
  if (s.errorKind === 'accent' || s.errorKind === 'typo') return 'type';
  if (s.errorKind) return preferred === 'choice' || preferred === 'type' ? preferred : 'type';
  return preferred;
}

/** Knappens text: "Träna det här" för förslag med övning, annars "Starta en runda". */
export const suggestionAction = (s: Pick<WeekSuggestion, 'collection' | 'errorKind'>): string => (s.collection || s.errorKind ? 'Träna det här' : 'Starta en runda');
