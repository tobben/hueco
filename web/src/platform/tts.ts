/**
 * Talsyntes (text till tal) med webbläsarens/telefonens inbyggda röster. Gratis och utan nyckel, och fungerar för varje mening
 * utan förgenererat ljud. Kvaliteten beror på enheten: iOS och Android har bra spanska röster, äldre datorer kan låta robotiga.
 */
export interface Tts {
  /** Finns talsyntes på den här enheten? */
  available(): boolean;
  /** Läser upp `text`. Returnerar false om det inte gick (blockerat tills användaren tryckt, ingen röst, fel). */
  speak(text: string, rate?: number): Promise<boolean>;
  stop(): void;
  onPlayingChange(fn: (playing: boolean) => void): () => void;
}

export interface VoiceLike {
  lang: string;
  name: string;
  localService?: boolean;
  default?: boolean;
}

/**
 * Väljer den bästa spanska rösten: helst es-ES (rikspanska), därefter andra spanska varianter. Bland jämbördiga väljs
 * lokala röster (fungerar offline) och röster som är markerade som förbättrade/naturliga. Ger undefined om ingen spanska finns,
 * och då får webbläsaren välja utifrån språket.
 */
export function pickSpanishVoice<T extends VoiceLike>(voices: readonly T[]): T | undefined {
  const score = (v: T): number => {
    const lang = v.lang.replace('_', '-').toLowerCase();
    if (!lang.startsWith('es')) return -1;
    let s = lang === 'es-es' ? 100 : lang === 'es' ? 60 : 50;
    if (v.localService) s += 5;
    if (/premium|enhanced|natural|neural/i.test(v.name)) s += 10;
    if (v.default) s += 1;
    return s;
  };
  let best: T | undefined;
  let bestScore = -1;
  for (const v of voices) {
    const sc = score(v);
    if (sc > bestScore) { best = v; bestScore = sc; }
  }
  return best;
}

interface UtteranceLike {
  text: string;
  lang: string;
  rate: number;
  voice: unknown;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((e: unknown) => void) | null;
}

export interface SynthLike {
  speak(u: never): void;
  cancel(): void;
  getVoices(): VoiceLike[];
}

export function createWebTts(
  getSynth: () => SynthLike | undefined = () => (globalThis as { speechSynthesis?: SynthLike }).speechSynthesis,
  makeUtterance: (text: string) => UtteranceLike = (text) => new (globalThis as unknown as { SpeechSynthesisUtterance: new (t: string) => UtteranceLike }).SpeechSynthesisUtterance(text),
): Tts {
  const listeners = new Set<(playing: boolean) => void>();
  const emit = (p: boolean) => listeners.forEach((l) => l(p));

  return {
    available() {
      try {
        return !!getSynth() && typeof (globalThis as { SpeechSynthesisUtterance?: unknown }).SpeechSynthesisUtterance !== 'undefined';
      } catch {
        return false;
      }
    },
    speak(text, rate = 1) {
      const synth = getSynth();
      if (!synth || !text.trim()) return Promise.resolve(false);
      return new Promise<boolean>((resolve) => {
        try {
          synth.cancel(); // avbryt det som läses just nu
          const u = makeUtterance(text);
          u.lang = 'es-ES';
          u.rate = rate;
          const voice = pickSpanishVoice(synth.getVoices());
          if (voice) { u.voice = voice; u.lang = voice.lang; }
          let settled = false;
          const settle = (ok: boolean) => { if (!settled) { settled = true; resolve(ok); } };
          u.onstart = () => { emit(true); settle(true); };
          u.onend = () => { emit(false); settle(true); };
          u.onerror = (e) => {
            emit(false);
            // "canceled"/"interrupted" betyder att något annat tog över (till exempel nästa kort): inget fel.
            const err = (e as { error?: string } | undefined)?.error;
            settle(err === 'canceled' || err === 'interrupted');
          };
          synth.speak(u as never);
        } catch {
          emit(false);
          resolve(false);
        }
      });
    },
    stop() {
      try { getSynth()?.cancel(); } catch { /* ignorera */ }
      emit(false);
    },
    onPlayingChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

export const tts: Tts = createWebTts();
