import { getSettings } from './lib/settings';
import type {
  About,
  CollectionInfo,
  KnownResponse,
  ReviewRequest,
  ReviewResponse,
  ServerSettings,
  SessionResponse,
  Stats,
  Mode
} from './lib/types';

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public network = false
  ) {
    super(message);
  }
}

export function apiBase(): string {
  const base = getSettings().apiBase.trim() || (import.meta.env.VITE_API_URL as string | undefined) || '';
  return base.replace(/\/+$/, '');
}

export function resolveUrl(url: string): string {
  return /^https?:\/\//i.test(url) ? url : apiBase() + url;
}

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const key = getSettings().apiKey.trim();
  const headers = new Headers(init.headers);
  if (key) headers.set('X-Api-Key', key);
  if (init.body) headers.set('Content-Type', 'application/json');
  let res: Response;
  try {
    res = await fetch(apiBase() + path, { ...init, headers });
  } catch {
    throw new ApiError('Kan inte nå servern. Kontrollera nätet och API-adressen i Inställningar.', 0, true);
  }
  if (res.status === 401) {
    throw new ApiError('Servern avvisade API-nyckeln. Kontrollera nyckeln i Inställningar.', 401);
  }
  if (!res.ok) {
    let detail = '';
    try {
      detail = ((await res.json()) as { error?: string }).error ?? '';
    } catch {
      /* ingen JSON */
    }
    throw new ApiError(detail || `Servern svarade ${res.status}.`, res.status);
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export const api = {
  session: (mode: Mode, size = 10, collection?: string) =>
    req<SessionResponse>(
      `/api/session?mode=${mode}&size=${size}${collection ? `&collection=${encodeURIComponent(collection)}` : ''}`
    ),
  review: (body: ReviewRequest) =>
    req<ReviewResponse>('/api/reviews', { method: 'POST', body: JSON.stringify(body) }),
  known: (clozeId: number) => req<KnownResponse>(`/api/cards/${clozeId}/known`, { method: 'POST' }),
  stats: () => req<Stats>('/api/stats'),
  collections: () => req<CollectionInfo[]>('/api/collections'),
  settings: () => req<ServerSettings>('/api/settings'),
  saveSettings: (s: ServerSettings) =>
    req<ServerSettings>('/api/settings', { method: 'PUT', body: JSON.stringify(s) }),
  about: () => req<About>('/api/about')
};
