import { useState } from 'react';
import { api } from '../api';
import { useAuth } from '../lib/auth';
import { TipRow } from './TipRow';

type State = 'idle' | 'sending' | 'sent' | 'error';

/** Avfärdad tills appen laddas om (modulnivå: delas av alla skärmar som visar bannern, ingen lagring). */
let hiddenThisSession = false;

/**
 * Kort påminnelse när e-postadressen inte är bekräftad. Avfärdbart (tills appen stängs): servern avgör om bekräftelsen krävs, och då
 * tar spärrskärmen över. "Skicka igen" svarar alltid lyckat från servern, även när den av throttling inte skickar något nytt, så texten
 * lovar bara att mejlet "är skickat" (eller redan på väg).
 */
export function EmailBanner({ open = false }: { open?: boolean } = {}) {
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
  const parts = (auth.me.email.match(/[^@._-]*[@._-]?/g) ?? []).filter(Boolean); // utan lookbehind (Safari < 16.4 kastar SyntaxError vid körning)
  return (
    <TipRow icon="mail" tone="mail" title="Bekräfta din e-postadress" label="Bekräfta din e-postadress" onDismiss={hide} dismissLabel="Dölj påminnelsen" defaultOpen={open} forceOpen={state === 'sent' || state === 'error'}>
      <div className="tip-d">Vi har skickat en länk till <b className="addr">{parts.map((x, i) => <span key={i}>{i > 0 && <wbr />}{x}</span>)}</b></div>
      {state === 'sent' && <div className="tip-msg good" role="status">Mejlet är skickat. Titta även i skräpposten.</div>}
      {state === 'error' && <div className="tip-msg bad" role="alert">{error}</div>}
      <div className="tip-actions">
        <button className="btn-text verify-btn" onClick={() => void resend()} disabled={state === 'sending'}>
          {state === 'sending' ? 'Skickar…' : 'Skicka igen'}
        </button>
      </div>
    </TipRow>
  );
}
