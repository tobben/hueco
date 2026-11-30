import { api } from '../api';
import { notifications, type Notifications } from '../platform';
import { flag } from './flags';
import type { Reminder } from './types';

/**
 * Daglig påminnelse (ADR 0013), klientsidan. Flödet måste följa iOS regler:
 *  1. push finns bara i en installerad hemskärmsapp (iOS 16.4+),
 *  2. tillståndsfrågan måste komma direkt ur ett tryck,
 *  3. prenumerationen skickas till servern först efter att tillstånd getts.
 */
export type ReminderUi =
  | 'hidden'          // flaggan av, eller servern har push avstängt
  | 'needs-install'   // iPhone/iPad i webbläsarflik: lägg på hemskärmen först
  | 'unsupported'     // webbläsaren saknar push
  | 'blocked'         // användaren har nekat i systeminställningarna
  | 'ready'           // kan slås på
  | 'on';

export function reminderUi(c: { flag: boolean; serverAvailable: boolean | undefined; needsInstall: boolean; supported: boolean; permission: string; enabled: boolean }): ReminderUi {
  if (!c.flag || c.serverAvailable === false) return 'hidden';
  if (c.needsInstall) return 'needs-install';
  if (!c.supported) return 'unsupported';
  if (c.permission === 'denied') return 'blocked';
  return c.enabled ? 'on' : 'ready';
}

export const remindersEnabled = (): boolean => flag('push');

export type EnableResult = 'enabled' | 'denied' | 'unsupported' | 'unavailable' | 'failed';

/**
 * Slår på påminnelsen. Anropas direkt ur ett tryck. Om något steg misslyckas ändras inget på servern, så att en halv
 * prenumeration aldrig ger påminnelser användaren inte bad om.
 */
export async function enableReminder(time: string, n: Notifications = notifications): Promise<EnableResult> {
  const state = await api.reminders();
  if (!state.pushAvailable || !state.vapidPublicKey) return 'unavailable';
  if (!n.supported()) return 'unsupported';
  const permission = await n.requestPermission();
  if (permission !== 'granted') return permission === 'unsupported' ? 'unsupported' : 'denied';
  const sub = await n.subscribe(state.vapidPublicKey);
  if (!sub) return 'failed';
  try {
    await api.subscribePush(sub);
    await api.saveReminder({ enabled: true, time, pausedUntil: null });
  } catch {
    return 'failed';
  }
  return 'enabled';
}

/** Slår av: tar bort prenumerationen på den här enheten och sparar valet. Avanmälan ska lyckas även utan nät för servern. */
export async function disableReminder(current: Reminder, n: Notifications = notifications): Promise<void> {
  const endpoint = await n.unsubscribe();
  if (endpoint) { try { await api.unsubscribePush(endpoint); } catch { /* servern rensar döda prenumerationer själv */ } }
  await api.saveReminder({ enabled: false, time: current.time, pausedUntil: current.pausedUntil });
}

/**
 * Vid appstart: förnyar enhetens prenumeration på servern (så att den inte städas bort som övergiven efter 90 dagar) och byter den om serverns
 * VAPID-nyckel ändrats. Gör ingenting utan flagga, utan påslagen påminnelse eller utan tillstånd, och sväljer alla fel: det här är underhåll i bakgrunden.
 */
export async function renewReminderSubscription(n: Notifications = notifications): Promise<void> {
  try {
    if (!remindersEnabled() || !n.supported() || n.permission() !== 'granted') return;
    const state = await api.reminders();
    if (!state.pushAvailable || !state.vapidPublicKey || !state.enabled) return;
    const before = await n.currentSubscription();
    const sub = await n.subscribe(state.vapidPublicKey);
    if (!sub) return;
    await api.subscribePush(sub);
    if (before && before.endpoint !== sub.endpoint) { try { await api.unsubscribePush(before.endpoint); } catch { /* städas av servern */ } }
  } catch { /* ignorera */ }
}
