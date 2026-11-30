import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAudioGate, SILENT_WAV } from './audioGate';
import { createFiles, mimeFor, type FilesDeps } from './files';
import { createNotifications, urlBase64ToBytes, type NotificationsDeps } from './notifications';
import { persistence } from './persistence';
import { createUpdateChannel } from './updates';
import { createWebTts, pickSpanishVoice, START_TIMEOUT_MS, VOICES_WAIT_MS, type SynthLike, type VoiceLike } from './tts';
import { haptics } from './haptics';
import { kv } from './storage';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// ---------- ljud-grind ----------

describe('audioGate (iOS kräver en gest)', () => {
  function rig(over: Partial<Parameters<typeof createAudioGate>[0]> = {}) {
    let fire: (() => void) | null = null;
    const log: string[] = [];
    const ctx = {
      state: 'suspended',
      resume: vi.fn(async () => { ctx.state = 'running'; log.push('ctx.resume'); }),
      createBuffer: () => 'buf',
      createBufferSource: () => ({ buffer: null as unknown, connect: () => log.push('connect'), start: () => log.push('start') }),
      destination: {}
    };
    const gate = createAudioGate({
      isBrowser: true,
      makeContext: () => ctx,
      speakSilent: () => log.push('speak'),
      addGestureListeners: (fn) => { fire = fn; return () => { fire = null; }; },
      ...over
    });
    return { gate, ctx, log, tap: () => fire?.() };
  }

  it('är stängd före första gesten och öppen efter: inget spelas automatiskt dessförinnan', async () => {
    const { gate, tap } = rig();
    gate.install();
    expect(gate.unlocked()).toBe(false);
    const changed = vi.fn();
    gate.onChange(changed);
    tap();
    await gate.unlock();
    expect(gate.unlocked()).toBe(true);
    expect(changed).toHaveBeenCalledOnce();
  });

  it('låser upp AudioContext (resume + tyst buffert), talsyntes och registrerade element, i en gest', async () => {
    const { gate, log, ctx, tap } = rig();
    const el = vi.fn();
    gate.registerUnlocker(el);
    gate.install();
    tap();
    await gate.unlock();
    expect(ctx.resume).toHaveBeenCalledOnce();
    expect(log).toEqual(['ctx.resume', 'connect', 'start', 'speak']);
    expect(el).toHaveBeenCalledOnce();
  });

  it('ett fel i ett steg hindrar inte de andra, och grinden öppnas ändå', async () => {
    const { gate } = rig({ speakSilent: () => { throw new Error('ingen talsyntes'); }, makeContext: () => { throw new Error('ingen WebAudio'); } });
    gate.registerUnlocker(() => { throw new Error('nej'); });
    await gate.unlock();
    expect(gate.unlocked()).toBe(true);
  });

  it('är idempotent: samtidiga upplåsningar delar ett varv', async () => {
    const { gate, ctx } = rig();
    await Promise.all([gate.unlock(), gate.unlock(), gate.unlock()]);
    expect(ctx.resume).toHaveBeenCalledOnce();
  });

  it('utan webbläsare (Node, tester) är grinden alltid öppen, så att befintlig logik inte påverkas', () => {
    expect(createAudioGate({ isBrowser: false }).unlocked()).toBe(true);
  });

  it('ber iOS 16.4+ om uppspelningssession så att ljudet hörs trots tysta-läget, och släpper den efteråt', () => {
    const session = { type: 'auto' };
    const gate = createAudioGate({ isBrowser: true, audioSession: () => session });
    gate.setPlaybackSession(true);
    expect(session.type).toBe('playback');
    gate.setPlaybackSession(false);
    expect(session.type).toBe('auto');
    expect(() => createAudioGate({ isBrowser: true }).setPlaybackSession(true)).not.toThrow();   // äldre iOS: ingen audioSession
  });

  it('den tysta ljudfilen är en giltig WAV-data-URI', () => {
    expect(SILENT_WAV.startsWith('data:audio/wav;base64,UklGR')).toBe(true);
  });
});

// ---------- röster ----------

const v = (lang: string, name: string, extra: Partial<VoiceLike> = {}): VoiceLike => ({ lang, name, ...extra });

