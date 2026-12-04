import { resolveUrl } from '../api';
import { player, tts } from '../platform';
import { applyLocalDialect } from './dialect';
import { getSettings } from './settings';

/** Spelstatus från både ljudfiler och talsyntes. */
export function onPlayingChange(fn: (p: boolean) => void): () => void {
  const offs = [player.onPlayingChange(fn), tts.onPlayingChange(fn)];
  return () => offs.forEach((off) => off());
}

/** Det som behövs för att spela upp ett kort: en ljudfil, eller meningens text som talsyntesen kan läsa. */
export interface Playable {
  audioUrl: string | null;
  before: string;
  answer: string;
  after: string;
}

/**
 * Spelar upp meningen: ljudfilen om det finns en, annars läses meningen upp av enhetens talsyntes (gratis, för alla meningar).
 * Returnerar false om det inte gick (ljud av, autoplay blockerat, ingen fil och ingen röst).
 */
export async function playCard(card: Playable, rate = 1): Promise<boolean> {
  if (!soundOn()) return false;
  if (card.audioUrl) return player.play(resolveUrl(card.audioUrl), rate);
  if (tts.available()) { applyLocalDialect(); return tts.speak(`${card.before}${card.answer}${card.after}`, rate); }
  return false;
}

/** Är ljud påslaget i inställningarna? */
export function soundOn(): boolean {
  return getSettings().sound;
}

/** Kan enheten läsa upp meningar själv? Då behöver lyssningsläget inte förgenererat ljud. */
export function canSpeak(): boolean {
  return soundOn() && tts.available();
}

/** Visa ljudknappar bara när ljud är på OCH kortet kan spelas: det har en ljudfil, eller enheten kan läsa upp det. */
export function hasAudio(card: { audioUrl: string | null }): boolean {
  return soundOn() && (!!card.audioUrl || tts.available());
}

export function stop() {
  player.stop();
  tts.stop();
}
