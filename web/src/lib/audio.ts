import { resolveUrl } from '../api';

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

export function onPlayingChange(fn: (p: boolean) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Spelar upp en mening. Returnerar false om det inte gick (autoplay blockerat, ingen fil). */
export async function play(url: string | null, rate = 1): Promise<boolean> {
  if (!url) return false;
  const a = audio();
  const src = resolveUrl(url);
  if (a.src !== src) a.src = src;
  a.currentTime = 0;
  a.playbackRate = rate;
  try {
    await a.play();
    return true;
  } catch {
    return false;
  }
}

export function stop() {
  el?.pause();
}