describe('pickSpanishVoice på iOS', () => {
  it('föredrar Premium före Enhanced före Siri före vanliga röster i samma variant', () => {
    const base = [v('es-ES', 'Mónica', { localService: true }), v('es-ES', 'Mónica (Enhanced)', { localService: true }), v('es-ES', 'Marisol (Premium)', { localService: true }), v('es-ES', 'Siri Female', { localService: true })];
    expect(pickSpanishVoice(base)?.name).toBe('Marisol (Premium)');
    expect(pickSpanishVoice(base.slice(0, 2))?.name).toBe('Mónica (Enhanced)');
    expect(pickSpanishVoice([base[0], base[3]])?.name).toBe('Siri Female');
  });
  it('rikspanska vinner över en Premium-röst i en annan variant', () => {
    expect(pickSpanishVoice([v('es-MX', 'Paulina (Premium)'), v('es-ES', 'Mónica')])?.name).toBe('Mónica');
  });
  it('undviker iOS nyhetsröster (Eddy, Flo, Grandma ...) även när de är den enda spanska', () => {
    expect(pickSpanishVoice([v('es-ES', 'Eddy (Spanska (Spanien))'), v('es-MX', 'Paulina')])?.name).toBe('Paulina');
    expect(pickSpanishVoice([v('es-ES', 'Grandma'), v('es-ES', 'Rocko')])).toBeUndefined();
    expect(pickSpanishVoice([v('es-ES', 'Reed (Español (España))')])).toBeUndefined();
    expect(pickSpanishVoice([v('es-ES', 'Eduardo')])?.name).toBe('Eduardo');   // "Ed..." är inte "Eddy"
  });
});

describe('createWebTts: röster som laddas asynkront och uppspelning utan gest', () => {
  function asyncSynth() {
    const listeners = new Set<() => void>();
    let voices: VoiceLike[] = [];
    const spoken: { voice: unknown; lang: string }[] = [];
    const synth: SynthLike = {
      speak: (u: never) => { const x = u as unknown as { voice: unknown; lang: string; onstart: () => void }; spoken.push({ voice: x.voice, lang: x.lang }); queueMicrotask(() => x.onstart()); },
      cancel: vi.fn(),
      getVoices: () => voices,
      addEventListener: (_t, fn) => { listeners.add(fn); },
      removeEventListener: (_t, fn) => { listeners.delete(fn); }
    };
    return { synth, spoken, listeners, load(vs: VoiceLike[]) { voices = vs; [...listeners].forEach((l) => l()); } };
  }
  const make = (text: string) => ({ text, lang: '', rate: 1, voice: null as unknown, onstart: null as (() => void) | null, onend: null, onerror: null });
  const open = createAudioGate({ isBrowser: false });

  it('väntar på voiceschanged när listan är tom och väljer sedan den bästa spanska rösten', async () => {
    const a = asyncSynth();
    const tts = createWebTts(() => a.synth, make, open);
    const p = tts.speak('Hola');
    expect(a.spoken).toHaveLength(0);                       // inte än: rösterna laddas
    a.load([v('en-US', 'Samantha'), v('es-ES', 'Mónica (Enhanced)')]);
    expect(await p).toBe(true);
    expect((a.spoken[0].voice as VoiceLike).name).toBe('Mónica (Enhanced)');
    expect(a.listeners.size).toBe(0);                       // städat
  });

  it('ger upp väntan efter en stund och läser med språket es-ES om inga röster kom', async () => {
    vi.useFakeTimers();
    const a = asyncSynth();
    const p = createWebTts(() => a.synth, make, open).speak('Hola');
    await vi.advanceTimersByTimeAsync(VOICES_WAIT_MS + 1);
    expect(await p).toBe(true);
    expect(a.spoken[0]).toEqual({ voice: null, lang: 'es-ES' });
  });

  it('stop under väntan på röster avbryter: ingen uppläsning startar efteråt', async () => {
    const a = asyncSynth();
    const tts = createWebTts(() => a.synth, make, open);
    const p = tts.speak('Hola');
    tts.stop();
    a.load([v('es-ES', 'Mónica')]);
    await p;
    expect(a.spoken).toHaveLength(0);
  });

  it('läser inte upp före första gesten (ger false utan att röra syntesen)', async () => {
    const a = asyncSynth();
    a.load([v('es-ES', 'Mónica')]);
    const closed = createAudioGate({ isBrowser: true });
    const tts = createWebTts(() => a.synth, make, closed);
    expect(await tts.speak('Hola')).toBe(false);
    expect(a.spoken).toHaveLength(0);
    expect(a.synth.cancel).not.toHaveBeenCalled();
    await closed.unlock();
    a.load([v('es-ES', 'Mónica')]);
    expect(await tts.speak('Hola')).toBe(true);
  });

  it('hänger inte om iOS tappar uppläsningen tyst: ger false efter en tidsgräns', async () => {
    vi.useFakeTimers();
    const synth: SynthLike = { speak: () => undefined, cancel: vi.fn(), getVoices: () => [v('es-ES', 'Mónica')] };
    const p = createWebTts(() => synth, make, open).speak('Hola');
    await vi.advanceTimersByTimeAsync(START_TIMEOUT_MS + 1);
    expect(await p).toBe(false);
  });

  it('växlar uppspelningssession: playback under uppläsning, auto efteråt', async () => {
    const session = { type: 'auto' };
    const gate = createAudioGate({ isBrowser: false, audioSession: () => session });
    let u: { onstart: () => void; onend: () => void } | null = null;
    const synth: SynthLike = { speak: (x: never) => { u = x as never; }, cancel: vi.fn(), getVoices: () => [v('es-ES', 'Mónica')] };
    const p = createWebTts(() => synth, make, gate).speak('Hola');
    expect(session.type).toBe('playback');
    u!.onstart();
    await p;
    u!.onend();
    expect(session.type).toBe('auto');
  });
});

