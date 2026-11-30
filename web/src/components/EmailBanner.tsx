import { useState } from 'react';
import { api } from '../api';
import { useAuth } from '../lib/auth';
import { Info } from './Icons';

type State = 'idle' | 'sending' | 'sent' | 'error';

/**
 * Diskret påminnelse när e-postadressen inte är bekräftad. "Skicka igen" svarar alltid lyckat från servern, även när
 * den av throttling inte skickar något nytt, så texten lovar bara att mejlet "är skickat" (eller redan på väg).
 */
export function EmailBanner() {
  const auth = useAuth();
  const [state, setState] = useState<State>('idle');
  const [error, setError] = useState('');
  if (auth.me?.emailVerified !== false) return null;

  async function resend() {
    setState('sending');
    setError('');
    try {
      await api.resendVerification();
      setState('sent');
    } catch (e) {
      setError((e as Error).message);
      setState('error');
    }
  }

  /** Bryt-möjligheter efter @ . _ -, så att adressen bryts vid ett naturligt tecken i stället för mitt i ett ord. */
  const parts = auth.me.email.split(/(?<=[@._-])/);
  return (
    <div className="verify" role="region" aria-label="Bekräfta din e-postadress">
      <Info />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="t">Bekräfta din e-postadress</div>
        <div className="d">Vi har skickat en länk till <b className="addr">{parts.map((x, i) => <span key={i}>{i > 0 && <wbr />}{x}</span>)}</b>.</div>
        {state === 'sent' && <div className="d" role="status" style={{ color: 'var(--good)' }}>Mejlet är skickat. Titta även i skräpposten.</div>}
        {state === 'error' && <div className="d" role="alert" style={{ color: 'var(--bad)' }}>{error}</div>}
        <div className="actions">
          <button className="btn-text verify-btn" onClick={() => void resend()} disabled={state === 'sending'}>
            {state === 'sending' ? 'Skickar…' : 'Skicka igen'}
          </button>
        </div>
      </div>
    </div>
  );
}
