/**
 * Uppdatering av den installerade appen (service worker). iOS-hemskärmsappar kollar sällan efter nya versioner på egen hand
 * (appen suspenderas i stället för att startas om), så vi (se ADR 0022):
 *  - registrerar service workern med `updateViaCache: 'none'` och kollar efter ny version vid start, vid återupptagning och med jämna mellanrum,
 *  - tar en nedladdad ny version i bruk av sig själv när det är säkert (`updatePolicy.shouldActivateNow`), och bara mitt i en runda
 *    väntar den (banner med "Uppdatera nu"),
 *  - har en hård uppdatering (rensa skalet, avregistrera, ladda om) som reserv, och en omladdningsspärr mot loopar.
 * Osynkade svar ligger i IndexedDB (offline-kön) och en halvfärdig runda sparas efter varje svar, så en omladdning tappar inget.
 */
import { kv } from './storage';
import type { HardRefreshRecord } from './updatePolicy';

export interface UpdateState {
  /** En ny version är nedladdad och väntar på att tas i bruk. */
  available: boolean;
}

export interface WorkerLike {
  state?: string;
  addEventListener?(type: string, fn: () => void): void;
  postMessage?(m: unknown): void;
}

export interface RegistrationLike {
  update(): Promise<unknown>;
  installing?: WorkerLike | null;
  waiting?: WorkerLike | null;
}

/** Resultatet av en manuell kontroll (Om-sidan). */
export type CheckResult = 'latest' | 'updating' | 'offline' | 'unsupported';

export interface UpdateChannel {
  getState(): UpdateState;
  onChange(fn: () => void): () => void;
  /** Anropas av registreringen när en ny version väntar. */
  markAvailable(apply: (reload?: boolean) => Promise<void>): void;
  setRegistration(reg: RegistrationLike | undefined): void;
  /** Kollar efter ny version nu. Svarar sant om anropet gick (false vid fel/offline). */
  checkNow(): Promise<boolean>;
  /** Kollar och svarar vad som hittades: `updating` när en ny version laddas ned eller väntar. Väntar högst `waitMs` på nedladdningen. */
  check(waitMs?: number): Promise<CheckResult>;
  /** Laddas en ny version ned just nu (eller väntar den)? */
  pending(): boolean;
  /** Tar den nya versionen i bruk och laddar om sidan. Gör inget om ingen väntar. */
  apply(): Promise<void>;
  /** Dölj prompten till nästa gång en ny version hittas (appen laddas ändå om vid nästa kallstart). */
  dismiss(): void;
}

export function createUpdateChannel(): UpdateChannel {
  let state: UpdateState = { available: false };
  let applyFn: ((reload?: boolean) => Promise<void>) | null = null;
  let reg: RegistrationLike | undefined;
  const listeners = new Set<() => void>();
  const set = (available: boolean) => {
    if (state.available === available) return;
    state = { available };
    listeners.forEach((l) => l());
  };
  return {
    getState: () => state,
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    markAvailable(apply) {
      applyFn = apply;
      set(true);
    },
    setRegistration(r) {
      reg = r;
    },
    async checkNow() {
      if (!reg) return false;
      try {
        await reg.update();
        return true;
      } catch {
        return false; // offline eller servern nere: inget fel för användaren
      }
    },
    async check(waitMs = 15_000) {
      if (!reg) return 'unsupported';
      try {
        await reg.update();
      } catch {
        return 'offline';
      }
      const w = reg.installing;
      if (w && w.addEventListener && w.state === 'installing') {
        await new Promise<void>((res) => {
          const t = setTimeout(res, waitMs);
          w.addEventListener!('statechange', () => { if (w.state !== 'installing') { clearTimeout(t); res(); } });
        });
      }
      return state.available || !!reg.waiting || !!reg.installing ? 'updating' : 'latest';
    },
    pending: () => state.available || !!reg?.waiting || !!reg?.installing,
    async apply() {
      if (!applyFn) return;
      await applyFn(true);
    },
    dismiss() {
      set(false);
    }
  };
}

export const updates: UpdateChannel = createUpdateChannel();

/** Hur ofta en öppen app kollar efter ny version. */
export const UPDATE_CHECK_INTERVAL_MS = 15 * 60 * 1000;

// ---------- registrering, omladdning, hård uppdatering (webbläsarens API:er) ----------

const RELOAD_KEY = 'hueco.update.reloadAt';
const HARD_KEY = 'hueco.update.hard';

/** När sidan senast laddades om för en uppdatering (epoch ms), eller null. */
export function lastUpdateReloadAt(): number | null {
  const n = Number(kv.get(RELOAD_KEY));
  return Number.isFinite(n) && n > 0 ? n : null;
}

let reloading = false;
function reloadForUpdate(): void {
  if (reloading) return;
  reloading = true;
  kv.set(RELOAD_KEY, String(Date.now()));
  if (typeof window !== 'undefined') window.location.reload();
}

export function lastHardRefresh(): HardRefreshRecord | null {
  try {
    const raw = kv.get(HARD_KEY);
    const v = raw ? (JSON.parse(raw) as Partial<HardRefreshRecord>) : null;
    return v && typeof v.at === 'number' ? { at: v.at, serverBuild: typeof v.serverBuild === 'string' ? v.serverBuild : null } : null;
  } catch {
    return null;
  }
}

