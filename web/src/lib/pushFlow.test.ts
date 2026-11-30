import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { createNotifications, urlBase64ToBytes, type NotificationsDeps } from '../platform/notifications';
import { renewReminderSubscription } from './reminders';
import { resolveFlag } from './flags';

afterEach(() => vi.restoreAllMocks());

// Den publika VAPID-nyckeln från RFC 8291 (65 byte): samma form som servern lämnar i GET /reminders.
const KEY = 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM';

describe('funktionsflaggan push', () => {
  it('är på som standard men kan stängas av per bygge och per enhet; servern avgör sedan om valet visas', () => {
    expect(resolveFlag(null, undefined, true)).toBe(true);
    expect(resolveFlag(null, 'false', true)).toBe(false);
    expect(resolveFlag('0', undefined, true)).toBe(false);
    expect(resolveFlag('1', 'false', true)).toBe(true);
    expect(resolveFlag(null, undefined)).toBe(false);   // andra flaggor förblir av som standard
  });
});

describe('applicationServerKey', () => {
  it('serverns base64url-nyckel blir 65 byte okomprimerad P-256-punkt', () => {
    const k = urlBase64ToBytes(KEY);
    expect(k.length).toBe(65);
    expect(k[0]).toBe(0x04);
  });
});

function sub(endpoint: string, key: Uint8Array | null) {
  return {
    endpoint,
    options: key ? { applicationServerKey: key.buffer as ArrayBuffer } : undefined,
    toJSON: () => ({ endpoint, keys: { p256dh: 'P', auth: 'A' } }),
    unsubscribe: vi.fn(async () => true)
  };
}

function deps(existing: ReturnType<typeof sub> | null) {
  const subscribe = vi.fn(async (o: { applicationServerKey: BufferSource }) => sub('https://push.example/new', new Uint8Array(o.applicationServerKey as ArrayBuffer)));
  let current = existing;
  const d: NotificationsDeps = {
    hasServiceWorker: () => true, hasPushManager: () => true, permission: () => 'granted', request: async () => 'granted',
    registration: async () => ({ pushManager: { getSubscription: async () => current, subscribe: async (o) => (current = await subscribe(o)) } }),
    isIos: () => false, standalone: () => true, native: () => false
  };
  return { d, subscribe };
}

describe('prenumeration mot serverns VAPID-nyckel', () => {
  it('en befintlig prenumeration med samma nyckel återanvänds', async () => {
    const old = sub('https://push.example/old', urlBase64ToBytes(KEY));
    const { d, subscribe } = deps(old);
    const r = await createNotifications(d).subscribe(KEY);
    expect(r?.endpoint).toBe('https://push.example/old');
    expect(subscribe).not.toHaveBeenCalled();
    expect(old.unsubscribe).not.toHaveBeenCalled();
  });

  it('en prenumeration skapad med en annan nyckel (nyckelbyte på servern) ersätts', async () => {
    const other = new Uint8Array(65); other[0] = 4;
    const old = sub('https://push.example/old', other);
    const { d, subscribe } = deps(old);
    const r = await createNotifications(d).subscribe(KEY);
    expect(old.unsubscribe).toHaveBeenCalled();
    expect(subscribe).toHaveBeenCalledOnce();
    expect(Array.from(new Uint8Array(subscribe.mock.calls[0][0].applicationServerKey as ArrayBuffer))).toEqual(Array.from(urlBase64ToBytes(KEY)));
    expect(subscribe.mock.calls[0][0]).toMatchObject({ userVisibleOnly: true });
    expect(r?.endpoint).toBe('https://push.example/new');
  });

  it('avprenumeration returnerar endpointen så att servern kan glömma den, och är null utan prenumeration', async () => {
    const old = sub('https://push.example/old', urlBase64ToBytes(KEY));
    const n = createNotifications(deps(old).d);
    expect(await n.unsubscribe()).toBe('https://push.example/old');
    expect(old.unsubscribe).toHaveBeenCalled();
    expect(await createNotifications(deps(null).d).unsubscribe()).toBeNull();
  });
});

