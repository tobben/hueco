import { useEffect, useState, useSyncExternalStore } from 'react';
import { isStandalone, isTouchMac, persistence, platformName, storageHealth, userAgent, type StorageHealth } from '../platform';

/**
 * Hur väl skyddas användarens lokala data? Ren logik (testbar), plus hooks för skärmarna.
 *  - `protected`: installerad eller beständig lagring beviljad. Webbläsaren rensar inte.
 *  - `ios-at-risk`: iPhone/iPad i en webbläsarflik. Safari rensar data efter ~7 dagar utan besök; hemskärmen skyddar.
 *  - `at-risk`: annan webbläsare utan beständig lagring (kan rensas vid lågt lagringsutrymme).
 */
export type Protection = 'protected' | 'ios-at-risk' | 'at-risk';

export function protectionLevel(c: { ios: boolean; standalone: boolean; native: boolean; persisted: boolean }): Protection {
  if (c.native || c.standalone || c.persisted) return 'protected';
  return c.ios ? 'ios-at-risk' : 'at-risk';
}

/** Varning när lagringen inte tar emot något varaktigt (privat läge, full). Null om allt är som det ska. */
export function storageWarning(h: StorageHealth): 'queue' | 'settings' | null {
  if (!h.asyncDurable) return 'queue';
  if (!h.kvDurable) return 'settings';
  return null;
}

export function useStorageHealth(): StorageHealth {
  return useSyncExternalStore(storageHealth.onChange, storageHealth.get, storageHealth.get);
}

export function useProtection(): { level: Protection; ios: boolean; standalone: boolean } {
  const [persisted, setPersisted] = useState(false);
  useEffect(() => { void persistence.isPersisted().then(setPersisted); }, []);
  const ios = /iPhone|iPad|iPod/.test(userAgent()) || isTouchMac();
  const standalone = isStandalone();
  return { level: protectionLevel({ ios, standalone, native: platformName() !== 'web', persisted }), ios, standalone };
}
