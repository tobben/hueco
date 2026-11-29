/** Ljuduppspelning. Webbimplementation med ett delat `Audio`-element. */
export interface AudioPlayer {
  /** Spelar `src`. Returnerar false om det inte gick (autoplay blockerat, ingen fil). */
  play(src: string, rate?: number): Promise<boolean>;
  stop(): void;
  onPlayingChange(fn: (playing: boolean) => void): () => void;
}

export function createWebAudioPlayer(): AudioPlayer {
  let el: HTMLAudioElement | null = null;
  const listeners = new Set<(playing: boolean) => void>();

  function audio(): HTMLAudioElement {
    if (!el) {
      el = new Audio();
      el.preload = 'auto';
      el.addEventListener('play', () => listeners.forEach((l) => l(true)));
      el.addEventListener('pause', () => listeners.forEach((l) => l(false)));
      el.addEventListener('ended', () => listeners.forEach((l) => l(false)));
    }
    return el;
  }

  return {
    async play(src, rate = 1) {
      const a = audio();
      if (a.src !== src) a.src = src;
      a.currentTime = 0;
      a.playbackRate = rate;
      try {
        await a.play();
        return true;
      } catch {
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
