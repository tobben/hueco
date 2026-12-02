/**
 * Beslutslogik för uppdatering av den installerade appen (U3, ADR 0022). Rena funktioner utan webbläsar-API:er, så att de går att
 * testa: när en ny service worker som väntar får tas i bruk (och sidan laddas om), och när appskalet ska rensas med hård uppdatering.
 */

/** Så länge ska appen ha legat i bakgrunden för att en återupptagning räknas som "ny start" (kollar efter uppdatering, tar i bruk mitt i en runda). */
export const MIN_AWAY_FOR_CHECK_MS = 30_000;
/** Två omladdningar för uppdatering får inte komma tätare än så här: skydd mot omladdningsloop. */
export const RELOAD_COOLDOWN_MS = 20_000;
/** Hård uppdatering (rensa skal, ladda om) högst en gång per så här lång tid. */
export const HARD_REFRESH_COOLDOWN_MS = 10 * 60_000;
/** Så länge väntar vi på att service workern hittar en ny version innan versionskollen tar över. */
export const SW_GRACE_MS = 10_000;
/**
 * Servern och webbappen byggs vid samma deploy men inte samma sekund (parallella bygg-steg): bygger skiljer sig normalt med minuter.
 * Servern räknas som nyare först när skillnaden är större än så här.
 */
export const SERVER_NEWER_TOLERANCE_MS = 30 * 60_000;
/** Appen som är äldre än så här mot servern anses "gammal": nödutgång (avregistrera service workern, ladda om). */
export const ANCIENT_MS = 7 * 24 * 60 * 60_000;

/** Skärmar där en ny version inte tas i bruk av sig själv: rundor, nivåtestet och böjningsträningen. */
export function isRoundRoute(path: string): boolean {
  return /^\/(runda|placering|bojning)(\/|$)/.test(path);
}

/** Skärmar där en sparad runda tas upp igen efter omladdning (lib/roundResume). Nivåtestet och böjningen sparar inte mitt i. */
export function isResumableRoute(path: string): boolean {
  return /^\/runda(\/|$)/.test(path);
}

export interface ActivateInput {
  /** Aktuell sökväg, till exempel `/` eller `/runda/choice`. */
  route: string;
  /** Appen visar en pågående runda (kan vara sant på fler skärmar än `route` avslöjar). */
  roundActive?: boolean;
  /** Ett fält har osparad text. */
  dirty: boolean;
  /** Hur länge appen låg i bakgrunden före denna återupptagning (0 när den inte just återupptogs). `Infinity` vid kallstart. */
  hiddenMs: number;
  /** När sidan senast laddades om för uppdatering (epoch ms), eller null. */
  lastReloadAt: number | null;
  now?: number;
}

/**
 * Får en väntande ny version tas i bruk (och sidan laddas om) nu?
 *  - Aldrig mitt i en omladdningsloop, och aldrig med osparad text.
 *  - Inte under en pågående runda, förrän rundan lämnas (nästa navigering) eller appen återupptas efter minst 30 sekunder:
 *    rundan sparas efter varje svar och tas upp igen. Nivåtestet och böjningen sparar inte, så de får vänta tills man lämnar dem.
 *  - Annars direkt.
 */
export function shouldActivateNow(i: ActivateInput): boolean {
  const now = i.now ?? Date.now();
  if (i.lastReloadAt != null && now - i.lastReloadAt < RELOAD_COOLDOWN_MS) return false;
  if (i.dirty) return false;
  const inRound = !!i.roundActive || isRoundRoute(i.route);
  if (!inRound) return true;
  if (isRoundRoute(i.route) && !isResumableRoute(i.route)) return false;
  return i.hiddenMs >= MIN_AWAY_FOR_CHECK_MS;
}

export type BuildVerdict = 'same' | 'server-newer' | 'ancient' | 'unknown';

/** Jämför webbappens byggtid med serverns (ISO-tider). `unknown` om någon saknas eller inte går att tolka. */
export function compareBuilds(client: string | null | undefined, server: string | null | undefined): { verdict: BuildVerdict; diffMs: number } {
  const c = client ? Date.parse(client) : NaN;
  const s = server ? Date.parse(server) : NaN;
  if (Number.isNaN(c) || Number.isNaN(s)) return { verdict: 'unknown', diffMs: 0 };
  const diffMs = s - c;
  if (diffMs > ANCIENT_MS) return { verdict: 'ancient', diffMs };
  if (diffMs > SERVER_NEWER_TOLERANCE_MS) return { verdict: 'server-newer', diffMs };
  return { verdict: 'same', diffMs };
}

export interface HardRefreshRecord {
  at: number;
  /** Serverns byggtid som vi rensade för. Är den oförändrad rensar vi inte igen (webblagret kan vara oförändrat trots nyare server). */
  serverBuild: string | null;
}

/** Ska skalet rensas och sidan laddas om? Högst en gång per 10 minuter och aldrig två gånger för samma serverbygge. */
export function shouldHardRefresh(i: { verdict: BuildVerdict; serverBuild: string | null; last: HardRefreshRecord | null; now?: number }): boolean {
  if (i.verdict !== 'server-newer' && i.verdict !== 'ancient') return false;
  const now = i.now ?? Date.now();
  if (i.last) {
    if (now - i.last.at < HARD_REFRESH_COOLDOWN_MS) return false;
    if (i.last.serverBuild === i.serverBuild) return false;
  }
  return true;
}

/** Har någon fält med osparad text? Fokuserat textfält som inte är tomt, eller något markerat `data-dirty`. */
export function domDirty(doc: { activeElement: unknown; querySelector(sel: string): unknown } | undefined): boolean {
  if (!doc) return false;
  try {
    if (doc.querySelector('[data-dirty="true"]')) return true;
    const a = doc.activeElement as { tagName?: string; type?: string; value?: string; isContentEditable?: boolean; textContent?: string } | null;
    if (!a || !a.tagName) return false;
    const tag = a.tagName.toUpperCase();
    if (tag === 'TEXTAREA') return (a.value ?? '').length > 0;
    if (tag === 'INPUT') {
      const t = (a.type ?? 'text').toLowerCase();
      if (['checkbox', 'radio', 'button', 'submit', 'range', 'color', 'file', 'reset', 'image'].includes(t)) return false;
      return (a.value ?? '').length > 0;
    }
    return !!a.isContentEditable && (a.textContent ?? '').length > 0;
  } catch {
    return false;
  }
}
