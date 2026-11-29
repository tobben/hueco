import { clearAuth, getActiveCourseId, getAuth, setTokens } from './lib/auth';
import { getSettings } from './lib/settings';
import type { components } from './api/schema';
import type {
  About,
  AuthResponse,
  CollectionInfo,
  KnownResponse,
  Me,
  Mode,
  ReviewRequest,
  ReviewResponse,
  ServerSettings,
  SessionResponse,
  Stats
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

type Schemas = components['schemas'];

const V1 = '/api/v1';

export function apiBase(): string {
  const base = getSettings().apiBase.trim() || (import.meta.env.VITE_API_URL as string | undefined) || '';
  return base.replace(/\/+$/, '');
}

export function resolveUrl(url: string): string {
  return /^https?:\/\//i.test(url) ? url : apiBase() + url;
}

const NETWORK_MSG = 'Kan inte nå servern. Kontrollera nätet och API-adressen i Inställningar.';
const SESSION_MSG = 'Din session har gått ut. Logga in igen.';
const WRONG_PASSWORD_MSG = 'Fel lösenord. Kontot är inte raderat.';

async function detail(res: Response): Promise<string> {
  try {
    return ((await res.json()) as { error?: string }).error ?? '';
  } catch {
    return ''; // ingen JSON
  }
}

async function rawFetch(path: string, init: RequestInit, token: string): Promise<Response> {
  const headers = new Headers(init.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  try {
    return await fetch(apiBase() + path, { ...init, headers });
  } catch {
    throw new ApiError(NETWORK_MSG, 0, true);
  }
}

/**
 * Förnyar tokens. Samtidiga anrop delar samma löfte: refresh-token roteras av servern, så den får aldrig användas två gånger.
 * Returnerar false om servern nekar (då är användaren utloggad). Nätverksfel kastas som ApiError(network) utan att logga ut.
 */
let refreshing: Promise<boolean> | null = null;

export function refreshTokens(): Promise<boolean> {
  refreshing ??= doRefresh().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

async function doRefresh(): Promise<boolean> {
  const { refreshToken } = getAuth();
  if (!refreshToken) return false;
  const res = await rawFetch(`${V1}/auth/refresh`, { method: 'POST', body: JSON.stringify({ refreshToken } satisfies Schemas['RefreshRequest']) }, '');
  if (res.status === 401 || res.status === 400) {
    clearAuth();
    return false;
  }
  if (!res.ok) throw new ApiError(`Servern svarade ${res.status}.`, res.status);
  setTokens((await res.json()) as AuthResponse);
  return true;
}

/** Skickar ett inloggat anrop. Vid 401 förnyas tokens en gång och anropet görs om, annars loggas användaren ut. */
async function send(path: string, init: RequestInit = {}): Promise<Response> {
  let res = await rawFetch(path, init, getAuth().accessToken);
  if (res.status !== 401) return res;

  if (await refreshTokens()) {
    res = await rawFetch(path, init, getAuth().accessToken);
    if (res.status !== 401) return res;
    clearAuth();
  }
  throw new ApiError(SESSION_MSG, 401);
}

async function parse<T>(res: Response): Promise<T> {
  if (!res.ok) throw new ApiError((await detail(res)) || `Servern svarade ${res.status}.`, res.status);
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

const req = async <T>(path: string, init: RequestInit = {}) => parse<T>(await send(path, init));

/** Anrop utan token (inloggning och registrering). Statuskoder tolkas av anroparen. */
async function open(path: string, body: unknown, errors: Record<number, string>): Promise<AuthResponse> {
  const res = await rawFetch(`${V1}${path}`, { method: 'POST', body: JSON.stringify(body) }, '');
  if (!res.ok) {
    const d = await detail(res);
    throw new ApiError(errors[res.status] ?? (d || `Servern svarade ${res.status}.`), res.status);
  }
  return (await res.json()) as AuthResponse;
}

function course(first: boolean): string {
  const id = getActiveCourseId();
  return id === undefined ? '' : `${first ? '?' : '&'}course=${id}`;
}

export const api = {
  // --- konto ---
  register: (email: string, password: string, displayName: string) =>
    open('/auth/register', { email, password, displayName } satisfies Schemas['RegisterRequest'], {
      409: 'Det finns redan ett konto med den e-postadressen.',
      400: 'Kontrollera e-postadressen och välj ett lösenord på minst 10 tecken.'
    }),
  login: (email: string, password: string) =>
    open('/auth/login', { email, password } satisfies Schemas['LoginRequest'], { 401: 'Fel e-postadress eller lösenord.' }),
  /** Återkallar refresh-token på servern. Misslyckas det (offline) loggas man ändå ut lokalt av anroparen. */
  logout: async (refreshToken: string) => {
    try {
      await rawFetch(`${V1}/auth/logout`, { method: 'POST', body: JSON.stringify({ refreshToken } satisfies Schemas['LogoutRequest']) }, '');
    } catch {
      /* offline: lokal utloggning räcker */
    }
  },
  logoutAll: () => req<void>(`${V1}/auth/logout-all`, { method: 'POST' }),
  me: () => req<Me>(`${V1}/me`),
  updateMe: (displayName: string) => req<Me>(`${V1}/me`, { method: 'PUT', body: JSON.stringify({ displayName } satisfies Schemas['UpdateMeRequest']) }),
  exportMe: async (): Promise<Blob> => {
    const res = await send(`${V1}/me/export`);
    if (!res.ok) throw new ApiError((await detail(res)) || `Servern svarade ${res.status}.`, res.status);
    return res.blob();
  },
  /**
   * Raderar kontot och all data oåterkalleligt. Servern svarar 403 vid fel lösenord. 401 betyder alltid ogiltig eller
   * utgången token och går den vanliga vägen (förnyelse, annars utloggning), så ingen gissning behövs här.
   */
  deleteMe: async (password: string) => {
    const res = await send(`${V1}/me`, { method: 'DELETE', body: JSON.stringify({ password } satisfies Schemas['DeleteMeRequest']) });
    if (res.status === 403) throw new ApiError(WRONG_PASSWORD_MSG, 403);
    return parse<void>(res);
  },

  // --- innehåll (gäller aktiv kurs) ---
  session: (mode: Mode, size = 10, collection?: string) =>
    req<SessionResponse>(
      `${V1}/session?mode=${mode}&size=${size}${collection ? `&collection=${encodeURIComponent(collection)}` : ''}${course(false)}`
    ),
  review: (body: ReviewRequest) => req<ReviewResponse>(`${V1}/reviews`, { method: 'POST', body: JSON.stringify(body) }),
  known: (clozeId: number) => req<KnownResponse>(`${V1}/cards/${clozeId}/known`, { method: 'POST' }),
  stats: () => req<Stats>(`${V1}/stats${course(true)}`),
  collections: () => req<CollectionInfo[]>(`${V1}/collections${course(true)}`),
  settings: () => req<ServerSettings>(`${V1}/settings`),
  saveSettings: (s: ServerSettings) => req<ServerSettings>(`${V1}/settings`, { method: 'PUT', body: JSON.stringify(s) }),
  about: () => req<About>(`${V1}/about`)
};
