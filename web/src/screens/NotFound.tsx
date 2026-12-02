import { Button } from '../ui';
import { IllusLost } from '../components/Illustrations';
import { useAuth } from '../lib/auth';

/** 404: en vänlig sida i stället för en tyst omdirigering, med en väg tillbaka. */
export function NotFound() {
  const loggedIn = !!useAuth().user;
  return (
    <div className="app">
      <main className="page tall shell-center" data-testid="not-found">
        <IllusLost />
        <h1 className="auth-title">Den här sidan finns inte</h1>
        <p className="auth-sub">Länken kan vara gammal eller felstavad. Inget är fel med ditt konto eller dina framsteg.</p>
        <div className="auth-actions"><Button to={loggedIn ? '/' : '/logga-in'}>{loggedIn ? 'Till startsidan' : 'Till inloggningen'}</Button></div>
      </main>
    </div>
  );
}
