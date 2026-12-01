import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { PublicPage } from '../components/PublicPage';
import { getAuth, useAuth } from '../lib/auth';
import { clearEmailBlock } from '../lib/gate';
import { keptNotice, leaveAccount } from '../lib/leaveAccount';
import { loadMe } from '../lib/session';
import { lifecycle } from '../platform';

/**
 * Helskärm när servern kräver bekräftad e-post (403 `email_not_verified`). Man kan skicka om mejlet, säga att man bekräftat
 * (profilen hämtas på nytt) eller logga ut. Allt annat i appen är låst tills adressen är bekräftad.
 */
export function VerifyGate() {
  const auth = useAuth();
  const nav = useNavigate();
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function resend() {
    setMsg(''); setErr(''); setBusy(true);
    try {
      await api.resendVerification();
      setMsg('Mejlet är skickat. Titta även i skräpposten.');
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  }

  /** `silent`: kontrollen när man kommer tillbaka till appen (efter att ha öppnat mejlet): går vidare av sig själv, och säger inget om adressen inte är bekräftad än. */
  async function confirmed(silent = false) {
    if (!silent) { setMsg(''); setErr(''); setBusy(true); }
    const ok = await loadMe();
    setBusy(false);
    if (ok && getAuth().me?.emailVerified) {
      clearEmailBlock();
      nav('/', { replace: true });
    } else if (silent) {
      return;
    } else if (ok) {
      setErr('Adressen är inte bekräftad ännu. Öppna länken i mejlet först.');
    } else {
      setErr('Kunde inte kontrollera just nu. Försök igen om en stund.');
    }
  }

  useEffect(() => lifecycle.onResume(() => { void confirmed(true); }), []);  // eslint-disable-line react-hooks/exhaustive-deps

  async function logout() {
    const { kept } = await leaveAccount(false);
    clearEmailBlock();
    nav('/logga-in', { replace: true, state: { from: '/', notice: keptNotice(kept) } });
  }

  return (
    <PublicPage title="Ett steg kvar" subtitle="Bekräfta din e-postadress, så kan du börja öva.">
      <p style={{ fontSize: '0.8824rem', lineHeight: 1.5 }}>
        Vi har skickat ett mejl till <b style={{ overflowWrap: 'anywhere' }}>{auth.me?.email ?? auth.user?.email}</b>. Tryck på länken i mejlet och kom sedan tillbaka hit. Hittar du inget mejl, titta i skräpposten.
      </p>
      {err && <div className="notice" role="alert">{err}</div>}
      {msg && <div className="notice-ok" role="status">{msg}</div>}
      <button className="btn-primary" onClick={() => void confirmed()} disabled={busy}>Jag har bekräftat</button>
      <button className="btn-ghost" onClick={() => void resend()} disabled={busy}>Skicka igen</button>
      <button className="btn-text" onClick={() => void logout()}>Logga ut</button>
    </PublicPage>
  );
}
