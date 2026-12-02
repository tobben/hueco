import { useId, useState, type FormEvent } from 'react';
import { api } from '../api';
import { Sheet } from '../ui';
import { Check, Close } from './Icons';
import { APP_BUILD_TIME, buildId } from '../lib/buildInfo';
import { useAuth } from '../lib/auth';
import {
  clearFeedbackDraft, feedbackDraft, feedbackErrorMessage, feedbackRoute, FEEDBACK_KINDS, FEEDBACK_MAX, setFeedbackDraft, useFeedbackRequests,
  validateFeedback, openFeedback, type FeedbackKind, type FeedbackTarget
} from '../lib/feedback';
import { haptics } from '../platform';
import './feedback.css';

/**
 * Ett enda "Ge feedback"-ark för hela appen: monteras i App och öppnas med `openFeedback()` (ordbladet, rundans Mer-ark, Om-sidan, Inställningar,
 * felvyer). Visas bara för inloggade (servern kräver det). Se docs/DESIGN.md, "Ge feedback".
 */
export function FeedbackHost() {
  const [target, close] = useFeedbackRequests();
  const signedIn = !!useAuth().user;
  if (!target || !signedIn) return null;
  return <FeedbackSheet target={target} onClose={close} />;
}

function FeedbackSheet({ target, onClose }: { target: FeedbackTarget; onClose: () => void }) {
  const titleId = useId();
  const textId = useId();
  const noteId = useId();
  const saved = feedbackDraft();
  const [kind, setKind] = useState<FeedbackKind | null>(target.kind ?? saved.kind);
  const [text, setText] = useState(saved.text);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const route = feedbackRoute();
  const build = buildId(APP_BUILD_TIME);

  function pick(k: FeedbackKind) { haptics.selection(); setKind(k); setFeedbackDraft(text, k); setError(''); }
  function write(v: string) { setText(v); setFeedbackDraft(v, kind); }

  async function send(e: FormEvent) {
    e.preventDefault();
    const bad = validateFeedback(kind, text);
    if (bad) { setError(bad); return; }
    setBusy(true); setError('');
    try {
      await api.feedback({ kind: kind!, message: text.trim(), route, build, clozeId: target.clozeId ?? null, word: target.word ?? null });
      clearFeedbackDraft();
      setSent(true);
    } catch (err) { setError(feedbackErrorMessage(err)); }
    finally { setBusy(false); }
  }

  return (
    <Sheet onClose={onClose} labelledBy={titleId} testId="feedback-sheet" className="sheet-feedback">
      {(close) => (
        <>
          <div className="sheet-head">
            <h2 id={titleId} className="mer-title">{sent ? 'Tack!' : target.title ?? 'Ge feedback'}</h2>
            <button type="button" className="icon-btn plain" onClick={close} aria-label="Stäng" data-testid="feedback-close"><Close /></button>
          </div>
          {sent ? (
            <div className="fb-thanks" data-testid="feedback-thanks">
              <span className="fb-thanks-ico" aria-hidden="true"><Check width={26} height={26} /></span>
              <p role="status">Det kom fram. Tack för att du tog dig tid, det hjälper mig att göra Hueco bättre.</p>
              <button type="button" className="btn-primary" onClick={close}>Klart</button>
            </div>
          ) : (
            <form className="fb-form" onSubmit={(e) => void send(e)} noValidate>
              {(target.word || target.clozeId) && (
                <p className="fb-about muted" data-testid="feedback-about">
                  {target.word ? <>Gäller ordet <b lang="es">{target.word}</b>.</> : 'Gäller meningen du tittade på.'}
                </p>
              )}
              <div role="group" aria-label="Vad gäller det?" className="fb-kinds">
                {FEEDBACK_KINDS.map((k) => (
                  <button key={k.id} type="button" className="btn-chip fb-kind" aria-pressed={kind === k.id} onClick={() => pick(k.id)} data-testid={`feedback-kind-${k.id}`}>
                    {k.label}
                  </button>
                ))}
              </div>
              <div className="field">
                <label htmlFor={textId}>{FEEDBACK_KINDS.find((k) => k.id === kind)?.hint ?? 'Berätta med några ord.'}</label>
                <textarea id={textId} rows={5} maxLength={FEEDBACK_MAX} value={text} onChange={(e) => write(e.target.value)} data-testid="feedback-text"
                  autoCapitalize="sentences" autoCorrect="on" spellCheck enterKeyHint="enter" aria-describedby={noteId} />
                <span className="muted fb-count" aria-hidden="true">{FEEDBACK_MAX - text.length} tecken kvar</span>
              </div>
              <p id={noteId} className="muted fb-privacy" data-testid="feedback-privacy">
                Skärmen du är på ({route}) och appens version{build ? ` (${build})` : ''} skickas med, och enhetens typ, till exempel ”iOS Safari”. Inget annat, och inget delas med någon utanför Hueco.
              </p>
              {error && <div className="notice" role="alert" data-testid="feedback-error">{error}</div>}
              <button type="submit" className="btn-primary" disabled={busy} data-testid="feedback-send">{busy ? 'Skickar…' : 'Skicka'}</button>
            </form>
          )}
        </>
      )}
    </Sheet>
  );
}

/** Liten textknapp som öppnar arket (för länkar i löpande text och felvyer). Tryckytan är minst 44 px. */
export function FeedbackLink({ children, target, testId = 'feedback-link', className = 'btn-text' }: { children: string; target?: FeedbackTarget; testId?: string; className?: string }) {
  const signedIn = !!useAuth().user;
  if (!signedIn) return null;
  return <button type="button" className={className} style={{ minHeight: 44 }} onClick={() => openFeedback(target)} data-testid={testId}>{children}</button>;
}