// Pågående fetch-anrop från sidan. Aktiverar vi en ny worker medan sidan har anrop på väg kan webbläsaren fastna (gamla workern får inte
// avsluta förrän anropen är klara, och anropen väntar på workern): omladdningen hänger då. Därför väntar vi in tystnad först.
let inflight = 0;
let trackerInstalled = false;
function installFetchTracker(): void {
  if (trackerInstalled || typeof window === 'undefined' || typeof window.fetch !== 'function') return;
  trackerInstalled = true;
  const orig = window.fetch.bind(window);
  window.fetch = (...a: Parameters<typeof fetch>) => {
    inflight++;
    const done = () => { inflight--; };
    const p = orig(...a);
    p.then(done, done);
    return p;
  };
}
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
async function untilQuiet(maxMs: number): Promise<boolean> {
  const end = Date.now() + maxMs;
  let quietSince = inflight === 0 ? Date.now() : 0;
  while (Date.now() < end) {
    await wait(100);
    if (inflight > 0) quietSince = 0;
    else if (!quietSince) quietSince = Date.now();
    else if (Date.now() - quietSince >= 300) return true;
  }
  return false;
}

/**
 * Sätter den väntande workern som aktiv (SKIP_WAITING), men bara när sidan är tyst, och laddar om först när den tagit över. Tar inte workern över
 * inom 4 s ger vi upp utan att ladda om (en omladdning mitt i en låsning kan hänga): sidan fortsätter som förut och nästa försök görs senare.
 * Svarar sant när den nya workern tagit över.
 */
async function swap(reg: { waiting?: WorkerLike | null }): Promise<boolean> {
  const w = reg.waiting;
  if (!w || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return false;
  if (!(await untilQuiet(5000))) return false;
  return new Promise<boolean>((resolve) => {
    let done = false;
    const end = (ok: boolean) => { if (done) return; done = true; resolve(ok); };
    navigator.serviceWorker.addEventListener('controllerchange', () => end(true), { once: true });
    w.addEventListener?.('statechange', () => { if (w.state === 'activated') end(true); });
    w.postMessage?.({ type: 'SKIP_WAITING' });
    setTimeout(() => end(false), 4000);
  });
}

function activateWaiting(reg: { waiting?: WorkerLike | null }): (reload?: boolean) => Promise<void> {
  return async (reload = true) => {
    if (!reg.waiting) { updates.dismiss(); return; }     // inget väntar längre (redan aktiverad): ingenting att ladda om för
    if (await swap(reg) && reload) reloadForUpdate();
  };
}

/**
 * Registrerar service workern (`updateViaCache: 'none'`: sw.js och push-sw.js hämtas aldrig ur webbläsarens HTTP-cache) och kopplar den till kanalen.
 * Svarar med registreringen, eller undefined när service workers saknas (utveckling, privat läge, äldre webbläsare).
 */
export async function registerServiceWorker(ch: UpdateChannel = updates): Promise<ServiceWorkerRegistration | undefined> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return undefined;
  installFetchTracker();
  try {
    const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
    ch.setRegistration(reg);
    const mark = () => {
      const w = reg.waiting;
      if (!w || !navigator.serviceWorker.controller) return;
      ch.markAvailable(activateWaiting(reg));
      // Aktiverades den av någon annan väg (till exempel när gamla sidan stängdes) väntar inget längre: ta bort bannern.
      w.addEventListener('statechange', () => { if (w.state === 'activated' || w.state === 'redundant') ch.dismiss(); });
    };
    mark();
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed') mark(); });
    });
    return reg;
  } catch {
    return undefined;
  }
}

/**
 * Kallstart: väntar redan en ny version (hämtad förra gången men aldrig tagen i bruk) och `safe()` säger ja? Då tas den i bruk innan appen
 * målas. Svarar sant när en omladdning är på väg (anroparen ska då inte rendera).
 */
export async function bootActivate(safe: (lastReloadAt: number | null) => boolean): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator) || !navigator.serviceWorker.controller) return false;
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg?.waiting || !safe(lastUpdateReloadAt())) return false;
    if (!(await swap(reg))) return false;
    reloadForUpdate();
    return true;
  } catch {
    return false;
  }
}

/**
 * Hård uppdatering: rensa appskalets cache (ljudcachen behålls), avregistrera service workern och ladda om. Den nya sidan hämtas från nätet
 * och registrerar en ny worker som förhämtar skalet igen. Mäts mot offline-kön: den ligger i IndexedDB och rörs inte.
 */
export async function hardRefresh(serverBuild: string | null = null): Promise<void> {
  kv.set(HARD_KEY, JSON.stringify({ at: Date.now(), serverBuild } satisfies HardRefreshRecord));
  try {
    if (typeof caches !== 'undefined') {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => !/audio/i.test(k)).map((k) => caches.delete(k)));
    }
  } catch { /* fortsätt ändå */ }
  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
  } catch { /* fortsätt ändå */ }
  reloadForUpdate();
}
