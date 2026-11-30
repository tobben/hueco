import { audioGate, type AudioGate } from './audioGate';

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

/** iOS levererar "nyhetsröster" (Eddy, Flo, Grandma ...) även på spanska: de är skämtröster och aldrig rätt val. */
const NOVELTY = /^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Eddy|Flo|Fred|Good News|Grandma|Grandpa|Jester|Junior|Kathy|Organ|Ralph|Reed|Rocko|Sandy|Shelley|Superstar|Trinoids|Whisper|Wobble|Zarvox)\b/i;

/**
 * Väljer den bästa spanska rösten: helst es-ES (rikspanska), därefter andra spanska varianter. Bland jämbördiga väljs
 * röster av högre kvalitet: Premium före Enhanced före Siri/naturliga, och lokala röster (fungerar offline) före nätröster.
 * Nyhetsröster på iOS undviks. Ger undefined om ingen spanska finns, och då får webbläsaren välja utifrån språket.
 * Kvalitetsbonusen (högst 30) är mindre än skillnaden mellan es-ES och en annan variant (40+), så rikspanska vinner alltid,
 * men en Premium-röst slår en vanlig röst i samma variant.
 */
export function pickSpanishVoice<T extends VoiceLike>(voices: readonly T[]): T | undefined {
  const score = (v: T): number => {
    const lang = v.lang.replace('_', '-').toLowerCase();
    if (!lang.startsWith('es')) return -1;
    if (NOVELTY.test(v.name.trim())) return -1;
    let s = lang === 'es-es' ? 100 : lang === 'es' ? 60 : 50;
    if (/premium/i.test(v.name)) s += 30;
    else if (/enhanced|mejorad/i.test(v.name)) s += 20;
    else if (/siri/i.test(v.name)) s += 18;
    else if (/natural|neural/i.test(v.name)) s += 15;
    if (v.localService) s += 5;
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
  /** Röster laddas asynkront på iOS och Chrome: `voiceschanged` meddelar när listan fyllts. */
  addEventListener?(type: 'voiceschanged', fn: () => void): void;
  removeEventListener?(type: 'voiceschanged', fn: () => void): void;
}

/** Så länge en uppläsning väntar på att röstlistan ska laddas (första uppläsningen på iOS). */
export const VOICES_WAIT_MS = 1200;

/** Om uppläsningen inte startat efter så här länge (iOS kan tappa en uppläsning tyst) ger vi upp i stället för att hänga. */
export const START_TIMEOUT_MS = 6000;

export function createWebTts(
  getSynth: () => SynthLike | undefined = () => (globalThis as { speechSynthesis?: SynthLike }).speechSynthesis,
  makeUtterance: (text: string) => UtteranceLike = (text) => new (globalThis as unknown as { SpeechSynthesisUtterance: new (t: string) => UtteranceLike }).SpeechSynthesisUtterance(text),
  gate: AudioGate = audioGate,
): Tts {
  const listeners = new Set<(playing: boolean) => void>();
  const emit = (p: boolean) => listeners.forEach((l) => l(p));
  /** Håller en referens så att yttrandet inte städas bort av skräpinsamlingen före `onend` (Safari/Chrome-bugg). */
  let current: UtteranceLike | null = null;
  /** Ökas av varje uppläsning och av `stop`, så att en uppläsning som väntar på röster inte startar efter att den avbrutits. */
  let generation = 0;

  /** Röstlistan är tom tills `voiceschanged` (iOS, Chrome). Väntar en kort stund om den är tom och händelsen stöds. */
  function voicesReady(synth: SynthLike): Promise<VoiceLike[]> | VoiceLike[] {
    const now = synth.getVoices();
    if (now.length || !synth.addEventListener) return now;
    return new Promise<VoiceLike[]>((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const done = () => { clearTimeout(timer); synth.removeEventListener?.('voiceschanged', done); resolve(synth.getVoices()); };
      synth.addEventListener!('voiceschanged', done);
      timer = setTimeout(done, VOICES_WAIT_MS);
    });
  }

  function say(synth: SynthLike, text: string, rate: number, voices: VoiceLike[]): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      try {
        synth.cancel(); // avbryt det som läses just nu
        gate.setPlaybackSession(true);
        const u = makeUtterance(text);
        current = u;
        u.lang = 'es-ES';
        u.rate = rate;
        const voice = pickSpanishVoice(voices);
        if (voice) { u.voice = voice; u.lang = voice.lang; }
        let settled = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const settle = (ok: boolean) => { if (!settled) { settled = true; clearTimeout(timer); resolve(ok); } };
        u.onstart = () => { emit(true); settle(true); };
        u.onend = () => { emit(false); gate.setPlaybackSession(false); if (current === u) current = null; settle(true); };
        u.onerror = (e) => {
          emit(false);
          gate.setPlaybackSession(false);
          if (current === u) current = null;
          // "canceled"/"interrupted" betyder att något annat tog över (till exempel nästa kort): inget fel.
          const err = (e as { error?: string } | undefined)?.error;
          settle(err === 'canceled' || err === 'interrupted');
        };
        timer = setTimeout(() => settle(false), START_TIMEOUT_MS);
        synth.speak(u as never);
      } catch {
        emit(false);
        resolve(false);
      }
    });
  }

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
      if (!gate.unlocked()) return Promise.resolve(false); // ingen autouppspelning före första gesten
      let voices: Promise<VoiceLike[]> | VoiceLike[];
      try { voices = voicesReady(synth); } catch { return Promise.resolve(false); }
      // Synkront när rösterna redan finns (behåller gestens "transient activation"), annars efter att de laddats.
      const mine = ++generation;
      return Array.isArray(voices) ? say(synth, text, rate, voices) : voices.then((v) => (mine === generation ? say(synth, text, rate, v) : true));
    },
    stop() {
      generation++;
      try { getSynth()?.cancel(); } catch { /* ignorera */ }
      gate.setPlaybackSession(false);
      emit(false);
    },
    onPlayingChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

export const tts: Tts = createWebTts();
