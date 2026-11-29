import type { Rating } from './types';

export function thousands(n: number): string {
  return n.toLocaleString('sv-SE').replace(/ /g, ' ');
}

export function greeting(d = new Date()): string {
  const h = d.getHours();
  if (h >= 6 && h < 13) return 'Buenos días';
  if (h >= 13 && h < 20) return 'Buenas tardes';
  return 'Buenas noches';
}

const DAYS = ['Söndag', 'Måndag', 'Tisdag', 'Onsdag', 'Torsdag', 'Fredag', 'Lördag'];
export function dayPart(d = new Date()): string {
  const h = d.getHours();
  const part = h < 5 ? 'natt' : h < 10 ? 'morgon' : h < 12 ? 'förmiddag' : h < 17 ? 'eftermiddag' : h < 23 ? 'kväll' : 'natt';
  return `${DAYS[d.getDay()]} ${part}`;
}

export function intervalText(days: number): string {
  if (days <= 1) return '1 dag';
  if (days < 60) return `${days} dagar`;
  const months = Math.round(days / 30);
  return `${months} månader`;
}

export function ratingLabel(r: Rating): string {
  return { again: 'missad', hard: 'svår', good: 'bra', easy: 'lätt' }[r];
}

const BUCKETS = [50, 100, 250, 500, 1000, 2000, 5000, 10000, 20000];
export function frequencyLabel(rank: number): string {
  const b = BUCKETS.find((x) => rank <= x);
  return b ? `topp ${thousands(b)}` : `utanför topp ${thousands(20000)}`;
}

const POS: Record<string, string> = {
  VERB: 'verb', AUX: 'hjälpverb', NOUN: 'substantiv', PROPN: 'egennamn', ADJ: 'adjektiv',
  ADV: 'adverb', ADP: 'preposition', DET: 'determinativ', PRON: 'pronomen', CONJ: 'konjunktion',
  CCONJ: 'konjunktion', SCONJ: 'konjunktion', NUM: 'räkneord', INTJ: 'interjektion', PART: 'partikel'
};
export function posLabel(pos: string): string {
  return POS[pos.toUpperCase()] ?? pos.toLowerCase();
}

/** Närmaste milstolpe uppåt i steg om 500. */
export function milestone(n: number): number {
  return Math.max(500, Math.ceil((n + 1) / 500) * 500);
}

/** "+16 poäng" (singular finns inte: poäng är oböjligt). */
export function pointsText(n: number): string {
  return `+${thousands(n)} poäng`;
}
