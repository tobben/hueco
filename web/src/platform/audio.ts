import { audioGate, SILENT_WAV, type AudioGate } from './audioGate';

/**
 * Ljuduppspelning. Webbimplementation med ett delat `Audio`-element.
 *
 * Varför HTMLAudio och inte WebAudio: på iOS tystas WebAudio av ringsignalsknappen (tysta-läget) medan HTMLAudio inte gör det,
 * och ett HTMLAudio-element som låsts upp av en gest kan återanvändas för nästa kort utan ny gest. Elementet återanvänds därför
 * och låses upp (tyst) vid första trycket via `audioGate`.
 */
export interface AudioPlayer {
  /** Spelar `src`. Returnerar false om det inte gick (autoplay blockerat, ingen fil). */
  play(src: string, rate?: number): Promise<boolean>;
  stop(): void;
  onPlayingChange(fn: (playing: boolean) => void): () => void;
}

export function createWebAudioPlayer(gate: AudioGate = audioGate): AudioPlayer {
  let el: HTMLAudioElement | null = null;
  const listeners = new Set<(playing: boolean) => void>();
  let unlocking = false; // den tysta upplåsningen ska inte synas som uppspelning
  const emit = (p: boolean) => { if (!unlocking) listeners.forEach((l) => l(p)); };

  function audio(): HTMLAudioElement {
    if (!el) {
      el = new Audio();
      el.preload = 'auto';
      (el as HTMLAudioElement & { playsInline?: boolean }).playsInline = true; // iOS: spela inte i helskärm
      el.addEventListener('play', () => emit(true));
      el.addEventListener('pause', () => { emit(false); gate.setPlaybackSession(false); });
      el.addEventListener('ended', () => { emit(false); gate.setPlaybackSession(false); });
    }
    return el;
  }

  // Första gesten: spela en tyst ljudfil på det delade elementet så att iOS tillåter senare uppspelningar utan ny gest.
  gate.registerUnlocker(async () => {
    const a = audio();
    if (!a.paused || a.src) return; // används redan
    unlocking = true;
    a.src = SILENT_WAV;
    a.volume = 0;
    try { await a.play(); } catch { /* ingen låsning möjlig */ }
    a.pause();
    a.volume = 1;
    a.removeAttribute('src');
    a.load();
    setTimeout(() => { unlocking = false; }, 150);
  });

  return {
    async play(src, rate = 1) {
      if (!gate.unlocked()) return false; // ingen autouppspelning före första gesten
      const a = audio();
      gate.setPlaybackSession(true);
      if (a.src !== src) a.src = src;
      try { a.currentTime = 0; } catch { /* metadata inte laddad än */ }
      a.playbackRate = rate;
      try {
        await a.play();
        return true;
      } catch {
        gate.setPlaybackSession(false);
        return false;
      }
    },
    stop() {
      el?.pause();
    },
    onPlayingChange(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    }
  };
}

export const player: AudioPlayer = createWebAudioPlayer();
