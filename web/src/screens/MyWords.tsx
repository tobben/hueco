import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { Shell } from '../components/Shell';
import { IllusGapEmpty } from '../components/Illustrations';
import { LoadError, loadErrorMessage, loadErrorTone, type LoadErrorTone } from '../components/LoadError';
import { WordSheet } from '../components/WordSheet';
import { Ico } from '../components/Icons2C';
import { roundQuery, setActiveCollection } from '../lib/activeCollection';
import { useAuth } from '../lib/auth';
import { dictPosLabel } from '../lib/lookup';
import { MY_WORDS, myWordsErrorMessage, sentencesText, totalSentences } from '../lib/myWords';
import { primeSavedWords } from '../lib/savedWords';
import { useSettings } from '../lib/settings';
import type { UserWord } from '../lib/types';
import { Badge, Button, Card, ProgressBar, Sheet, Skeleton } from '../ui';
import './collections.css';

/**
 * Mina ord (ADR 0014): ord sparade ur ordboken, med "Träna dessa" (rundan väljer korta meningar där just de orden är luckan),
 * en knapp per ord för att ta bort det (med bekräftelse i ett ark), och en förklaring när listan är tom. Kräver nät: sparade ord ligger på servern.
 */
export function MyWords() {
  const [words, setWords] = useState<UserWord[] | null>(null);
  const [max, setMax] = useState(500);
  const [error, setError] = useState<LoadErrorTone | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [removing, setRemoving] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<UserWord | null>(null);
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState('');
  const [lookup, setLookup] = useState<string | null>(null);
  const nav = useNavigate();
  const { mode } = useSettings();
  const courseId = useAuth().me?.activeCourseId;

  useEffect(() => {
    setError(null);
    api.myWords().then((r) => { primeSavedWords(r.words); setWords([...r.words]); setMax(r.max); }).catch((e) => setError(loadErrorTone(e)));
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
    <Shell tall wide className="mw-page">
      <header className="coll-head">
        <h1 className="title">Mina ord</h1>
        <p className="muted coll-lead">Ord du har sparat ur ordboken. Här tränar du just dem.</p>
      </header>
      {error && !words && <LoadError tone={error} message={loadErrorMessage(error, 'dina ord')} onRetry={() => setAttempt((n) => n + 1)} />}
      {!words && !error && (
        <div role="status" className="coll-section"><span className="sr-only">Hämtar dina ord…</span><Skeleton h={120} r={28} /><Skeleton h={72} r={20} /><Skeleton h={72} r={20} /><Skeleton h={72} r={20} /></div>
      )}

      {words && words.length === 0 && (
        <Card className="mw-empty" data-testid="mywords-empty">
          <span className="mw-empty-art" aria-hidden="true"><IllusGapEmpty /></span>
          <div className="mw-empty-body">
          <h2 className="empty-title">Inga sparade ord än</h2>
          <p className="muted mw-empty-lead">Så här sparar du ett ord:</p>
          <ol className="mw-steps">
            <li><span className="mw-num" aria-hidden="true">1</span><span>Svara på en mening i en runda.</span></li>
            <li><span className="mw-num" aria-hidden="true">2</span><span>Tryck på ett ord i meningen. Ordboken öppnas.</span></li>
            <li><span className="mw-num" aria-hidden="true">3</span><span>Tryck på <b>Spara ord</b>.</span></li>
          </ol>
          <p className="muted mw-empty-lead">Sedan kan du träna just de orden här, i korta meningar där ordet är luckan.</p>
          <Button to="/samlingar" variant="secondary">Till samlingarna</Button>
          </div>
        </Card>
      )}

      {words && words.length > 0 && (
        <>
          <Card tone="hero" className="mw-hero">
            <div className="mw-count">
              <span className="mw-big" data-testid="mywords-count">{words.length} av {max} ord sparade</span>
              <ProgressBar value={(words.length / Math.max(1, max)) * 100} thin label={`${words.length} av ${max} ord sparade`} />
              {withSentences > 0 && <span className="muted mw-sub" data-testid="mywords-sub">{sentencesText(withSentences)} väntar i rundan, med just dina ord som luckor.</span>}
            </div>
            {withSentences > 0 ? (
              <Button onClick={train} data-testid="mywords-train">Träna dessa ord</Button>
            ) : (
              <p className="notice" data-testid="mywords-nosentences">
                Det finns inga meningar med dina sparade ord än. Ordet kan finnas i ordboken utan att vara en lucka i någon mening. Tryck på ett ord för att läsa i ordboken, eller spara fler ord.
              </p>
            )}
          </Card>
          {failure && <div className="notice" role="alert">{failure}</div>}
          <div role="status" aria-live="polite" className="sr-only">{notice}</div>
          <ul className="word-list mw-list" data-testid="mywords-list">
            {words.map((w) => (
              <li key={w.lemma} className="word-item" data-testid={`myword-${w.lemma}`}>
                <button type="button" className="mw-open" onClick={() => setLookup(w.lemma)} aria-label={`${w.lemma}, öppna ordboken`}>
                  <span className="mw-top">
                    <span className="mw-lemma" lang="es">{w.lemma}</span>
                    {w.partOfSpeech && <Badge>{dictPosLabel(w.partOfSpeech)}</Badge>}
                  </span>
                  <span lang="en" className="mw-gloss">{w.glosses.slice(0, 2).join('; ')}</span>
                  <span className="word-count" data-zero={w.sentences === 0}>{sentencesText(w.sentences)}{w.sentences === 0 && <span className="mw-hint"> (öppna ordboken för att läsa om ordet)</span>}</span>
                </button>
                <button type="button" className="mw-remove" disabled={removing === w.lemma} onClick={() => setConfirm(w)} aria-label={`Ta bort ${w.lemma}`}><Ico name="trash" /></button>
              </li>
            ))}
          </ul>
        </>
      )}
      {lookup && <WordSheet word={lookup} onClose={() => setLookup(null)} />}
      {confirm && (
        <Sheet onClose={() => setConfirm(null)} labelledBy="mw-del-h" testId="mywords-confirm">
          {(close) => (
            <div className="mw-confirm">
              <h2 className="sheet-word" id="mw-del-h">Ta bort <span lang="es">{confirm.lemma}</span>?</h2>
              <p className="muted">Ordet försvinner från Mina ord och tränas inte längre där. Du kan spara det igen från ordboken.</p>
              <Button variant="danger" onClick={() => { const w = confirm; close(); void remove(w); }} data-testid="mywords-confirm-remove">Ta bort ordet</Button>
              <Button variant="secondary" onClick={close}>Behåll</Button>
            </div>
          )}
        </Sheet>
      )}
    </Shell>
  );
}