// ---------- beständig lagring ----------

describe('persistence', () => {
  function manager(persisted: boolean, grant: boolean) {
    const persist = vi.fn(async () => grant);
    vi.stubGlobal('navigator', { storage: { persisted: async () => persisted, persist, estimate: async () => ({ usage: 10, quota: 100 }) } });
    return persist;
  }
  async function fresh() {
    // `inflight` nollas i ett setTimeout(0) efter varje anrop.
    await new Promise((r) => setTimeout(r, 5));
    kv.remove('hueco.persist.asked');
  }

  it('ber om beständig lagring och rapporterar utfallet', async () => {
    await fresh();
    const persist = manager(false, true);
    expect(await persistence.request(1_000)).toBe('granted');
    expect(persist).toHaveBeenCalledOnce();
  });

  it('Safari i en webbläsarflik nekar: svaret är denied, och frågan ställs högst en gång per dygn', async () => {
    await fresh();
    const persist = manager(false, false);
    expect(await persistence.request(1_000)).toBe('denied');
    await new Promise((r) => setTimeout(r, 5));
    expect(await persistence.request(2_000)).toBe('denied');
    expect(persist).toHaveBeenCalledOnce();
    await new Promise((r) => setTimeout(r, 5));
    expect(await persistence.request(1_000 + 25 * 3600_000)).toBe('denied');
    expect(persist).toHaveBeenCalledTimes(2);                // ny prövning efter ett dygn (till exempel efter installation)
  });

  it('redan beständig: ingen ny fråga', async () => {
    await fresh();
    const persist = manager(true, true);
    expect(await persistence.request()).toBe('granted');
    expect(persist).not.toHaveBeenCalled();
    expect(await persistence.isPersisted()).toBe(true);
  });

  it('saknas API:t (äldre iOS) ger unsupported, och estimate returnerar null', async () => {
    await fresh();
    vi.stubGlobal('navigator', {});
    expect(persistence.supported()).toBe(false);
    expect(await persistence.request()).toBe('unsupported');
    expect(await persistence.estimate()).toBeNull();
    expect(await persistence.isPersisted()).toBe(false);
  });

  it('estimate ger använt och kvot', async () => {
    manager(false, false);
    expect(await persistence.estimate()).toEqual({ usage: 10, quota: 100 });
  });
});

// ---------- filer ----------

