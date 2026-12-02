import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { setTokens, useAuth } from '../lib/auth';
import { MIN_PASSWORD } from '../lib/forms';
import { canRegister, needsInviteCode, modeFromError, registerErrorMessage, type RegistrationMode } from '../lib/registration';
import { loadMe } from '../lib/session';
import { authErrorMessage, validateLoginEmail } from '../lib/authMessages';
import { PasswordField } from '../components/PasswordField';
import { GapSentence } from '../components/Illustrations';
import { Button, Icon, Wordmark } from '../ui';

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

  // Landningssidans "Kom igång" öppnar Skapa konto (?skapa=1). Stängd registrering växlar tillbaka till Logga in när servern svarat (effekten nedan).
  const [tab, setTab] = useState<Tab>(new URLSearchParams(loc.search).has('skapa') ? 'register' : 'login');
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
    const emailProblem = validateLoginEmail(email);
    if (register && !name.trim()) { setError('Skriv ditt namn, så vet vi vad vi ska kalla dig.'); return; }
    if (emailProblem) { setError(emailProblem); return; }
    if (!password) { setError('Skriv ditt lösenord.'); return; }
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
        else setError(authErrorMessage(err as Error & { status?: number; network?: boolean; retryAfter?: number | null }));
      }
    } finally {
      setBusy(false);
    }
  }

  const alert = (msg: string, id?: string) => <div className="notice" id={id} role="alert"><Icon name="alert" /><span>{msg}</span></div>;
  return (
    <div className="app">
      <main className="page tall auth auth-page auth-split">
        <div className="auth-aside">
          <div className="auth-brand"><Wordmark animate /></div>
          <div className="card hero auth-hero">
            <GapSentence before="Yo " word="hablo" after=" español." translation="Jag talar spanska." />
          </div>
          <p className="auth-tagline serif">Lär dig spanska en lucka i taget.</p>
        </div>
        <div className="auth-panel">
        <div className="auth-head">
          <h1 className="auth-title">{register ? 'Skapa konto' : 'Välkommen tillbaka'}</h1>
          <p className="auth-sub">{register ? 'Dina framsteg sparas på kontot och följer med mellan enheter.' : 'Logga in för att fortsätta träna.'}</p>
        </div>

        {registrationOpen && (
          <div className="tabs" role="tablist" aria-label="Inloggning eller nytt konto" onKeyDown={onTabKey}>
            <button role="tab" id="tab-login" ref={(el) => { tabRefs.current.login = el; }} tabIndex={register ? -1 : 0} aria-selected={!register} aria-controls="auth-panel" type="button" onClick={() => { setTab('login'); clearErrors(); }}>Logga in</button>
            <button role="tab" id="tab-register" ref={(el) => { tabRefs.current.register = el; }} tabIndex={register ? 0 : -1} aria-selected={register} aria-controls="auth-panel" type="button" onClick={() => { setTab('register'); clearErrors(); }}>Skapa konto</button>
          </div>
        )}
        {!registrationOpen && <p className="auth-note closed" id="registration-closed" role="status"><Icon name="lock" /><span>Registreringen är stängd just nu. Har du redan ett konto kan du logga in.</span></p>}

        {notice && <div className="notice-ok" role="status"><Icon name="check" /><span>{notice}</span></div>}

        <form id="auth-panel" className="auth-form" noValidate role={registrationOpen ? 'tabpanel' : undefined} aria-labelledby={registrationOpen ? (register ? 'tab-register' : 'tab-login') : undefined} onSubmit={submit}>
          {register && needsInviteCode(mode ?? 'open') && (
            <p className="auth-note"><Icon name="key" /><span>Hueco är bara för inbjudna just nu. Du behöver koden du fick av den som bjöd in dig.</span></p>
          )}
          {register && (
            <div className="af">
              <label htmlFor="name">Visningsnamn</label>
              <input id="name" name="name" value={name} autoComplete="name" enterKeyHint="next" autoCapitalize="words" maxLength={60} onChange={(e) => setName(e.target.value)} />
            </div>
          )}
          <div className="af">
            <label htmlFor="email">E-postadress</label>
            <input id="email" name="email" type="email" value={email} autoComplete={register ? 'email' : 'username'} inputMode="email" enterKeyHint="next" autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <PasswordField id="password" label="Lösenord" value={password} onChange={setPassword} autoComplete={register ? 'new-password' : 'current-password'}
            enterKeyHint={register && needsInviteCode(mode ?? 'open') ? 'next' : 'go'} minLength={register ? MIN_PASSWORD : undefined}
            hint={register ? `Minst ${MIN_PASSWORD} tecken. En mening du kommer ihåg går bra.` : undefined} />
          {register && needsInviteCode(mode ?? 'open') && (
            <div className="af">
              <label htmlFor="invite-code">Inbjudningskod</label>
              <input
                id="invite-code" name="invite-code" ref={inviteRef} value={inviteCode} maxLength={200} enterKeyHint="go"
                autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
                aria-invalid={inviteError || undefined}
                aria-describedby={inviteError ? 'invite-hint invite-error' : 'invite-hint'}
                onChange={(e) => setInviteCode(e.target.value)}
              />
              <span className="af-hint" id="invite-hint">Koden har du fått av den som bjöd in dig.</span>
              {inviteError && error && alert(error, 'invite-error')}
            </div>
          )}
          {error && !(inviteError && register) && alert(error)}
          <Button type="submit" disabled={busy} haptic="light">{busy ? 'Vänta…' : register ? 'Skapa konto' : 'Logga in'}</Button>
        </form>

        <div className="auth-links">
          {!register && <Link className="auth-link" to="/glomt-losenord">Glömt lösenord?</Link>}
          <Link className="auth-link quiet" to="/om">Om Hueco och källor</Link>
        </div>
        </div>
      </main>
    </div>
  );
}
