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

/** Ett ord: bokstäver och siffror med enstaka bindestreck eller apostrof inuti. Skiljetecken (¿?¡!.,;:-) räknas inte. Samma regel som servern. */
const WORD = /[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*/gu;

/** Delar en text i ord (NFC). Skiljetecken och mellanrum försvinner. */
export function words(text: string | null | undefined): string[] {
  if (!text || !text.trim()) return [];
  return text.normalize('NFC').match(WORD) ?? [];
}

const ORDER: Verdict[] = ['correct', 'accent', 'almost', 'wrong'];

/** Ett enskilt ord mot facit. Som servern: korta ord (≤ 3 tecken) tillåter ingen felstavning. */
function gradeWord(candidate: string, expected: string): Verdict {
  const a = normalize(candidate);
  const c = normalize(expected);
  if (a === c) return 'correct';
  const as = stripAccents(a);
  const cs = stripAccents(c);
  if (as === cs) return 'accent';
  if (cs.length >= 4 && levenshtein(as, cs) === 1) return 'almost';
  return 'wrong';
}

/**
 * Översätt (E14-06): betyget gäller bara om målordet skrevs som ett helt ord i meningen. Resten av meningen räknas inte,
 * eftersom en mening ofta har flera riktiga översättningar. Bäst utfall över alla ord (eller ordföljder, för ett frasmål) gäller.
 * Klienten räknar för snabb återkoppling; servern bestämmer.
 */
export function gradeTranslation(answer: string | null | undefined, target: string, reference?: string): Verdict {
  const v = gradeTargetWord(answer, target);
  // Bara målordet räcker inte: det ska vara en mening. För kort svar kan högst bli almost (ingen poäng, ingen easy).
  if ((v === 'correct' || v === 'accent') && reference !== undefined && distinctWordCount(answer) < minTranslateWords(reference)) return 'almost';
  return v;
}

/** Nämnaren i kravet på meningens längd (samma konstant som servern: AnswerChecker.MinWordsDivisor). Ändras på ett ställe. */
export const MIN_WORDS_DIVISOR = 2;

/** Antal olika ord, skiftläges- och accentokänsligt. Upprepningar räknas en gång ("casa casa casa" är ett ord). */
export function distinctWordCount(text: string | null | undefined): number {
  return new Set(words(text).map((w) => stripAccents(normalize(w)))).size;
}

/** Minst så många olika ord ska en översättning ha: ceil(referensens olika ord ÷ 2), aldrig fler än referensen har. */
export function minTranslateWords(reference: string): number {
  const n = distinctWordCount(reference);
  return Math.min(n, Math.ceil(n / MIN_WORDS_DIVISOR));
}

function gradeTargetWord(answer: string | null | undefined, target: string): Verdict {
  if (answer == null || answer.trim() === '') return 'shown';
  const t = words(target);
  const w = words(answer);
  if (t.length === 0 || w.length < t.length) return 'wrong';
  const targetText = t.join(' ');
  let best: Verdict = 'wrong';
  for (let i = 0; i + t.length <= w.length; i++) {
    const v = gradeWord(w.slice(i, i + t.length).join(' '), targetText);
    if (ORDER.indexOf(v) < ORDER.indexOf(best)) best = v;
    if (best === 'correct') break;
  }
  return best;
}

/** Ord med plats i texten (teckenindex i NFC-texten), för att hitta målordet i referensmeningen. Samma ordregel som `words`. */
export function wordSpans(text: string | null | undefined): { text: string; start: number; length: number }[] {
  if (!text || !text.trim()) return [];
  return [...text.normalize('NFC').matchAll(WORD)].map((m) => ({ text: m[0], start: m.index ?? 0, length: m[0].length }));
}

/** Diktamen rättas av `gradeDictation` (dictation.ts), som också ger orden och målordets utfall. `reference` är hela meningen och behövs bara i Översätt (kravet på att skriva en mening). */
export function gradeAnswer(answer: string | null | undefined, correct: string, mode: Mode = 'type', reference?: string): Verdict {
  if (mode === 'translate') return gradeTranslation(answer, correct, reference);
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

/** Lägen där hela meningen skrivs, så att tidsgränserna växer med antalet ord. */
const scalesWithWords = (mode: Mode) => mode === 'translate' || mode === 'dictate';

/**
 * Tidsgränser. Översätt och Diktamen skalar med antalet ord (Översätt: de som skrevs, Diktamen: meningens):
 * easy under 4 s + 1,5 s per extra ord, svårt över 15 s + 4 s per extra ord.
 */
export function slowAfterMs(mode: Mode, wordCount: number): number {
  return scalesWithWords(mode) ? 15000 + 4000 * Math.max(0, wordCount - 1) : 15000;
}
export function fastBelowMs(mode: Mode, wordCount: number): number {
  return scalesWithWords(mode) ? 4000 + 1500 * Math.max(0, wordCount - 1) : 4000;
}

export function deriveRating(
  verdict: Verdict,
  mode: Mode,
  elapsedMs: number,
  hintUsed: boolean,
  wordCount = 1
): Rating {
  if (verdict === 'wrong' || verdict === 'shown') return 'again';
  if (verdict === 'accent' || verdict === 'almost') return 'hard';
  if (hintUsed || elapsedMs > slowAfterMs(mode, wordCount)) return 'hard';
  if (mode !== 'choice' && elapsedMs < fastBelowMs(mode, wordCount)) return 'easy';
  return 'good';
}
