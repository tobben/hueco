import { spawn, type ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * Kontraktstest för mock-servern: varje svar valideras mot docs/openapi.json. Då kan mocken inte glida från kontraktet,
 * och ett nytt endpoint i schemat utan täckning här fäller testet.
 *
 * Valideringen speglar `--properties-required-by-default` i gen:api: alla egenskaper ska finnas, `nullable` tillåter null,
 * och `additionalProperties: false` förbjuder extra fält.
 */
type Schema = {
  $ref?: string; type?: string; format?: string; nullable?: boolean; items?: Schema;
  properties?: Record<string, Schema>; additionalProperties?: boolean | Schema; required?: string[];
};
interface Op { responses: Record<string, { content?: Record<string, { schema: Schema }> }>; }
interface Spec { paths: Record<string, Record<string, Op>>; components: { schemas: Record<string, Schema> }; }

const spec = JSON.parse(readFileSync(fileURLToPath(new URL('../../docs/openapi.json', import.meta.url)), 'utf8')) as Spec;
const mockPath = fileURLToPath(new URL('../dev-mock/server.mjs', import.meta.url));
const PORT = 5197;
const BASE = `http://127.0.0.1:${PORT}`;

function validate(schema: Schema, value: unknown, at: string): string[] {
  if (schema.$ref) return validate(spec.components.schemas[schema.$ref.split('/').pop()!], value, at);
  if (value === null) return schema.nullable ? [] : [`${at}: null men inte nullable`];
  const t = schema.type;
  if (t === 'string') {
    if (typeof value !== 'string') return [`${at}: väntade string, fick ${typeof value}`];
    if (schema.format === 'date-time' && Number.isNaN(Date.parse(value))) return [`${at}: ogiltig date-time "${value}"`];
    if (schema.format === 'uuid' && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) return [`${at}: ogiltig uuid "${value}"`];
    return [];
  }
  if (t === 'integer') return Number.isInteger(value) ? [] : [`${at}: väntade heltal, fick ${JSON.stringify(value)}`];
  if (t === 'number') return typeof value === 'number' ? [] : [`${at}: väntade number, fick ${typeof value}`];
  if (t === 'boolean') return typeof value === 'boolean' ? [] : [`${at}: väntade boolean, fick ${typeof value}`];
  if (t === 'array') {
    if (!Array.isArray(value)) return [`${at}: väntade array`];
    return value.flatMap((v, i) => validate(schema.items!, v, `${at}[${i}]`));
  }
  if (t === 'object' || schema.properties) {
    if (typeof value !== 'object' || Array.isArray(value)) return [`${at}: väntade objekt`];
    const obj = value as Record<string, unknown>;
    const props = schema.properties ?? {};
    const errs: string[] = [];
    for (const [k, s] of Object.entries(props)) {
      if (!(k in obj)) errs.push(`${at}.${k}: saknas`);
      else errs.push(...validate(s, obj[k], `${at}.${k}`));
    }
    if (schema.additionalProperties === false) for (const k of Object.keys(obj)) if (!(k in props)) errs.push(`${at}.${k}: finns inte i schemat`);
    return errs;
  }
  return [];
}

let child: ChildProcess;
const covered = new Set<string>();

interface Res { status: number; body: unknown; headers: Headers }
async function call(method: string, specPath: string, actualPath: string, opts: { body?: unknown; token?: string; expect: number }): Promise<Res> {
  const res = await fetch(BASE + actualPath, {
    method,
    headers: { ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined
  });
  const text = await res.text();
  const body = text ? JSON.parse(text) : undefined;
  expect(res.status, `${method} ${actualPath}: ${text}`).toBe(opts.expect);

  const op = spec.paths[specPath]?.[method.toLowerCase()];
  expect(op, `${method} ${specPath} finns i schemat`).toBeDefined();
  covered.add(`${method} ${specPath}`);
  const doc = op.responses[String(res.status)];
  if (!doc) {
    // Schemat listar inte 401 per endpoint (säkerhet är global). Allt annat måste vara dokumenterat.
    expect(res.status, `${method} ${specPath} svarade ${res.status}, som inte finns i schemat`).toBe(401);
    return { status: res.status, body, headers: res.headers };
  }
  const json = doc.content?.['application/json']?.schema;
  if (json) expect(validate(json, body, '$'), `${method} ${specPath} → ${res.status}`).toEqual([]);
  else expect(body, `${method} ${specPath} → ${res.status} ska sakna kropp`).toBeUndefined();
  return { status: res.status, body, headers: res.headers };
}

beforeAll(async () => {
  child = spawn(process.execPath, [mockPath], { env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('mocken startade inte')), 8000);
    child.stdout!.on('data', (d: Buffer) => { if (String(d).includes('Hueco-mock')) { clearTimeout(t); resolve(); } });
    child.on('error', reject);
  });
}, 15000);
afterAll(() => { child?.kill(); });

