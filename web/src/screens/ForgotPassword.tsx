import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { PublicPage } from '../components/PublicPage';
import { validateEmail } from '../lib/forms';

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
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <PublicPage title="Glömt lösenord" subtitle="Skriv adressen till ditt konto, så skickar vi en länk för att välja ett nytt.">
      {sent ? (
        <div className="notice-ok" role="status">
          Om adressen finns har vi skickat en länk. Den gäller i två timmar och kan bara användas en gång. Titta även i skräpposten.
        </div>
      ) : (
        <form onSubmit={submit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="field">
            <label htmlFor="fp-email">E-postadress</label>
            <input id="fp-email" type="email" value={email} autoComplete="username" inputMode="email" autoCapitalize="off" autoCorrect="off" spellCheck={false} required onChange={(e) => setEmail(e.target.value)} />
          </div>
          {error && <div className="notice" role="alert">{error}</div>}
          <button className="btn-primary" type="submit" disabled={busy}>{busy ? 'Skickar…' : 'Skicka länk'}</button>
        </form>
      )}
      <Link to="/logga-in" style={{ minHeight: 44, display: 'flex', alignItems: 'center' }}>Tillbaka till inloggningen</Link>
    </PublicPage>
  );
}
