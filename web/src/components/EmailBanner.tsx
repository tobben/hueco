import { useState } from 'react';
import { api } from '../api';
import { useAuth } from '../lib/auth';
import { Icon } from '../ui';

type State = 'idle' | 'sending' | 'sent' | 'error';

/** Avfärdad tills appen laddas om (modulnivå: delas av alla skärmar som visar bannern, ingen lagring). */
let hiddenThisSession = false;

/**
 * Kort påminnelse när e-postadressen inte är bekräftad. Avfärdbart (tills appen stängs): servern avgör om bekräftelsen krävs, och då
 * tar spärrskärmen över. "Skicka igen" svarar alltid lyckat från servern, även när den av throttling inte skickar något nytt, så texten
 * lovar bara att mejlet "är skickat" (eller redan på väg).
 */
export function EmailBanner() {
  const auth = useAuth();
  const [state, setState] = useState<State>('idle');
  const [error, setError] = useState('');
  const [hidden, setHidden] = useState(hiddenThisSession);
  if (auth.me?.emailVerified !== false || hidden) return null;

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
  const hide = () => { hiddenThisSession = true; setHidden(true); };

  /** Bryt-möjligheter efter @ . _ -, så att adressen bryts vid ett naturligt tecken i stället för mitt i ett ord. */
  const parts = auth.me.email.split(/(?<=[@._-])/);
  return (
    <div className="tip mail verify" role="region" aria-label="Bekräfta din e-postadress">
      <div className="tip-ico"><Icon name="mail" /></div>
      <div className="tip-body">
        <div className="tip-t">Bekräfta din e-postadress</div>
        <div className="tip-d">Vi har skickat en länk till <b className="addr">{parts.map((x, i) => <span key={i}>{i > 0 && <wbr />}{x}</span>)}</b>.</div>
        {state === 'sent' && <div className="tip-msg good" role="status">Mejlet är skickat. Titta även i skräpposten.</div>}
        {state === 'error' && <div className="tip-msg bad" role="alert">{error}</div>}
        <div className="tip-actions">
          <button className="btn-text verify-btn" onClick={() => void resend()} disabled={state === 'sending'}>
            {state === 'sending' ? 'Skickar…' : 'Skicka igen'}
          </button>
        </div>
      </div>
      <button className="tip-x" onClick={hide} aria-label="Dölj påminnelsen"><Icon name="close" /></button>
    </div>
  );
}
