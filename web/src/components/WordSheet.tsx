import { useEffect, useState } from 'react';
import { Sheet } from '../ui/Sheet';
import { Close } from './Icons';
import { SaveWord } from './SaveWord';
import { api } from '../api';
import { inflectionText, lookupErrorMessage, lookupWord, partsLine, posLine, rankText, sheetView, type LookupResult, type SheetView } from '../lib/lookup';
import { lookupKey, wiktionaryUrl } from '../lib/words';
import type { Lookup } from '../lib/types';
import { useContentSeeding } from '../lib/contentSeeding';
import { FeedbackLink } from './FeedbackSheet';

type State = { phase: 'loading' } | { phase: 'done'; result: LookupResult } | { phase: 'error'; text: string; retry: boolean };

/**
 * Bottenark med ordbokens svar för ett ord (E3). En modal dialog: fokus flyttas in, Tab stannar i arket, Escape och tryck utanför stänger,
 * och fokus går tillbaka till ordet man tryckte på. Resten av sidan (#root) görs `inert` medan arket är öppet, så att skärmläsare
 * och tangentbord inte hamnar bakom det. Arket renderas i en portal i `body`, utanför #root.
 */
export function WordSheet({ word, start = false, clozeId, onClose }: { word: string; start?: boolean; clozeId?: number; onClose: () => void }) {
  // Ordet i arket kan bytas mot ett förslag ("Menade du: …") utan att stänga arket.
  const [current, setCurrent] = useState({ word, start });
  const [state, setState] = useState<State>({ phase: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => setCurrent((c) => (c.word === word && c.start === start ? c : { word, start })), [word, start]);

  useEffect(() => {
    let live = true;
    setState({ phase: 'loading' });
    lookupWord(current.word, current.start)
      .then((result) => live && setState({ phase: 'done', result }))
      .catch((e) => live && setState({ phase: 'error', ...lookupErrorMessage(e) }));
    return () => { live = false; };
  }, [current.word, current.start, attempt]);

  const key = lookupKey(current.word);
  const view = state.phase === 'done' ? sheetView(state.result, key, clozeId !== undefined) : null;
  // Ordet saknas medan servern laddar in ordboken: säg det i stället för att påstå att ordet inte finns.
  const seeding = useContentSeeding(view?.type === 'unknown', () => setAttempt((n) => n + 1));
  // Ett namn visas med sin stora bokstav (María), allt annat som gemener.
  const title = view?.type === 'special' ? view.title : key;

  return (
    <Sheet onClose={onClose} labelledBy="sheet-title" testId="word-sheet" backdropTestId="word-sheet-backdrop">
      {(close) => (
      <>
        <div className="sheet-head">
          <h2 id="sheet-title" className="sheet-word" lang="es">{title}</h2>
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
          {view?.type === 'unknown' && seeding && (
            <p data-testid="sheet-seeding">Ordboken laddas in just nu, det tar någon minut. Ordet visas här av sig själv när den är klar.</p>
          )}
          {view?.type === 'unknown' && !seeding && <Unknown shown={key} view={view} clozeId={clozeId} onPick={(w) => setCurrent({ word: w, start: false })} />}
          {view?.type === 'special' && <Special view={view} />}
          {view?.type === 'entry' && <Entry r={view.data} />}
          {view?.type === 'entry' && view.save && <SaveWord lemma={view.data.lemma} word={key} clozeId={clozeId} />}
        </div>

        <div className="sheet-foot">
          <a className="ext-link" href={wiktionaryUrl(word)} target="_blank" rel="noopener noreferrer" data-testid="sheet-wiktionary">Visa på Wiktionary<span className="sr-only"> (öppnas i ny flik)</span></a>
          <div className="credit" data-testid="sheet-source">
            Wiktionary via <a className="ext-link" href="https://github.com/doozan/spanish_data" target="_blank" rel="noopener noreferrer">doozan/spanish_data</a>,{' '}
            <a className="ext-link" href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 3.0</a>
          </div>
        </div>
      </>
      )}
    </Sheet>
  );
}

const ROLE: Record<string, string> = { verb: 'verb', pronoun: 'pronomen', preposition: 'preposition', article: 'artikel' };

/** Ett tal eller ett namn: inget fel, bara en förklaring. */
function Special({ view }: { view: Extract<SheetView, { type: 'special' }> }) {
  return (
    <div data-testid={view.label === 'Tal' ? 'sheet-number' : 'sheet-name'}>
      <p className="sheet-lemma"><span className="muted">{view.label}</span></p>
      {view.note && <p className="sheet-note" data-testid="sheet-note">{view.note}</p>}
    </div>
  );
}

/**
 * Ordet gick inte att slå upp. Aldrig en återvändsgräns (ADR 0023): en vänlig rubrik, serverns tips, de närmaste kända orden som knappar
 * ("Menade du: …"), och, när arket hör till en mening, en knapp som skickar ordet till oss. "Visa på Wiktionary" ligger längst ner i arket.
 */
function Unknown({ shown, view, clozeId, onPick }: { shown: string; view: Extract<SheetView, { type: 'unknown' }>; clozeId?: number; onPick: (w: string) => void }) {
  const suggestions = view.suggestions;
  const [report, setReport] = useState<'idle' | 'busy' | 'sent' | 'error'>('idle');
  useEffect(() => setReport('idle'), [shown]);

  async function send() {
    if (clozeId === undefined) return;
    setReport('busy');
    try { await api.report(clozeId, 'unknown-word', shown); setReport('sent'); } catch { setReport('error'); }
  }

  return (
    <div data-testid="sheet-unknown">
      <p className="sheet-unknown-title">{view.title}</p>
      <p className="muted" data-testid="sheet-hint">{view.hint}</p>
      {suggestions.length > 0 && (
        <div data-testid="sheet-suggestions">
          <p className="sheet-suggest-label">Menade du:</p>
          <div className="sheet-suggest">
            {suggestions.map((s) => <button key={s} type="button" className="btn-chip" lang="es" onClick={() => onPick(s)}>{s}</button>)}
          </div>
        </div>
      )}
      {view.canReport && report !== 'sent' && (
        <button type="button" className="btn-chip sheet-report" disabled={report === 'busy'} onClick={() => void send()} data-testid="sheet-report">
          {report === 'busy' ? 'Skickar…' : 'Rapportera ordet'}
        </button>
      )}
      <FeedbackLink target={{ kind: 'content', word: shown, clozeId, title: 'Fel i ordboken?' }}>Fel i ordboken?</FeedbackLink>
      {report === 'sent' && <p role="status" data-testid="sheet-report-done">Tack! Vi tittar på ordet.</p>}
      {report === 'error' && <p role="alert" className="sheet-error">Kunde inte skicka just nu. Försök igen om en stund.</p>}
    </div>
  );
}

function Entry({ r }: { r: Lookup }) {
  const inflected = inflectionText(r);
  const parts = partsLine(r.parts);
  return (
    <div data-testid="sheet-entry">
      {inflected && <p className="sheet-inflected" data-testid="sheet-inflected">{inflected}</p>}
      {r.note && <p className="sheet-note" data-testid="sheet-note">{r.note}</p>}
      {r.parts && r.parts.length > 0 && (
        <ul className="sheet-parts" data-testid="sheet-parts" aria-label={`Delar: ${parts}`}>
          {r.parts.map((p, i) => (
            <li key={`${p.form}${i}`}>
              <b lang="es" className="serif">{p.form}</b> <span className="muted">{ROLE[p.role] ?? p.role}</span>
              {p.glosses.length > 0 && <> <span lang="en">{p.glosses.slice(0, 2).join('; ')}</span></>}
            </li>
          ))}
        </ul>
      )}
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
