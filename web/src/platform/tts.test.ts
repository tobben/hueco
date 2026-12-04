import { describe, expect, it, vi } from 'vitest';
import { createWebTts, pickSpanishVoice, type SynthLike, type VoiceLike } from './tts';

const v = (lang: string, name = 'Röst', extra: Partial<VoiceLike> = {}): VoiceLike => ({ lang, name, ...extra });

describe('pickSpanishVoice', () => {
  it('väljer rikspanska före andra varianter och ignorerar andra språk', () => {
    expect(pickSpanishVoice([v('en-US'), v('es-MX', 'Paulina'), v('es-ES', 'Monica'), v('fr-FR')])?.name).toBe('Monica');
  });
  it('tar annan spanska om rikspanska saknas, och inget om ingen spanska finns', () => {
    expect(pickSpanishVoice([v('en-US'), v('es-US', 'Paulina')])?.name).toBe('Paulina');
    expect(pickSpanishVoice([v('en-US'), v('sv-SE')])).toBeUndefined();
    expect(pickSpanishVoice([])).toBeUndefined();
  });
  it('föredrar lokala och förbättrade röster bland likvärdiga, och hanterar es_ES med understreck', () => {
    expect(pickSpanishVoice([v('es-ES', 'A'), v('es-ES', 'B', { localService: true })])?.name).toBe('B');
    expect(pickSpanishVoice([v('es-ES', 'Standard'), v('es-ES', 'Monica (Enhanced)')])?.name).toBe('Monica (Enhanced)');
    expect(pickSpanishVoice([v('es_ES', 'Understreck'), v('es-MX', 'Mexiko')])?.name).toBe('Understreck');
  });
});

describe('pickSpanishVoice med dialekt (ADR 0025)', () => {
  const all = [v('es-ES', 'Monica'), v('es-MX', 'Paulina'), v('es-AR', 'Diego'), v('es-US', 'Alberto')];
  it('väljer exakt dialekt, och es-ES är standard', () => {
    expect(pickSpanishVoice(all)?.name).toBe('Monica');
    expect(pickSpanishVoice(all, 'es-ES')?.name).toBe('Monica');
    expect(pickSpanishVoice(all, 'es-MX')?.name).toBe('Paulina');
    expect(pickSpanishVoice(all, 'es-AR')?.name).toBe('Diego');
  });
  it('faller tillbaka på annan latinamerikansk röst före rikspanska för es-MX och es-AR', () => {
    const noExact = [v('es-ES', 'Monica'), v('es-US', 'Alberto')];
    expect(pickSpanishVoice(noExact, 'es-MX')?.name).toBe('Alberto');
    expect(pickSpanishVoice(noExact, 'es-AR')?.name).toBe('Alberto');
    expect(pickSpanishVoice([v('es-MX', 'Paulina'), v('es-ES', 'Monica')], 'es-AR')?.name).toBe('Paulina');
  });
  it('rikspanska används när ingen latinamerikansk röst finns, och Premium slår inte en annan dialekt', () => {
    expect(pickSpanishVoice([v('es-ES', 'Monica')], 'es-AR')?.name).toBe('Monica');
    expect(pickSpanishVoice([v('es-AR', 'Diego'), v('es-MX', 'Paulina (Premium)')], 'es-AR')?.name).toBe('Diego');
  });
  it('talsyntesen sätter yttrandets språk och röst efter dialekten', async () => {
    const f = fakeSynth([v('es-ES', 'Monica'), v('es-AR', 'Diego')]);
    let dialect: 'es-ES' | 'es-AR' = 'es-AR';
    const tts = createWebTts(() => f.synth, f.make, { unlocked: () => true, setPlaybackSession: () => undefined } as never, () => dialect);
    const p = tts.speak('Vos tenés razón');
    f.fire('start');
    await p;
    expect(f.spoken[0]).toMatchObject({ lang: 'es-AR', voice: expect.objectContaining({ name: 'Diego' }) });
    dialect = 'es-ES';
    const q = tts.speak('Tú tienes razón');
    f.fire('start');
    await q;
    expect(f.spoken[1].lang).toBe('es-ES');
  });
  it('utan röster används dialektens språkkod', async () => {
    const f = fakeSynth([]);
    const tts = createWebTts(() => f.synth, f.make, { unlocked: () => true, setPlaybackSession: () => undefined } as never, () => 'es-MX');
    const p = tts.speak('Hola');
    f.fire('start');
    await p;
    expect(f.spoken[0].lang).toBe('es-MX');
  });
});

