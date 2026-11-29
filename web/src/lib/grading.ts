import type { Mode, Rating, Verdict } from './types';

/** NFC + trim + gemener. */
export function normalize(s: string): string {
  return s.normalize('NFC').trim().toLowerCase();
}

/** Tar bort akut accent och trema (á é í ó ú ü), men behåller ñ. */
export function stripAccents(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[́̈]/g, '')
    .normalize('NFC');
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
    prev = cur;
  }
  return prev[b.length];
}

export function gradeAnswer(answer: string | null | undefined, correct: string): Verdict {
  if (answer == null || answer.trim() === '') return 'shown';
  const a = normalize(answer);
  const c = normalize(correct);
  if (a === c) return 'correct';
  const as = stripAccents(a);
  const cs = stripAccents(c);
  if (as === cs) return 'accent';
  if (levenshtein(as, cs) <= 1) return 'almost';
  return 'wrong';
}

export function deriveRating(
  verdict: Verdict,
  mode: Mode,
  elapsedMs: number,
  hintUsed: boolean
): Rating {
  if (verdict === 'wrong' || verdict === 'shown') return 'again';
  if (verdict === 'accent' || verdict === 'almost') return 'hard';
  if (hintUsed || elapsedMs > 15000) return 'hard';
  if (mode !== 'choice' && elapsedMs < 4000) return 'easy';
  return 'good';
}
