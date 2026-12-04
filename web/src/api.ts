import { noteWordRemoved, noteWordSaved } from './lib/savedWords';
import { clearAuth, getActiveCourseId, getAuth, setTokens } from './lib/auth';
import { EMAIL_NOT_VERIFIED, markEmailBlocked } from './lib/gate';
import { getSettings } from './lib/settings';
import { conjugationQuery } from './lib/conjugation';
import { cleanInviteCode, parseMode, registerErrorMessage, type RegistrationMode } from './lib/registration';
import type { components } from './api/schema';
import type {
  About,
  Achievements,
  AuthResponse,
  CollectionInfo,
  ConjugationSet,
  WeakPoint,
  ErrorStats,
  WeekReport,
  AdminReport,
  AdminFeedbackPage,
  AdminMetrics,
  Progress,
  ExplainStatus,
  Explanation,
  HiddenCloze,
  PlacementResult,
  PlacementStart,
  KnownResponse,
  Me,
  Mode,
  Reminder,
  ReminderUpdate,
  ReviewRequest,
  ReviewResponse,
  ServerSettings,
  SessionResponse,
  Lookup,
  Stats,
  UserWords,
  UserWord
} from './lib/types';

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public network = false,
    /** Maskinläsbar felkod från servern, till exempel `invalid_token` eller `email_not_verified`. */
    public code: string | null = null,
    /** Sekunder att vänta enligt serverns Retry-After (vid 429), annars null. */
    public retryAfter: number | null = null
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
const SERVER_MSG = 'Servern har problem just nu. Försök igen om en stund.';
const GENERIC_MSG = 'Något gick fel. Försök igen.';
/** Begriplig svenska i stället för råa statuskoder ("Servern svarade 502.") när servern inte skickat något eget meddelande. */
export const statusMessage = (status: number): string => (status >= 500 ? SERVER_MSG : GENERIC_MSG);
const INVALID_LINK_MSG = 'Länken är ogiltig eller har gått ut.';

interface ErrorBody {
  error: string;
  code: string | null;
}

async function errorBody(res: Response): Promise<ErrorBody> {
  try {
    const b = (await res.json()) as { error?: string; code?: string | null };
    return { error: b.error ?? '', code: b.code ?? null };
  } catch {
    return { error: '', code: null }; // ingen JSON
  }
}

/**
 * 403 från en åtgärd som kräver lösenordet betyder normalt fel lösenord (svaret har ingen kod). Spärren för obekräftad e-post går den vanliga vägen
 * (parse). Ett 403 med någon annan kod är en spärr som servern förklarar själv: visa dess text i stället för att gissa "fel lösenord".
 */
async function throwForbidden(res: Response, wrongPassword: string): Promise<void> {
  const b = await errorBody(res.clone());
  if (b.code === EMAIL_NOT_VERIFIED) return;
  throw new ApiError(b.code && b.error ? b.error : wrongPassword, 403);
}

async function detail(res: Response): Promise<string> {
  return (await errorBody(res)).error;
}

/** Bygger ett ApiError ur ett felsvar och behåller serverns felkod. */
async function toError(res: Response, overrides: Record<number, string> = {}): Promise<ApiError> {
  const b = await errorBody(res);
  const retry = Number(res.headers.get('Retry-After'));
  return new ApiError(
    overrides[res.status] ?? (b.error || statusMessage(res.status)),
    res.status,
    false,
    b.code,
    Number.isFinite(retry) && retry > 0 ? retry : null
  );
}

/** Sätter spärren om servern kräver bekräftad e-post. Läser en kopia, så att svaret fortfarande går att läsa. */
async function noteGate(res: Response): Promise<void> {
  if (res.status !== 403) return;
  if ((await errorBody(res.clone())).code === EMAIL_NOT_VERIFIED) markEmailBlocked();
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
  if (!res.ok) throw new ApiError(statusMessage(res.status), res.status);
  setTokens((await res.json()) as AuthResponse);
  return true;
}

/** Skickar ett inloggat anrop. Vid 401 förnyas tokens en gång och anropet görs om, annars loggas användaren ut. */
async function send(path: string, init: RequestInit = {}): Promise<Response> {
  let res = await rawFetch(path, init, getAuth().accessToken);
  if (res.status !== 401) {
    await noteGate(res);
    return res;
  }

  if (await refreshTokens()) {
    res = await rawFetch(path, init, getAuth().accessToken);
    if (res.status !== 401) {
      await noteGate(res);
      return res;
    }
    clearAuth();
  }
  throw new ApiError(SESSION_MSG, 401);
}

