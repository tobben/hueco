import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { asyncStore, createWebAudioPlayer, env, files, isStandalone, kv, notifications, platformName, share, speech } from './index';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function fakeLocalStorage() {
  const m = new Map<string, string>();
  return {
    m,
    api: {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k)
    }
  };
}

describe('storage.kv', () => {
  it('läser och skriver via localStorage när den finns', () => {
    const ls = fakeLocalStorage();
    vi.stubGlobal('localStorage', ls.api);
    kv.set('a.k1', 'v');
    expect(ls.m.get('a.k1')).toBe('v');
    expect(kv.get('a.k1')).toBe('v');
    kv.remove('a.k1');
    expect(kv.get('a.k1')).toBeNull();
  });

  it('faller tillbaka på minnet när localStorage saknas', () => {
    vi.stubGlobal('localStorage', undefined);
    kv.set('b.k1', 'minne');
    expect(kv.get('b.k1')).toBe('minne');
    kv.remove('b.k1');
    expect(kv.get('b.k1')).toBeNull();
  });

  it('faller tillbaka på minnet när localStorage kastar (privat läge)', () => {
    const boom = () => { throw new Error('SecurityError'); };
    vi.stubGlobal('localStorage', { getItem: boom, setItem: boom, removeItem: boom });
    expect(() => kv.set('c.k1', 'x')).not.toThrow();
    expect(kv.get('c.k1')).toBe('x');
    expect(() => kv.remove('c.k1')).not.toThrow();
    expect(kv.get('c.k1')).toBeNull();
  });

  it('obefintlig nyckel ger null', () => {
    vi.stubGlobal('localStorage', fakeLocalStorage().api);
    expect(kv.get('finns.inte')).toBeNull();
  });
});

describe('storage.asyncStore', () => {
  it('set, get, keys och del', async () => {
    const s = asyncStore('test-db', 'one');
    await s.set('x', { n: 1 });
    await s.set('y', 'två');
    expect(await s.get('x')).toEqual({ n: 1 });
    expect((await s.keys()).sort()).toEqual(['x', 'y']);
    await s.del('x');
    expect(await s.get('x')).toBeUndefined();
    expect(await s.keys()).toEqual(['y']);
  });

  it('två förråd är isolerade från varandra', async () => {
    const a = asyncStore('iso-a', 'kv');
    const b = asyncStore('iso-b', 'kv');
    await a.set('k', 1);
    expect(await b.get('k')).toBeUndefined();
  });
});

describe('env', () => {
  it('är "web" utan Capacitor', () => {
    expect(platformName()).toBe('web');
    expect(env.platform).toBe('web');
  });

  it.each(['ios', 'android'] as const)('känner igen Capacitor på %s och räknar det som installerat', (p) => {
    vi.stubGlobal('Capacitor', { getPlatform: () => p });
    expect(platformName()).toBe(p);
    expect(isStandalone()).toBe(true);
  });

  it('okänd Capacitor-plattform ger "web"', () => {
    vi.stubGlobal('Capacitor', { getPlatform: () => 'electron' });
    expect(platformName()).toBe('web');
  });

  it('isStandalone följer display-mode och iOS navigator.standalone', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('standalone') }));
    expect(isStandalone()).toBe(true);
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.stubGlobal('navigator', { standalone: true });
    expect(isStandalone()).toBe(true);
    vi.stubGlobal('navigator', { standalone: false });
    expect(isStandalone()).toBe(false);
  });

  it('isStandalone är false utan matchMedia', () => {
    vi.stubGlobal('matchMedia', undefined);
    vi.stubGlobal('navigator', {});
    expect(isStandalone()).toBe(false);
  });
});

