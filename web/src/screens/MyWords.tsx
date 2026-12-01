import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { Shell } from '../components/Shell';
import { LoadError } from '../components/LoadError';
import { WordSheet } from '../components/WordSheet';
import { roundQuery, setActiveCollection } from '../lib/activeCollection';
import { useAuth } from '../lib/auth';
import { dictPosLabel } from '../lib/lookup';
import { MY_WORDS, myWordsErrorMessage, sentencesText, totalSentences } from '../lib/myWords';
import { primeSavedWords } from '../lib/savedWords';
import { useSettings } from '../lib/settings';
import type { UserWord } from '../lib/types';

/**
 * Mina ord (ADR 0014): ord sparade ur ordboken, med "Träna dessa" (rundan väljer korta meningar där just de orden är luckan),
 * en knapp per ord för att ta bort det, och en förklaring när listan är tom. Kräver nät: sparade ord ligger på servern.
 */
export function MyWords() {
  const [words, setWords] = useState<UserWord[] | null>(null);
  const [max, setMax] = useState(500);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [removing, setRemoving] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState('');
  const [lookup, setLookup] = useState<string | null>(null);
  const nav = useNavigate();
  const { mode } = useSettings();
  const courseId = useAuth().me?.activeCourseId;

  useEffect(() => {
    setError(false);
    api.myWords().then((r) => { primeSavedWords(r.words); setWords([...r.words]); setMax(r.max); }).catch(() => setError(true));
  }, [courseId, attempt]);

  const remove = useCallback(async (w: UserWord) => {
    setRemoving(w.lemma); setFailure(''); setNotice('');
    try {
      await api.removeWord(w.lemma);
      setWords((cur) => (cur ?? []).filter((x) => x.lemma !== w.lemma));
      setNotice(`${w.lemma} är borttaget.`);
    } catch (e) {
      setFailure(myWordsErrorMessage(e, 'remove'));
    } finally {
      setRemoving(null);
    }
  }, []);

  const withSentences = words ? totalSentences(words) : 0;
  const train = () => { setActiveCollection(MY_WORDS); nav(`/runda/${mode}${roundQuery(MY_WORDS)}`); };

  return (
    <Shell tall>
      <h1 className="title">Mina ord</h1>
      {error && !words && <LoadError message="Kunde inte hämta dina ord. Det kräver nät. Kontrollera nätet och försök igen." onRetry={() => setAttempt((n) => n + 1)} />}

      {words && words.length === 0 && (
        <div className="card" data-testid="mywords-empty" style={{ gap: 10 }}>
          <h2 className="sec-title">Inga sparade ord än</h2>
          <p style={{ margin: 0 }}>Så här sparar du ett ord:</p>
          <ol className="how-list">
            <li>Svara på en mening i en runda.</li>
            <li>Tryck på ett ord i meningen. Ordboken öppnas.</li>
            <li>Tryck på <b>Spara ord</b>.</li>
          </ol>
          <p className="muted" style={{ margin: 0 }}>Sedan kan du träna just de orden här, i korta meningar där ordet är luckan.</p>
          <Link className="btn-ghost" to="/samlingar">Till samlingarna</Link>
        </div>
      )}

      {words && words.length > 0 && (
        <>
          <p className="muted" style={{ margin: 0 }} data-testid="mywords-count">{words.length} av {max} ord sparade</p>
          {withSentences > 0 ? (
            <button className="btn-primary" onClick={train} data-testid="mywords-train">Träna dessa ord</button>
          ) : (
            <p className="notice" data-testid="mywords-nosentences">
              Det finns inga meningar med dina sparade ord än. Ordet kan finnas i ordboken utan att vara en lucka i någon mening. Tryck på ett ord för att läsa i ordboken, eller spara fler ord.
            </p>
          )}
          {failure && <div className="notice" role="alert">{failure}</div>}
          <div role="status" aria-live="polite" className="sr-only">{notice}</div>
          <ul className="word-list" data-testid="mywords-list">
            {words.map((w) => (
              <li key={w.lemma} className="word-item" data-testid={`myword-${w.lemma}`}>
                <div className="word-main">
                  <button type="button" className="word-open" lang="es" onClick={() => setLookup(w.lemma)} aria-label={`${w.lemma}, öppna ordboken`}>{w.lemma}</button>
                  <div className="muted word-meta">
                    {w.partOfSpeech && <span>{dictPosLabel(w.partOfSpeech)} · </span>}
                    <span lang="en">{w.glosses.slice(0, 2).join('; ')}</span>
                  </div>
                  <div className="word-count" data-zero={w.sentences === 0}>{sentencesText(w.sentences)}{w.sentences === 0 && ' (öppna ordboken för att läsa om ordet)'}</div>
                </div>
                <button type="button" className="btn-chip word-remove" disabled={removing === w.lemma} onClick={() => void remove(w)} aria-label={`Ta bort ${w.lemma}`}>Ta bort</button>
              </li>
            ))}
          </ul>
        </>
      )}
      {lookup && <WordSheet word={lookup} onClose={() => setLookup(null)} />}
    </Shell>
  );
}
