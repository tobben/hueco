import { deriveRating, isMeaningPair, wordSpans, type AccentMode } from './grading';
import { diffTranslation, type DiffToken } from './translateDiff';
import type { Rating, Verdict } from './types';

/** Hur ett ord i referensmeningen blev skrivet i ett diktamen. */
export type WordMatch = 'exact' | 'accent' | 'missed';

export interface DictationGrade {
  verdict: Verdict;
  /** Antal ord i referensmeningen. */
  refWords: number;
  /** Antal ord användaren skrev. */
  givenWords: number;
  /** En post per referensord, i referensens ordning. */
  matches: WordMatch[];
  /** Målordets (luckans) utfall: sämsta utfallet bland dess ord. Null om målet inte hittas i meningen. */
  target: WordMatch | null;
  /** Minst ett ord med bara fel accent är ett betydelsepar (esta/está): förlåts aldrig. */
  accentChangesMeaning: boolean;
  /** Verdict `accent` där accenten förlåts (förlåtande läge, ingen betydelseskillnad): räknas som rätt, betyg Good, aldrig Easy. */
  lenient: boolean;
  /** Dina ord och exemplets ord för jämförelsen (samma ordvisa diff som i Översätt, med accentmarkering). */
  given: DiffToken[];
  reference: DiffToken[];
}

/** Andelen rätta ord som krävs för `almost`: 4/5 = 80 %. Samma konstanter som servern (AnswerChecker.AlmostNumerator/-Denominator). */
export const ALMOST_NUMERATOR = 4;
export const ALMOST_DENOMINATOR = 5;

const SEVERITY: WordMatch[] = ['exact', 'accent', 'missed'];
const worse = (a: WordMatch, b: WordMatch | null): WordMatch => (b === null || SEVERITY.indexOf(a) > SEVERITY.indexOf(b) ? a : b);

/**
 * Diktamen (E14-05): hela meningen jämförs ordvis mot referensen och speglar servern (`AnswerChecker.CheckDictation`), som bestämmer.
 * Orden paras ihop med längsta gemensamma delföljd (accent- och skiftlägesokänsligt), så ett extra eller saknat ord förskjuter inte resten.
 *  - correct: alla ord exakta och inga extra ord. accent: alla ord rätta, minst ett bara med fel accent, inga extra ord.
 *  - almost: minst 80 % rätta, räknat mot det större av referensens och ditt antal ord. wrong: annars. shown: tom text.
 * `targetStart`/`targetLength` är målordets tecken i referensen (kortets `before.length` och `answer.length`).
 */
export function gradeDictation(given: string | null | undefined, reference: string, targetStart = 0, targetLength = 0, accents: AccentMode = 'forgiving'): DictationGrade {
  const d = diffTranslation(given, reference);
  const n = d.reference.length;
  const m = d.given.length;
  const matches: WordMatch[] = d.reference.map((t) => (t.status === 'missing' ? 'missed' : t.accent ? 'accent' : 'exact'));

  if (given == null || given.trim() === '') {
    return { verdict: 'shown', refWords: n, givenWords: 0, matches: matches.map(() => 'missed'), target: null, accentChangesMeaning: false, lenient: false, given: [], reference: d.reference };
  }

  let target: WordMatch | null = null;
  wordSpans(reference).forEach((s, j) => {
    if (targetLength <= 0 || s.start + s.length <= targetStart || s.start >= targetStart + targetLength) return;
    target = worse(matches[j], target);
  });

  const right = d.hits;
  const exact = matches.filter((x) => x === 'exact').length;
  let verdict: Verdict;
  if (n === 0) verdict = 'wrong';
  else if (m === n && exact === n) verdict = 'correct';
  else if (m === n && right === n) verdict = 'accent';
  else if (right * ALMOST_DENOMINATOR >= Math.max(n, m) * ALMOST_NUMERATOR) verdict = 'almost';
  else verdict = 'wrong';
  const spans = wordSpans(reference);
  const accentChangesMeaning = matches.some((x, j) => x === 'accent' && spans[j] !== undefined && isMeaningPair(spans[j].text));
  const lenient = verdict === 'accent' && !accentChangesMeaning && accents === 'forgiving';
  return { verdict, refWords: n, givenWords: m, matches, target, accentChangesMeaning, lenient, given: d.given, reference: d.reference };
}

/**
 * Betyg i Diktamen (som servern, `RatingDeriver.DeriveDictation`): meningens utfall och tiden (skalad med meningens ord) ger betyget som
 * i övriga lägen, och är målordet självt fel blir det aldrig bättre än `hard`.
 */
export function deriveDictationRating(g: DictationGrade, elapsedMs: number, hintUsed: boolean): Rating {
  const r = deriveRating(g.verdict, 'dictate', elapsedMs, hintUsed, Math.max(1, g.refWords), g.lenient);
  return g.target === 'missed' && (r === 'good' || r === 'easy') ? 'hard' : r;
}

/** Ledtråd: första bokstaven i varje ord ("Y q o p f"). Visar meningens form utan att avslöja orden. */
export function dictationHint(reference: string): string[] {
  return wordSpans(reference).map((w) => w.text[0]);
}
