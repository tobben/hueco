import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { PublicPage } from '../components/PublicPage';
import { validateEmail } from '../lib/forms';
import { authErrorMessage } from '../lib/authMessages';
import { IllusMail } from '../components/Illustrations';
import { Button, Icon } from '../ui';

/**
 * Glömt lösenord. Svaret är alltid detsamma oavsett om adressen finns: servern avslöjar inte vilka konton som finns,
 * och det gör inte heller skärmen.
 */
export function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const invalid = validateEmail(email);
    if (invalid) { setError(invalid); return; }
    setError(''); setBusy(true);
    try {
      await api.forgotPassword(email.trim());
      setSent(true);
    } catch (err) {
      setError(authErrorMessage(err as Error & { status?: number; network?: boolean; retryAfter?: number | null }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <PublicPage art={<IllusMail />} title="Glömt lösenord" subtitle="Skriv adressen till ditt konto, så skickar vi en länk för att välja ett nytt.">
      {sent ? (
        <div className="notice-ok" role="status"><Icon name="check" /><span>
          Om adressen finns har vi skickat en länk. Den gäller i två timmar och kan bara användas en gång. Titta även i skräpposten.
        </span></div>
      ) : (
        <form onSubmit={submit} noValidate className="auth-form">
          <div className="af">
            <label htmlFor="fp-email">E-postadress</label>
            <input id="fp-email" type="email" value={email} name="email" autoComplete="username" inputMode="email" enterKeyHint="go" autoCapitalize="off" autoCorrect="off" spellCheck={false} required onChange={(e) => setEmail(e.target.value)} />
          </div>
          {error && <div className="notice" role="alert"><Icon name="alert" /><span>{error}</span></div>}
          <Button type="submit" disabled={busy}>{busy ? 'Skickar…' : 'Skicka länk'}</Button>
        </form>
      )}
      <div className="auth-links"><Link className="auth-link" to="/logga-in">Tillbaka till inloggningen</Link></div>
    </PublicPage>
  );
}