describe('files.save på iOS (Web Share med filer, annars nedladdning)', () => {
  function deps(over: Partial<FilesDeps> = {}) {
    const share = vi.fn(async () => undefined);
    const download = vi.fn();
    const d: FilesDeps = {
      isIos: () => true,
      isStandalone: () => true,
      nav: () => ({ share, canShare: () => true }),
      makeFile: (blob, filename) => ({ blob, filename }),
      download,
      ...over
    };
    return { d, share, download };
  }

  it('delar filen via delningsrutan på iOS när filer stöds', async () => {
    const { d, share, download } = deps();
    expect(await createFiles(d).save('hueco-anki.txt', new Blob(['x'], { type: 'text/plain' }))).toBe('shared');
    expect(share).toHaveBeenCalledOnce();
    expect(download).not.toHaveBeenCalled();
    expect((share.mock.calls[0] as unknown[])[0]).toMatchObject({ title: 'hueco-anki.txt' });
  });

  it('användaren stänger delningsrutan: cancelled, ingen nedladdning bakom ryggen', async () => {
    const { d, download } = deps({ nav: () => ({ share: async () => { throw Object.assign(new Error('x'), { name: 'AbortError' }); }, canShare: () => true }) });
    expect(await createFiles(d).save('a.txt', new Blob(['x']))).toBe('cancelled');
    expect(download).not.toHaveBeenCalled();
  });

  it('gesten hann gå ut (NotAllowedError): faller tillbaka på nedladdning', async () => {
    const { d, download } = deps({ nav: () => ({ share: async () => { throw Object.assign(new Error('x'), { name: 'NotAllowedError' }); }, canShare: () => true }) });
    expect(await createFiles(d).save('a.txt', new Blob(['x']))).toBe('downloaded');
    expect(download).toHaveBeenCalledWith('a.txt', expect.any(Blob));
  });

  it('canShare nekar filtypen eller API:t saknas (iOS < 15): nedladdning', async () => {
    const a = deps({ nav: () => ({ share: async () => undefined, canShare: () => false }) });
    expect(await createFiles(a.d).save('a.txt', new Blob(['x']))).toBe('downloaded');
    const b = deps({ nav: () => ({}) });
    expect(await createFiles(b.d).save('a.txt', new Blob(['x']))).toBe('downloaded');
    expect(b.download).toHaveBeenCalledOnce();
  });

  it('på dator och Android används vanlig nedladdning, inte delningsrutan', async () => {
    const { d, share, download } = deps({ isIos: () => false });
    expect(await createFiles(d).save('a.json', new Blob(['{}']))).toBe('downloaded');
    expect(share).not.toHaveBeenCalled();
    expect(download).toHaveBeenCalledOnce();
  });

  it('en blob utan typ får en typ ur filnamnet (iOS delar inte filer utan MIME-typ)', async () => {
    const makeFile = vi.fn((blob: Blob, filename: string) => ({ blob, filename }));
    const { d } = deps({ makeFile });
    await createFiles(d).save('data.json', new Blob(['{}']));
    expect((makeFile.mock.calls[0][0] as Blob).type).toBe('application/json');
    expect(mimeFor('a.txt', new Blob([]))).toBe('text/plain');
    expect(mimeFor('a.bin', new Blob([]))).toBe('application/octet-stream');
    expect(mimeFor('a.txt', new Blob([], { type: 'text/csv' }))).toBe('text/csv');
  });
});

// ---------- uppdatering ----------

describe('updates (ny version utan omladdning mitt i en runda)', () => {
  it('visar "ny version" först när en väntar, och apply laddar om via registreringens funktion', async () => {
    const ch = createUpdateChannel();
    const changed = vi.fn();
    ch.onChange(changed);
    expect(ch.getState().available).toBe(false);
    await ch.apply();                                         // inget väntar: ingenting händer
    const reload = vi.fn(async () => undefined);
    ch.markAvailable(reload);
    expect(ch.getState().available).toBe(true);
    await ch.apply();
    expect(reload).toHaveBeenCalledWith(true);
    expect(changed).toHaveBeenCalledOnce();
  });

  it('"Senare" döljer prompten', () => {
    const ch = createUpdateChannel();
    ch.markAvailable(async () => undefined);
    ch.dismiss();
    expect(ch.getState().available).toBe(false);
  });

  it('checkNow ber registreringen kolla, och är tyst offline', async () => {
    const ch = createUpdateChannel();
    expect(await ch.checkNow()).toBe(false);                  // ingen registrering än
    const update = vi.fn(async () => undefined);
    ch.setRegistration({ update });
    expect(await ch.checkNow()).toBe(true);
    ch.setRegistration({ update: async () => { throw new TypeError('Load failed'); } });
    expect(await ch.checkNow()).toBe(false);
  });

  it('getState behåller identiteten tills något ändras (passar useSyncExternalStore)', () => {
    const ch = createUpdateChannel();
    const a = ch.getState();
    ch.dismiss();
    expect(ch.getState()).toBe(a);
  });
});

// ---------- notiser ----------

