import { Fragment, useMemo } from 'react';
import { chunkSentence, overlapsRange, sentenceStarts } from '../lib/words';

/**
 * Den besvarade meningen med ord som går att trycka på (E3). Används bara i feedbacken: före svaret visas aldrig några tryckbara ord
 * (meningen med luckan är en vanlig <Sentence>), så ordboken kan inte användas för att få fram facit.
 *
 * Ordet är en riktig knapp (Tab och Enter/Mellanslag fungerar, synlig fokusmarkering). Skiljetecken ligger bredvid knappen som vanlig text,
 * så meningen läses som en mening med knappar i. `enlarged` ("Slå upp ord"-läget) ger varje ord en tryckyta på minst 44 px.
 */
export function SentenceWords({
  text, answerStart, answerLength, enlarged, onPick
}: { text: string; answerStart: number; answerLength: number; enlarged: boolean; onPick: (word: string, start: boolean) => void }) {
  const { chunks, tail } = useMemo(() => chunkSentence(text), [text]);
  const starts = useMemo(() => sentenceStarts(chunks), [chunks]);
  return (
    <p className={`sentence sentence-words${enlarged ? ' big' : ''}`} lang="es" data-testid="sentence-words">
      {chunks.map((c, i) => (
        <Fragment key={c.start}>
          {c.sep}
          <span className="wchunk">
            {c.before}
            <button
              type="button"
              className={`word-btn${overlapsRange(c, answerStart, answerLength) ? ' answer' : ''}`}
              onClick={() => onPick(c.word, starts[i])}
            >
              {c.word}
            </button>
            {c.after}
          </span>
        </Fragment>
      ))}
      {tail}
    </p>
  );
}
