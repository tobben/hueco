// Träffsäkerhet (ADR 0020): samma regler som Cloze.Core.Grading.Accuracy. Delade fall i tests/shared/accuracy-cases.json körs mot servern och mocken.
export const MIN_ANSWERS_TO_SHOW = 5;

/** 'right' | 'nearly' | 'miss'. Saknad accent är rätt i en vanlig lucka men nästan i en grammatiklucka (accenten avgör formen). */
export function classify(verdict, grammarGap) {
  if (verdict === 'correct' || verdict === 'alternative') return 'right';
  if (verdict === 'accent') return grammarGap ? 'nearly' : 'right';
  if (verdict === 'almost') return 'nearly';
  return 'miss';
}

/** @param {{ verdict: string, grammarGap: boolean }[]} rows */
export function tally(rows) {
  const t = { answers: rows.length, right: 0, nearly: 0 };
  for (const r of rows) {
    const o = classify(r.verdict, r.grammarGap);
    if (o === 'right') t.right++;
    else if (o === 'nearly') t.nearly++;
  }
  return t;
}

/** Procent rätt, .5 uppåt; null utan svar eller under minAnswers. */
export const percent = (right, answers, minAnswers = 1) => (answers >= Math.max(1, minAnswers) ? Math.round((100 * right) / answers) : null);
