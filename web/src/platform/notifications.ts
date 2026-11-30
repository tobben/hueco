import { isStandalone, platformName } from './env';
import { isTouchMac, userAgent } from './install';

export type PermissionResult = 'granted' | 'denied' | 'unsupported';

/** Det servern behöver för att skicka webbpush (RFC 8030/8291). Samma form som `PUT /push/subscription`. */
export interface PushSubscriptionData {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/**
 * Push och notiser (ADR 0013). Webbpush först; på iOS kräver det 16.4+ och att appen ligger på hemskärmen (en vanlig Safari-flik
 * har inget `PushManager`). I Capacitor byts implementationen mot APNs-pluginet bakom samma gränssnitt.
 */
export interface Notifications {
  /** Kan den här miljön ta emot push alls (API:erna finns)? */
  supported(): boolean;
  /** iPhone/iPad i webbläsarflik: push går först efter att appen lagts på hemskärmen. */
  needsInstall(): boolean;
  permission(): PermissionResult | 'default';
  /** Måste anropas direkt från ett tryck (iOS kräver gest). */
  requestPermission(): Promise<PermissionResult>;
  /** Prenumererar hos push-tjänsten. `vapidPublicKey` är serverns publika VAPID-nyckel (base64url). Null om det inte gick. */
  subscribe(vapidPublicKey: string): Promise<PushSubscriptionData | null>;
  currentSubscription(): Promise<PushSubscriptionData | null>;
  /** Avslutar prenumerationen i webbläsaren och returnerar dess endpoint (så att servern kan glömma den), eller null. */
  unsubscribe(): Promise<string | null>;
}

interface PushSubscriptionLike {
  endpoint: string;
  /** Nyckeln prenumerationen skapades med. Saknas i äldre webbläsare. */
  options?: { applicationServerKey?: ArrayBuffer | null };
  toJSON(): { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
  unsubscribe(): Promise<boolean>;
}
interface RegistrationLike {
  pushManager?: {
    getSubscription(): Promise<PushSubscriptionLike | null>;
    subscribe(o: { userVisibleOnly: boolean; applicationServerKey: BufferSource }): Promise<PushSubscriptionLike>;
  };
}

export interface NotificationsDeps {
  hasServiceWorker: () => boolean;
  hasPushManager: () => boolean;
  permission: () => PermissionResult | 'default' | undefined;
  request: () => Promise<string>;
  registration: () => Promise<RegistrationLike | undefined>;
  isIos: () => boolean;
  standalone: () => boolean;
  native: () => boolean;
}

/** base64url -> Uint8Array, som `applicationServerKey` kräver. */
export function urlBase64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Är prenumerationen skapad med just den här VAPID-nyckeln? Okänt (nyckeln går inte att läsa) räknas som ja. */
function sameKey(sub: PushSubscriptionLike, vapidPublicKey: string): boolean {
  const have = sub.options?.applicationServerKey;
  if (!have) return true;
  const key = urlBase64ToBytes(vapidPublicKey);
  const a = new Uint8Array(have);
  return a.length === key.length && a.every((v, i) => v === key[i]);
}

function toData(sub: PushSubscriptionLike | null): PushSubscriptionData | null {
  if (!sub) return null;
  const j = sub.toJSON();
  if (!j.endpoint || !j.keys?.p256dh || !j.keys.auth) return null;
  return { endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth };
}

export function createNotifications(d: NotificationsDeps): Notifications {
  const self: Notifications = {
    supported: () => !d.native() && d.hasServiceWorker() && d.hasPushManager() && d.permission() !== undefined,
    needsInstall: () => d.isIos() && !d.standalone() && !d.native(),
    permission: () => d.permission() ?? 'unsupported',
    async requestPermission() {
      if (!self.supported()) return 'unsupported';
      try {
        return (await d.request()) === 'granted' ? 'granted' : 'denied';
      } catch {
        return 'denied';
      }
    },
    async subscribe(vapidPublicKey) {
      if (!self.supported() || d.permission() !== 'granted') return null;
      try {
        const reg = await d.registration();
        const pm = reg?.pushManager;
        if (!pm) return null;
        let existing = await pm.getSubscription();
        // Serverns VAPID-nyckel har bytts: en gammal prenumeration går inte att skicka till (403) och en ny kan inte skapas medan den finns.
        if (existing && !sameKey(existing, vapidPublicKey)) { await existing.unsubscribe(); existing = null; }
        return toData(existing ?? (await pm.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToBytes(vapidPublicKey) })));
      } catch {
        return null;
      }
    },
    async currentSubscription() {
      try {
        return toData((await (await d.registration())?.pushManager?.getSubscription()) ?? null);
      } catch {
        return null;
      }
    },
    async unsubscribe() {
      try {
        const sub = await (await d.registration())?.pushManager?.getSubscription();
        if (!sub) return null;
        const endpoint = sub.endpoint;
        await sub.unsubscribe();
        return endpoint;
      } catch {
        return null;
      }
    }
  };
  return self;
}

export const notifications: Notifications = createNotifications({
  hasServiceWorker: () => typeof navigator !== 'undefined' && 'serviceWorker' in navigator,
  hasPushManager: () => typeof window !== 'undefined' && 'PushManager' in window,
  permission: () => (typeof Notification === 'undefined' ? undefined : (Notification.permission as PermissionResult | 'default')),
  request: () => Notification.requestPermission(),
  registration: async () => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return undefined;
    return (await navigator.serviceWorker.ready) as unknown as RegistrationLike;
  },
  isIos: () => /iPhone|iPad|iPod/.test(userAgent()) || isTouchMac(),
  standalone: isStandalone,
  native: () => platformName() !== 'web'
});