/** En låtsassyntes som låter testet styra när uttalet startar, slutar eller felar. */
function fakeSynth(voices: VoiceLike[] = []) {
  const spoken: { text: string; lang: string; rate: number; voice: unknown }[] = [];
  let current: { onstart: (() => void) | null; onend: (() => void) | null; onerror: ((e: unknown) => void) | null } | null = null;
  const synth: SynthLike = {
    speak: (u: never) => { const x = u as unknown as { text: string; lang: string; rate: number; voice: unknown; onstart: () => void; onend: () => void; onerror: (e: unknown) => void }; spoken.push({ text: x.text, lang: x.lang, rate: x.rate, voice: x.voice }); current = x; },
    cancel: vi.fn(),
    getVoices: () => voices,
  };
  const make = (text: string) => ({ text, lang: '', rate: 1, voice: null as unknown, onstart: null, onend: null, onerror: null });
  return { synth, make, spoken, fire: (e: 'start' | 'end' | 'error', err?: string) => { if (e === 'start') current?.onstart?.(); if (e === 'end') current?.onend?.(); if (e === 'error') current?.onerror?.({ error: err }); } };
}

describe('createWebTts', () => {
  it('läser upp med spansk röst och rätt tempo, och lyckas när uttalet startar', async () => {
    const f = fakeSynth([v('es-ES', 'Monica')]);
    const tts = createWebTts(() => f.synth, f.make);
    const p = tts.speak('Hola, ¿qué tal?', 0.75);
    f.fire('start');
    expect(await p).toBe(true);
    expect(f.spoken[0]).toMatchObject({ text: 'Hola, ¿qué tal?', lang: 'es-ES', rate: 0.75 });
    expect((f.spoken[0].voice as VoiceLike).name).toBe('Monica');
    expect(f.synth.cancel).toHaveBeenCalled();   // avbryter tidigare uppläsning
  });
  it('faller tillbaka på språket es-ES när ingen spansk röst finns', async () => {
    const f = fakeSynth([v('en-US')]);
    const p = createWebTts(() => f.synth, f.make).speak('Hola');
    f.fire('start');
    await p;
    expect(f.spoken[0].voice).toBeNull();
    expect(f.spoken[0].lang).toBe('es-ES');
  });
  it('ger false vid riktiga fel (till exempel blockerat tills användaren tryckt), men true när något annat tog över', async () => {
    const blocked = fakeSynth();
    const p1 = createWebTts(() => blocked.synth, blocked.make).speak('Hola');
    blocked.fire('error', 'not-allowed');
    expect(await p1).toBe(false);
    const superseded = fakeSynth();
    const p2 = createWebTts(() => superseded.synth, superseded.make).speak('Hola');
    superseded.fire('error', 'interrupted');
    expect(await p2).toBe(true);
  });
  it('rapporterar spelstatus till lyssnare, och kan avregistreras', async () => {
    const f = fakeSynth();
    const tts = createWebTts(() => f.synth, f.make);
    const seen: boolean[] = [];
    const off = tts.onPlayingChange((p) => seen.push(p));
    const p = tts.speak('Hola');
    f.fire('start'); f.fire('end');
    await p;
    expect(seen).toEqual([true, false]);
    off();
    tts.stop();
    expect(seen).toEqual([true, false]);
  });
  it('gör ingenting utan syntes eller utan text', async () => {
    const none = createWebTts(() => undefined, () => { throw new Error('ska inte anropas'); });
    expect(await none.speak('Hola')).toBe(false);
    const f = fakeSynth();
    expect(await createWebTts(() => f.synth, f.make).speak('   ')).toBe(false);
    expect(f.spoken).toHaveLength(0);
  });
});