describe('mock-servern följer docs/openapi.json', () => {
  it('varje svar matchar schemat, och alla endpoints i schemat är täckta', async () => {
    const email = 'kontrakt@example.com';
    const pw = 'ett-langt-losenord';

    // --- konto ---
    await call('POST', '/api/v1/auth/register', '/api/v1/auth/register', { body: { email: 'a', password: 'kort', displayName: 'T' }, expect: 400 });
    const reg = await call('POST', '/api/v1/auth/register', '/api/v1/auth/register', { body: { email, password: pw, displayName: 'Kontrakt' }, expect: 201 });
    await call('POST', '/api/v1/auth/register', '/api/v1/auth/register', { body: { email, password: pw, displayName: 'Kontrakt' }, expect: 409 });
    await call('POST', '/api/v1/auth/login', '/api/v1/auth/login', { body: { email, password: 'fel' }, expect: 401 });
    const login = (await call('POST', '/api/v1/auth/login', '/api/v1/auth/login', { body: { email, password: pw }, expect: 200 })).body as { accessToken: string; refreshToken: string };
    expect((reg.body as { user: { email: string } }).user.email).toBe(email);
    await call('POST', '/api/v1/auth/refresh', '/api/v1/auth/refresh', { body: { refreshToken: 'finns-inte' }, expect: 401 });
    const refreshed = (await call('POST', '/api/v1/auth/refresh', '/api/v1/auth/refresh', { body: { refreshToken: login.refreshToken }, expect: 200 })).body as { accessToken: string; refreshToken: string };
    const token = refreshed.accessToken;

    // --- token krävs ---
    await call('GET', '/api/v1/stats', '/api/v1/stats', { expect: 401 });
    await call('GET', '/api/v1/me', '/api/v1/me', { token: 'trasig', expect: 401 });

    // --- profil ---
    const me = (await call('GET', '/api/v1/me', '/api/v1/me', { token, expect: 200 })).body as { activeCourseId: number };
    await call('PUT', '/api/v1/me', '/api/v1/me', { token, body: { displayName: '' }, expect: 400 });
    await call('PUT', '/api/v1/me', '/api/v1/me', { token, body: { displayName: 'Nytt namn' }, expect: 200 });

    // --- innehåll ---
    const course = `course=${me.activeCourseId}`;
    await call('GET', '/api/v1/collections', `/api/v1/collections?${course}`, { token, expect: 200 });
    await call('GET', '/api/v1/collections', '/api/v1/collections?course=999', { token, expect: 404 });
    await call('GET', '/api/v1/stats', `/api/v1/stats?${course}`, { token, expect: 200 });
    await call('GET', '/api/v1/stats', '/api/v1/stats?course=999', { token, expect: 404 });
    const choice = (await call('GET', '/api/v1/session', `/api/v1/session?mode=choice&size=3&${course}`, { token, expect: 200 })).body as { cards: { clozeId: number; options: string[] | null; answer: string }[] };
    expect(choice.cards[0].options).toContain(choice.cards[0].answer);
    const typed = (await call('GET', '/api/v1/session', '/api/v1/session?mode=type&size=3', { token, expect: 200 })).body as { cards: { options: string[] | null }[] };
    expect(typed.cards[0].options).toBeNull();
    await call('GET', '/api/v1/session', '/api/v1/session?mode=listen&size=2', { token, expect: 200 });
    await call('GET', '/api/v1/session', '/api/v1/session?mode=type&course=999', { token, expect: 404 });

    const first = choice.cards[0];
    await call('POST', '/api/v1/reviews', '/api/v1/reviews', { token, body: { clozeId: first.clozeId, mode: 'choice', answer: first.answer, elapsedMs: 2500, hintUsed: false, clientId: 'k1', answeredAt: new Date().toISOString() }, expect: 200 });
    await call('POST', '/api/v1/reviews', '/api/v1/reviews', { token, body: { clozeId: first.clozeId, mode: 'nej', answer: 'x', elapsedMs: 1, hintUsed: false }, expect: 400 });
    await call('POST', '/api/v1/reviews', '/api/v1/reviews', { token, body: { clozeId: 424242, mode: 'type', answer: 'x', elapsedMs: 1, hintUsed: false }, expect: 404 });
    await call('POST', '/api/v1/cards/{clozeId}/known', `/api/v1/cards/${choice.cards[1].clozeId}/known`, { token, expect: 200 });
    await call('POST', '/api/v1/cards/{clozeId}/known', '/api/v1/cards/424242/known', { token, expect: 404 });

    const settings = (await call('GET', '/api/v1/settings', '/api/v1/settings', { token, expect: 200 })).body as Record<string, unknown>;
    await call('PUT', '/api/v1/settings', '/api/v1/settings', { token, body: { ...settings, newPerDay: 15 }, expect: 200 });
    await call('PUT', '/api/v1/settings', '/api/v1/settings', { token, body: { ...settings, newPerDay: -1 }, expect: 400 });
    await call('GET', '/api/v1/about', '/api/v1/about', { token, expect: 200 });

    // --- export (ExportDto) ---
    const exp = (await call('GET', '/api/v1/me/export', '/api/v1/me/export', { token, expect: 200 })).body as { profile: { email: string }; reviews: unknown[]; cards: unknown[] };
    expect(exp.profile.email).toBe(email);
    expect(exp.reviews).toHaveLength(1);
    expect(exp.cards.length).toBeGreaterThan(0);

    // --- hälsa ---
    await call('GET', '/healthz', '/healthz', { expect: 200 });

    // --- utloggning ---
    await call('POST', '/api/v1/auth/logout-all', '/api/v1/auth/logout-all', { token, expect: 204 });
    await call('POST', '/api/v1/auth/logout', '/api/v1/auth/logout', { body: { refreshToken: refreshed.refreshToken }, expect: 204 });
    const again = (await call('POST', '/api/v1/auth/login', '/api/v1/auth/login', { body: { email, password: pw }, expect: 200 })).body as { accessToken: string; refreshToken: string };

    // --- radering: fel lösenord = 403 (inte 401), rätt = 204 ---
    await call('DELETE', '/api/v1/me', '/api/v1/me', { token: again.accessToken, body: { password: 'fel' }, expect: 403 });
    await call('DELETE', '/api/v1/me', '/api/v1/me', { token: 'utgången', body: { password: pw }, expect: 401 });
    await call('DELETE', '/api/v1/me', '/api/v1/me', { token: again.accessToken, body: { password: pw }, expect: 204 });
    await call('POST', '/api/v1/auth/login', '/api/v1/auth/login', { body: { email, password: pw }, expect: 401 });

    // --- täckning: varje endpoint i schemat har anropats ---
    const all = Object.entries(spec.paths).flatMap(([p, ops]) => Object.keys(ops).map((m) => `${m.toUpperCase()} ${p}`));
    expect(all.filter((k) => !covered.has(k)), 'endpoints i schemat som testet inte anropar').toEqual([]);
  }, 20000);

  it('validatorn fångar avvikelser (så testet inte är verkningslöst)', () => {
    const card = spec.components.schemas.CollectionDto;
    expect(validate(card, { slug: 'a', name: 'b', total: 1, seen: 1 }, '$')).toEqual([]);
    expect(validate(card, { slug: 'a', name: 'b', total: 1 }, '$')).toEqual(['$.seen: saknas']);
    expect(validate(card, { slug: 'a', name: 'b', total: 1.5, seen: 1 }, '$')[0]).toMatch(/heltal/);
    expect(validate(card, { slug: 'a', name: 'b', total: 1, seen: 1, extra: 1 }, '$')).toEqual(['$.extra: finns inte i schemat']);
    expect(validate(card, { slug: null, name: 'b', total: 1, seen: 1 }, '$')[0]).toMatch(/nullable/);
    expect(validate(spec.components.schemas.CardDto, { audioUrl: null }, '$').some((e) => e.includes('audioUrl'))).toBe(false);
  });
});
