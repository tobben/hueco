import { del, get, set, keys, createStore } from 'idb-keyval';
import { api, ApiError } from '../api';
import type { ReviewRequest } from './types';

/** Offline-kö i IndexedDB. Objekten töms i ordning när nätet är tillbaka. */
export type QueueItem =
  | { id: string; kind: 'review'; body: ReviewRequest; createdAt: number }
  | { id: string; kind: 'known'; clozeId: number; createdAt: number };

let store: ReturnType<typeof createStore> | undefined;
const st = () => (store ??= createStore('hueco', 'queue'));
let cacheStore: ReturnType<typeof createStore> | undefined;
const cs = () => (cacheStore ??= createStore('hueco-cache', 'kv'));

const EVENT = 'hueco:queue';
const notify = () => window.dispatchEvent(new Event(EVENT));

export function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export async function enqueue(item: QueueItem) {
  await set(item.id, item, st());
  notify();
}

export async function queueSize(): Promise<number> {
  return (await keys(st())).length;
}

export async function cacheSet(key: string, value: unknown) {
  await set(key, value, cs());
}
export async function cacheGet<T>(key: string): Promise<T | undefined> {
  return get<T>(key, cs());
}

let flushing = false;
/** Skickar kön i ordning. Stannar vid nätverksfel; kastar bort objekt som servern nekar (4xx). */
export async function flushQueue(): Promise<number> {
  if (flushing) return 0;
  flushing = true;
  let sent = 0;
  try {
    const ks = await keys<string>(st());
    const items = (await Promise.all(ks.map((k) => get<QueueItem>(k, st()))))
      .filter((x): x is QueueItem => !!x)
      .sort((a, b) => a.createdAt - b.createdAt);
    for (const it of items) {
      try {
        if (it.kind === 'review') await api.review(it.body);
        else await api.known(it.clozeId);
        await del(it.id, st());
        sent++;
      } catch (e) {
        if (e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 401) {
          await del(it.id, st());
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
  window.addEventListener(EVENT, fn);
  return () => window.removeEventListener(EVENT, fn);
}
