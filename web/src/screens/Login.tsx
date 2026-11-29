import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { setTokens, useAuth } from '../lib/auth';
import { MIN_PASSWORD } from '../lib/forms';
import { loadMe } from '../lib/session';

type Tab = 'login' | 'register';
export { MIN_PASSWORD };

export function Login() {
  const auth = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const navState = loc.state as { from?: string; notice?: string } | null;
  const from = navState?.from ?? '/';
  // Visas till exempel efter ett lyckat lösenordsbyte via länk i mejl.
  const notice = navState?.notice ?? '';

  const [tab, setTab] = useState<Tab>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (auth.user) return <Navigate to={from} replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (tab === 'register' && password.length < MIN_PASSWORD) {
      setError(`Lösenordet måste vara minst ${MIN_PASSWORD} tecken.`);
      return;
    }
    setBusy(true);
    try {
      const r = tab === 'login'
        ? await api.login(email.trim(), password)
        : await api.register(email.trim(), password, name.trim());
      setTokens(r);
      await loadMe();
      nav(from, { replace: true });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const register = tab === 'register';
  return (
    <div className="app">
      <main className="page tall auth">
        <div className="logo">hueco<span>_</span></div>
        <div>
          <h1 className="title">{register ? 'Skapa konto' : 'Välkommen tillbaka'}</h1>
          <p className="muted" style={{ marginTop: 6, fontSize: 14 }}>
            {register ? 'Dina framsteg sparas på kontot och följer med mellan enheter.' : 'Logga in för att fortsätta träna.'}
          </p>
        </div>

        <div className="tabs" role="tablist" aria-label="Inloggning eller nytt konto">
          <button role="tab" id="tab-login" aria-selected={!register} aria-controls="auth-panel" type="button" onClick={() => { setTab('login'); setError(''); }}>Logga in</button>
          <button role="tab" id="tab-register" aria-selected={register} aria-controls="auth-panel" type="button" onClick={() => { setTab('register'); setError(''); }}>Skapa konto</button>
        </div>

        {notice && <div className="notice-ok" role="status">{notice}</div>}

        <form id="auth-panel" role="tabpanel" aria-labelledby={register ? 'tab-register' : 'tab-login'} onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {register && (
            <div className="field">
              <label htmlFor="name">Visningsnamn</label>
              <input id="name" value={name} autoComplete="name" required maxLength={60} onChange={(e) => setName(e.target.value)} />
            </div>
          )}
          <div className="field">
            <label htmlFor="email">E-postadress</label>
            <input id="email" type="email" value={email} autoComplete={register ? 'email' : 'username'} inputMode="email" autoCapitalize="off" autoCorrect="off" spellCheck={false} required onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="password">Lösenord</label>
            <input id="password" type="password" value={password} autoComplete={register ? 'new-password' : 'current-password'} required minLength={register ? MIN_PASSWORD : undefined} onChange={(e) => setPassword(e.target.value)} />
            {register && <span className="hint">Minst {MIN_PASSWORD} tecken.</span>}
          </div>
          {error && <div className="notice" role="alert">{error}</div>}
          <button className="btn-primary" type="submit" disabled={busy}>{busy ? 'Vänta…' : register ? 'Skapa konto' : 'Logga in'}</button>
          {!register && <Link to="/glomt-losenord" style={{ minHeight: 44, display: 'flex', alignItems: 'center' }}>Glömt lösenord?</Link>}
        </form>

        <Link to="/om" style={{ minHeight: 44, display: 'flex', alignItems: 'center' }}>Om Hueco och källor</Link>
      </main>
    </div>
  );
}
