import type { Mode, Rating, Verdict } from './types';

/** Accentläget (inställningen "Accenter"). Samma som servern: `AccentMode`. */
export type AccentMode = 'forgiving' | 'strict';

/** NFC + trim + gemener. */
export function normalize(s: string): string {
  return s.normalize('NFC').trim().toLowerCase();
}

/**
 * Tar bort accenter och andra kombinerade tecken (á à ü ...), men behåller ñ. Samma som servern (`AnswerChecker.StripAccents`):
 * <i>año</i> och <i>ano</i> är olika ord, så tilden på n räknas inte som en ursäktlig accent.
 */
export function stripAccents(s: string): string {
  let out = '';
  for (const ch of s.normalize('NFD')) {
    if (/\p{Mn}/u.test(ch)) {
      if (ch === '\u0303' && /[nN]$/.test(out)) out += ch;   // behåll ñ
      continue;
    }
    out += ch;
  }
  return out.normalize('NFC');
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

/**
 * Damerau-Levenshtein (optimal string alignment), samma som servern: infogning, borttagning, ersättning och byte av två intilliggande
 * tecken kostar ett steg vardera. `perro`→`pero` är ett, `recieve`→`receive` ett (ren Levenshtein ger två för det senare).
 */
export function damerauLevenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => {
    const row = new Array<number>(b.length + 1).fill(0);
    row[0] = i;
    return row;
  });
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/** Tillåtna stavfel för ett målord med `length` bokstäver: ≤ 3: inget, 4–7: ett, ≥ 8: två. Samma som servern (`AnswerChecker.MaxTypos`). */
export function maxTypos(length: number): number {
  return length <= 3 ? 0 : length <= 7 ? 1 : 2;
}

/**
 * Accentpar där accenten skiljer två olika ord (esta/está, si/sí, el/él, tu/tú, mas/más, solo/sólo, se/sé, de/dé, te/té, mi/mí, aun/aún).
 * En saknad accent på ett av dem förlåts aldrig, inte ens i förlåtande läge. Samma lista som servern (`AccentPairs`), orden utan accent.
 */
const ACCENT_PAIR_BASES = new Set(['esta', 'si', 'el', 'tu', 'mas', 'solo', 'se', 'de', 'te', 'mi', 'aun']);

export function isMeaningPair(word: string): boolean {
  return ACCENT_PAIR_BASES.has(stripAccents(normalize(word)));
}

/**
 * Det rättningen behöver utöver svaret och facit (samma som servern: `GradingContext`).
 * `known`: kända ord som liknar målordet men är andra ord (kortets `confusable`): utan dem blir ett nära svar alltid `almost`.
 * `alternatives`: andra ord som godtas (servern skickar aldrig dessa före svar, så klienten har dem normalt inte).
 */
export interface GradingContext {
  accents?: AccentMode;
  /** Grammatiklucka (ADR 0011): en saknad accent förlåts aldrig, i något accentläge (entro/entró är olika personer). */
  accentsMatter?: boolean;
  known?: Iterable<string>;
  alternatives?: Iterable<string>;
}

/** Utfall med detaljerna som betyget och feedbacken behöver. `lenient`/`meaningChanged` gäller bara `accent`; `alternative` bara `alternative`. */
export interface Grading {
  verdict: Verdict;
  /** Accenten förlåts: räknas som rätt, betyg Good, aldrig Easy. */
  lenient: boolean;
  /** Accenten ändrar betydelsen (esta/está): förlåts aldrig, betyg Hard. */
  meaningChanged: boolean;
  /** Ordet (normaliserat) som godtogs som alternativ. */
  alternative: string | null;
}

const plain = (verdict: Verdict): Grading => ({ verdict, lenient: false, meaningChanged: false, alternative: null });

