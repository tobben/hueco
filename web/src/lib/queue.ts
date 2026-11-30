import { clearRound } from './roundResume';
import { api, ApiError } from '../api';
import { asyncStore } from '../platform';
import { getAuth } from './auth';
import { EMAIL_NOT_VERIFIED } from './gate';
import type { ReviewRequest } from './types';

/**
 * Offline-kö i IndexedDB. Objekten töms i ordning när nätet är tillbaka.
 *
 * Varje post tillhör en användare (`userId`). Kön skickas bara med den inloggade användarens token och bara
 * poster som tillhör just den användaren; andra användares poster ligger kvar orörda. Poster utan `userId`
 * (från före konton) kan inte tillskrivas någon säkert och kastas därför bort.
 */
export type QueueItem =
  | { id: string; kind: 'review'; body: ReviewRequest; createdAt: number; userId: string }
  | { id: string; kind: 'known'; clozeId: number; createdAt: number; userId: string };

const queue = asyncStore('hueco', 'queue');
const cache = asyncStore('hueco-cache', 'kv');

const EVENT = 'hueco:queue';
const notify = () => {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(EVENT));
};

export function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export async function enqueue(item: QueueItem) {
  await queue.set(item.id, item);
  notify();
}

/** Tar bort en köad post som ännu inte skickats (till exempel när användaren ångrar ett offline-svar). Sant om den fanns. */
export async function dequeue(id: string): Promise<boolean> {
  const had = await queue.get<QueueItem>(id);
  if (!had) return false;
  await queue.del(id);
  notify();
  return true;
}

async function all(): Promise<QueueItem[]> {
  const ks = await queue.keys();
  const items = await Promise.all(ks.map((k) => queue.get<QueueItem>(k)));
  return items.filter((x): x is QueueItem => !!x).sort((a, b) => a.createdAt - b.createdAt);
}

/** Antal köade poster för en användare (standard: den inloggade). */
export async function queueSize(userId: string | undefined = getAuth().user?.id): Promise<number> {
  if (!userId) return 0;
  return (await all()).filter((i) => i.userId === userId).length;
}

/**
 * Tar bort allt lokalt som hör till en användare: cachade rundor, sparad halvfärdig runda och (som standard) offline-kön.
 * Vid kontoradering tas allt bort. Vid utloggning anges `keepQueue`: osynkade svar får inte gå förlorade (se leaveAccount.ts).
 */
export async function purgeUser(userId: string, opts: { keepQueue?: boolean } = {}) {
  for (const k of await cache.keys()) if (k.startsWith(`${userId}:`)) await cache.del(k);
  if (!opts.keepQueue) for (const it of await all()) if (it.userId === userId) await queue.del(it.id);
  clearRound(userId);
  notify();
}

/**
 * Nyckel för en förhämtad runda. Innehåller användare, kurs och vald samling så att inget läcker mellan konton, kurser
 * eller samlingar (en runda ur "Topp 1 000" ska inte spelas när man valt en annan).
 */
export function sessionCacheKey(
  mode: string,
  userId = getAuth().user?.id,
  courseId = getAuth().me?.activeCourseId,
  collection?: string | null,
  focus?: 'hard' | null,
  speech?: boolean
): string {
  return `${userId ?? 'anon'}:${courseId ?? 0}:session:${mode}${collection ? `:${collection}` : ''}${focus ? `:${focus}` : ''}${speech ? ':tts' : ''}`;
}

export async function cacheSet(key: string, value: unknown) {
  await cache.set(key, value);
}
export async function cacheGet<T>(key: string): Promise<T | undefined> {
  return cache.get<T>(key);
}

/** Väntan mellan försök vid 429. Egen export så att tester slipper vänta på riktigt. */
export const queueTimers = { wait: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)) };

/** Så många gånger i följd ett svar får 429 innan vi ger upp för den här gången (posten ligger kvar i kön). */
const MAX_RATE_LIMIT_RETRIES = 5;
const DEFAULT_RETRY_SECONDS = 5;
const MAX_RETRY_SECONDS = 65;

let flushing = false;
/**
 * Skickar kön i ordning. Stannar vid nätverksfel och utloggning; kastar bort objekt som servern nekar (4xx).
 * 429 (för många anrop) är undantaget: svaret är inte fel, så klienten väntar Retry-After och försöker samma post igen.
 * Efter några försök i följd stannar den och lämnar resten i kön till nästa tömning. Inget svar kastas bort på grund av 429.
 */
export async function flushQueue(): Promise<number> {
  if (flushing) return 0;
  const userId = getAuth().user?.id;
  if (!userId) return 0; // utloggad: inget skickas, kön ligger kvar
  flushing = true;
  let sent = 0;
  try {
    for (const it of await all()) {
      const owner = (it as { userId?: string }).userId;
      if (!owner) {
        await queue.del(it.id); // från före konton: kan inte tillskrivas en användare
        continue;
      }
      if (owner !== userId) continue; // någon annans: rör inte
      if (getAuth().user?.id !== userId) break; // användaren byttes eller loggades ut under tiden
      try {
        for (let attempt = 0; ; attempt++) {
          try {
            if (it.kind === 'review') await api.review(it.body);
            else await api.known(it.clozeId);
            break;
          } catch (e) {
            if (!(e instanceof ApiError) || e.status !== 429 || attempt >= MAX_RATE_LIMIT_RETRIES) throw e;
            const seconds = Math.min(Math.max(e.retryAfter ?? DEFAULT_RETRY_SECONDS, 1), MAX_RETRY_SECONDS);
            await queueTimers.wait(seconds * 1000);
            if (getAuth().user?.id !== userId) return sent; // utloggad eller användarbyte under väntan: posten ligger kvar
          }
        }
        await queue.del(it.id);
        sent++;
      } catch (e) {
        // Obekräftad e-post: svaren är inte fel, de får vänta tills adressen är bekräftad.
        if (e instanceof ApiError && e.code === EMAIL_NOT_VERIFIED) break;
        if (e instanceof ApiError && e.status === 429) break; // fortfarande bromsad efter flera försök: ligger kvar till nästa tömning
        if (e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 401) {
          await queue.del(it.id);
          continue;
        }
        break;
      }
    }
  } finally {
    flushing = false;
    notify();
  }
  return sent;
}

export function onQueueChange(fn: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  window.addEventListener(EVENT, fn);
  return () => window.removeEventListener(EVENT, fn);
}
