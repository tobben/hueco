import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { PublicPage } from '../components/PublicPage';
import { getAuth, useAuth } from '../lib/auth';
import { clearEmailBlock } from '../lib/gate';
import { keptNotice, leaveAccount } from '../lib/leaveAccount';
import { loadMe } from '../lib/session';
import { lifecycle } from '../platform';
import { IllusMail } from '../components/Illustrations';
import { Button, Icon } from '../ui';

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
    <PublicPage art={<IllusMail />} title="Ett steg kvar" subtitle="Bekräfta din e-postadress, så kan du börja öva.">
      <div className="auth-card">
        <p className="auth-text">Vi har skickat ett mejl till</p>
        <div><span className="auth-addr">{auth.me?.email ?? auth.user?.email}</span></div>
        <p className="auth-text">Tryck på länken i mejlet och kom sedan tillbaka hit. Hittar du inget mejl, titta i skräpposten.</p>
        {err && <div className="notice" role="alert"><Icon name="alert" /><span>{err}</span></div>}
        {msg && <div className="notice-ok" role="status"><Icon name="check" /><span>{msg}</span></div>}
        <div className="auth-actions">
          <Button onClick={() => void confirmed()} disabled={busy} haptic="light">Jag har bekräftat</Button>
          <Button variant="secondary" onClick={() => void resend()} disabled={busy}>Skicka igen</Button>
          <Button variant="text" onClick={() => void logout()}>Logga ut</Button>
        </div>
      </div>
    </PublicPage>
  );
}
