import { thousands } from './format';
import type { Stats } from './types';

/** Ordförrådstäckning (E3) i /stats?progress=true. Null om kursen saknar frekvensdata. */
export type Coverage = NonNullable<Stats['coverage']>;
export type CoverageGoal = Coverage['goals'][number];

/** "ca 62 %": avrundat till heltal, med icke-brytande mellanslag, och aldrig "ca 100 %" förrän det är exakt 100. */
export function coverageHeadline(pct: number): string {
  const shown = pct >= 100 ? 100 : Math.min(99, Math.round(pct));
  return pct >= 100 ? '100 %' : `ca ${shown} %`;
}

/** Rubrikens mening: vad siffran betyder, på ett sätt som inte lovar mer än den är. */
export function coverageLead(pct: number): string {
  if (pct <= 0) return 'Du har inga inlärda ord än. När du lärt dig några ord stadigt (så att du väntas minnas dem i ungefär två månader) börjar siffran röra sig.';
  return `Ungefär så stor del av orden i vanlig talad spanska tillhör de ord du lärt dig. Det är en uppskattning, inte ett test av vad du förstår.`;
}

/** En rad per mål: "90 %: ungefär de 6 990 vanligaste orden. Du saknar 5 790 av dem." */
export function goalText(g: CoverageGoal): string {
  if (g.reached) return `${g.targetPct} %: nått. Det motsvarar ungefär de ${thousands(g.words)} vanligaste orden, och du är redan där.`;
  return `${g.targetPct} %: ungefär de ${thousands(g.words)} vanligaste orden. Du saknar ${thousands(g.missing)} av dem.`;
}

/** Mål att visa först: det närmaste som inte är nått (annars det sista). */
export function nextGoal(c: Coverage): CoverageGoal | null {
  return c.goals.find((g) => !g.reached) ?? null;
}

/** Textalternativ till diagrammet. */
export function coverageAria(c: Coverage): string {
  const pts = c.curve.filter((p) => [100, 1000, 5000].includes(p.words) || p.words === c.ofTop);
  const curve = pts.map((p) => `${thousands(p.words)} ord ger ${p.pct.toString().replace('.', ',')} %`).join(', ');
  return `Diagram: hur stor del av vanlig text de ${thousands(c.ofTop)} vanligaste orden täcker. ${curve}. Du kan ${thousands(c.learnedLemmas)} av dem och täcker ${coverageHeadline(c.pct)}.`;
}

export interface CurveGeometry {
  width: number; height: number; left: number; right: number; top: number; bottom: number;
}
export const CURVE: CurveGeometry = { width: 320, height: 170, left: 36, right: 12, top: 12, bottom: 30 };

export interface CurvePoint { x: number; y: number; words: number; pct: number }

/** x-axeln är logaritmisk (50 ord till alla): de första orden ger mest, och på en rak axel skulle kurvan bli en vägg. */
export function xFor(words: number, max: number, g: CurveGeometry = CURVE): number {
  const lo = Math.log(50);
  const hi = Math.log(Math.max(max, 51));
  const t = (Math.log(Math.max(words, 50)) - lo) / (hi - lo);
  return g.left + Math.min(1, Math.max(0, t)) * (g.width - g.left - g.right);
}

export function yFor(pct: number, g: CurveGeometry = CURVE): number {
  return g.top + (1 - Math.min(100, Math.max(0, pct)) / 100) * (g.height - g.top - g.bottom);
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export function curveGeometry(c: Coverage, g: CurveGeometry = CURVE): { path: string; points: CurvePoint[]; you: CurvePoint; goals: { y: number; pct: number }[] } {
  const points = c.curve.map((p) => ({ x: r1(xFor(p.words, c.ofTop, g)), y: r1(yFor(p.pct, g)), words: p.words, pct: p.pct }));
  const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x} ${p.y}`).join(' ');
  const you = { x: r1(xFor(c.learnedLemmas, c.ofTop, g)), y: r1(yFor(c.pct, g)), words: c.learnedLemmas, pct: c.pct };
  return { path, points, you, goals: c.goals.map((x) => ({ y: r1(yFor(x.targetPct, g)), pct: x.targetPct })) };
}

/** "62,5" med decimalkomma. */
export function pctText(n: number): string {
  return n.toLocaleString('sv-SE', { minimumFractionDigits: 0, maximumFractionDigits: 1 });
}
