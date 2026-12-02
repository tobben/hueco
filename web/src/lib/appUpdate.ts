import { api } from '../api';
import {
  MIN_AWAY_FOR_CHECK_MS, SW_GRACE_MS, compareBuilds, domDirty, hardRefresh, lastHardRefresh, lastUpdateReloadAt,
  shouldActivateNow, shouldHardRefresh, updates, type HardRefreshRecord, type UpdateChannel
} from '../platform';
import { APP_BUILD_TIME } from './buildInfo';

/**
 * Samordning av uppdateringar (ADR 0022). Tre vägar, i tur och ordning:
 *  1. service workern: `registration.update()` vid start, återupptagning (efter minst 30 s) och var 15:e minut. En ny version som väntar tas i
 *     bruk av sig själv när det är säkert (`tryActivate`), annars (mitt i en runda) väntar den bakom en banner;
 *  2. versionskoll: är serverns bygge nyare än appens och ingen ny worker hittats inom 10 s, rensas skalet och sidan laddas om;
 *  3. nödutgång: är appen mer än 7 dygn äldre än servern avregistreras workern och sidan laddas om (samma funktion, samma spärr).
 */
/** Så länge efter en återupptagning räknas den som "nyss" (tid för nedladdning av en ny version). */
const RESUME_WINDOW_MS = 30_000;

export interface AppUpdateDeps {
  channel: Pick<UpdateChannel, 'checkNow' | 'getState' | 'apply' | 'pending'>;
  clientBuild: string | null;
  serverBuild: () => Promise<string | null>;
  route: () => string;
  dirty: () => boolean;
  lastReloadAt: () => number | null;
  lastHard: () => HardRefreshRecord | null;
  hardRefresh: (serverBuild: string | null) => Promise<void>;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
}

const realDeps = (): AppUpdateDeps => ({
  channel: updates,
  clientBuild: APP_BUILD_TIME,
  serverBuild: async () => (await api.about()).version.buildTimeUtc,
  route: () => (typeof window === 'undefined' ? '/' : window.location.pathname),
  dirty: () => domDirty(typeof document === 'undefined' ? undefined : document),
  lastReloadAt: lastUpdateReloadAt,
  lastHard: lastHardRefresh,
  hardRefresh,
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  now: () => Date.now()
});

export interface AppUpdate {
  /** Tar en väntande ny version i bruk om det är säkert nu. Svarar sant när en omladdning startades. */
  tryActivate(hiddenMs?: number): boolean;
  /** Kollar efter ny version (worker + versionskoll). `awayMs` är frånvaron före återupptagningen, 0 vid start/intervall. */
  check(awayMs?: number): Promise<void>;
}

export function createAppUpdate(over: Partial<AppUpdateDeps> = {}): AppUpdate {
  const d = { ...realDeps(), ...over };
  let hardInFlight = false;
  // En ny version hinner oftast inte bli klar förrän efter återupptagningen som hittade den: frånvaron räknas därför i en halv minut efteråt.
  let resumed: { awayMs: number; at: number } | null = null;

  function tryActivate(hiddenMsArg?: number): boolean {
    if (!d.channel.getState().available) return false;
    const hiddenMs = hiddenMsArg ?? (resumed && d.now() - resumed.at < RESUME_WINDOW_MS ? resumed.awayMs : 0);
    const ok = shouldActivateNow({ route: d.route(), dirty: d.dirty(), hiddenMs, lastReloadAt: d.lastReloadAt(), now: d.now() });
    if (ok) void d.channel.apply().catch(() => undefined);
    return ok;
  }

  async function versionCheck(hiddenMs: number): Promise<void> {
    let server: string | null;
    try { server = await d.serverBuild(); } catch { return; }   // offline: ingen version att jämföra med
    const { verdict } = compareBuilds(d.clientBuild, server);
    const should = () => shouldHardRefresh({ verdict, serverBuild: server, last: d.lastHard(), now: d.now() });
    if (!should()) return;
    await d.sleep(SW_GRACE_MS);                                  // service workern får först chansen
    if (tryActivate(hiddenMs) || d.channel.pending()) return;
    if (!should() || hardInFlight) return;
    // Samma säkerhetsvillkor som för en vanlig omladdning (inte mitt i en runda eller med osparad text).
    if (!shouldActivateNow({ route: d.route(), dirty: d.dirty(), hiddenMs, lastReloadAt: d.lastReloadAt(), now: d.now() })) return;
    hardInFlight = true;
    try { await d.hardRefresh(server); } finally { hardInFlight = false; }
  }

  return {
    tryActivate,
    async check(awayMs = 0) {
      if (awayMs > 0 && awayMs < MIN_AWAY_FOR_CHECK_MS) return;  // kort byte till en annan app: ingen kontroll
      if (awayMs >= MIN_AWAY_FOR_CHECK_MS) resumed = { awayMs, at: d.now() };
      try {
        await d.channel.checkNow();
        tryActivate(awayMs);
        await versionCheck(awayMs);
      } catch { /* en uppdateringskontroll får aldrig kasta */ }
    }
  };
}

export const appUpdate: AppUpdate = createAppUpdate();

/** Hur ofta en väntande version provas tas i bruk (osparad text kan ha skickats, en runda kan ha lämnats utan navigering). */
export const ACTIVATE_RETRY_MS = 15_000;
