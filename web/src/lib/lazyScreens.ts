import { lazy, type ComponentType } from 'react';

/**
 * Skärmar som laddas först när man går dit (route-nivå, docs/DESIGN.md "Varv 3C"). Hem, Rundan, Inloggningen och 404 ligger kvar i
 * huvudchunken; allt annat är egna chunkar som service workern förhämtar (precache), så att appen startar och navigerar offline.
 *
 * `chunk()` försöker en gång till efter en kort paus (flaky nät) och släpper annars igenom felet till ErrorBoundary, som visar "Ladda om".
 */
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function chunk<T>(load: () => Promise<T>): () => Promise<T> {
  return async () => {
    try { return await load(); } catch { await pause(400); return load(); }
  };
}

const loaders = {
  Collections: chunk(() => import('../screens/Collections')),
  Conjugate: chunk(() => import('../screens/Conjugate')),
  MyWords: chunk(() => import('../screens/MyWords')),
  Stats: chunk(() => import('../screens/Stats')),
  Week: chunk(() => import('../screens/Week')),
  Settings: chunk(() => import('../screens/Settings')),
  Placement: chunk(() => import('../screens/Placement')),
  AboutPage: chunk(() => import('../screens/AboutPage')),
  AdminReports: chunk(() => import('../screens/AdminReports')),
  AdminFeedback: chunk(() => import('../screens/AdminFeedback')),
  AdminMetrics: chunk(() => import('../screens/AdminMetrics')),
  ForgotPassword: chunk(() => import('../screens/ForgotPassword')),
  ResetPassword: chunk(() => import('../screens/ResetPassword')),
  EmailLink: chunk(() => import('../screens/EmailLink')),
  VerifyGate: chunk(() => import('../screens/VerifyGate'))
};

const named = (name: string, load: () => Promise<Record<string, unknown>>) =>
  lazy(async () => ({ default: (await load())[name] as ComponentType }));

export const CollectionsScreen = named('Collections', loaders.Collections);
export const ConjugateScreen = named('Conjugate', loaders.Conjugate);
export const MyWordsScreen = named('MyWords', loaders.MyWords);
export const StatsScreen = named('Stats', loaders.Stats);
export const WeekScreen = named('Week', loaders.Week);
export const SettingsScreen = named('Settings', loaders.Settings);
export const PlacementScreen = named('Placement', loaders.Placement);
export const AboutScreen = named('AboutPage', loaders.AboutPage);
export const AdminReportsScreen = named('AdminReports', loaders.AdminReports);
export const AdminFeedbackScreen = named('AdminFeedback', loaders.AdminFeedback);
export const AdminMetricsScreen = named('AdminMetrics', loaders.AdminMetrics);
export const ForgotPasswordScreen = named('ForgotPassword', loaders.ForgotPassword);
export const ResetPasswordScreen = named('ResetPassword', loaders.ResetPassword);
export const VerifyEmailScreen = named('VerifyEmail', loaders.EmailLink);
export const ConfirmEmailChangeScreen = named('ConfirmEmailChange', loaders.EmailLink);
export const VerifyGateScreen = named('VerifyGate', loaders.VerifyGate);

/** Skärmarna man oftast går till härnäst, laddade först (Statistik, Samlingar, Inställningar), därefter resten. */
const ORDER: Array<keyof typeof loaders> = ['Stats', 'Collections', 'Settings', 'Week', 'MyWords', 'Conjugate', 'Placement', 'AboutPage'];

interface NetInfo { saveData?: boolean; effectiveType?: string }

/**
 * Förladdar skärmchunkarna när webbläsaren är ledig, en i taget, efter att Hem eller Rundan blivit interaktiv. Då är nästa navigering
 * omedelbar (och chunkarna ligger redan i cache). Hoppar över vid Data Saver eller 2G; service workern förhämtar ändå allt för offline.
 * Fel ignoreras tyst (nästa riktiga navigering visar det som ett vanligt fel).
 */
export function prefetchScreens(): void {
  const c = (navigator as Navigator & { connection?: NetInfo }).connection;
  if (c?.saveData || /(^|-)2g$/.test(c?.effectiveType ?? '')) return;
  const idle = (fn: () => void) => ('requestIdleCallback' in window ? window.requestIdleCallback(fn, { timeout: 4000 }) : setTimeout(fn, 1500));
  let i = 0;
  const next = () => {
    const key = ORDER[i++];
    if (!key) return;
    loaders[key]().catch(() => {}).finally(() => idle(next));
  };
  idle(next);
}
