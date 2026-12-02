import { useEffect, useId, useState } from 'react';
import { api } from '../api';
import { useSettings } from '../lib/settings';
import { actionErrorMessage, explainErrorMessage, NOTE_MAX, noteLeft, REPORT_COMMENT_MAX, REPORT_REASONS } from '../lib/learning';
import type { ExplainStatus, Explanation, ReportReason } from '../lib/types';

/** Hämtar om AI-förklaringar finns. Fel (till exempel offline) betyder att knappen inte visas. */
export function useExplainStatus(): ExplainStatus | null {
  const [status, setStatus] = useState<ExplainStatus | null>(null);
  useEffect(() => {
    let live = true;
    api.explainStatus().then((s) => { if (live) setStatus(s); }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  return status;
}

type ExplainState = { kind: 'idle' } | { kind: 'loading' } | { kind: 'done'; e: Explanation } | { kind: 'error'; message: string };

/** "Förklara": bara om servern säger att funktionen är på. Aldrig köad offline. */
export function ExplainPanel({ clozeId, status }: { clozeId: number; status: ExplainStatus | null }) {
  const lang = useSettings().explainLanguage;
  const [st, setSt] = useState<ExplainState>({ kind: 'idle' });
  if (!status?.enabled) return null;

  async function run() {
    setSt({ kind: 'loading' });
    try {
      setSt({ kind: 'done', e: await api.explain(clozeId, lang) });
    } catch (e) {
      setSt({ kind: 'error', message: explainErrorMessage(e) });
    }
  }

  return (
    <div className="explain" data-testid="explain">
      {st.kind !== 'done' && (
        <button className="btn-chip" style={{ width: '100%' }} disabled={st.kind === 'loading'} onClick={() => void run()}>
          {st.kind === 'loading' ? 'Förklarar…' : 'Förklara'}
        </button>
      )}
      <div aria-live="polite">
        {st.kind === 'loading' && <div className="muted" role="status" style={{ fontSize: '0.8235rem' }}>Skapar en förklaring, det kan ta några sekunder.</div>}
        {st.kind === 'error' && <div className="notice" role="alert" data-testid="explain-error">{st.message}</div>}
        {st.kind === 'done' && (
          <div className="explain-card" data-testid="explain-card">
            <div className="ai-label">Förklaring skriven av AI. Den kan innehålla fel.</div>
            <p lang={st.e.language} style={{ margin: '8px 0 0', lineHeight: 1.5, fontSize: '0.8824rem' }}>{st.e.text}</p>
            <div className="muted" style={{ fontSize: '0.7647rem', marginTop: 8 }}>kvar idag: {st.e.remainingToday}</div>
          </div>
        )}
      </div>
    </div>
  );
}

/** Egen anteckning: sparas när fältet lämnas eller med knappen. Tom text raderar. Kräver nät. */
export function NoteEditor({ clozeId, initial, onSaved }: { clozeId: number; initial: string | null; onSaved: (text: string | null) => void }) {
  const id = useId();
  const [text, setText] = useState(initial ?? '');
  const [saved, setSaved] = useState(initial ?? '');
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [error, setError] = useState('');

  async function save() {
    const next = text.trim();
    if (next === saved.trim() || next.length > NOTE_MAX) return;
    setState('saving'); setError('');
    try {
      await api.saveNote(clozeId, next);
      setSaved(next); setText(next); setState('saved');
      onSaved(next || null);
    } catch (e) {
      setState('error'); setError(actionErrorMessage(e));
    }
  }

  const dirty = text.trim() !== saved.trim();
  return (
    <div className="field note-editor" data-testid="note-editor">
      <label htmlFor={id}>Min anteckning</label>
      <textarea id={id} rows={3} maxLength={NOTE_MAX} value={text} placeholder="Till exempel en minnesregel. Bara du ser den."
        aria-describedby={`${id}-count`}
        onChange={(e) => { setText(e.target.value); if (state !== 'idle') setState('idle'); }}
        onBlur={() => void save()} />
      <div className="row" style={{ justifyContent: 'space-between', gap: 12 }}>
        <span id={`${id}-count`} className="muted" style={{ fontSize: '0.7647rem' }} data-testid="note-count">{noteLeft(text)} tecken kvar</span>
        <span className="row" style={{ gap: 10 }}>
          {state === 'saved' && !dirty && <span role="status" style={{ fontSize: '0.7647rem', color: 'var(--good)' }}>Sparad</span>}
          <button className="btn-text" style={{ minHeight: 44 }} disabled={!dirty || state === 'saving'} onClick={() => void save()}>{state === 'saving' ? 'Sparar…' : 'Spara anteckning'}</button>
        </span>
      </div>
      {state === 'error' && <div className="notice" role="alert">{error}</div>}
    </div>
  );
}

/** "Mer": dölj meningen eller rapportera den. Kräver nät. `onDone` får texten att visa när rundan går vidare. */
export function MoreMenu({ clozeId, onDone, flat = false, onFeedback }: { clozeId: number; onDone: (message: string) => void; /** Utan egen "Mer"-knapp: innehållet visas direkt (används i rundans Mer-ark). */ flat?: boolean; /** Visar "Något annat är fel?" som öppnar Ge feedback för den här meningen (arket som äger menyn stänger sig själv). */ onFeedback?: () => void }) {
  const [open, setOpen] = useState(flat);
  const [reporting, setReporting] = useState(false);
  const [reason, setReason] = useState<ReportReason | ''>('');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const menuId = useId();
  const groupId = useId();

  async function hide() {
    setBusy(true); setError('');
    try {
      await api.hide(clozeId);
      onDone('Meningen är dold och visas inte mer. Du hittar den under Inställningar → Dolda meningar.');
    } catch (e) { setError(actionErrorMessage(e)); setBusy(false); }
  }

  async function report() {
    if (!reason) { setError('Välj vad som är fel först.'); return; }
    setBusy(true); setError('');
    try {
      await api.report(clozeId, reason, comment);
      onDone('Tack, rapporten är skickad. Meningen är också dold för dig.');
    } catch (e) { setError(actionErrorMessage(e)); setBusy(false); }
  }

  return (
    <div className="more" data-testid="more-menu">
      {!flat && <button className="btn-text" style={{ minHeight: 44 }} aria-expanded={open} aria-controls={menuId} onClick={() => { setOpen(!open); setReporting(false); setError(''); }}>Mer</button>}
      {open && (
        <div id={menuId} className="sub-section">
          {!reporting ? (
            <>
              <button className="btn-ghost" disabled={busy} onClick={() => void hide()}>Dölj den här meningen</button>
              <button className="btn-ghost" disabled={busy} onClick={() => setReporting(true)}>Rapportera meningen…</button>
              {onFeedback && <button className="btn-text" style={{ minHeight: 44 }} onClick={onFeedback} data-testid="more-feedback">Något annat är fel? Berätta</button>}
            </>
          ) : (
            <form onSubmit={(e) => { e.preventDefault(); void report(); }}>
              <fieldset className="report-fieldset" aria-describedby={groupId}>
                <legend className="sec-title">Rapportera meningen</legend>
                <div id={groupId} className="muted" style={{ fontSize: '0.7647rem', margin: '4px 0 8px' }}>Meningen döljs för dig direkt. Administratörer ser rapporten.</div>
                {REPORT_REASONS.map((r) => (
                  <label key={r.id} className="radio-row">
                    <input type="radio" name="report-reason" value={r.id} checked={reason === r.id} onChange={() => setReason(r.id)} />
                    <span>{r.label}</span>
                  </label>
                ))}
              </fieldset>
              <div className="field" style={{ marginTop: 10 }}>
                <label htmlFor={`${groupId}-c`}>Kommentar (valfri)</label>
                <textarea id={`${groupId}-c`} rows={2} maxLength={REPORT_COMMENT_MAX} value={comment} onChange={(e) => setComment(e.target.value)} />
                <span className="muted" style={{ fontSize: '0.7647rem' }}>{REPORT_COMMENT_MAX - comment.length} tecken kvar</span>
              </div>
              <div className="row" style={{ gap: 10, marginTop: 12 }}>
                <button type="button" className="btn-ghost" disabled={busy} onClick={() => { setReporting(false); setError(''); }}>Avbryt</button>
                <button type="submit" className="btn-primary" style={{ flex: 1, width: 'auto' }} disabled={busy}>{busy ? 'Skickar…' : 'Skicka rapport'}</button>
              </div>
            </form>
          )}
          {error && <div className="notice" role="alert">{error}</div>}
        </div>
      )}
    </div>
  );
}

/**
 * "Mitt svar borde ha godkänts": efter ett fel eller nästan-rätt svar i Skriv och Lyssna. Skickar svaret som en rapport
 * (orsak `alternative-answer`) som en administratör går igenom; ett godkänt svar blir ett alternativ för luckan.
 * Rättningen ändras inte av rapporten, och meningen döljs inte. Kräver nät. En rapport per svar och lucka.
 */
export function AlternativeReport({ clozeId, answer }: { clozeId: number; answer: string }) {
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [error, setError] = useState('');

  async function send() {
    setState('busy'); setError('');
    try {
      await api.report(clozeId, 'alternative-answer', answer);
      setState('done');
    } catch (e) { setError(actionErrorMessage(e)); setState('idle'); }
  }

  return (
    <div data-testid="alt-report">
      {state !== 'done' && (
        <button className="btn-ghost" style={{ minHeight: 44 }} disabled={state === 'busy'} onClick={() => void send()}>
          Mitt svar borde ha godkänts
        </button>
      )}
      <div role="status" aria-live="polite" data-testid="alt-report-status">
        {state === 'done' && <span className="muted">Tack, vi tittar på det.</span>}
        {error && <span className="notice" role="alert">{error}</span>}
      </div>
    </div>
  );
}
