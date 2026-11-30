/**
 * Haptik. Webben har bara `navigator.vibrate`, som iOS (Safari och hemskärms-PWA) saknar helt: där är allt här en no-op, och det
 * är helt rätt (ingen reservljud, ingen skenbar återkoppling). Under Capacitor används pluginet `@capacitor/haptics` när det finns
 * (`Capacitor.Plugins.Haptics`), så att kopplingen sker utan att anropande kod ändras. På Android-webben används korta vibrationer.
 * Reducerad rörelse (prefers-reduced-motion) stänger av all haptik.
 */
export type ImpactStyle = 'light' | 'medium' | 'heavy';
export type NotificationKind = 'success' | 'warning' | 'error';

export interface Haptics {
  /** Kort tryck, till exempel när ett alternativ väljs. */
  impact(style?: ImpactStyle): void;
  /** Utfall: rätt, nästan rätt eller fel. */
  notification(kind: NotificationKind): void;
  /** Mycket lätt "klick" vid val i en lista eller en brytare. */
  selection(): void;
  /** Går det att ge haptik alls på den här enheten just nu? */
  readonly supported: boolean;
}

/** Det av Capacitor Haptics som används (se https://capacitorjs.com/docs/apis/haptics). */
interface CapHaptics {
  impact?: (o: { style: 'LIGHT' | 'MEDIUM' | 'HEAVY' }) => Promise<void> | void;
  notification?: (o: { type: 'SUCCESS' | 'WARNING' | 'ERROR' }) => Promise<void> | void;
  selectionChanged?: () => Promise<void> | void;
}

export interface HapticsEnv {
  capacitor?: { getPlatform?: () => string; Plugins?: { Haptics?: CapHaptics } };
  vibrate?: (pattern: number | number[]) => boolean;
  /** Användaren har bett om reducerad rörelse. */
  reducedMotion?: () => boolean;
  /** iOS-webben (Safari/PWA): saknar vibrate, och ska aldrig få en reserv. */
  iosWeb?: boolean;
}

const VIBRATE: Record<string, number | number[]> = {
  light: 8, medium: 15, heavy: 25, selection: 5, success: [10, 40, 10], warning: [20, 50, 20], error: [40, 40, 40]
};

export function createHaptics(env: HapticsEnv | (() => HapticsEnv)): Haptics {
  const get = () => (typeof env === 'function' ? env() : env);
  const parts = () => {
    const e = get();
    const native = e.capacitor?.getPlatform?.();
    const cap = native && native !== 'web' ? e.capacitor?.Plugins?.Haptics : undefined;
    const vib = !cap && !e.iosWeb && typeof e.vibrate === 'function' ? e.vibrate : undefined;
    return { cap, vib, on: !(e.reducedMotion?.() ?? false) };
  };
  const swallow = (r: unknown) => { if (r && typeof (r as Promise<void>).catch === 'function') (r as Promise<void>).catch(() => undefined); };
  return {
    get supported() { const p = parts(); return p.on && !!(p.cap || p.vib); },
    impact(style = 'light') {
      const p = parts();
      if (!p.on) return;
      try {
        if (p.cap?.impact) swallow(p.cap.impact({ style: style.toUpperCase() as 'LIGHT' | 'MEDIUM' | 'HEAVY' }));
        else p.vib?.(VIBRATE[style]);
      } catch { /* haptik är aldrig kritisk */ }
    },
    notification(kind) {
      const p = parts();
      if (!p.on) return;
      try {
        if (p.cap?.notification) swallow(p.cap.notification({ type: kind.toUpperCase() as 'SUCCESS' | 'WARNING' | 'ERROR' }));
        else p.vib?.(VIBRATE[kind]);
      } catch { /* se ovan */ }
    },
    selection() {
      const p = parts();
      if (!p.on) return;
      try {
        if (p.cap?.selectionChanged) swallow(p.cap.selectionChanged());
        else p.vib?.(VIBRATE.selection);
      } catch { /* se ovan */ }
    }
  };
}

function webEnv(): HapticsEnv {
  const g = globalThis as {
    Capacitor?: HapticsEnv['capacitor']; navigator?: Navigator;
    matchMedia?: (q: string) => { matches: boolean };
  };
  const nav = g.navigator;
  const ua = nav?.userAgent ?? '';
  const iosWeb = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (nav?.maxTouchPoints ?? 0) > 1);
  return {
    capacitor: g.Capacitor,
    vibrate: nav && typeof nav.vibrate === 'function' ? nav.vibrate.bind(nav) : undefined,
    reducedMotion: () => g.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
    iosWeb
  };
}

/** Appens haptik: no-op på iOS-webben, vibration på Android-webben, Capacitor Haptics i den paketerade appen. */
export const haptics: Haptics = createHaptics(webEnv);