async function parse<T>(res: Response): Promise<T> {
  if (!res.ok) throw await toError(res);
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

const req = async <T>(path: string, init: RequestInit = {}) => parse<T>(await send(path, init));

/** Anrop utan token (inloggning och registrering). Statuskoder tolkas av anroparen. */
async function open(path: string, body: unknown, errors: Record<number, string>): Promise<AuthResponse> {
  const res = await rawFetch(`${V1}${path}`, { method: 'POST', body: JSON.stringify(body) }, '');
  if (!res.ok) throw await toError(res, errors);
  return (await res.json()) as AuthResponse;
}

/** Anrop utan token som svarar utan kropp (204): glömt lösenord, återställning, verifiering. */
async function openVoid(path: string, body: unknown, errors: Record<number, string> = {}): Promise<void> {
  const res = await rawFetch(`${V1}${path}`, { method: 'POST', body: JSON.stringify(body) }, '');
  if (!res.ok) {
    const e = await toError(res, errors);
    // 400 med invalid_token: samma tydliga text oavsett vad servern skriver.
    if (e.code === 'invalid_token') e.message = INVALID_LINK_MSG;
    throw e;
  }
}

function course(first: boolean): string {
  const id = getActiveCourseId();
  return id === undefined ? '' : `${first ? '?' : '&'}course=${id}`;
}

export const api = {
  // --- konto ---
  register: async (email: string, password: string, displayName: string, inviteCode?: string) => {
    try {
      return await open('/auth/register', { email, password, displayName, inviteCode: cleanInviteCode(inviteCode ?? '') } satisfies Schemas['RegisterRequest'], {
        409: 'Det finns redan ett konto med den e-postadressen.',
        400: 'Kontrollera e-postadressen och välj ett lösenord på minst 10 tecken.'
      });
    } catch (e) {
      // 403 med kod: begriplig svenska i stället för serverns text. Koden själv skrivs aldrig i något fel eller någon logg.
      if (e instanceof ApiError && e.status === 403) {
        const msg = registerErrorMessage(e.code);
        if (msg) e.message = msg;
      }
      throw e;
    }
  },
  /** Vem som får skapa konto. Anonymt och utan koder. Går det inte att läsa räknas det som öppet: servern avgör ändå vid registreringen. */
  registrationMode: async (): Promise<RegistrationMode> => {
    try {
      const res = await rawFetch(`${V1}/auth/registration`, { method: 'GET' }, '');
      return res.ok ? parseMode(await res.json()) : 'open';
    } catch {
      return 'open';
    }
  },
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
    if (!res.ok) throw new ApiError((await detail(res)) || statusMessage(res.status), res.status);
    return res.blob();
  },
  /**
   * Export till Anki (E2-10): en textfil som Ankis egen import läser. Servern strömmar den, och fel kommer som JSON före någon fil
   * (404 `nothing_to_export`, 422 `export_too_large`, 429 vid exportgränsen). Gäller aktiv kurs.
   */
  exportAnki: async (scope: 'learned' | 'seen' | 'hard' | 'collection', opts: { collection?: string; tags?: boolean } = {}) => {
    const q = new URLSearchParams({ scope });
    if (scope === 'collection' && opts.collection) q.set('collection', opts.collection);
    if (opts.tags) q.set('tags', 'true');
    const res = await send(`${V1}/me/export/anki?${q.toString()}${course(false)}`);
    if (!res.ok) throw await toError(res);
    return { blob: await res.blob(), disposition: res.headers.get('Content-Disposition') };
  },
  /**
   * Raderar kontot och all data oåterkalleligt. Servern svarar 403 vid fel lösenord. 401 betyder alltid ogiltig eller
   * utgången token och går den vanliga vägen (förnyelse, annars utloggning), så ingen gissning behövs här.
   */
  deleteMe: async (password: string) => {
    const res = await send(`${V1}/me`, { method: 'DELETE', body: JSON.stringify({ password } satisfies Schemas['DeleteMeRequest']) });
    // 403 betyder fel lösenord, utom när det är spärren för obekräftad e-post (då är lösenordet inte det som är fel).
    if (res.status === 403) await throwForbidden(res, WRONG_PASSWORD_MSG);
    return parse<void>(res);
  },

  // --- e-post och lösenord ---
  /** Svarar alltid lyckat, oavsett om adressen finns (servern avslöjar inte vilka konton som finns). */
  forgotPassword: (email: string) => openVoid('/auth/forgot-password', { email } satisfies Schemas['ForgotPasswordRequest']),
  resetPassword: (token: string, newPassword: string) =>
    openVoid('/auth/reset-password', { token, newPassword } satisfies Schemas['ResetPasswordRequest']),
  verifyEmail: (token: string) => openVoid('/auth/verify-email', { token } satisfies Schemas['VerifyEmailRequest']),
  confirmEmailChange: (token: string) =>
    openVoid('/auth/confirm-email-change', { token } satisfies Schemas['ConfirmEmailChangeRequest'], {
      409: 'Den adressen hann bli upptagen. Välj en annan i Inställningar.'
    }),
  /** Skickar om verifieringsmejlet. Servern är tyst om adressen redan är bekräftad eller om ett mejl nyss skickades. */
  resendVerification: () => req<void>(`${V1}/auth/resend-verification`, { method: 'POST' }),
  /**
   * Byter lösenord. Servern loggar ut alla andra enheter men ger den här en ny session, som ersätter de lagrade tokens
   * så att man inte kastas ut. 403 betyder fel nuvarande lösenord.
   */
  changePassword: async (currentPassword: string, newPassword: string) => {
    const res = await send(`${V1}/me/change-password`, {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword } satisfies Schemas['ChangePasswordRequest'])
    });
    if (res.status === 403) await throwForbidden(res, 'Fel nuvarande lösenord.');
    const session = await parse<AuthResponse>(res);
    setTokens(session);
    return session;
  },
  /** Skickar en bekräftelselänk till den nya adressen. Adressen byts först när länken öppnats. */
  changeEmail: async (newEmail: string, password: string) => {
    const res = await send(`${V1}/me/change-email`, {
      method: 'POST',
      body: JSON.stringify({ newEmail, password } satisfies Schemas['ChangeEmailRequest'])
    });
    if (res.status === 403) await throwForbidden(res, 'Fel lösenord.');
    if (res.status === 409) throw new ApiError('Den adressen används redan.', 409);
    return parse<void>(res);
  },

  // --- innehåll (gäller aktiv kurs) ---
  /** Utan `size` använder servern rundstorleken ur inställningarna. */
  /** `smart`: Dagens runda, servern väljer blandningen (kan inte kombineras med samling eller fokus). `errorKind`: träna ett felmönster (ADR 0015). */
  session: (mode: Mode, size?: number, collection?: string | null, focus?: 'hard' | null, speech?: boolean, smart?: boolean, errorKind?: string | null) =>
    req<SessionResponse>(
      `${V1}/session?mode=${mode}${size ? `&size=${size}` : ''}${collection ? `&collection=${encodeURIComponent(collection)}` : ''}${focus ? `&focus=${focus}` : ''}${speech ? '&tts=true' : ''}${smart ? '&smart=true' : ''}${errorKind ? `&errorKind=${encodeURIComponent(errorKind)}` : ''}${course(false)}`
    ),
  review: (body: ReviewRequest) => req<ReviewResponse>(`${V1}/reviews`, { method: 'POST', body: JSON.stringify(body) }),
  /** Ångra ett svar (E1-07). 204 = återställt; 409 = för sent eller kortet har ändrats; 404 = okänt. */
  undoReview: (clientId: string) => req<void>(`${V1}/reviews/${encodeURIComponent(clientId)}/undo`, { method: 'POST' }),
  known: (clozeId: number) => req<KnownResponse>(`${V1}/cards/${clozeId}/known`, { method: 'POST' }),
  /** `progress: true` ger också veckoserierna (`perWeek`); utan den är listan tom och anropet billigare. */
  stats: (progress = false) => req<Stats>(`${V1}/stats${progress ? `${course(true) || '?'}${course(true) ? '&' : ''}progress=true` : course(true)}`),
  /** Prestationer (E6), härledda ur historiken. Per kurs, som statistiken. */
  achievements: () => req<Achievements>(`${V1}/me/achievements${course(true)}`),
  collections: () => req<CollectionInfo[]>(`${V1}/collections${course(true)}`),
  /** Svagaste grammatikpunkterna de senaste 30 dagarna (minst 10 svar per spår), svagast först. Egen endpoint så att /stats förblir snabb. */
  weakPoints: () => req<WeakPoint[]>(`${V1}/stats/grammar${course(true)}`),
  /** Dina vanligaste fel (ADR 0015): felklasser de senaste 30 eller 90 dagarna. Tomt (`enough: false`) tills minst `minErrors` fel loggats. */
  /** Böj verbet (ADR 0017): en runda verbformer. `skip` och `retry` är det enheten minns (id:n). Kräver nät (köas aldrig). */
  conjugation: (opts: { tense?: string; size?: number; skip?: string[]; retry?: string[] } = {}) =>
    req<ConjugationSet>(`${V1}/conjugation${conjugationQuery({ ...opts, course: getActiveCourseId() })}`),
  errorStats: (days: 30 | 90 = 30) => req<ErrorStats>(`${V1}/stats/errors?days=${days}${course(false)}`),
  /** Veckorapporten (E15-07, ADR 0018): `offset` 0 = pågående vecka, -1 = förra, -2 = veckan före den. Måndag–söndag i kontots tidszon. */
  /** Ordförrådet över tid (E14-03, ADR 0027): en bild per dag med aktivitet, äldst först. Servern ser till att dagens bild finns. */
  progress: (days = 90) => req<Progress>(`${V1}/stats/progress?days=${days}${course(false)}`),
  weekReport: (offset: 0 | -1 | -2 = 0) => req<WeekReport>(`${V1}/stats/week?offset=${offset}${course(false)}`),
  settings: () => req<ServerSettings>(`${V1}/settings`),
  saveSettings: (s: ServerSettings) => req<ServerSettings>(`${V1}/settings`, { method: 'PUT', body: JSON.stringify(s) }),
  about: () => req<About>(`${V1}/about`),
  /** Daglig påminnelse (ADR 0013). `pushAvailable` är falskt när servern har push avstängt. */
  reminders: () => req<Reminder>(`${V1}/reminders`),
  saveReminder: (r: ReminderUpdate) => req<Reminder>(`${V1}/reminders`, { method: 'PUT', body: JSON.stringify(r) }),
  subscribePush: (s: { endpoint: string; p256dh: string; auth: string }) =>
    req<void>(`${V1}/push/subscription`, { method: 'PUT', body: JSON.stringify({ ...s, kind: 'webpush' } satisfies Schemas['PushSubscriptionRequest']) }),
  unsubscribePush: (endpoint: string) =>
    req<void>(`${V1}/push/unsubscribe`, { method: 'POST', body: JSON.stringify({ endpoint } satisfies Schemas['PushUnsubscribeRequest']) }),
  /** Ordslagning (E3). Ett okänt ord ger 404 med koden `unknown_word`; gränsen är 60 uppslag per minut. */
  lookup: (word: string, start = false) => req<Lookup>(`${V1}/lookup?word=${encodeURIComponent(word)}${start ? '&start=true' : ''}${course(false)}`),
  /** Mina ord (ADR 0014): sparade ord, nyast först. Kräver nät (köas aldrig). */
  myWords: () => req<UserWords>(`${V1}/me/words${course(true)}`),
  /** Sparar ordet (en form eller grundformen) som grundformen. Idempotent. `clozeId` är meningen ordet slogs upp i. 409 `words_limit` vid taket. */
  saveWord: (word: string, clozeId?: number) => {
    const q = new URLSearchParams();
    if (clozeId) q.set('clozeId', String(clozeId));
    const id = getActiveCourseId();
    if (id !== undefined) q.set('course', String(id));
    const qs = q.toString();
    return req<UserWord>(`${V1}/me/words/${encodeURIComponent(word)}${qs ? `?${qs}` : ''}`, { method: 'PUT' }).then((w) => { noteWordSaved(w.lemma); return w; });
  },
  removeWord: (lemma: string) => req<void>(`${V1}/me/words/${encodeURIComponent(lemma)}${course(true)}`, { method: 'DELETE' }).then(() => noteWordRemoved(lemma)),

  // --- placeringstest och startrang ---
  placement: () => req<PlacementStart>(`${V1}/placement${course(true)}`),
  /** `answer: null` = "Vet inte". Räknas som fel i uppskattningen men aldrig som en gissning. */
  submitPlacement: (answers: { clozeId: number; answer: string | null }[]) =>
    req<PlacementResult>(`${V1}/placement/results${course(true)}`, { method: 'POST', body: JSON.stringify({ answers } satisfies Schemas['PlacementSubmitRequest']) }),
  placementResults: () => req<PlacementResult[]>(`${V1}/placement/results${course(true)}`),
  setStartRank: (courseId: number, startRank: number) =>
    req<void>(`${V1}/courses/${courseId}/start-rank`, { method: 'PUT', body: JSON.stringify({ startRank } satisfies Schemas['StartRankRequest']) }),

  // --- AI-förklaring (kräver nät, köas aldrig) ---
  explainStatus: () => req<ExplainStatus>(`${V1}/explain/status`),
  explain: (clozeId: number, language: 'sv' | 'en') =>
    req<Explanation>(`${V1}/explain`, { method: 'POST', body: JSON.stringify({ clozeId, language } satisfies Schemas['ExplainRequest']) }),

  // --- anteckning, dölj, rapportera (kräver nät, köas aldrig) ---
  saveNote: (clozeId: number, text: string) =>
    req<void>(`${V1}/cards/${clozeId}/note`, { method: 'PUT', body: JSON.stringify({ text } satisfies Schemas['CardNoteRequest']) }),
  hide: (clozeId: number) => req<void>(`${V1}/cards/${clozeId}/hide`, { method: 'POST' }),
  unhide: (clozeId: number) => req<void>(`${V1}/cards/${clozeId}/hide`, { method: 'DELETE' }),
  hidden: () => req<HiddenCloze[]>(`${V1}/cards/hidden`),
  report: (clozeId: number, reason: string, comment: string) =>
    req<void>(`${V1}/cards/${clozeId}/report`, { method: 'POST', body: JSON.stringify({ reason, comment: comment.trim() || null } satisfies Schemas['ReportRequest']) }),

  /** Ge feedback: kräver nät (köas inte). Servern lägger själv till enhetsfamiljen; skärm och appversion skickas med. */
  feedback: (body: Schemas['FeedbackRequest']) => req<void>(`${V1}/feedback`, { method: 'POST', body: JSON.stringify(body) }),

  // --- administration (roll admin) ---
  adminFeedback: (opts: { kind?: string | null; handled?: boolean; page?: number } = {}) =>
    req<AdminFeedbackPage>(`${V1}/admin/feedback?handled=${opts.handled ? 'true' : 'false'}${opts.kind ? `&kind=${encodeURIComponent(opts.kind)}` : ''}&page=${opts.page ?? 1}&pageSize=20`),
  adminFeedbackHandled: (id: number) => req<void>(`${V1}/admin/feedback/${id}/handled`, { method: 'POST' }),
  adminReports: (resolved: boolean) => req<AdminReport[]>(`${V1}/admin/reports?resolved=${resolved}`),
  /** Produktmätning för ägaren (E14-12): bara aggregat. */
  adminMetrics: () => req<AdminMetrics>(`${V1}/admin/metrics`),
  adminResolve: (clozeId: number) => req<void>(`${V1}/admin/reports/${clozeId}/resolve`, { method: 'POST' }),
  adminAddAlternative: (clozeId: number, answer: string) =>
    req<void>(`${V1}/admin/clozes/${clozeId}/alternatives`, { method: 'POST', body: JSON.stringify({ answer } satisfies Schemas['AddAlternativeRequest']) }),
  adminRemoveAlternative: (clozeId: number, form: string) =>
    req<void>(`${V1}/admin/clozes/${clozeId}/alternatives/${encodeURIComponent(form)}`, { method: 'DELETE' }),
  adminSetDisabled: (clozeId: number, disabled: boolean) =>
    req<void>(`${V1}/admin/clozes/${clozeId}/disabled`, { method: 'PUT', body: JSON.stringify({ disabled } satisfies Schemas['SetDisabledRequest']) })
};
