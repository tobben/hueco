import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../api';
import { PublicPage } from '../components/PublicPage';
import { MIN_PASSWORD, validatePasswordPair } from '../lib/forms';
import { authErrorMessage } from '../lib/authMessages';
import { PasswordField } from '../components/PasswordField';
import { IllusLost } from '../components/Illustrations';
import { Button, Icon } from '../ui';

/** Välj nytt lösenord med länken ur mejlet (`?token=`). Länken är engångs och gäller i två timmar. */
export function ResetPassword() {
  const [sp] = useSearchParams();
  const token = sp.get('token') ?? '';
  const nav = useNavigate();
  const [pw, setPw] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState('');
  const [badLink, setBadLink] = useState(!token);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const invalid = validatePasswordPair(pw, repeat);
    if (invalid) { setError(invalid); return; }
    setError(''); setBusy(true);
    try {
      await api.resetPassword(token, pw);
      nav('/logga-in', { replace: true, state: { notice: 'Lösenordet är bytt. Logga in med ditt nya lösenord.' } });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'invalid_token') setBadLink(true);
      else setError(authErrorMessage(err as Error & { status?: number; network?: boolean; retryAfter?: number | null }));
    } finally {
      setBusy(false);
    }
  }

  if (badLink) {
    return (
      <PublicPage art={<IllusLost />} title="Länken fungerar inte">
        <div className="notice" role="alert"><Icon name="alert" /><span>Länken är ogiltig eller har gått ut. Varje länk kan bara användas en gång.</span></div>
        <Button to="/glomt-losenord">Be om en ny länk</Button>
        <div className="auth-links"><Link className="auth-link" to="/logga-in">Tillbaka till inloggningen</Link></div>
      </PublicPage>
    );
  }

  return (
    <PublicPage title="Välj nytt lösenord" subtitle="Du loggas ut på alla enheter när lösenordet byts.">
      <form onSubmit={submit} noValidate className="auth-form">
        <PasswordField id="rp-pw" label="Nytt lösenord" value={pw} onChange={setPw} autoComplete="new-password" enterKeyHint="next" minLength={MIN_PASSWORD} hint={`Minst ${MIN_PASSWORD} tecken.`} />
        <PasswordField id="rp-repeat" label="Upprepa lösenordet" value={repeat} onChange={setRepeat} autoComplete="new-password" enterKeyHint="go" />
        {error && <div className="notice" role="alert"><Icon name="alert" /><span>{error}</span></div>}
        <Button type="submit" disabled={busy}>{busy ? 'Sparar…' : 'Byt lösenord'}</Button>
      </form>
    </PublicPage>
  );
}
