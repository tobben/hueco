import type { ProgressPoint } from './types';
import { thousands } from './format';
import { GEOMETRY } from './progress';

/**
 * Ordförrådet över tid (E14-03, ADR 0027). Serien kommer från `GET /stats/progress`: en ögonblicksbild per dag med aktivitet.
 * Allt här är ren logik (text, skala, bana) så att den kan testas utan DOM. Tonen är ärlig: en uppskattning, inte ett test.
 */

const DAY_MS = 86_400_000;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];

/** Hur långt tillbaka "senaste månaden" jämförs. */
export const CHANGE_DAYS = 30;
/** Under så här många dagar mellan första och sista bilden säger skillnaden mer om dagsformen än om framsteg: ingen ändring visas. */
export const MIN_SPAN_DAYS = 7;

/** Dagnummer för ett rent datum ("2026-11-29"), oberoende av tidszon. */
export function dayNumber(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
}

/** "2026-11-29" -> "29 nov". */
export function dateLabel(date: string): string {
  const [, m, d] = date.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}

/** Avrundat så att siffran inte ser noggrannare ut än den är: närmaste tiotal från 100, annars exakt. */
export function approx(n: number): number {
  return n >= 100 ? Math.round(n / 10) * 10 : n;
}

export interface VocabChange { delta: number; days: number }

/**
 * Ändringen i uppskattat ordförråd: sista bilden mot den senaste som är minst 30 dagar äldre, annars mot den allra första om det är minst
 * en vecka emellan. Null när det inte finns något rimligt att jämföra med.
 */
export function vocabChange(points: ProgressPoint[]): VocabChange | null {
  if (points.length < 2) return null;
  const last = points[points.length - 1];
  const lastDay = dayNumber(last.date);
  const base = [...points].reverse().find((p) => lastDay - dayNumber(p.date) >= CHANGE_DAYS) ?? points[0];
  const days = lastDay - dayNumber(base.date);
  if (days < MIN_SPAN_DAYS) return null;
  return { delta: last.estimatedVocab - base.estimatedVocab, days };
}

const signed = (n: number) => (n > 0 ? `+${thousands(n)}` : n < 0 ? `−${thousands(-n)}` : '±0');

export function changeText(c: VocabChange): string {
  return `${signed(Math.sign(c.delta) * approx(Math.abs(c.delta)))} ${c.days >= CHANGE_DAYS ? 'senaste månaden' : `på ${c.days} dagar`}`;
}

/** Rubriken: "~1 450 ord du kan · +120 senaste månaden". Null utan data. */
export function headline(points: ProgressPoint[]): { words: string; change: string | null; text: string } | null {
  const last = points[points.length - 1];
  if (!last) return null;
  const words = `~${thousands(approx(last.estimatedVocab))} ord du kan`;
  const c = vocabChange(points);
  const change = c ? changeText(c) : null;
  return { words, change, text: change ? `${words} · ${change}` : words };
}

/** "Du förstår ungefär 62 % av vanlig text." Null om täckningen saknas (kursen har inga frekvenser) eller är noll. */
export function understandText(points: ProgressPoint[]): string | null {
  const pct = points[points.length - 1]?.coveragePct;
  if (pct == null || pct <= 0) return null;
  const shown = pct >= 10 ? Math.round(pct) : Math.round(pct * 10) / 10;
  return `Om texten du läser: du förstår ungefär ${String(shown).replace('.', ',')} % av orden i vanlig text.`;
}

export interface ChartPoint { x: number; y: number; point: ProgressPoint }

/**
 * Linjediagram över tid. x följer datumet (luckor mellan aktiva dagar syns som luckor), y det uppskattade ordförrådet. Skalan börjar inte på noll,
 * så att ändringar syns också när du kan tusentals ord; lägsta och högsta värdet skrivs ut vid axeln. Alla värden lika: linjen mitt i diagrammet.
 */
export function chartFor(points: ProgressPoint[], g = GEOMETRY) {
  const values = points.map((p) => p.estimatedVocab);
  const min = Math.min(...values), max = Math.max(...values);
  const innerW = g.width - g.left - g.right, innerH = g.height - g.top - g.bottom;
  const d0 = dayNumber(points[0].date), span = dayNumber(points[points.length - 1].date) - d0;
  const r = (n: number) => Math.round(n * 10) / 10;
  const xAt = (p: ProgressPoint) => (span === 0 ? g.left + innerW / 2 : g.left + (innerW * (dayNumber(p.date) - d0)) / span);
  const yAt = (v: number) => (max === min ? g.top + innerH / 2 : g.top + innerH - (innerH * (v - min)) / (max - min));
  const pts: ChartPoint[] = points.map((p) => ({ x: r(xAt(p)), y: r(yAt(p.estimatedVocab)), point: p }));
  return { points: pts, path: pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x} ${p.y}`).join(' '), min, max, flat: min === max, baselineY: g.top + innerH };
}

/** Textalternativ för skärmläsare. */
export function chartAria(points: ProgressPoint[]): string {
  const first = points[0], last = points[points.length - 1];
  return `Linjediagram: uppskattat antal ord du kan, ${points.length} dagar med aktivitet. Från ungefär ${thousands(approx(first.estimatedVocab))} (${dateLabel(first.date)}) till ungefär ${thousands(approx(last.estimatedVocab))} (${dateLabel(last.date)}).`;
}

/** Tabellrader (nyast först är inte nödvändigt: samma ordning som diagrammet). */
export function tableRows(points: ProgressPoint[]) {
  return points.map((p) => ({ date: dateLabel(p.date), known: p.knownLemmas, estimate: approx(p.estimatedVocab), coverage: p.coveragePct ?? null }));
}
