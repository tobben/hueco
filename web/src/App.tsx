import { useEffect, type ReactElement } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { RequireAuth } from './components/RequireAuth';
import { Collections } from './screens/Collections';
import { Home } from './screens/Home';
import { Login } from './screens/Login';
import { Round } from './screens/Round';
import { Settings } from './screens/Settings';
import { Stats } from './screens/Stats';
import { AboutPage } from './screens/AboutPage';
import { useAuth } from './lib/auth';
import { flushQueue } from './lib/queue';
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
  }, [userId]);

  useEffect(() => {
    const go = () => void flushQueue();
    window.addEventListener('online', go);
    return () => window.removeEventListener('online', go);
  }, []);

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/logga-in" element={<Login />} />
        <Route path="/om" element={<AboutPage />} />
        <Route path="/" element={guard(<Home />)} />
        <Route path="/samlingar" element={guard(<Collections />)} />
        <Route path="/statistik" element={guard(<Stats />)} />
        <Route path="/runda/:mode" element={guard(<Round />)} />
        <Route path="/installningar" element={guard(<Settings />)} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
