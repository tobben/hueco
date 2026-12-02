import { useEffect, type ReactElement } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { RequireAuth, VERIFY_GATE_PATH } from './components/RequireAuth';
import { Collections } from './screens/Collections';
import { Conjugate } from './screens/Conjugate';
import { Home } from './screens/Home';
import { MyWords } from './screens/MyWords';
import { Login } from './screens/Login';
import { ForgotPassword } from './screens/ForgotPassword';
import { ResetPassword } from './screens/ResetPassword';
import { ConfirmEmailChange, VerifyEmail } from './screens/EmailLink';
import { VerifyGate } from './screens/VerifyGate';
import { AdminReports } from './screens/AdminReports';
import { Placement } from './screens/Placement';
import { Round } from './screens/Round';
import { Settings } from './screens/Settings';
import { Stats } from './screens/Stats';
import { Week } from './screens/Week';
import { AboutPage } from './screens/AboutPage';
import { NotFound } from './screens/NotFound';
import { ErrorBoundary } from './components/ErrorBoundary';
import { RootRoute } from './landing/RootRoute';
import { useAuth } from './lib/auth';
import { flushQueue } from './lib/queue';
import { startAppLifecycle } from './lib/resume';
import { renewReminderSubscription } from './lib/reminders';
import { UpdateBanner } from './components/UpdateBanner';
import { loadMe } from './lib/session';
import { applyTheme, useSettings } from './lib/settings';

const guard = (el: ReactElement) => <RequireAuth>{el}</RequireAuth>;

export function App() {
  const s = useSettings();
  const userId = useAuth().user?.id;
  useEffect(() => { applyTheme(s); }, [s]);

  // Vid start och inloggning: hämta kontoprofilen (aktiv kurs) och töm kön för den inloggade användaren.
  useEffect(() => {
    if (!userId) return;
    void loadMe().then(() => flushQueue());
    void renewReminderSubscription();
  }, [userId]);

  // Återupptagning (iOS suspenderar appen): förnya inloggning, töm kön, kolla efter ny version, tysta ljud i bakgrunden.
  useEffect(() => startAppLifecycle(), []);

  return (
    <BrowserRouter>
      <UpdateBanner />
      <ErrorBoundary>
      <Routes>
        <Route path="/logga-in" element={<Login />} />
        <Route path="/glomt-losenord" element={<ForgotPassword />} />
        <Route path="/aterstall-losenord" element={<ResetPassword />} />
        <Route path="/verifiera-epost" element={<VerifyEmail />} />
        <Route path="/bekrafta-epost" element={<ConfirmEmailChange />} />
        <Route path={VERIFY_GATE_PATH} element={guard(<VerifyGate />)} />
        <Route path="/om" element={<AboutPage />} />
        <Route path="/" element={<RootRoute home={<Home />} />} />
        <Route path="/samlingar" element={guard(<Collections />)} />
        <Route path="/mina-ord" element={guard(<MyWords />)} />
        <Route path="/bojning" element={guard(<Conjugate />)} />
        <Route path="/statistik" element={guard(<Stats />)} />
        <Route path="/vecka" element={guard(<Week />)} />
        <Route path="/runda/:mode" element={guard(<Round />)} />
        <Route path="/admin/rapporter" element={guard(<AdminReports />)} />
        <Route path="/placering" element={guard(<Placement />)} />
        <Route path="/installningar" element={guard(<Settings />)} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      </ErrorBoundary>
    </BrowserRouter>
  );
}
