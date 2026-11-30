/**
 * Ljud-grind för iOS. Safari spelar inget ljud (HTMLAudio, WebAudio eller speechSynthesis) förrän en användargest har
 * "låst upp" ljudet, och tysta-läget/ringsignalsknappen stänger av WebAudio men inte HTMLAudio. Här finns:
 *  - `install()`: lyssnar på första trycket och låser upp allt som går (AudioContext, ett tyst HTMLAudio, en tom uppläsning),
 *  - `unlocked()`: har en gest skett? Appen försöker inte spela automatiskt före det (det skulle bara ge ett tyst fel),
 *  - `setPlaybackSession()`: ber iOS 16.4+ att behandla ljudet som uppspelning (hörs trots tysta-läget).
 * Allt är valfritt och ljud är av om användaren inte slagit på det; inget här spelar något hörbart.
 */

/** En enda sample tystnad som WAV: tillräckligt för att låsa upp ett HTMLAudio-element på iOS. */
export const SILENT_WAV =
  'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';

export interface AudioSessionLike { type?: string }

export interface GateDeps {
  /** Har sidan redan haft användaraktivering (navigator.userActivation)? */
  hasBeenActive?: () => boolean;
  /** Finns det ens en webbläsare? I Node (tester, SSR) är grinden alltid öppen. */
  isBrowser: boolean;
  audioSession?: () => AudioSessionLike | undefined;
  makeContext?: () => { state: string; resume(): Promise<void>; createBuffer(c: number, n: number, r: number): unknown; createBufferSource(): { buffer: unknown; connect(d: unknown): void; start(t?: number): void }; destination: unknown } | undefined;
  speakSilent?: () => void;
  unlockElement?: () => Promise<void> | void;
  addGestureListeners?: (fn: () => void) => () => void;
}

export interface AudioGate {
  install(): void;
  unlocked(): boolean;
  /** Kör upplåsningen nu (anropas från en gest). Idempotent. */
  unlock(): Promise<void>;
  onChange(fn: () => void): () => void;
  /** 'playback' medan vi spelar (hörs trots tysta-läget), annars 'auto' (ljudet respekterar tysta-läget och släpper musiken). */
  setPlaybackSession(active: boolean): void;
  /** Registrera det som ska låsas upp vid första gesten, till exempel spelarens ljudelement. */
  registerUnlocker(fn: () => Promise<void> | void): void;
}

export function createAudioGate(deps: GateDeps): AudioGate {
  let open = !deps.isBrowser;
  let installed = false;
  let ctx: ReturnType<NonNullable<GateDeps['makeContext']>> | undefined;
  const unlockers: Array<() => Promise<void> | void> = [];
  if (deps.unlockElement) unlockers.push(deps.unlockElement);
  const listeners = new Set<() => void>();
  let inflight: Promise<void> | null = null;

  async function run() {
    // Gesten har skett: grinden öppnas direkt (inte efter de asynkrona stegen), så att en uppläsning som startas av samma tryck inte nekas.
    if (!open) { open = true; listeners.forEach((l) => l()); }
    // Allt är bäst-möjligt: ett fel i ett steg får inte hindra de andra.
    try {
      ctx ??= deps.makeContext?.();
      if (ctx) {
        if (ctx.state === 'suspended') await ctx.resume();
        const src = ctx.createBufferSource();
        src.buffer = ctx.createBuffer(1, 1, 22050);
        src.connect(ctx.destination);
        src.start(0);
      }
    } catch { /* ingen WebAudio */ }
    try { deps.speakSilent?.(); } catch { /* ingen talsyntes */ }
    for (const u of unlockers) { try { await u(); } catch { /* ignorera */ } }
  }

  const gate: AudioGate = {
    install() {
      if (installed || !deps.isBrowser) return;
      installed = true;
      if (deps.hasBeenActive?.()) open = true;
      const off = deps.addGestureListeners?.(() => { void gate.unlock(); off?.(); });
    },
    unlocked: () => open,
    unlock() {
      inflight ??= run().finally(() => { inflight = null; });
      return inflight;
    },
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    setPlaybackSession(active) {
      try {
        const s = deps.audioSession?.();
        if (s) s.type = active ? 'playback' : 'auto';
      } catch { /* äldre iOS */ }
    },
    registerUnlocker(fn) {
      unlockers.push(fn);
    }
  };
  return gate;
}

function browserDeps(): GateDeps {
  const isBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';
  if (!isBrowser) return { isBrowser };
  const g = globalThis as unknown as {
    navigator?: { userActivation?: { hasBeenActive?: boolean }; audioSession?: AudioSessionLike };
    AudioContext?: new () => NonNullable<ReturnType<NonNullable<GateDeps['makeContext']>>>;
    webkitAudioContext?: new () => NonNullable<ReturnType<NonNullable<GateDeps['makeContext']>>>;
    speechSynthesis?: { speak(u: unknown): void };
    SpeechSynthesisUtterance?: new (t: string) => { volume: number };
  };
  return {
    isBrowser,
    // Android/Chrome: användaraktivering räcker. Safari har ingen tillförlitlig motsvarighet för ljud och använder egen upplåsning.
    hasBeenActive: () => false,
    audioSession: () => g.navigator?.audioSession,
    makeContext: () => {
      const C = g.AudioContext ?? g.webkitAudioContext;
      return C ? new C() : undefined;
    },
    speakSilent: () => {
      if (!g.speechSynthesis || !g.SpeechSynthesisUtterance) return;
      const u = new g.SpeechSynthesisUtterance(' ');
      u.volume = 0;
      g.speechSynthesis.speak(u);
    },
    addGestureListeners: (fn) => {
      // `touchend`/`click` räknas som gest på iOS; `touchstart` gör det inte. `pointerdown` räcker inte på äldre Safari.
      const events = ['touchend', 'click', 'keydown', 'pointerup'] as const;
      const handler = () => { fn(); events.forEach((e) => document.removeEventListener(e, handler, true)); };
      events.forEach((e) => document.addEventListener(e, handler, { capture: true, passive: true }));
      return () => events.forEach((e) => document.removeEventListener(e, handler, true));
    }
  };
}

export const audioGate: AudioGate = createAudioGate(browserDeps());
