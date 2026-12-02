import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../api';
import { PublicPage } from '../components/PublicPage';
import { clearEmailBlock } from '../lib/gate';
import { useAuth } from '../lib/auth';
import { loadMe } from '../lib/session';
import { IllusLost, IllusMail } from '../components/Illustrations';
import { Button, Icon } from '../ui';

type State = { kind: 'working' } | { kind: 'ok' } | { kind: 'bad'; message: string };

/**
 * Gemensam sida för länkar ur mejl som bara ska "öppnas" (token i adressen): verifiera e-post och bekräfta byte av adress.
 * Anropet görs en gång vid laddning. Token är engångs, så en dubbelkörning (React StrictMode i utveckling) får inte skicka två.
 */
function useConsumeToken(run: (token: string) => Promise<void>, onOk: () => void): State {
  const [sp] = useSearchParams();
  const token = sp.get('token') ?? '';
  const started = useRef(false);
  const [state, setState] = useState<State>(token ? { kind: 'working' } : { kind: 'bad', message: 'Länken är ogiltig eller har gått ut.' });
  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    run(token)
      .then(() => { setState({ kind: 'ok' }); onOk(); })
      .catch((e: Error) => setState({ kind: 'bad', message: e instanceof ApiError ? e.message : 'Något gick fel. Försök igen.' }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);
  return state;
}

function Outcome({ title, okText, state, loggedInNext }: { title: string; okText: string; state: State; loggedInNext: 'home' | 'settings' }) {
  const loggedIn = !!useAuth().user;
  return (
    <PublicPage art={state.kind === 'bad' ? <IllusLost /> : <IllusMail />} title={state.kind === 'bad' ? 'Länken fungerar inte' : title}>
      {state.kind === 'working' && <div className="muted" role="status">Ett ögonblick…</div>}
      {state.kind === 'ok' && <div className="notice-ok" role="status"><Icon name="check" /><span>{okText}</span></div>}
      {state.kind === 'bad' && <div className="notice" role="alert"><Icon name="alert" /><span>{state.message}</span></div>}
      {state.kind !== 'working' && (loggedIn
        ? <Button to={loggedInNext === 'home' ? '/' : '/installningar#konto'}>{loggedInNext === 'home' ? 'Till startsidan' : 'Till inställningar'}</Button>
        : <Button to="/logga-in">Logga in</Button>)}
    </PublicPage>
  );
}

/** `/verifiera-epost?token=`: bekräftar adressen. Är man inloggad uppdateras profilen och spärren lyfts. */
export function VerifyEmail() {
  const state = useConsumeToken(api.verifyEmail, () => { clearEmailBlock(); void loadMe(); });
  return <Outcome title="E-postadressen är bekräftad" okText="Tack! Din e-postadress är bekräftad." state={state} loggedInNext="home" />;
}

/** `/bekrafta-epost?token=`: bekräftar byte av adress (409 om någon hunnit före). */
export function ConfirmEmailChange() {
  const state = useConsumeToken(api.confirmEmailChange, () => { void loadMe(); });
  return <Outcome title="E-postadressen är bytt" okText="Klart! Din nya e-postadress är bekräftad och gäller från nu." state={state} loggedInNext="settings" />;
}
