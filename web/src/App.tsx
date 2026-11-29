import { useEffect } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { Collections } from './screens/Collections';
import { Home } from './screens/Home';
import { Round } from './screens/Round';
import { Settings } from './screens/Settings';
import { Stats } from './screens/Stats';
import { AboutPage } from './screens/AboutPage';
import { flushQueue } from './lib/queue';
import { applyTheme, useSettings } from './lib/settings';

export function App() {
  const s = useSettings();
  useEffect(() => { applyTheme(s); }, [s]);
  useEffect(() => {
    const go = () => void flushQueue();
    go();
    window.addEventListener('online', go);
    return () => window.removeEventListener('online', go);
  }, []);
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/samlingar" element={<Collections />} />
        <Route path="/statistik" element={<Stats />} />
        <Route path="/runda/:mode" element={<Round />} />
        <Route path="/installningar" element={<Settings />} />
        <Route path="/om" element={<AboutPage />} />
        <Route path="*" element={<Home />} />
      </Routes>
    </BrowserRouter>
  );
}
