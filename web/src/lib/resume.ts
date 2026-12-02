import { refreshTokens } from '../api';
import { lifecycle, persistence, isStandalone, UPDATE_CHECK_INTERVAL_MS, type Lifecycle } from '../platform';
import { appUpdate } from './appUpdate';
import { getAuth } from './auth';
import { stop as stopAudio } from './audio';
import { flushQueue } from './queue';
import { loadMe } from './session';

/**
 * Återupptagning (iOS). En hemskärmsapp som legat i bakgrunden suspenderas helt: tokens har hunnit gå ut, nätet kan ha bytt, och
 * varken `load` eller `online` avfyras. Vid `visibilitychange`/`pageshow` gör vi därför, i ordning:
 *   1. förnya inloggningen om den gått ut (delar löfte med övriga anrop, så refresh-token används aldrig två gånger),
 *   2. tömma offline-kön (utan dubbelskick: tömningen är enkelspårig och servern avvisar redan skickade `clientId`),
 *   3. kolla efter ny appversion (och ta den i bruk av sig själv när det är säkert, se lib/appUpdate och ADR 0022).
 * När appen går till bakgrunden tystas ljud och uppläsning (inget ljud från en dold app).
 */
export type TokenState = 'fresh' | 'refreshed' | 'signed-out' | 'offline';

/** Marginal: förnya hellre för tidigt än att skicka ett anrop med en token som hinner gå ut under flygning. */
export const TOKEN_SKEW_MS = 60_000;

export async function ensureFreshToken(
  now: number = Date.now(),
  deps: { auth: () => { refreshToken: string; expiresAt: string }; refresh: () => Promise<boolean> } = { auth: getAuth, refresh: refreshTokens }
): Promise<TokenState> {
  const { refreshToken, expiresAt } = deps.auth();
  if (!refreshToken) return 'signed-out';
  const exp = Date.parse(expiresAt);
  if (Number.isFinite(exp) && exp - now > TOKEN_SKEW_MS) return 'fresh';
  try {
    return (await deps.refresh()) ? 'refreshed' : 'signed-out';
  } catch {
    return 'offline'; // inget nät än: behåll inloggningen och försök vid nästa återupptagning eller `online`
  }
}

export interface ResumeDeps {
  lc: Lifecycle;
  ensureToken: () => Promise<TokenState>;
  flush: () => Promise<unknown>;
  loadMe: () => Promise<unknown>;
  /** Kollar efter ny version. `awayMs` är frånvaron före återupptagningen (0 för intervallet). */
  checkUpdate: (awayMs: number) => Promise<unknown>;
  stopAudio: () => void;
  /** Efter så här lång frånvaro hämtas kontoprofilen om (aktiv kurs kan ha ändrats på en annan enhet). */
  refetchMeAfterMs: number;
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (h: unknown) => void;
  visible: () => boolean;
}

export function startAppLifecycle(over: Partial<ResumeDeps> = {}): () => void {
  const d: ResumeDeps = {
    lc: lifecycle,
    ensureToken: () => ensureFreshToken(),
    flush: flushQueue,
    loadMe,
    checkUpdate: (awayMs) => appUpdate.check(awayMs),
    stopAudio,
    refetchMeAfterMs: 15 * 60 * 1000,
    setInterval: (fn, ms) => setInterval(fn, ms),
    clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>),
    visible: () => typeof document === 'undefined' || document.visibilityState !== 'hidden',
    ...over
  };

  let running = false;
  async function onResume(awayMs: number) {
    if (running) return; // tätt följande händelser delar samma varv
    running = true;
    try {
      const token = await d.ensureToken();
      if (token === 'fresh' || token === 'refreshed') {
        if (awayMs >= d.refetchMeAfterMs) await d.loadMe();
        await d.flush();
      }
      void d.checkUpdate(awayMs);
      if (isStandalone()) void persistence.request(); // installerad nu? då kan Safari bevilja beständig lagring
    } catch {
      /* återupptagning får aldrig kasta */
    } finally {
      running = false;
    }
  }

  const offResume = d.lc.onResume(({ awayMs }) => void onResume(awayMs));
  const offSuspend = d.lc.onSuspend(() => d.stopAudio());
  const timer = d.setInterval(() => { if (d.visible()) void d.checkUpdate(0); }, UPDATE_CHECK_INTERVAL_MS);
  return () => {
    offResume();
    offSuspend();
    d.clearInterval(timer);
  };
}
