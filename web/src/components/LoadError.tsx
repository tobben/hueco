import { ApiError } from '../api';
import { FeedbackLink } from './FeedbackSheet';
import { IllusGapEmpty, IllusLost, IllusOffline } from './Illustrations';

export type LoadErrorTone = 'offline' | 'busy' | 'error';

/** Varv 6C: vilken sorts fel det var, så att skärmen kan välja illustration och text. Nät = offline, 429 = för snabbt, annars ett vanligt fel. */
export function loadErrorTone(e: unknown): LoadErrorTone {
  if (e instanceof ApiError) {
    if (e.network) return 'offline';
    if (e.status === 429) return 'busy';
  }
  return 'error';
}

/** Begriplig svenska för "kunde inte hämta X" (what = "veckan", "dina ord", "verbformerna"). Aldrig en statuskod. */
export function loadErrorMessage(tone: LoadErrorTone, what: string): string {
  if (tone === 'offline') return `Kunde inte hämta ${what}. Det kräver nät. Kontrollera nätet och försök igen.`;
  if (tone === 'busy') return `Kunde inte hämta ${what} just nu. Du gör det för snabbt, vänta en stund och försök igen.`;
  return `Kunde inte hämta ${what}. Något gick fel, försök igen om en stund.`;
}

/**
 * Felmeddelande när en skärm inte kunde hämta sin data: begriplig svenska och en tydlig väg framåt, aldrig råa statuskoder.
 * Med `tone` får det en liten illustration (moln utan kontakt, en sida som saknas, en lucka som väntar); utan den ser det ut som förut.
 */
export function LoadError({ message, onRetry, tone }: { message: string; onRetry: () => void; tone?: LoadErrorTone }) {
  return (
    <div className={`notice load-error${tone ? ` le-illus le-${tone}` : ''}`} role="alert" data-testid="load-error">
      {tone && <span className="le-art" aria-hidden="true">{tone === 'offline' ? <IllusOffline /> : tone === 'busy' ? <IllusGapEmpty /> : <IllusLost />}</span>}
      <div className="le-text">{message}</div>
      <button className="btn-ghost" style={{ minHeight: 44, marginTop: 10, color: 'var(--text)' }} onClick={onRetry}>Försök igen</button>
      {tone !== 'offline' && <div className="le-feedback"><FeedbackLink testId="load-error-feedback" target={{ kind: 'bug', title: 'Berätta vad som hände' }}>Berätta vad som hände</FeedbackLink></div>}
    </div>
  );
}
