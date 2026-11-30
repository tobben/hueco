import type { Stats } from './types';
import { thousands } from './format';

/** En vecka i framstegsdiagrammen (se `perWeek` i /stats). */
export type Week = Stats['perWeek'][number];

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];

/** "2026-11-23" -> "23 nov". Tolkas som ett rent datum, så tidszonen i webbläsaren spelar ingen roll. */
export function weekLabel(weekStart: string): string {
  const [, m, d] = weekStart.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}

/** Finns det något att visa? Annars visas en uppmaning i stället för ett tomt diagram. */
export function hasProgress(weeks: Week[]): boolean {
  return weeks.some((w) => w.learnedLemmas > 0 || w.points > 0);
}

/** Förändring i inlärda ord mellan första och sista veckan (null om det inte finns minst två veckor). */
export function learnedChange(weeks: Week[]): number | null {
  if (weeks.length < 2) return null;
  return weeks[weeks.length - 1].learnedLemmas - weeks[0].learnedLemmas;
}

/** "+18" / "−4" / "±0", med riktigt minustecken. */
export function signed(n: number): string {
  if (n > 0) return `+${thousands(n)}`;
  if (n < 0) return `−${thousands(-n)}`;
  return '±0';
}

export interface ChartGeometry { width: number; height: number; left: number; right: number; top: number; bottom: number }
export const GEOMETRY: ChartGeometry = { width: 320, height: 150, left: 38, right: 10, top: 12, bottom: 26 };

export interface Point { x: number; y: number; value: number; week: Week }

const round = (n: number) => Math.round(n * 10) / 10;

/**
 * Linjediagram för inlärda ord. Skalan börjar inte på noll (annars syns inga veckoförändringar när du kan tusentals ord),
 * så lägsta och högsta värdet skrivs ut vid axeln. Är alla värden lika läggs linjen mitt i diagrammet.
 */
export function lineChart(weeks: Week[], g: ChartGeometry = GEOMETRY) {
  const values = weeks.map((w) => w.learnedLemmas);
  const min = values.length ? Math.min(...values) : 0;
  const max = values.length ? Math.max(...values) : 0;
  const innerW = g.width - g.left - g.right;
  const innerH = g.height - g.top - g.bottom;
  const xAt = (i: number) => (weeks.length <= 1 ? g.left + innerW / 2 : g.left + (innerW * i) / (weeks.length - 1));
  const yAt = (v: number) => (max === min ? g.top + innerH / 2 : g.top + innerH - (innerH * (v - min)) / (max - min));
  const points: Point[] = weeks.map((w, i) => ({ x: round(xAt(i)), y: round(yAt(w.learnedLemmas)), value: w.learnedLemmas, week: w }));
  const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x} ${p.y}`).join(' ');
  return { points, path, min, max, flat: max === min, baselineY: g.top + innerH };
}

export interface Bar { x: number; y: number; width: number; height: number; value: number; week: Week; current: boolean }

/** Stapeldiagram för poäng per vecka. Skalan börjar på noll; en vecka med poäng får minst 2 px så att den syns. */
export function barChart(weeks: Week[], g: ChartGeometry = GEOMETRY) {
  const max = Math.max(0, ...weeks.map((w) => w.points));
  const innerW = g.width - g.left - g.right;
  const innerH = g.height - g.top - g.bottom;
  const slot = weeks.length ? innerW / weeks.length : innerW;
  const bw = slot * 0.7;
  const bars: Bar[] = weeks.map((w, i) => {
    const h = max === 0 || w.points === 0 ? 0 : Math.max(2, (innerH * w.points) / max);
    return { x: round(g.left + slot * i + (slot - bw) / 2), y: round(g.top + innerH - h), width: round(bw), height: round(h), value: w.points, week: w, current: i === weeks.length - 1 };
  });
  return { bars, max, baselineY: g.top + innerH };
}

/** Textalternativ för skärmläsare (aria-label på diagrammen). */
export function learnedAria(weeks: Week[]): string {
  if (!weeks.length) return 'Diagram över inlärda ord per vecka: ingen data.';
  const first = weeks[0], last = weeks[weeks.length - 1];
  return `Linjediagram: inlärda ord vid slutet av varje vecka, de senaste ${weeks.length} veckorna. Från ${thousands(first.learnedLemmas)} (vecka från ${weekLabel(first.weekStart)}) till ${thousands(last.learnedLemmas)} (pågående vecka). Siffrorna finns i tabellen under diagrammen.`;
}

export function pointsAria(weeks: Week[]): string {
  if (!weeks.length) return 'Diagram över poäng per vecka: ingen data.';
  const last = weeks[weeks.length - 1];
  const best = weeks.reduce((a, w) => (w.points > a.points ? w : a), weeks[0]);
  return `Stapeldiagram: poäng per vecka, de senaste ${weeks.length} veckorna. Pågående vecka ${thousands(last.points)} poäng, bästa veckan ${thousands(best.points)} poäng (vecka från ${weekLabel(best.weekStart)}). Siffrorna finns i tabellen under diagrammen.`;
}

/** Rader till tabellen: förändringen visas från vecka 2 (för första veckan saknas jämförelsevärde). */
export function tableRows(weeks: Week[]) {
  return weeks.map((w, i) => ({
    label: weekLabel(w.weekStart),
    learned: w.learnedLemmas,
    change: i === 0 ? null : w.learnedLemmas - weeks[i - 1].learnedLemmas,
    points: w.points,
    current: i === weeks.length - 1,
  }));
}
