/**
 * Haptik (lätt vibration vid rätt/fel). Safari på iOS saknar `navigator.vibrate`, så på webben på iPhone är detta ett tyst
 * no-op; i Capacitor-skalet används pluginet `Haptics` (iOS taptic engine) om det finns. Anropa aldrig något annat än
 * `haptics.*` från skärmarna, så räcker det att byta implementation här när Capacitor kommer.
 */
export type HapticKind = 'tap' | 'success' | 'error';

interface CapacitorHaptics {
  impact?: (o: { style: 'LIGHT' | 'MEDIUM' | 'HEAVY' }) => Promise<void>;
  notification?: (o: { type: 'SUCCESS' | 'WARNING' | 'ERROR' }) => Promise<void>;
}

export interface Haptics {
  supported(): boolean;
  fire(kind: HapticKind): void;
}

const PATTERN: Record<HapticKind, number | number[]> = { tap: 8, success: [10, 40, 10], error: [30, 50, 30] };

export const haptics: Haptics = {
  supported() {
    const g = globalThis as { Capacitor?: { Plugins?: { Haptics?: unknown } }; navigator?: { vibrate?: unknown } };
    return !!g.Capacitor?.Plugins?.Haptics || typeof g.navigator?.vibrate === 'function';
  },
  fire(kind) {
    try {
      const g = globalThis as { Capacitor?: { Plugins?: { Haptics?: CapacitorHaptics } }; navigator?: { vibrate?: (p: number | number[]) => boolean } };
      const cap = g.Capacitor?.Plugins?.Haptics;
      if (cap) {
        if (kind === 'tap') void cap.impact?.({ style: 'LIGHT' })?.catch?.(() => undefined);
        else void cap.notification?.({ type: kind === 'success' ? 'SUCCESS' : 'ERROR' })?.catch?.(() => undefined);
        return;
      }
      g.navigator?.vibrate?.(PATTERN[kind]);
    } catch {
      /* haptik är aldrig kritiskt */
    }
  }
};