/** Ett ord: bokstäver och siffror med enstaka bindestreck eller apostrof inuti. Skiljetecken (¿?¡!.,;:-) räknas inte. Samma regel som servern. */
const WORD = /[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*/gu;

/** Delar en text i ord (NFC). Skiljetecken och mellanrum försvinner. */
export function words(text: string | null | undefined): string[] {
  if (!text || !text.trim()) return [];
  return text.normalize('NFC').match(WORD) ?? [];
}

/** Bäst först (samma ordning som servern): correct < accent < alternative < almost < wrong. */
const ORDER: Verdict[] = ['correct', 'accent', 'alternative', 'almost', 'wrong'];

const better = (a: Grading, b: Grading): boolean =>
  ORDER.indexOf(a.verdict) < ORDER.indexOf(b.verdict) || (a.verdict === b.verdict && a.verdict === 'accent' && a.lenient && !b.lenient);

/**
 * Ett skrivet ord mot facit (Skriv och Lyssna; i Översätt för varje ord). Samma ordning som servern, `AnswerChecker.Grade`:
 * exakt träff → bara accent skiljer (`accent`, `meaningChanged` för esta/está) → godtaget alternativ → stavfel (`almost`) → `wrong`.
 * Ett stavfel är ett svar inom `maxTypos` från målordet som inte själv är ett känt ord (`ctx.known`): `pero` för `perro` är ett annat ord.
 */
function gradeWord(candidate: string, expected: string, ctx: GradingContext): Grading {
  const a = normalize(candidate);
  const c = normalize(expected);
  if (a === c) return plain('correct');
  const as = stripAccents(a);
  const cs = stripAccents(c);
  if (as === cs) {
    const meaningChanged = ctx.accentsMatter === true || isMeaningPair(c);
    return { verdict: 'accent', lenient: !meaningChanged && (ctx.accents ?? 'forgiving') === 'forgiving', meaningChanged, alternative: null };
  }
  if (ctx.alternatives && [...ctx.alternatives].some((x) => normalize(x) === a)) return { verdict: 'alternative', lenient: false, meaningChanged: false, alternative: a };
  const max = maxTypos(cs.length);
  if (max > 0 && damerauLevenshtein(as, cs) <= max && !(ctx.known && [...ctx.known].some((x) => normalize(x) === a))) return plain('almost');
  return plain('wrong');
}

/**
 * Översätt (E14-06): betyget gäller bara om målordet skrevs som ett helt ord i meningen. Resten av meningen räknas inte,
 * eftersom en mening ofta har flera riktiga översättningar. Bäst utfall över alla ord (eller ordföljder, för ett frasmål) gäller.
 * Klienten räknar för snabb återkoppling; servern bestämmer.
 */
export function gradeTranslationFull(answer: string | null | undefined, target: string, reference?: string, ctx: GradingContext = {}): Grading {
  const v = gradeTargetWord(answer, target, ctx);
  // Bara målordet räcker inte: det ska vara en mening. För kort svar kan högst bli almost (ingen poäng, ingen easy).
  if ((v.verdict === 'correct' || v.verdict === 'accent' || v.verdict === 'alternative') && reference !== undefined && distinctWordCount(answer) < minTranslateWords(reference)) return plain('almost');
  return v;
}

export function gradeTranslation(answer: string | null | undefined, target: string, reference?: string, ctx: GradingContext = {}): Verdict {
  return gradeTranslationFull(answer, target, reference, ctx).verdict;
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

function gradeTargetWord(answer: string | null | undefined, target: string, ctx: GradingContext): Grading {
  if (answer == null || answer.trim() === '') return plain('shown');
  const t = words(target);
  const w = words(answer);
  if (t.length === 0 || w.length < t.length) return plain('wrong');
  const targetText = t.join(' ');
  let best = plain('wrong');
  for (let i = 0; i + t.length <= w.length; i++) {
    const g = gradeWord(w.slice(i, i + t.length).join(' '), targetText, ctx);
    if (better(g, best)) best = g;
    if (best.verdict === 'correct') break;
  }
  return best;
}

/** Ord med plats i texten (teckenindex i NFC-texten), för att hitta målordet i referensmeningen. Samma ordregel som `words`. */
export function wordSpans(text: string | null | undefined): { text: string; start: number; length: number }[] {
  if (!text || !text.trim()) return [];
  return [...text.normalize('NFC').matchAll(WORD)].map((m) => ({ text: m[0], start: m.index ?? 0, length: m[0].length }));
}

/**
 * Rättar ett svar med alla detaljer. Diktamen rättas av `gradeDictation` (dictation.ts), som också ger orden och målordets utfall.
 * `reference` är hela meningen och behövs bara i Översätt (kravet på att skriva en mening). Flerval släpper bara igenom exakt träff.
 */
export function gradeAnswerFull(answer: string | null | undefined, correct: string, mode: Mode = 'type', reference?: string, ctx: GradingContext = {}): Grading {
  if (mode === 'translate') return gradeTranslationFull(answer, correct, reference, ctx);
  if (answer == null || answer.trim() === '') return plain('shown');
  if (mode === 'choice') return plain(normalize(answer) === normalize(correct) ? 'correct' : 'wrong');
  return gradeWord(answer, correct, ctx);
}

/** Som `gradeAnswerFull`, men bara verdict. */
export function gradeAnswer(answer: string | null | undefined, correct: string, mode: Mode = 'type', reference?: string, ctx: GradingContext = {}): Verdict {
  return gradeAnswerFull(answer, correct, mode, reference, ctx).verdict;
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

/**
 * Tabellen verdict × läge × tid × ledtråd → betyg (samma som servern, `RatingDeriver.Derive`, och som docs/API.md):
 *  - wrong, shown → again. almost (stavfel) → hard, aldrig again. accent som inte förlåts (strikt läge, eller betydelsepar) → hard.
 *  - correct, alternative och förlåten accent: ledtråd eller långsamt → hard; snabbt → easy (bara correct, aldrig i flerval); annars good.
 * `lenient`: accenten förlåts (se `Grading.lenient`). Utan det ger `accent` hard, som före förlåtande rättning.
 */
export function deriveRating(
  verdict: Verdict,
  mode: Mode,
  elapsedMs: number,
  hintUsed: boolean,
  wordCount = 1,
  lenient = false
): Rating {
  if (verdict === 'wrong' || verdict === 'shown') return 'again';
  if (verdict === 'almost') return 'hard';
  if (verdict === 'accent' && !lenient) return 'hard';
  if (hintUsed || elapsedMs > slowAfterMs(mode, wordCount)) return 'hard';
  if (mode !== 'choice' && verdict === 'correct' && elapsedMs < fastBelowMs(mode, wordCount)) return 'easy';
  return 'good';
}