describe('notifications (webbpush, ADR 0013)', () => {
  function deps(over: Partial<NotificationsDeps> = {}): NotificationsDeps {
    return {
      hasServiceWorker: () => true, hasPushManager: () => true, permission: () => 'default', request: async () => 'granted',
      registration: async () => undefined, isIos: () => false, standalone: () => true, native: () => false, ...over
    };
  }

  it('iPhone i en Safari-flik: stöds inte men "needsInstall" säger att hemskärmen krävs', () => {
    const n = createNotifications(deps({ isIos: () => true, standalone: () => false, hasPushManager: () => false, permission: () => undefined }));
    expect(n.supported()).toBe(false);
    expect(n.needsInstall()).toBe(true);
  });

  it('installerad på iOS 16.4+: stöds, och needsInstall är falskt', () => {
    const n = createNotifications(deps({ isIos: () => true, standalone: () => true }));
    expect(n.supported()).toBe(true);
    expect(n.needsInstall()).toBe(false);
  });

  it('requestPermission: beviljat, nekat, och oförändrat utan stöd', async () => {
    expect(await createNotifications(deps()).requestPermission()).toBe('granted');
    expect(await createNotifications(deps({ request: async () => 'denied' })).requestPermission()).toBe('denied');
    expect(await createNotifications(deps({ request: async () => 'default' })).requestPermission()).toBe('denied');
    expect(await createNotifications(deps({ hasPushManager: () => false })).requestPermission()).toBe('unsupported');
    expect(await createNotifications(deps({ request: async () => { throw new Error('x'); } })).requestPermission()).toBe('denied');
  });

  function pm(existing: unknown = null) {
    const sub = { endpoint: 'https://push.example/1', toJSON: () => ({ endpoint: 'https://push.example/1', keys: { p256dh: 'P', auth: 'A' } }), unsubscribe: vi.fn(async () => true) };
    const subscribe = vi.fn(async () => sub);
    const registration = (async () => ({ pushManager: { getSubscription: async () => existing ?? null, subscribe } })) as unknown as NotificationsDeps['registration'];
    return { sub, subscribe, registration };
  }

  it('prenumererar med serverns VAPID-nyckel först efter beviljat tillstånd, och återanvänder en befintlig prenumeration', async () => {
    const a = pm();
    const n = createNotifications(deps({ permission: () => 'granted', registration: a.registration }));
    expect(await n.subscribe('BNcRdreALRFX')).toEqual({ endpoint: 'https://push.example/1', p256dh: 'P', auth: 'A' });
    expect(a.subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: expect.any(Uint8Array) });
    const b = pm({ ...pm().sub });
    expect(await createNotifications(deps({ permission: () => 'granted', registration: b.registration })).subscribe('x')).not.toBeNull();
    expect(b.subscribe).not.toHaveBeenCalled();
    expect(await createNotifications(deps({ permission: () => 'default', registration: a.registration })).subscribe('x')).toBeNull();   // inget tillstånd än
  });

  it('subscribe ger null vid fel i stället för att kasta (push-tjänsten onåbar)', async () => {
    const n = createNotifications(deps({ permission: () => 'granted', registration: async () => ({ pushManager: { getSubscription: async () => null, subscribe: async () => { throw new Error('AbortError'); } } }) }));
    expect(await n.subscribe('abc')).toBeNull();
  });

  it('unsubscribe avslutar prenumerationen och ger endpoint så att servern kan glömma den', async () => {
    const a = pm();
    const n = createNotifications(deps({ permission: () => 'granted', registration: async () => ({ pushManager: { getSubscription: async () => a.sub, subscribe: a.subscribe } }) }));
    expect(await n.unsubscribe()).toBe('https://push.example/1');
    expect(a.sub.unsubscribe).toHaveBeenCalledOnce();
    expect(await createNotifications(deps({ registration: async () => undefined })).unsubscribe()).toBeNull();
  });

  it('native (Capacitor) använder inte webbpush: APNs-pluginet tar över senare', () => {
    expect(createNotifications(deps({ native: () => true })).supported()).toBe(false);
  });

  it('urlBase64ToBytes avkodar base64url med och utan fyllnad', () => {
    expect([...urlBase64ToBytes('AQID')]).toEqual([1, 2, 3]);
    expect([...urlBase64ToBytes('-_8')]).toEqual([251, 255]);
  });
});

// ---------- haptik ----------

describe('haptics', () => {
  it('är ett tyst no-op på iPhone-Safari (ingen vibrate) och vibrerar där det finns', () => {
    vi.stubGlobal('navigator', {});
    expect(haptics.supported()).toBe(false);
    expect(() => haptics.fire('success')).not.toThrow();
    const vibrate = vi.fn(() => true);
    vi.stubGlobal('navigator', { vibrate });
    expect(haptics.supported()).toBe(true);
    haptics.fire('error');
    expect(vibrate).toHaveBeenCalledOnce();
  });

  it('använder Capacitor Haptics i det inbyggda skalet', () => {
    const impact = vi.fn(async () => undefined);
    const notification = vi.fn(async () => undefined);
    vi.stubGlobal('Capacitor', { Plugins: { Haptics: { impact, notification } } });
    haptics.fire('tap');
    haptics.fire('success');
    expect(impact).toHaveBeenCalledWith({ style: 'LIGHT' });
    expect(notification).toHaveBeenCalledWith({ type: 'SUCCESS' });
  });
});
