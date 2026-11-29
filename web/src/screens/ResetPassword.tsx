import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../api';
import { PublicPage } from '../components/PublicPage';
import { MIN_PASSWORD, validatePasswordPair } from '../lib/forms';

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
      else setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (badLink) {
    return (
      <PublicPage title="Länken fungerar inte">
        <div className="notice" role="alert">Länken är ogiltig eller har gått ut. Varje länk kan bara användas en gång.</div>
        <Link className="btn-primary" to="/glomt-losenord">Be om en ny länk</Link>
        <Link to="/logga-in" style={{ minHeight: 44, display: 'flex', alignItems: 'center' }}>Tillbaka till inloggningen</Link>
      </PublicPage>
    );
  }

  return (
    <PublicPage title="Välj nytt lösenord" subtitle="Du loggas ut på alla enheter när lösenordet byts.">
      <form onSubmit={submit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="field">
          <label htmlFor="rp-pw">Nytt lösenord</label>
          <input id="rp-pw" type="password" value={pw} autoComplete="new-password" required onChange={(e) => setPw(e.target.value)} />
          <span className="hint">Minst {MIN_PASSWORD} tecken.</span>
        </div>
        <div className="field">
          <label htmlFor="rp-repeat">Upprepa lösenordet</label>
          <input id="rp-repeat" type="password" value={repeat} autoComplete="new-password" required onChange={(e) => setRepeat(e.target.value)} />
        </div>
        {error && <div className="notice" role="alert">{error}</div>}
        <button className="btn-primary" type="submit" disabled={busy}>{busy ? 'Sparar…' : 'Byt lösenord'}</button>
      </form>
    </PublicPage>
  );
}
