import { useEffect, useState } from 'react';
import { api } from '../api';
import { flag } from './flags';
import { kv } from '../platform';
import type { Stats } from './types';

/**
 * Frivilliga donationer (S2). Servern exponerar en https-adress i den anonyma `GET /about` (`supportUrl`, null = av). Allt här följer
 * regeln "visa aldrig om adressen saknas": ingen spårning, ingen räknare, ingen blockerande dialog.
 */
export interface Support { url: string; label: string }

export const DEFAULT_SUPPORT_LABEL = 'Stötta Hueco';

/** Den som avfärdat raden på Hem har gjort det för den här enheten för alltid. */
export const SUPPORT_DISMISS_KEY = 'hueco.support.dismissed';
/** Hem-raden visas först när kontot är minst så här gammalt och användaren övat minst så här många av de senaste 30 dagarna som statistiken visar. */
export const SUPPORT_MIN_ACCOUNT_DAYS = 14;
export const SUPPORT_MIN_PRACTICE_DAYS = 10;

/** Svaret från /about som en Support, eller null när funktionen är av. Ett värde som inte är https avvisas även här (försvar på djupet). */
export function supportOf(about: { supportUrl?: string | null; supportLabel?: string | null } | null | undefined): Support | null {
  const url = about?.supportUrl?.trim();
  if (!url || url.length > 300 || !/^https:\/\/[^\s"<>]+$/i.test(url)) return null;
  return { url, label: about?.supportLabel?.trim() || DEFAULT_SUPPORT_LABEL };
}

/** Hela dagar sedan kontot skapades (0 när datumet saknas eller är ogiltigt, så att raden hellre uteblir). */
export function accountAgeDays(createdAt: string | null | undefined, now: number = Date.now()): number {
  const t = createdAt ? Date.parse(createdAt) : NaN;
  return Number.isFinite(t) ? Math.max(0, Math.floor((now - t) / 864e5)) : 0;
}

/** Antal dagar med minst ett svar bland de senaste 30 som statistiken visar. */
export function practiceDays(perDay: readonly { count: number }[] | undefined): number {
  return (perDay ?? []).filter((d) => d.count > 0).length;
}

export interface NudgeInput {
  support: Support | null;
  createdAt: string | null | undefined;
  stats: Pick<Stats, 'points' | 'streak' | 'learnedLemmas' | 'today' | 'perDay'> | null;
  dismissed: boolean;
  now?: number;
}

/**
 * Synlighetsregeln för den diskreta raden på Hem: bara när servern har en adress, raden inte avfärdats på enheten, första rundan är gjord
 * (aldrig i förstagångsläget), kontot är minst 14 dagar gammalt och användaren övat minst 10 dagar.
 */
export function shouldShowSupportNudge({ support, createdAt, stats, dismissed, now }: NudgeInput): boolean {
  if (!support || dismissed || !stats) return false;
  const firstRun = stats.points.total === 0 && stats.streak === 0 && stats.learnedLemmas === 0 && stats.today.reviewed === 0;
  if (firstRun) return false;
  return accountAgeDays(createdAt, now) >= SUPPORT_MIN_ACCOUNT_DAYS && practiceDays(stats.perDay) >= SUPPORT_MIN_PRACTICE_DAYS;
}

export function isSupportDismissed(): boolean {
  try { return kv.get(SUPPORT_DISMISS_KEY) === '1'; } catch { return false; }
}
export function dismissSupport(): void {
  try { kv.set(SUPPORT_DISMISS_KEY, '1'); } catch { /* utan lagring visas raden igen nästa gång: acceptabelt */ }
}
/** Den lätta funktionsflaggan för Hem-raden (på som standard; `hueco.flag.supportNudge = 0` eller VITE_FEATURE_SUPPORTNUDGE=false stänger av den). */
export const supportNudgeEnabled = () => flag('supportNudge');

let cached: Support | null | undefined;
let inflight: Promise<Support | null> | null = null;

/** Hämtar /about en gång per sidladdning och delar svaret mellan skärmarna. Misslyckas hämtningen visas ingenting och nästa montering försöker igen. */
function loadSupport(): Promise<Support | null> {
  inflight ??= api.about()
    .then((a) => { cached = supportOf(a); return cached; })
    .catch(() => null)
    .finally(() => { inflight = null; });
  return inflight;
}

/** `undefined` medan svaret hämtas, `null` när funktionen är av (eller servern inte svarat), annars adressen och knapptexten. */
export function useSupport(): Support | null | undefined {
  const [s, setS] = useState<Support | null | undefined>(cached);
  useEffect(() => {
    if (cached !== undefined) { setS(cached); return; }
    let live = true;
    void loadSupport().then((v) => { if (live) setS(v); });
    return () => { live = false; };
  }, []);
  return s;
}

/** Bara för tester: rensar det delade svaret. */
export function resetSupportCache(): void { cached = undefined; inflight = null; }