describe('renewReminderSubscription (vid appstart)', () => {
  const state = { enabled: true, time: '19:00', timeZone: 'Europe/Stockholm', pausedUntil: null, pushAvailable: true, vapidPublicKey: KEY, devices: 1 };
  const fakeNotif = (over: Record<string, unknown> = {}) => ({
    supported: () => true, needsInstall: () => false, permission: () => 'granted' as const, requestPermission: async () => 'granted' as const,
    subscribe: vi.fn(async () => ({ endpoint: 'https://p/1', p256dh: 'P', auth: 'A' })),
    currentSubscription: async () => ({ endpoint: 'https://p/1', p256dh: 'P', auth: 'A' }), unsubscribe: async () => null, ...over
  });

  it('förnyar prenumerationen på servern när påminnelsen är på', async () => {
    vi.spyOn(api, 'reminders').mockResolvedValue(state);
    const put = vi.spyOn(api, 'subscribePush').mockResolvedValue(undefined);
    const del = vi.spyOn(api, 'unsubscribePush').mockResolvedValue(undefined);
    await renewReminderSubscription(fakeNotif());
    expect(put).toHaveBeenCalledWith({ endpoint: 'https://p/1', p256dh: 'P', auth: 'A' });
    expect(del).not.toHaveBeenCalled();
  });

  it('byter prenumeration efter nyckelbyte och glömmer den gamla endpointen på servern', async () => {
    vi.spyOn(api, 'reminders').mockResolvedValue(state);
    const put = vi.spyOn(api, 'subscribePush').mockResolvedValue(undefined);
    const del = vi.spyOn(api, 'unsubscribePush').mockResolvedValue(undefined);
    await renewReminderSubscription(fakeNotif({ subscribe: async () => ({ endpoint: 'https://p/2', p256dh: 'P2', auth: 'A2' }) }));
    expect(put).toHaveBeenCalledWith({ endpoint: 'https://p/2', p256dh: 'P2', auth: 'A2' });
    expect(del).toHaveBeenCalledWith('https://p/1');
  });

  it('gör inget utan tillstånd, med påminnelsen av eller med push avstängt på servern, och kraschar aldrig', async () => {
    const get = vi.spyOn(api, 'reminders');
    const put = vi.spyOn(api, 'subscribePush').mockResolvedValue(undefined);
    await renewReminderSubscription(fakeNotif({ permission: () => 'default' }));
    expect(get).not.toHaveBeenCalled();
    get.mockResolvedValue({ ...state, enabled: false });
    await renewReminderSubscription(fakeNotif());
    get.mockResolvedValue({ ...state, pushAvailable: false, vapidPublicKey: null });
    await renewReminderSubscription(fakeNotif());
    get.mockRejectedValue(new Error('offline'));
    await expect(renewReminderSubscription(fakeNotif())).resolves.toBeUndefined();
    expect(put).not.toHaveBeenCalled();
  });
});

// ---------- service workern: push-sw.js ----------

type Handler = (e: Record<string, unknown>) => void;
function loadSw(over: { clients?: unknown[]; origin?: string } = {}) {
  const handlers: Record<string, Handler> = {};
  const shown: { title: string; options: Record<string, unknown> }[] = [];
  const opened: string[] = [];
  const self = {
    location: { origin: over.origin ?? 'https://hueco.example' },
    addEventListener: (type: string, h: Handler) => { handlers[type] = h; },
    registration: { showNotification: vi.fn(async (title: string, options: Record<string, unknown>) => { shown.push({ title, options }); }) },
    clients: { matchAll: async () => over.clients ?? [], openWindow: vi.fn(async (u: string) => { opened.push(u); }) }
  };
  new Function('self', readFileSync(new URL('../../public/push-sw.js', import.meta.url), 'utf8'))(self);
  const waits: Promise<unknown>[] = [];
  const event = (extra: Record<string, unknown>) => ({ waitUntil: (p: Promise<unknown>) => waits.push(p), ...extra });
  return { handlers, shown, opened, event, settle: () => Promise.all(waits) };
}

describe('push-sw.js', () => {
  it('visar alltid en notis: servertexten, och en standardtext när innehållet inte går att läsa', async () => {
    const sw = loadSw();
    sw.handlers.push(sw.event({ data: { json: () => ({ title: 'Hueco', body: '12 kort väntar på repetition.', url: '/' }) } }));
    sw.handlers.push(sw.event({ data: { json: () => { throw new Error('inte JSON'); } } }));
    sw.handlers.push(sw.event({ data: null }));
    await sw.settle();
    expect(sw.shown).toHaveLength(3);
    expect(sw.shown[0]).toMatchObject({ title: 'Hueco', options: { body: '12 kort väntar på repetition.', tag: 'hueco-daily', data: { url: '/' } } });
    expect(sw.shown[1].options.body).toBe('Dags för dagens repetition.');
    expect(sw.shown[2].title).toBe('Hueco');
  });

  it('tryck på notisen tar fram en öppen app och flyttar den till Hem', async () => {
    const win = { focus: vi.fn(async () => undefined), navigate: vi.fn(async () => undefined) };
    const sw = loadSw({ clients: [win] });
    const close = vi.fn();
    sw.handlers.notificationclick(sw.event({ notification: { close, data: { url: '/' } } }));
    await sw.settle();
    expect(close).toHaveBeenCalled();
    expect(win.focus).toHaveBeenCalled();
    expect(win.navigate).toHaveBeenCalledWith('/');
  });

  it('tryck på notisen utan öppen app startar appen på Hem', async () => {
    const sw = loadSw({ clients: [] });
    sw.handlers.notificationclick(sw.event({ notification: { close: () => undefined, data: { url: '/' } } }));
    await sw.settle();
    expect(sw.opened).toEqual(['/']);
  });

  it('en adress utanför appen i nyttolasten ignoreras (blir Hem)', async () => {
    const sw = loadSw();
    sw.handlers.push(sw.event({ data: { json: () => ({ title: 'x', body: 'y', url: 'https://evil.example/phish' }) } }));
    sw.handlers.push(sw.event({ data: { json: () => ({ title: 'x', body: 'y', url: 'javascript:alert(1)' }) } }));
    sw.handlers.push(sw.event({ data: { json: () => ({ title: 'x', body: 'y', url: '/statistik' }) } }));
    await sw.settle();
    expect(sw.shown.map((s) => (s.options.data as { url: string }).url)).toEqual(['/', '/', '/statistik']);
  });
});
