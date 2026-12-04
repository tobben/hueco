import { Sheet } from '../ui/Sheet';
import { Button } from '../ui';
import { Close, Info } from './Icons';
import { TRACK_NAMES, splitMarked, splitName } from '../lib/grammar';
import { lessonFor } from '../lib/grammarLessons';
import './grammarLesson.css';

/** En text där de spanska orden (*…*) märks `lang="es"` och sätts i kursiv. */
function Marked({ text }: { text: string }) {
  return <>{splitMarked(text).map((p, i) => (p.es ? <i key={i} lang="es">{p.text}</i> : <span key={i}>{p.text}</span>))}</>;
}

/**
 * "Förklaring"-arket för ett grammatikspår (ADR 0026): 3–6 korta rader, tre exempel med översättning och en rad om ett vanligt misstag.
 * Texterna kommer ur `grammarLessons.json`. `cta` är texten på knappen som stänger arket ("Börja öva" överst i en runda, annars "Stäng").
 */
export function GrammarLessonSheet({ tag, cta = 'Stäng', onClose }: { tag: string; cta?: string; onClose: () => void }) {
  const lesson = lessonFor(tag);
  if (!lesson) return null;
  const name = TRACK_NAMES[tag] ?? tag;
  return (
    <Sheet onClose={onClose} labelledBy="lesson-kicker lesson-title" testId="lesson-sheet" backdropTestId="lesson-backdrop" className="lesson-sheet">
      {(close) => (
        <>
          <div className="sheet-head">
            <div className="lesson-headtext">
              <p id="lesson-kicker" className="lesson-kicker muted">Förklaring</p>
              <h2 id="lesson-title" className="lesson-title">
                {splitName(name).map((p, i) => <span key={i} lang={p.es ? 'es' : 'sv'}>{p.text}</span>)}
              </h2>
            </div>
            <button type="button" className="icon-btn plain" onClick={close} aria-label="Stäng förklaringen" data-testid="lesson-close"><Close /></button>
          </div>
          <div className="lesson-body" lang="sv" data-testid="lesson-body">
            {lesson.lines.map((l, i) => <p key={i} className="lesson-line"><Marked text={l} /></p>)}
          </div>
          <h3 className="lesson-h3">Exempel</h3>
          <ul className="lesson-ex" data-testid="lesson-examples">
            {lesson.examples.map((e) => (
              <li key={e.es}>
                <span className="lesson-es" lang="es">{e.es}</span>
                <span className="lesson-sv muted" lang="sv">{e.sv}</span>
              </li>
            ))}
          </ul>
          <div className="lesson-mistake" data-testid="lesson-mistake" lang="sv">
            <h3 className="lesson-h3">Vanligt misstag</h3>
            <p className="lesson-line"><Marked text={lesson.mistake} /></p>
          </div>
          <Button onClick={close} data-testid="lesson-cta">{cta}</Button>
        </>
      )}
    </Sheet>
  );
}

/** Den lilla info-knappen (44 × 44 px) som öppnar förklaringen. Etiketten säger vilket spår, så att skärmläsaren inte bara läser "Förklaring". */
export function LessonInfoButton({ tag, onOpen, className = '' }: { tag: string; onOpen: () => void; className?: string }) {
  if (!lessonFor(tag)) return null;
  const name = TRACK_NAMES[tag] ?? tag;
  return (
    <button type="button" className={`icon-btn plain lesson-info ${className}`.trim()} onClick={onOpen} aria-label={`Förklaring: ${name}`} data-testid="lesson-info">
      <Info />
    </button>
  );
}
