import { Suspense, useEffect, type ReactElement, type ReactNode } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { RequireAuth, VERIFY_GATE_PATH } from './components/RequireAuth';
import { Home } from './screens/Home';
import { Login } from './screens/Login';
import { Round } from './screens/Round';
import { NotFound } from './screens/NotFound';
import { ErrorBoundary } from './components/ErrorBoundary';
import { RouteFallback } from './components/RouteFallback';
import { RouteA11y, SkipLink } from './components/RouteA11y';
import {
  AboutScreen, AdminFeedbackScreen, AdminMetricsScreen, AdminReportsScreen, CollectionsScreen, ConfirmEmailChangeScreen, ConjugateScreen, ForgotPasswordScreen, MyWordsScreen, PlacementScreen,
  ResetPasswordScreen, SettingsScreen, StatsScreen, VerifyEmailScreen, VerifyGateScreen, WeekScreen, prefetchScreens
} from './lib/lazyScreens';
import { RootRoute } from './landing/RootRoute';
import { useAuth } from './lib/auth';
import { flushQueue } from './lib/queue';
import { startAppLifecycle } from './lib/resume';
import { renewReminderSubscription } from './lib/reminders';
import { UpdateBanner } from './components/UpdateBanner';
import { FeedbackHost } from './components/FeedbackSheet';
import { loadMe } from './lib/session';
import { applyTheme, useSettings } from './lib/settings';

const guard = (el: ReactElement) => <RequireAuth>{el}</RequireAuth>;
/** En skärm i egen chunk: skelett med menyn på plats medan den hämtas (`nav={false}` för inloggningens bisidor). */
const later = (el: ReactElement, nav = true) => <Suspense fallback={<RouteFallback nav={nav} />}>{el}</Suspense>;
/** ErrorBoundary som släpper felet när man byter sida (ett misslyckat chunk-fall ska inte låsa resten av appen). */
function RoutedBoundary({ children }: { children: ReactNode }) {
  return <ErrorBoundary resetKey={useLocation().pathname}>{children}</ErrorBoundary>;
}

export function App() {
  const s = useSettings();
  const userId = useAuth().user?.id;
  useEffect(() => { applyTheme(s); }, [s]);

  // Vid start och inloggning: hämta kontoprofilen (aktiv kurs) och töm kön för den inloggade användaren.
  useEffect(() => {
    if (!userId) return;
    void loadMe().then(() => flushQueue());
    void renewReminderSubscription();
    // När Hem/Rundan är igång: hämta övriga skärmars chunkar i bakgrunden, så att nästa navigering är omedelbar.
    prefetchScreens();
  }, [userId]);

  // Återupptagning (iOS suspenderar appen): förnya inloggning, töm kön, kolla efter ny version, tysta ljud i bakgrunden.
  useEffect(() => startAppLifecycle(), []);

  return (
    <BrowserRouter>
      <SkipLink />
      <RouteA11y />
      <UpdateBanner />
      <FeedbackHost />
      <RoutedBoundary>
      <Routes>
        <Route path="/logga-in" element={<Login />} />
        <Route path="/glomt-losenord" element={later(<ForgotPasswordScreen />, false)} />
        <Route path="/aterstall-losenord" element={later(<ResetPasswordScreen />, false)} />
        <Route path="/verifiera-epost" element={later(<VerifyEmailScreen />, false)} />
        <Route path="/bekrafta-epost" element={later(<ConfirmEmailChangeScreen />, false)} />
        <Route path={VERIFY_GATE_PATH} element={guard(later(<VerifyGateScreen />))} />
        <Route path="/om" element={later(<AboutScreen />)} />
        <Route path="/" element={<RootRoute home={<Home />} />} />
        <Route path="/samlingar" element={guard(later(<CollectionsScreen />))} />
        <Route path="/mina-ord" element={guard(later(<MyWordsScreen />))} />
        <Route path="/bojning" element={guard(later(<ConjugateScreen />))} />
        <Route path="/statistik" element={guard(later(<StatsScreen />))} />
        <Route path="/vecka" element={guard(later(<WeekScreen />))} />
        <Route path="/runda/:mode" element={guard(<Round />)} />
        <Route path="/admin/rapporter" element={guard(later(<AdminReportsScreen />))} />
        <Route path="/admin/feedback" element={guard(later(<AdminFeedbackScreen />))} />
        <Route path="/admin/matt" element={guard(later(<AdminMetricsScreen />))} />
        <Route path="/placering" element={guard(later(<PlacementScreen />))} />
        <Route path="/installningar" element={guard(later(<SettingsScreen />))} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      </RoutedBoundary>
    </BrowserRouter>
  );
}