describe('share', () => {
  it('använder navigator.share när den finns', async () => {
    const f = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { share: f });
    expect(await share.share({ text: 'hej', url: 'https://x.se' })).toBe('shared');
    expect(f).toHaveBeenCalledWith({ text: 'hej', url: 'https://x.se' });
  });

  it('användaren avbryter: "cancelled", inget reservspår', async () => {
    const write = vi.fn();
    vi.stubGlobal('navigator', { share: vi.fn().mockRejectedValue(Object.assign(new Error('x'), { name: 'AbortError' })), clipboard: { writeText: write } });
    expect(await share.share({ text: 'hej' })).toBe('cancelled');
    expect(write).not.toHaveBeenCalled();
  });

  it('delning som fallerar går över till urklipp', async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { share: vi.fn().mockRejectedValue(new Error('NotAllowed')), clipboard: { writeText: write } });
    expect(await share.share({ text: 'hej', url: 'https://x.se' })).toBe('copied');
    expect(write).toHaveBeenCalledWith('hej https://x.se');
  });

  it('urklipp som enda alternativ', async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText: write } });
    expect(await share.share({ url: 'https://x.se' })).toBe('copied');
  });

  it('"unsupported" när varken delning eller urklipp finns', async () => {
    vi.stubGlobal('navigator', {});
    expect(await share.share({ text: 'hej' })).toBe('unsupported');
  });
});

describe('stubbar', () => {
  it('notiser stöds inte än', async () => {
    expect(notifications.supported()).toBe(false);
    expect(await notifications.requestPermission()).toBe('unsupported');
  });
  it('taligenkänning stöds inte än', () => {
    expect(speech.supported()).toBe(false);
  });
});

describe('files.save', () => {
  it('skapar en nedladdningslänk, klickar och städar', async () => {
    vi.useFakeTimers();
    const anchor = { href: '', download: '', click: vi.fn(), remove: vi.fn() };
    const body = { appendChild: vi.fn() };
    vi.stubGlobal('document', { createElement: vi.fn(() => anchor), body });
    const revoke = vi.fn();
    vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:abc'), revokeObjectURL: revoke });
    expect(await files.save('data.json', new Blob(['{}']))).toBe('downloaded');
    expect(anchor.href).toBe('blob:abc');
    expect(anchor.download).toBe('data.json');
    expect(anchor.click).toHaveBeenCalledOnce();
    expect(anchor.remove).toHaveBeenCalledOnce();
    expect(revoke).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60_000);   // iOS läser filen asynkront: länken lever en minut
    expect(revoke).toHaveBeenCalledWith('blob:abc');
  });
});

describe('audio-spelare', () => {
  class FakeAudio {
    static last: FakeAudio;
    src = ''; currentTime = 5; playbackRate = 1; preload = '';
    paused = true; failNext = false;
    handlers = new Map<string, (() => void)[]>();
    constructor() { FakeAudio.last = this; }
    addEventListener(e: string, h: () => void) { this.handlers.set(e, [...(this.handlers.get(e) ?? []), h]); }
    emit(e: string) { this.handlers.get(e)?.forEach((h) => h()); }
    async play() { if (this.failNext) throw new Error('NotAllowedError'); this.paused = false; this.emit('play'); }
    pause() { this.paused = true; this.emit('pause'); }
  }

  it('spelar upp med rätt källa och hastighet och startar om från början', async () => {
    vi.stubGlobal('Audio', FakeAudio);
    const p = createWebAudioPlayer();
    expect(await p.play('/audio/1.mp3', 0.75)).toBe(true);
    expect(FakeAudio.last.src).toBe('/audio/1.mp3');
    expect(FakeAudio.last.playbackRate).toBe(0.75);
    expect(FakeAudio.last.currentTime).toBe(0);
  });

  it('returnerar false när uppspelning blockeras (autoplay)', async () => {
    vi.stubGlobal('Audio', FakeAudio);
    const p = createWebAudioPlayer();
    await p.play('/a.mp3');
    FakeAudio.last.failNext = true;
    expect(await p.play('/b.mp3')).toBe(false);
  });

  it('rapporterar spelstatus och går att avregistrera', async () => {
    vi.stubGlobal('Audio', FakeAudio);
    const p = createWebAudioPlayer();
    const seen: boolean[] = [];
    const off = p.onPlayingChange((v) => seen.push(v));
    await p.play('/a.mp3');
    p.stop();
    off();
    p.stop();
    FakeAudio.last.emit('play');
    expect(seen).toEqual([true, false]); // inget efter off()
  });

  it('stop före första uppspelning kastar inte', () => {
    vi.stubGlobal('Audio', FakeAudio);
    expect(() => createWebAudioPlayer().stop()).not.toThrow();
  });
});
