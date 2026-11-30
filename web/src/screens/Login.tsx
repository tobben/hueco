import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { setTokens, useAuth } from '../lib/auth';
import { MIN_PASSWORD } from '../lib/forms';
import { canRegister, needsInviteCode, modeFromError, registerErrorMessage, type RegistrationMode } from '../lib/registration';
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
  const [inviteCode, setInviteCode] = useState('');
  const [error, setError] = useState('');
  /** Felet gäller inbjudningskoden: visas vid fältet (aria-describedby) i stället för under formuläret. */
  const [inviteError, setInviteError] = useState(false);
  const [busy, setBusy] = useState(false);
  /** Vem som får skapa konto. Okänt (null) tills servern svarat, och då visas formuläret som om det vore öppet. */
  const [mode, setMode] = useState<RegistrationMode | null>(null);
  const inviteRef = useRef<HTMLInputElement | null>(null);

  // Efter ett kodfel flyttas fokus till fältet (det kan ha ritats först nu, när servern visade sig kräva kod).
  useEffect(() => { if (inviteError) inviteRef.current?.focus(); }, [inviteError, mode]);

  useEffect(() => {
    let alive = true;
    void api.registrationMode().then((m) => { if (!alive) return; setMode(m); if (m === 'closed') setTab('login'); });
    return () => { alive = false; };
  }, []);

  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ login: null, register: null });
  const registrationOpen = mode === null || canRegister(mode);
  const TABS: Tab[] = registrationOpen ? ['login', 'register'] : ['login'];
  const register = tab === 'register' && registrationOpen;
  /** ARIA-mönstret för flikar: piltangenter, Home och End flyttar fokus och väljer fliken. Bara den valda fliken är tabbbar (roving tabindex). */
  function onTabKey(e: KeyboardEvent<HTMLDivElement>) {
    const i = TABS.indexOf(tab);
    let next: Tab | null = null;
    if (e.key === 'ArrowRight') next = TABS[(i + 1) % TABS.length];
    else if (e.key === 'ArrowLeft') next = TABS[(i - 1 + TABS.length) % TABS.length];
    else if (e.key === 'Home') next = TABS[0];
    else if (e.key === 'End') next = TABS[TABS.length - 1];
    if (!next) return;
    e.preventDefault();
    setTab(next); clearErrors();
    tabRefs.current[next]?.focus();
  }

  function clearErrors() { setError(''); setInviteError(false); }

  if (auth.user) return <Navigate to={from} replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    clearErrors();
    if (register && password.length < MIN_PASSWORD) {
      setError(`Lösenordet måste vara minst ${MIN_PASSWORD} tecken.`);
      return;
    }
    setBusy(true);
    try {
      const r = !register
        ? await api.login(email.trim(), password)
        : await api.register(email.trim(), password, name.trim(), needsInviteCode(mode ?? 'open') ? inviteCode : undefined);
      setTokens(r);
      await loadMe();
      nav(from, { replace: true });
    } catch (err) {
      const code = (err as { code?: string | null }).code ?? null;
      // Servern kan ha ett annat läge än klienten trodde: rätta bilden så att rätt fält eller text visas.
      const actual = modeFromError(code);
      if (actual) setMode(actual);
      if (actual === 'invite') {
        setInviteError(true);
        setError(registerErrorMessage(code) ?? (err as Error).message);
      } else {
        // Stängd: texten "Registreringen är stängd" (role=status) tar över, så felet visas inte en gång till.
        if (actual === 'closed') setTab('login');
        else setError((err as Error).message);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="app">
      <main className="page tall auth">
        <div className="logo">hueco<span>_</span></div>
        <div>
          <h1 className="title">{register ? 'Skapa konto' : 'Välkommen tillbaka'}</h1>
          <p className="muted" style={{ marginTop: 6, fontSize: '0.8235rem' }}>
            {register ? 'Dina framsteg sparas på kontot och följer med mellan enheter.' : 'Logga in för att fortsätta träna.'}
          </p>
        </div>

        {registrationOpen && (
          <div className="tabs" role="tablist" aria-label="Inloggning eller nytt konto" onKeyDown={onTabKey}>
            <button role="tab" id="tab-login" ref={(el) => { tabRefs.current.login = el; }} tabIndex={register ? -1 : 0} aria-selected={!register} aria-controls="auth-panel" type="button" onClick={() => { setTab('login'); clearErrors(); }}>Logga in</button>
            <button role="tab" id="tab-register" ref={(el) => { tabRefs.current.register = el; }} tabIndex={register ? 0 : -1} aria-selected={register} aria-controls="auth-panel" type="button" onClick={() => { setTab('register'); clearErrors(); }}>Skapa konto</button>
          </div>
        )}
        {!registrationOpen && <p className="muted" id="registration-closed" role="status" style={{ fontSize: '0.8235rem' }}>Registreringen är stängd just nu. Har du redan ett konto kan du logga in.</p>}

        {notice && <div className="notice-ok" role="status">{notice}</div>}

        <form id="auth-panel" role={registrationOpen ? 'tabpanel' : undefined} aria-labelledby={registrationOpen ? (register ? 'tab-register' : 'tab-login') : undefined} onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {register && (
            <div className="field">
              <label htmlFor="name">Visningsnamn</label>
              <input id="name" value={name} autoComplete="name" enterKeyHint="next" required maxLength={60} onChange={(e) => setName(e.target.value)} />
            </div>
          )}
          <div className="field">
            <label htmlFor="email">E-postadress</label>
            <input id="email" type="email" value={email} autoComplete={register ? 'email' : 'username'} inputMode="email" enterKeyHint="next" autoCapitalize="off" autoCorrect="off" spellCheck={false} required onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="password">Lösenord</label>
            <input id="password" type="password" enterKeyHint={register ? "next" : "go"} value={password} autoComplete={register ? 'new-password' : 'current-password'} required minLength={register ? MIN_PASSWORD : undefined} onChange={(e) => setPassword(e.target.value)} />
            {register && <span className="hint">Minst {MIN_PASSWORD} tecken.</span>}
          </div>
          {register && needsInviteCode(mode ?? 'open') && (
            <div className="field">
              <label htmlFor="invite-code">Inbjudningskod</label>
              <input
                id="invite-code" ref={inviteRef} value={inviteCode} maxLength={200}
                autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
                aria-invalid={inviteError || undefined}
                aria-describedby={inviteError ? 'invite-hint invite-error' : 'invite-hint'}
                onChange={(e) => setInviteCode(e.target.value)}
              />
              <span className="hint" id="invite-hint">Koden har du fått av den som bjöd in dig.</span>
              {inviteError && error && <div className="notice" id="invite-error" role="alert">{error}</div>}
            </div>
          )}
          {error && !(inviteError && register) && <div className="notice" role="alert">{error}</div>}
          <button className="btn-primary" type="submit" disabled={busy}>{busy ? 'Vänta…' : register ? 'Skapa konto' : 'Logga in'}</button>
          {!register && <Link to="/glomt-losenord" style={{ minHeight: 44, display: 'flex', alignItems: 'center' }}>Glömt lösenord?</Link>}
        </form>

        <Link to="/om" style={{ minHeight: 44, display: 'flex', alignItems: 'center' }}>Om Hueco och källor</Link>
      </main>
    </div>
  );
}
