import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Close } from './Icons';
import { SaveWord } from './SaveWord';
import { inflectionText, lookupErrorMessage, lookupWord, posLine, rankText, type LookupResult } from '../lib/lookup';
import { lookupKey, wiktionaryUrl } from '../lib/words';
import type { Lookup } from '../lib/types';

type State = { phase: 'loading' } | { phase: 'done'; result: LookupResult } | { phase: 'error'; text: string; retry: boolean };

/**
 * Bottenark med ordbokens svar för ett ord (E3). En modal dialog: fokus flyttas in, Tab stannar i arket, Escape och tryck utanför stänger,
 * och fokus går tillbaka till ordet man tryckte på. Resten av sidan (#root) görs `inert` medan arket är öppet, så att skärmläsare
 * och tangentbord inte hamnar bakom det. Arket renderas i en portal i `body`, utanför #root.
 */
export function WordSheet({ word, clozeId, onClose }: { word: string; clozeId?: number; onClose: () => void }) {
  const [state, setState] = useState<State>({ phase: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const panel = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(typeof document === 'undefined' ? null : (document.activeElement as HTMLElement | null));

  useEffect(() => {
    let live = true;
    setState({ phase: 'loading' });
    lookupWord(word)
      .then((result) => live && setState({ phase: 'done', result }))
      .catch((e) => live && setState({ phase: 'error', ...lookupErrorMessage(e) }));
    return () => { live = false; };
  }, [word, attempt]);

  const close = useCallback(() => {
    onClose();
    const el = opener.current;
    // Efter stängningen: tillbaka till ordet man tryckte på (finns det kvar), annars lämnas fokus där webbläsaren lägger det.
    if (el && el.isConnected) setTimeout(() => el.focus(), 0);
  }, [onClose]);

  useEffect(() => {
    const root = document.getElementById('root');
    root?.setAttribute('inert', '');
    panel.current?.focus();
    return () => root?.removeAttribute('inert');
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
      if (e.key !== 'Tab' || !panel.current) return;
      const f = [...panel.current.querySelectorAll<HTMLElement>('button, a[href]')].filter((x) => !x.hasAttribute('disabled'));
      if (f.length === 0) { e.preventDefault(); return; }
      const first = f[0], last = f[f.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === panel.current)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [close]);

  const key = lookupKey(word);
  return createPortal(
    <div className="sheet-backdrop" onClick={close} data-testid="word-sheet-backdrop">
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sheet-title"
        tabIndex={-1}
        ref={panel}
        onClick={(e) => e.stopPropagation()}
        data-testid="word-sheet"
      >
        <div className="sheet-head">
          <h2 id="sheet-title" className="sheet-word" lang="es">{key}</h2>
          <button type="button" className="icon-btn plain" onClick={close} aria-label="Stäng ordboken"><Close /></button>
        </div>

        <div aria-live="polite">
          {state.phase === 'loading' && <p className="muted" role="status" data-testid="sheet-loading">Slår upp…</p>}
          {state.phase === 'error' && (
            <div data-testid="sheet-error">
              <p role="alert" className="sheet-error">{state.text}</p>
              {state.retry && <button type="button" className="btn-chip" style={{ width: '100%' }} onClick={() => setAttempt((n) => n + 1)}>Försök igen</button>}
            </div>
          )}
          {state.phase === 'done' && state.result.kind === 'unknown' && (
            <p data-testid="sheet-unknown">Det här ordet finns inte i ordboken. Det kan vara ett namn eller en ovanlig böjning.</p>
          )}
          {state.phase === 'done' && state.result.kind === 'found' && <Entry r={state.result.data} />}
          {state.phase === 'done' && state.result.kind === 'found' && <SaveWord lemma={state.result.data.lemma} word={key} clozeId={clozeId} />}
        </div>

        <div className="sheet-foot">
          <a className="ext-link" href={wiktionaryUrl(word)} target="_blank" rel="noopener noreferrer" data-testid="sheet-wiktionary">Visa på Wiktionary<span className="sr-only"> (öppnas i ny flik)</span></a>
          <div className="credit" data-testid="sheet-source">
            Wiktionary via <a className="ext-link" href="https://github.com/doozan/spanish_data" target="_blank" rel="noopener noreferrer">doozan/spanish_data</a>,{' '}
            <a className="ext-link" href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 3.0</a>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

function Entry({ r }: { r: Lookup }) {
  const inflected = inflectionText(r);
  return (
    <div data-testid="sheet-entry">
      {inflected && <p className="sheet-inflected" data-testid="sheet-inflected">{inflected}</p>}
      <p className="sheet-lemma">
        {r.lemma.toLowerCase() !== r.word && (
          <>
            <span className="muted">Grundform: </span>
            <b lang="es" className="serif" style={{ fontSize: '1.2941rem' }}>{r.lemma}</b>{' '}
          </>
        )}
        <span className="muted" data-testid="sheet-pos">{posLine(r.partOfSpeech, r.gender)}</span>
      </p>
      <ul className="sheet-glosses" lang="en" data-testid="sheet-glosses">
        {r.glosses.map((g) => <li key={g}>{g}</li>)}
      </ul>
      {r.otherSenses.map((s) => (
        <div key={s.partOfSpeech + s.glosses.join()} className="sheet-other" data-testid="sheet-other">
          <p className="muted" style={{ margin: 0 }}>{posLine(s.partOfSpeech, s.gender)}</p>
          <ul className="sheet-glosses" lang="en">{s.glosses.map((g) => <li key={g}>{g}</li>)}</ul>
        </div>
      ))}
      <p className="muted sheet-rank" data-testid="sheet-rank">{rankText(r.frequencyRank)}</p>
    </div>
  );
}
