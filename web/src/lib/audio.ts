import { resolveUrl } from '../api';
import { player } from '../platform';
import { getSettings } from './settings';

export function onPlayingChange(fn: (p: boolean) => void): () => void {
  return player.onPlayingChange(fn);
}

/** Spelar upp en mening. Returnerar false om det inte gick (ljud av, autoplay blockerat, ingen fil). */
export async function play(url: string | null, rate = 1): Promise<boolean> {
  if (!url || !soundOn()) return false;
  return player.play(resolveUrl(url), rate);
}

/** Är ljud påslaget i inställningarna? */
export function soundOn(): boolean {
  return getSettings().sound;
}

/** Visa ljudknappar bara när ljud är på OCH kortet har en ljudfil. */
export function hasAudio(card: { audioUrl: string | null }): boolean {
  return soundOn() && !!card.audioUrl;
}

export function stop() {
  player.stop();
}
