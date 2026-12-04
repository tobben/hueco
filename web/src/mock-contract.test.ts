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
  $ref?: string; allOf?: Schema[]; type?: string; format?: string; nullable?: boolean; items?: Schema;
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
  // En nullable objektegenskap skrivs allOf: [$ref] + nullable (se NullableObjectSchemaFilter på servern).
  if (schema.allOf) return schema.allOf.flatMap((s) => validate(s, value, at));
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
async function call(method: string, specPath: string, actualPath: string, opts: { body?: unknown; token?: string; expect: number; base?: string }): Promise<Res> {
  const res = await fetch((opts.base ?? BASE) + actualPath, {
    method,
    headers: { ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined
  });
  const text = await res.text();
  const body = text ? ((res.headers.get('content-type') ?? '').includes('json') ? JSON.parse(text) : text) : undefined;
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
  else if (doc.content?.['text/plain']) expect(typeof body, `${method} ${specPath} → ${res.status} ska vara text`).toBe('string');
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
    const mode = await call('GET', '/api/v1/auth/registration', '/api/v1/auth/registration', { expect: 200 });
    expect(mode.body).toEqual({ mode: 'open' });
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
    await call('GET', '/api/v1/stats/grammar', `/api/v1/stats/grammar?${course}`, { token, expect: 200 });
    await call('GET', '/api/v1/stats/grammar', '/api/v1/stats/grammar?course=999', { token, expect: 404 });
    const st = (await call('GET', '/api/v1/stats', `/api/v1/stats?${course}&progress=true`, { token, expect: 200 })).body as { learnedLemmas: number; perWeek: { weekStart: string; learnedLemmas: number }[] };
    // Kontraktets löften om perWeek som schemat inte kan uttrycka: 12 måndagar i följd, och sista veckan är dagens total.
    expect(st.perWeek).toHaveLength(12);
    expect(st.perWeek.every((w) => new Date(`${w.weekStart}T12:00:00Z`).getUTCDay() === 1)).toBe(true);
    expect(st.perWeek.at(-1)!.learnedLemmas).toBe(st.learnedLemmas);
    // Utan progress=true är listan tom (Hem betalar inte för veckoserierna).
    expect(((await call('GET', '/api/v1/stats', `/api/v1/stats?${course}`, { token, expect: 200 })).body as { perWeek: unknown[] }).perWeek).toEqual([]);
    await call('GET', '/api/v1/stats', '/api/v1/stats?course=999', { token, expect: 404 });
    // Täckning (E3): löften som schemat inte uttrycker. Bara med progress=true; målen stiger; kurvan växer och slutar på alla ord och 100 %; reached följer pct.
    const withCov = st as unknown as { coverage: { pct: number; learnedLemmas: number; ofTop: number; goals: { targetPct: number; words: number; missing: number; reached: boolean }[]; curve: { words: number; pct: number }[] } };
    const cov = withCov.coverage;
    expect(cov.pct).toBeGreaterThan(0);
    expect(cov.pct).toBeLessThanOrEqual(100);
    expect(cov.goals.map((g) => g.targetPct)).toEqual([80, 90, 95]);
    expect(cov.goals.map((g) => g.words)).toEqual([...cov.goals.map((g) => g.words)].sort((a, b) => a - b));
    expect(cov.goals.every((g) => g.reached === cov.pct >= g.targetPct && g.missing >= 0 && g.words <= cov.ofTop)).toBe(true);
    expect(cov.curve.at(-1)).toEqual({ words: cov.ofTop, pct: 100 });
    expect(cov.curve.map((p) => p.pct)).toEqual([...cov.curve.map((p) => p.pct)].sort((a, b) => a - b));
    expect(cov.curve.map((p) => p.words)).toEqual([...cov.curve.map((p) => p.words)].sort((a, b) => a - b));
    expect(((await call('GET', '/api/v1/stats', `/api/v1/stats?${course}`, { token, expect: 200 })).body as { coverage: unknown }).coverage).toBeNull();

    // --- ordslagning (E3) ---
    await call('GET', '/api/v1/lookup', '/api/v1/lookup?word=vives', { expect: 401 });
    const lk = (await call('GET', '/api/v1/lookup', `/api/v1/lookup?word=VIVES&${course}`, { token, expect: 200 })).body as { word: string; lemma: string; inflectedFrom: string | null; partOfSpeech: string; glosses: string[]; frequencyRank: number | null; otherSenses: unknown[]; source: { license: string } };
    expect(lk).toMatchObject({ word: 'vives', lemma: 'vivir', inflectedFrom: 'vivir', partOfSpeech: 'verb', source: { license: 'CC BY-SA 3.0' } });
    expect(lk.glosses.length).toBeGreaterThan(0);
    expect(lk.otherSenses).toHaveLength(1);
    const direct = (await call('GET', '/api/v1/lookup', '/api/v1/lookup?word=Cocina', { token, expect: 200 })).body as { inflectedFrom: string | null; relation: string | null; gender: string | null };
    expect(direct).toMatchObject({ inflectedFrom: null, relation: null, gender: 'f' });
    expect(((await call('GET', '/api/v1/lookup', '/api/v1/lookup?word=niños', { token, expect: 200 })).body as { relation: string }).relation).toBe('plural av niño');
    // ADR 0023: ett okänt ord är 200 med found=false, tips och förslag (aldrig 404); tal och namn är inget fel
    const unknown = (await call('GET', '/api/v1/lookup', '/api/v1/lookup?word=sed', { token, expect: 200 })).body as { found: boolean; kind: string; hint: string; suggestions: string[]; lemma: string; glosses: string[] };
    expect(unknown).toMatchObject({ found: false, kind: 'unknown', lemma: '', glosses: [] });
    expect(unknown.hint.length).toBeGreaterThan(0);
    expect(Array.isArray(unknown.suggestions)).toBe(true);
    expect((await call('GET', '/api/v1/lookup', '/api/v1/lookup?word=1984', { token, expect: 200 })).body).toMatchObject({ found: true, kind: 'number', lemma: '1984' });
    expect((await call('GET', '/api/v1/lookup', `/api/v1/lookup?word=${encodeURIComponent('María')}`, { token, expect: 200 })).body).toMatchObject({ found: true, kind: 'name', lemma: 'María' });
    expect((await call('GET', '/api/v1/lookup', '/api/v1/lookup?word=cocína', { token, expect: 200 })).body).toMatchObject({ found: true, kind: 'entry', rule: 'accent' });
    expect((await call('GET', '/api/v1/lookup', '/api/v1/lookup?word=Cocina&start=true', { token, expect: 200 })).body).toMatchObject({ note: null });
    expect(((await call('GET', '/api/v1/lookup', '/api/v1/lookup?word=', { token, expect: 400 })).body as { code: string }).code).toBe('invalid_word');
    await call('GET', '/api/v1/lookup', `/api/v1/lookup?word=${'a'.repeat(65)}`, { token, expect: 400 });
    await call('GET', '/api/v1/lookup', '/api/v1/lookup?word=a&course=999', { token, expect: 404 });

    // --- mina ord (ADR 0014) ---
    type Mine = { words: { lemma: string; form: string; sentences: number; glosses: string[] }[]; max: number };
    expect(((await call('GET', '/api/v1/me/words', '/api/v1/me/words', { token, expect: 200 })).body as Mine).words).toEqual([]);
    expect(((await call('GET', '/api/v1/collections', '/api/v1/collections', { token, expect: 200 })).body as { slug: string }[]).some((c) => c.slug === 'mina-ord')).toBe(false);
    const saved = (await call('PUT', '/api/v1/me/words/{word}', '/api/v1/me/words/Vives?clozeId=6', { token, expect: 200 })).body as { lemma: string; form: string; sentences: number; sourceClozeId: number };
    expect(saved).toMatchObject({ lemma: 'vivir', form: 'vives', sentences: 2, sourceClozeId: 6 });
    await call('PUT', '/api/v1/me/words/{word}', '/api/v1/me/words/vivir', { token, expect: 200 });   // idempotent
    await call('PUT', '/api/v1/me/words/{word}', '/api/v1/me/words/sed', { token, expect: 404 });
    await call('PUT', '/api/v1/me/words/{word}', `/api/v1/me/words/${'a'.repeat(65)}`, { token, expect: 400 });
    await call('PUT', '/api/v1/me/words/{word}', '/api/v1/me/words/madrid', { token, expect: 200 });   // egennamn utan meningar
    const mine = (await call('GET', '/api/v1/me/words', '/api/v1/me/words', { token, expect: 200 })).body as Mine;
    expect(mine.words.map((w) => w.lemma).sort()).toEqual(['madrid', 'vivir']);
    expect(mine.words.find((w) => w.lemma === 'madrid')!.sentences).toBe(0);
    const col = ((await call('GET', '/api/v1/collections', '/api/v1/collections', { token, expect: 200 })).body as { slug: string; total: number; kind: string }[])[0];
    expect(col).toMatchObject({ slug: 'mina-ord', total: 2, kind: 'personal' });
    const mineRound = (await call('GET', '/api/v1/session', '/api/v1/session?mode=type&collection=mina-ord', { token, expect: 200 })).body as { cards: { lemma: string }[] };
    expect(mineRound.cards.map((c) => c.lemma)).toEqual(['vivir', 'vivir']);   // den förfallna meningen och en ny
    expect(((await call('GET', '/api/v1/me/export', '/api/v1/me/export', { token, expect: 200 })).body as { words: { lemma: string }[] }).words.map((w) => w.lemma).sort()).toEqual(['madrid', 'vivir']);
    await call('DELETE', '/api/v1/me/words/{lemma}', '/api/v1/me/words/madrid', { token, expect: 204 });
    await call('DELETE', '/api/v1/me/words/{lemma}', '/api/v1/me/words/madrid', { token, expect: 204 });   // idempotent
    await call('DELETE', '/api/v1/me/words/{lemma}', '/api/v1/me/words/vivir', { token, expect: 204 });
    expect(((await call('GET', '/api/v1/me/words', '/api/v1/me/words', { token, expect: 200 })).body as Mine).words).toEqual([]);
    // Spelkänsla (E6): löften som schemat inte uttrycker. Nivån följer livstidspoängen, skydden är 0–max och prestationerna är de femton.
    const game = st as unknown as { points: { total: number }; level: { level: number; points: number; pointsToNext: number; nextLevelAt: number }; shields: { count: number; max: number } };
    expect(game.level.points).toBe(game.points.total);
    expect(game.level.pointsToNext).toBe(game.level.nextLevelAt - game.points.total);
    expect(game.shields.count).toBeLessThanOrEqual(game.shields.max);
    const ach = (await call('GET', '/api/v1/me/achievements', `/api/v1/me/achievements?${course}`, { token, expect: 200 })).body as { items: { id: string; earned: boolean }[]; earned: number; total: number };
    expect(ach.total).toBe(15);
    expect(new Set(ach.items.map((i) => i.id)).size).toBe(15);
    expect(ach.earned).toBe(ach.items.filter((i) => i.earned).length);
    await call('GET', '/api/v1/me/achievements', '/api/v1/me/achievements?course=999', { token, expect: 404 });
    await call('GET', '/api/v1/me/achievements', '/api/v1/me/achievements', { expect: 401 });
    const choice = (await call('GET', '/api/v1/session', `/api/v1/session?mode=choice&size=10&${course}`, { token, expect: 200 })).body as { cards: { clozeId: number; options: string[] | null; answer: string; isNew: boolean; masteryPct: number }[] };
    expect(choice.cards[0].options).toContain(choice.cards[0].answer);
    const typed = (await call('GET', '/api/v1/session', '/api/v1/session?mode=type&size=3', { token, expect: 200 })).body as { cards: { options: string[] | null }[] };
    expect(typed.cards[0].options).toBeNull();
    await call('GET', '/api/v1/session', '/api/v1/session?mode=listen&size=2', { token, expect: 200 });
    await call('GET', '/api/v1/session', '/api/v1/session?mode=type&course=999', { token, expect: 404 });
    // Dagens runda (E15-05, ADR 0016): varje kort bär reason och reasonLabel; vanliga rundor har dem som null; smart kan inte kombineras med samling eller fokus.
    const smart = (await call('GET', '/api/v1/session', '/api/v1/session?mode=choice&smart=true&size=10', { token, expect: 200 })).body as { cards: { clozeId: number; sentenceId: number; reason: string; reasonLabel: string }[] };
    expect(smart.cards.length).toBeGreaterThan(0);
    expect(new Set(smart.cards.map((c) => c.clozeId)).size).toBe(smart.cards.length);
    expect(new Set(smart.cards.map((c) => c.sentenceId)).size).toBe(smart.cards.length);
    for (const c of smart.cards) { expect(['due', 'weak', 'new', 'mine']).toContain(c.reason); expect(c.reasonLabel.length).toBeGreaterThan(0); }
    expect(choice.cards.every((c) => (c as { reason?: string | null }).reason === null)).toBe(true);
    await call('GET', '/api/v1/session', '/api/v1/session?mode=choice&smart=true&collection=top-1000', { token, expect: 400 });
    await call('GET', '/api/v1/session', '/api/v1/session?mode=choice&smart=true&focus=hard', { token, expect: 400 });
    // Översätt (E14-06): som Skriv (inga alternativ), okänt läge är 400, och bara målordet i meningen avgör svaret.
    const translated = (await call('GET', '/api/v1/session', '/api/v1/session?mode=translate&size=3', { token, expect: 200 })).body as { cards: { clozeId: number; mode: string; options: string[] | null; answer: string }[] };
    expect(translated.cards[0]).toMatchObject({ mode: 'translate', options: null });
    await call('GET', '/api/v1/session', '/api/v1/session?mode=oversatt', { token, expect: 400 });
    const tr = translated.cards[0];
    const trRev = (await call('POST', '/api/v1/reviews', '/api/v1/reviews', { token, body: { clozeId: tr.clozeId, mode: 'translate', answer: `¡Mi casa es ${tr.answer.toUpperCase()}, sí!`, elapsedMs: 9000, hintUsed: false, clientId: 'tr1' }, expect: 200 })).body as { verdict: string; points: number };
    expect(trRev.verdict).toBe('correct');
    expect(trRev.points).toBeGreaterThan(0);
    await call('POST', '/api/v1/reviews/{clientId}/undo', '/api/v1/reviews/tr1/undo', { token, expect: 204 });
    const trWrong = (await call('POST', '/api/v1/reviews', '/api/v1/reviews', { token, body: { clozeId: tr.clozeId, mode: 'translate', answer: 'una frase sin el ordet', elapsedMs: 9000, hintUsed: false, clientId: 'tr2' }, expect: 200 })).body as { verdict: string; points: number };
    expect(trWrong).toMatchObject({ verdict: 'wrong', points: 0 });
    await call('POST', '/api/v1/reviews/{clientId}/undo', '/api/v1/reviews/tr2/undo', { token, expect: 204 });
    // Bara ordet är för kort för en mening: almost och inga poäng.
    const trBare = (await call('POST', '/api/v1/reviews', '/api/v1/reviews', { token, body: { clozeId: tr.clozeId, mode: 'translate', answer: tr.answer, elapsedMs: 1000, hintUsed: false, clientId: 'tr3' }, expect: 200 })).body as { verdict: string; points: number };
    expect(trBare).toMatchObject({ verdict: 'almost', points: 0 });
    await call('POST', '/api/v1/reviews/{clientId}/undo', '/api/v1/reviews/tr3/undo', { token, expect: 204 });
    await call('POST', '/api/v1/reviews', '/api/v1/reviews', { token, body: { clozeId: tr.clozeId, mode: 'translate', answer: 'x'.repeat(201), elapsedMs: 1, hintUsed: false }, expect: 400 });

    // Diktamen (E14-05): som Skriv i sessionen (inga alternativ), hela meningen rättas ordvis och utan tts=true krävs ljudfil (mocken har ljud).
    const dictated = (await call('GET', '/api/v1/session', '/api/v1/session?mode=dictate&size=3&tts=true', { token, expect: 200 })).body as { cards: { clozeId: number; mode: string; options: string[] | null; before: string; answer: string; after: string }[] };
    expect(dictated.cards[0]).toMatchObject({ mode: 'dictate', options: null });
    await call('GET', '/api/v1/session', '/api/v1/session?mode=dictate&size=3', { token, expect: 200 });
    await call('GET', '/api/v1/session', '/api/v1/session?mode=diktamen', { token, expect: 400 });
    const dc = dictated.cards[0];
    const sentence = dc.before + dc.answer + dc.after;
    const dRight = (await call('POST', '/api/v1/reviews', '/api/v1/reviews', { token, body: { clozeId: dc.clozeId, mode: 'dictate', answer: sentence.toUpperCase().replace(/[.!?]+$/, ''), elapsedMs: 9000, hintUsed: false, clientId: 'dk1' }, expect: 200 })).body as { verdict: string; points: number };
    expect(dRight.verdict).toBe('correct');
    expect(dRight.points).toBeGreaterThan(0);
    await call('POST', '/api/v1/reviews/{clientId}/undo', '/api/v1/reviews/dk1/undo', { token, expect: 204 });
    // Bara målordet: meningen är fel (again) även om ordet är rätt.
    const dBare = (await call('POST', '/api/v1/reviews', '/api/v1/reviews', { token, body: { clozeId: dc.clozeId, mode: 'dictate', answer: dc.answer, elapsedMs: 1000, hintUsed: false, clientId: 'dk2' }, expect: 200 })).body as { verdict: string; rating: string; points: number };
    expect(dBare).toMatchObject({ verdict: 'wrong', rating: 'again', points: 0 });
    await call('POST', '/api/v1/reviews/{clientId}/undo', '/api/v1/reviews/dk2/undo', { token, expect: 204 });
    const dShown = (await call('POST', '/api/v1/reviews', '/api/v1/reviews', { token, body: { clozeId: dc.clozeId, mode: 'dictate', answer: null, elapsedMs: 1000, hintUsed: false, clientId: 'dk3' }, expect: 200 })).body as { verdict: string };
    expect(dShown.verdict).toBe('shown');
    await call('POST', '/api/v1/reviews/{clientId}/undo', '/api/v1/reviews/dk3/undo', { token, expect: 204 });

    // Ett NYTT kort: 0 % före, och rätt i flerval (Good) ger 25 % och 4 poäng.
    const first = choice.cards.find((c) => c.isNew)!;
    expect(first.masteryPct).toBe(0);
    // Förfallna kort har redan en nivå.
    expect(choice.cards.filter((c) => !c.isNew).every((c) => [25, 50, 75, 100].includes(c.masteryPct))).toBe(true);
    const rev = (await call('POST', '/api/v1/reviews', '/api/v1/reviews', { token, body: { clozeId: first.clozeId, mode: 'choice', answer: first.answer, elapsedMs: 2500, hintUsed: false, clientId: 'k1', answeredAt: new Date().toISOString() }, expect: 200 })).body as { masteryPct: number; points: number };
    // Nytt kort, rätt i flerval (Good): 25 % och 4 poäng enligt formeln i API.md.
    expect(rev).toMatchObject({ masteryPct: 25, points: 4 });
    // Samma clientId igen ger samma svar utan att räknas två gånger.
    const replay = (await call('POST', '/api/v1/reviews', '/api/v1/reviews', { token, body: { clozeId: first.clozeId, mode: 'choice', answer: first.answer, elapsedMs: 2500, hintUsed: false, clientId: 'k1' }, expect: 200 })).body;
    expect(replay).toMatchObject(rev);
    const pts = ((await call('GET', '/api/v1/stats', '/api/v1/stats', { token, expect: 200 })).body as { points: { today: number } }).points.today;
    expect(pts).toBe(4);
    await call('POST', '/api/v1/reviews', '/api/v1/reviews', { token, body: { clozeId: first.clozeId, mode: 'nej', answer: 'x', elapsedMs: 1, hintUsed: false }, expect: 400 });
    await call('POST', '/api/v1/reviews', '/api/v1/reviews', { token, body: { clozeId: 424242, mode: 'type', answer: 'x', elapsedMs: 1, hintUsed: false }, expect: 404 });
    // Ångra (E1-07): det första svaret på ett kort ångras; ett okänt id är 404; ett andra försök på samma id är också 404.
    const second = choice.cards[2];
    await call('POST', '/api/v1/reviews', '/api/v1/reviews', { token, body: { clozeId: second.clozeId, mode: 'choice', answer: second.answer, elapsedMs: 2500, hintUsed: false, clientId: 'undo1' }, expect: 200 });
    await call('POST', '/api/v1/reviews/{clientId}/undo', '/api/v1/reviews/undo1/undo', { token, expect: 204 });
    await call('POST', '/api/v1/reviews/{clientId}/undo', '/api/v1/reviews/undo1/undo', { token, expect: 404 });
    // Efter "kan redan" går det inte att ångra svaret (409), som på servern.
    await call('POST', '/api/v1/reviews', '/api/v1/reviews', { token, body: { clozeId: second.clozeId, mode: 'choice', answer: 'fel', elapsedMs: 2500, hintUsed: false, clientId: 'undo2' }, expect: 200 });
    await call('POST', '/api/v1/cards/{clozeId}/known', `/api/v1/cards/${second.clozeId}/known`, { token, expect: 200 });
    await call('POST', '/api/v1/reviews/{clientId}/undo', '/api/v1/reviews/undo2/undo', { token, expect: 409 });
    await call('POST', '/api/v1/cards/{clozeId}/known', `/api/v1/cards/${choice.cards[1].clozeId}/known`, { token, expect: 200 });
    await call('POST', '/api/v1/cards/{clozeId}/known', '/api/v1/cards/424242/known', { token, expect: 404 });

    const settings = (await call('GET', '/api/v1/settings', '/api/v1/settings', { token, expect: 200 })).body as Record<string, unknown>;
    await call('PUT', '/api/v1/settings', '/api/v1/settings', { token, body: { ...settings, newPerDay: 15 }, expect: 200 });
    await call('PUT', '/api/v1/settings', '/api/v1/settings', { token, body: { ...settings, newPerDay: -1 }, expect: 400 });
    await call('PUT', '/api/v1/settings', '/api/v1/settings', { token, body: { ...settings, roundSize: 4 }, expect: 400 });
    await call('PUT', '/api/v1/settings', '/api/v1/settings', { token, body: { ...settings, roundSize: 51 }, expect: 400 });
    await call('PUT', '/api/v1/settings', '/api/v1/settings', { token, body: { ...settings, maxReviewsPerRound: 51 }, expect: 400 });
    await call('PUT', '/api/v1/settings', '/api/v1/settings', { token, body: { ...settings, accents: 'blandat' }, expect: 400 });
    expect(((await call('PUT', '/api/v1/settings', '/api/v1/settings', { token, body: { ...settings, accents: 'strict' }, expect: 200 })).body as { accents: string }).accents).toBe('strict');
    expect(((await call('GET', '/api/v1/session', '/api/v1/session?mode=type&size=2', { token, expect: 200 })).body as { accents: string }).accents, 'rundan bär accentläget').toBe('strict');
    await call('PUT', '/api/v1/settings', '/api/v1/settings', { token, body: { ...settings, accents: 'forgiving' }, expect: 200 });
    expect(settings).toMatchObject({ roundSize: 10, maxReviewsPerRound: 50, weeklyDays: 4 });
    await call('PUT', '/api/v1/settings', '/api/v1/settings', { token, body: { ...settings, weeklyDays: 0 }, expect: 400 });
    await call('PUT', '/api/v1/settings', '/api/v1/settings', { token, body: { ...settings, weeklyDays: 8 }, expect: 400 });
    // Utelämnat weeklyDays lämnar det oförändrat (en äldre klient återställer det inte).
    await call('PUT', '/api/v1/settings', '/api/v1/settings', { token, body: { ...settings, weeklyDays: 6 }, expect: 200 });
    const { weeklyDays: _w, ...withoutWeekly } = settings as Record<string, unknown>;
    expect(((await call('PUT', '/api/v1/settings', '/api/v1/settings', { token, body: withoutWeekly, expect: 200 })).body as { weeklyDays: number }).weeklyDays).toBe(6);
    // Mål och plan (ADR 0024): null som standard, ogiltigt ger 400, utelämnat lämnar oförändrat, tom sträng och 0 rensar.
    expect(settings).toMatchObject({ goalTheme: null, dailyMinutes: null });
    await call('PUT', '/api/v1/settings', '/api/v1/settings', { token, body: { ...settings, goalTheme: 'annat' }, expect: 400 });
    await call('PUT', '/api/v1/settings', '/api/v1/settings', { token, body: { ...settings, dailyMinutes: 7 }, expect: 400 });
    expect((await call('PUT', '/api/v1/settings', '/api/v1/settings', { token, body: { ...settings, goalTheme: 'jobb', dailyMinutes: 20 }, expect: 200 })).body).toMatchObject({ goalTheme: 'jobb', dailyMinutes: 20 });
    expect((await call('PUT', '/api/v1/settings', '/api/v1/settings', { token, body: withoutWeekly, expect: 200 })).body, 'äldre klient (null) rör inte målet').toMatchObject({ goalTheme: 'jobb', dailyMinutes: 20 });
    expect((await call('PUT', '/api/v1/settings', '/api/v1/settings', { token, body: { ...settings, goalTheme: '', dailyMinutes: 0 }, expect: 200 })).body).toMatchObject({ goalTheme: null, dailyMinutes: null });
    // Dialekt (ADR 0025): null som standard, ogiltigt ger 400, utelämnat lämnar oförändrat, tom sträng rensar.
    expect(settings).toMatchObject({ dialect: null });
    await call('PUT', '/api/v1/settings', '/api/v1/settings', { token, body: { ...settings, dialect: 'es-CL' }, expect: 400 });
    expect((await call('PUT', '/api/v1/settings', '/api/v1/settings', { token, body: { ...settings, dialect: 'es-AR' }, expect: 200 })).body).toMatchObject({ dialect: 'es-AR' });
    expect((await call('PUT', '/api/v1/settings', '/api/v1/settings', { token, body: withoutWeekly, expect: 200 })).body, 'äldre klient (null) rör inte dialekten').toMatchObject({ dialect: 'es-AR' });
    expect((await call('PUT', '/api/v1/settings', '/api/v1/settings', { token, body: { ...settings, dialect: '' }, expect: 200 })).body).toMatchObject({ dialect: null });
    await call('PUT', '/api/v1/settings', '/api/v1/settings', { token, body: { ...settings, weeklyDays: 4 }, expect: 200 });
    await call('PUT', '/api/v1/settings', '/api/v1/settings', { token, body: { ...settings, roundSize: 7, maxReviewsPerRound: 0 }, expect: 200 });
    // Rundstorleken styr sessionen när size utelämnas, och 0 förfallna per runda ger bara nya kort.
    const small = (await call('GET', '/api/v1/session', '/api/v1/session?mode=type', { token, expect: 200 })).body as { cards: { isNew: boolean }[] };
    expect(small.cards).toHaveLength(7);
    expect(small.cards.every((c) => c.isNew)).toBe(true);
    // Frivilliga donationer: av som standard (supportUrl null), på när adressen sätts, och bara https.
    const aboutOff = (await call('GET', '/api/v1/about', '/api/v1/about', { token, expect: 200 })).body as { supportUrl: string | null; supportLabel: string | null };
    expect(aboutOff).toMatchObject({ supportUrl: null, supportLabel: null });
    // Innehållsläget (docs/CONTENT.md): klienten visar "Innehållet laddas in" bara när seeding är sant.
    expect((aboutOff as unknown as { content: object }).content).toMatchObject({ ready: true, seeding: false });
    const setSupport = (b: object) => fetch(`${BASE}/__mock/support`, { method: 'POST', body: JSON.stringify(b) });
    expect((await setSupport({ url: 'http://ko-fi.com/hueco' })).status).toBe(400);
    expect((await setSupport({ url: 'https://ko-fi.com/hueco' })).status).toBe(200);
    expect((await call('GET', '/api/v1/about', '/api/v1/about', { expect: 200 })).body).toMatchObject({ supportUrl: 'https://ko-fi.com/hueco', supportLabel: 'Stötta Hueco' });
    await setSupport({ url: '' });
    expect(((await call('GET', '/api/v1/about', '/api/v1/about', { expect: 200 })).body as { supportUrl: null }).supportUrl).toBeNull();
    expect(((await call('GET', '/api/v1/me', '/api/v1/me', { token, expect: 200 })).body as { createdAt: string }).createdAt).toMatch(/^\d{4}-\d\d-\d\dT/);

    // --- placeringstest och startrang (docs/API.md) ---
    await call('GET', '/api/v1/placement', '/api/v1/placement?course=999', { token, expect: 404 });
    const placement = (await call('GET', '/api/v1/placement', '/api/v1/placement', { token, expect: 200 })).body as { items: { clozeId: number; options: string[]; band: number }[]; bands: unknown[] };
    expect(placement.items.length).toBeGreaterThan(0);
    expect(placement.bands).toHaveLength(5);
    await call('POST', '/api/v1/placement/results', '/api/v1/placement/results', { token, body: { answers: [] }, expect: 400 });
    await call('POST', '/api/v1/placement/results', '/api/v1/placement/results', { token, body: { answers: [{ clozeId: 424242, answer: 'x' }] }, expect: 400 });
    await call('POST', '/api/v1/placement/results', '/api/v1/placement/results?course=999', { token, body: { answers: [{ clozeId: placement.items[0].clozeId, answer: null }] }, expect: 404 });
    const result = (await call('POST', '/api/v1/placement/results', '/api/v1/placement/results', { token, body: { answers: placement.items.map((i, n) => ({ clozeId: i.clozeId, answer: n % 2 ? i.options[0] : null })) }, expect: 200 })).body as { items: number; cefr: string; estimatedVocabulary: number };
    expect(result.items).toBe(placement.items.length);
    expect(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']).toContain(result.cefr);
    await call('GET', '/api/v1/placement/results', '/api/v1/placement/results?course=999', { token, expect: 404 });
    expect((await call('GET', '/api/v1/placement/results', '/api/v1/placement/results', { token, expect: 200 })).body).toHaveLength(1);
    await call('PUT', '/api/v1/courses/{courseId}/start-rank', '/api/v1/courses/1/start-rank', { token, body: { startRank: -1 }, expect: 400 });
    await call('PUT', '/api/v1/courses/{courseId}/start-rank', '/api/v1/courses/999/start-rank', { token, body: { startRank: 10 }, expect: 404 });
    await call('PUT', '/api/v1/courses/{courseId}/start-rank', '/api/v1/courses/1/start-rank', { token, body: { startRank: 1500 }, expect: 204 });
    const meAfter = (await call('GET', '/api/v1/me', '/api/v1/me', { token, expect: 200 })).body as { courses: { startRank: number; estimatedVocabulary: number | null; cefr: string | null }[] };
    expect(meAfter.courses[0]).toMatchObject({ startRank: 1500, cefr: result.cefr, estimatedVocabulary: result.estimatedVocabulary });

    // --- svåra ord, förklaringar, anteckning, dölj, rapportera (docs/API.md) ---
    await call('GET', '/api/v1/session', '/api/v1/session?mode=choice&focus=nej', { token, expect: 400 });
    const hard = (await call('GET', '/api/v1/session', '/api/v1/session?mode=choice&focus=hard&size=5', { token, expect: 200 })).body as { cards: { clozeId: number; seenCount: number; isNew: boolean }[] };
    expect(hard.cards.length).toBeGreaterThan(0);
    expect(hard.cards.every((c) => !c.isNew && c.seenCount >= 2)).toBe(true);

    const exStatus = (await call('GET', '/api/v1/explain/status', '/api/v1/explain/status', { token, expect: 200 })).body as { enabled: boolean; remainingToday: number };
    expect(exStatus.enabled).toBe(true);
    const target = hard.cards[0].clozeId;
    // Förklaringar kräver bekräftad e-post, även när sajten inte gör det (kostnadsskydd): först nekas, sedan bekräftas adressen.
    const noVerify = (await call('POST', '/api/v1/explain', '/api/v1/explain', { token, body: { clozeId: target, language: 'sv' }, expect: 403 })).body as { code: string };
    expect(noVerify.code).toBe('email_not_verified');
    const vm = ((await (await fetch(`${BASE}/__mock/mails?to=${encodeURIComponent(email)}`)).json()) as { token: string; purpose: string }[]).filter((m) => m.purpose === 'verify-email').at(-1)!;
    await call('POST', '/api/v1/auth/verify-email', '/api/v1/auth/verify-email', { body: { token: vm.token }, expect: 204 });
    await call('POST', '/api/v1/explain', '/api/v1/explain', { token, body: { clozeId: target, language: 'xx' }, expect: 400 });
    await call('POST', '/api/v1/explain', '/api/v1/explain', { token, body: { clozeId: 424242, language: 'sv' }, expect: 404 });
    const ex1 = (await call('POST', '/api/v1/explain', '/api/v1/explain', { token, body: { clozeId: target, language: 'sv' }, expect: 200 })).body as { cached: boolean; aiGenerated: boolean; remainingToday: number };
    expect(ex1).toMatchObject({ cached: false, aiGenerated: true, remainingToday: exStatus.remainingToday - 1 });
    expect((await call('POST', '/api/v1/explain', '/api/v1/explain', { token, body: { clozeId: target }, expect: 200 })).body).toMatchObject({ cached: true, remainingToday: exStatus.remainingToday - 1 });
    const ctl = (b: object) => fetch(`${BASE}/__mock/explain`, { method: 'POST', body: JSON.stringify(b) });
    await ctl({ fail: true });
    const fail = (await call('POST', '/api/v1/explain', '/api/v1/explain', { token, body: { clozeId: target, language: 'en' }, expect: 502 })).body as { code: string };
    expect(fail.code).toBe('explain_failed');
    await ctl({ fail: false, dailyLimit: 1 });
    expect(((await call('POST', '/api/v1/explain', '/api/v1/explain', { token, body: { clozeId: target, language: 'en' }, expect: 429 })).body as { code: string }).code).toBe('limit_reached');
    await call('POST', '/api/v1/explain', '/api/v1/explain', { token, body: { clozeId: target, language: 'sv' }, expect: 200 });   // cachad går ändå
    await ctl({ enabled: false, dailyLimit: 30 });
    expect(((await call('GET', '/api/v1/explain/status', '/api/v1/explain/status', { token, expect: 200 })).body as { enabled: boolean }).enabled).toBe(false);
    expect(((await call('POST', '/api/v1/explain', '/api/v1/explain', { token, body: { clozeId: choice.cards[2].clozeId, language: 'sv' }, expect: 501 })).body as { code: string }).code).toBe('feature_disabled');
    await ctl({ enabled: true });

    const noteId = hard.cards[1].clozeId;
    await call('PUT', '/api/v1/cards/{clozeId}/note', '/api/v1/cards/424242/note', { token, body: { text: 'x' }, expect: 404 });
    await call('PUT', '/api/v1/cards/{clozeId}/note', `/api/v1/cards/${noteId}/note`, { token, body: { text: 'x'.repeat(501) }, expect: 400 });
    await call('PUT', '/api/v1/cards/{clozeId}/note', `/api/v1/cards/${noteId}/note`, { token, body: { text: '  Min minnesregel  ' }, expect: 204 });
    const withNote = (await call('GET', '/api/v1/session', '/api/v1/session?mode=choice&focus=hard&size=50', { token, expect: 200 })).body as { cards: { clozeId: number; note: string | null }[] };
    expect(withNote.cards.find((c) => c.clozeId === noteId)?.note).toBe('Min minnesregel');
    await call('PUT', '/api/v1/cards/{clozeId}/note', `/api/v1/cards/${noteId}/note`, { token, body: { text: '   ' }, expect: 204 });
    expect(((await call('GET', '/api/v1/session', '/api/v1/session?mode=choice&focus=hard&size=50', { token, expect: 200 })).body as typeof withNote).cards.find((c) => c.clozeId === noteId)?.note).toBeNull();

    const hideId = hard.cards[2].clozeId;
    await call('POST', '/api/v1/cards/{clozeId}/hide', '/api/v1/cards/424242/hide', { token, expect: 404 });
    await call('POST', '/api/v1/cards/{clozeId}/hide', `/api/v1/cards/${hideId}/hide`, { token, expect: 204 });
    await call('POST', '/api/v1/cards/{clozeId}/hide', `/api/v1/cards/${hideId}/hide`, { token, expect: 204 });   // idempotent
    const hidden = (await call('GET', '/api/v1/cards/hidden', '/api/v1/cards/hidden', { token, expect: 200 })).body as { clozeId: number }[];
    expect(hidden.map((h) => h.clozeId)).toEqual([hideId]);
    const afterHide = (await call('GET', '/api/v1/session', '/api/v1/session?mode=choice&focus=hard&size=50', { token, expect: 200 })).body as typeof withNote;
    expect(afterHide.cards.some((c) => c.clozeId === hideId)).toBe(false);
    await call('DELETE', '/api/v1/cards/{clozeId}/hide', `/api/v1/cards/${hideId}/hide`, { token, expect: 204 });
    expect((await call('GET', '/api/v1/cards/hidden', '/api/v1/cards/hidden', { token, expect: 200 })).body).toEqual([]);

    const repId = hard.cards[3].clozeId;
    await call('POST', '/api/v1/cards/{clozeId}/report', '/api/v1/cards/424242/report', { token, body: { reason: 'other' }, expect: 404 });
    await call('POST', '/api/v1/cards/{clozeId}/report', `/api/v1/cards/${repId}/report`, { token, body: { reason: 'konstig' }, expect: 400 });
    await call('POST', '/api/v1/cards/{clozeId}/report', `/api/v1/cards/${repId}/report`, { token, body: { reason: 'other', comment: 'x'.repeat(301) }, expect: 400 });
    await call('POST', '/api/v1/cards/{clozeId}/report', `/api/v1/cards/${repId}/report`, { token, body: { reason: 'wrong-translation', comment: 'Fel översättning' }, expect: 204 });
    expect(((await call('GET', '/api/v1/cards/hidden', '/api/v1/cards/hidden', { token, expect: 200 })).body as { clozeId: number }[]).map((h) => h.clozeId)).toEqual([repId]);   // rapporten döljer
    for (let i = 0; i < 19; i++) await call('POST', '/api/v1/cards/{clozeId}/report', `/api/v1/cards/${repId}/report`, { token, body: { reason: 'other' }, expect: 204 });
    expect(((await call('POST', '/api/v1/cards/{clozeId}/report', `/api/v1/cards/${repId}/report`, { token, body: { reason: 'other' }, expect: 429 })).body as { code: string }).code).toBe('limit_reached');

    // --- administration: bara rollen admin ---
    // Schemat dokumenterar inte 403 på admin-endpoints (förslag i rapporten), så de kontrolleras utan schemamatchning.
    const asUser = (method: string, path: string, body?: object) => fetch(BASE + path, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    expect((await asUser('GET', '/api/v1/admin/reports')).status).toBe(403);
    expect((await asUser('POST', `/api/v1/admin/reports/${repId}/resolve`)).status).toBe(403);
    expect((await asUser('PUT', `/api/v1/admin/clozes/${repId}/disabled`, { disabled: true })).status).toBe(403);
    expect((await fetch(BASE + '/api/v1/admin/reports')).status).toBe(401);
    const adm = (await call('POST', '/api/v1/auth/register', '/api/v1/auth/register', { body: { email: 'admin@example.com', password: pw, displayName: 'Admin' }, expect: 201 })).body as { accessToken: string; user: { role: string } };
    expect(adm.user.role).toBe('admin');
    const open = (await call('GET', '/api/v1/admin/reports', '/api/v1/admin/reports', { token: adm.accessToken, expect: 200 })).body as { clozeId: number; reports: number; reasons: Record<string, number>; comments: string[]; disabled: boolean }[];
    expect(open[0]).toMatchObject({ clozeId: repId, reports: 20, disabled: false, comments: ['Fel översättning'] });
    expect(open[0].reasons).toMatchObject({ 'wrong-translation': 1, other: 19 });
    await call('PUT', '/api/v1/admin/clozes/{clozeId}/disabled', '/api/v1/admin/clozes/424242/disabled', { token: adm.accessToken, body: { disabled: true }, expect: 404 });
    await call('PUT', '/api/v1/admin/clozes/{clozeId}/disabled', `/api/v1/admin/clozes/${repId}/disabled`, { token: adm.accessToken, body: { disabled: true }, expect: 204 });
    expect((await call('GET', '/api/v1/admin/reports', '/api/v1/admin/reports?resolved=false', { token: adm.accessToken, expect: 200 })).body).toEqual([]);
    const done = (await call('GET', '/api/v1/admin/reports', '/api/v1/admin/reports?resolved=true', { token: adm.accessToken, expect: 200 })).body as { disabled: boolean }[];
    expect(done[0].disabled).toBe(true);
    await call('PUT', '/api/v1/admin/clozes/{clozeId}/disabled', `/api/v1/admin/clozes/${repId}/disabled`, { token: adm.accessToken, body: { disabled: false }, expect: 204 });
    await call('POST', '/api/v1/admin/reports/{clozeId}/resolve', `/api/v1/admin/reports/${repId}/resolve`, { token: adm.accessToken, expect: 204 });

    // --- ge feedback ---
    const FB = '/api/v1/feedback';
    await call('POST', FB, FB, { body: { kind: 'bug', message: 'Hej' }, expect: 401 });
    await call('POST', FB, FB, { token, body: { kind: 'konstig', message: 'Hej' }, expect: 400 });
    await call('POST', FB, FB, { token, body: { kind: 'bug', message: '   ' }, expect: 400 });
    await call('POST', FB, FB, { token, body: { kind: 'bug', message: 'x'.repeat(2001) }, expect: 400 });
    await call('POST', FB, FB, { token, body: { kind: 'bug', message: '<b>fet</b>' }, expect: 400 });
    await call('POST', FB, FB, { token, body: { kind: 'bug', message: 'ett\u0000nul' }, expect: 400 });
    await call('POST', FB, FB, { token, body: { kind: 'content', message: 'Fel ord i ordboken', route: '/runda/type?x=1', build: '20261202.1415', clozeId: repId, word: 'comer' }, expect: 204 });
    expect((await asUser('GET', '/api/v1/admin/feedback')).status).toBe(403);
    expect((await asUser('POST', '/api/v1/admin/feedback/1/handled')).status).toBe(403);
    const fbList = (await call('GET', '/api/v1/admin/feedback', '/api/v1/admin/feedback', { token: adm.accessToken, expect: 200 })).body as { total: number; unhandled: number; items: { id: number; message: string; context: { route: string; build: string; device: string; clozeId: number; word: string } }[] };
    expect(fbList.total).toBe(1);
    expect(fbList.items[0].context).toMatchObject({ route: '/runda/type', build: '20261202.1415', clozeId: repId, word: 'comer' });
    await call('GET', '/api/v1/admin/feedback', '/api/v1/admin/feedback?kind=konstig', { token: adm.accessToken, expect: 400 });
    await call('POST', '/api/v1/admin/feedback/{id}/handled', '/api/v1/admin/feedback/999/handled', { token: adm.accessToken, expect: 404 });
    await call('POST', '/api/v1/admin/feedback/{id}/handled', `/api/v1/admin/feedback/${fbList.items[0].id}/handled`, { token: adm.accessToken, expect: 204 });
    expect(((await call('GET', '/api/v1/admin/feedback', '/api/v1/admin/feedback', { token: adm.accessToken, expect: 200 })).body as { total: number }).total).toBe(0);
    expect(((await call('GET', '/api/v1/admin/feedback', '/api/v1/admin/feedback?handled=true', { token: adm.accessToken, expect: 200 })).body as { total: number }).total).toBe(1);

    // --- produktmätning (ADR 0027): bara aggregat och bara för admin ---
    expect((await asUser('GET', '/api/v1/admin/metrics')).status).toBe(403);
    const metrics = (await call('GET', '/api/v1/admin/metrics', '/api/v1/admin/metrics', { token: adm.accessToken, expect: 200 })).body as { totalUsers: number; cohorts: unknown[]; studyWeeks: unknown[] };
    expect(metrics.totalUsers).toBeGreaterThan(0);
    expect(metrics.studyWeeks).toHaveLength(4);
    expect(JSON.stringify(metrics)).not.toMatch(/@|email/i);
    for (let i = 0; i < 9; i++) await call('POST', FB, FB, { token, body: { kind: 'idea', message: `Idé ${i}` }, expect: 204 });
    await call('POST', FB, FB, { token, body: { kind: 'idea', message: 'För många' }, expect: 429 });

    // --- "Mitt svar borde ha godkänts" och godkända alternativ (E15) ---
    const R = '/api/v1/cards/{clozeId}/report';
    const alt = 6;   // "¿Dónde ___ ahora?": vives
    const hiddenBefore = ((await call('GET', '/api/v1/cards/hidden', '/api/v1/cards/hidden', { token: adm.accessToken, expect: 200 })).body as unknown[]).length;
    await call('POST', R, `/api/v1/cards/${alt}/report`, { token: adm.accessToken, body: { reason: 'alternative-answer' }, expect: 400 });                       // svaret saknas
    await call('POST', R, `/api/v1/cards/${alt}/report`, { token: adm.accessToken, body: { reason: 'alternative-answer', comment: 'dos palabras' }, expect: 400 });   // ett enda ord
    await call('POST', R, `/api/v1/cards/${alt}/report`, { token: adm.accessToken, body: { reason: 'alternative-answer', comment: 'vives' }, expect: 400 });          // målordet
    await call('POST', R, `/api/v1/cards/${alt}/report`, { token: adm.accessToken, body: { reason: 'alternative-answer', comment: 'Vivés' }, expect: 400 });          // målordet med fel accent
    await call('POST', R, `/api/v1/cards/${alt}/report`, { token: adm.accessToken, body: { reason: 'alternative-answer', comment: 'Resides' }, expect: 204 });
    await call('POST', R, `/api/v1/cards/${alt}/report`, { token: adm.accessToken, body: { reason: 'alternative-answer', comment: 'resides' }, expect: 204 });         // samma svar igen: ingen ny rapport
    expect(((await call('GET', '/api/v1/cards/hidden', '/api/v1/cards/hidden', { token: adm.accessToken, expect: 200 })).body as unknown[]).length, 'rapporten döljer inte meningen').toBe(hiddenBefore);
    const sugg = ((await call('GET', '/api/v1/admin/reports', '/api/v1/admin/reports', { token: adm.accessToken, expect: 200 })).body as { clozeId: number; suggestions: { answer: string; reports: number }[]; alternatives: string[]; comments: string[] }[]).find((r) => r.clozeId === alt)!;
    expect(sugg.suggestions).toEqual([{ answer: 'resides', reports: 1 }]);
    expect(sugg.comments).toEqual([]);
    const ALT = '/api/v1/admin/clozes/{clozeId}/alternatives';
    expect((await asUser('POST', `/api/v1/admin/clozes/${alt}/alternatives`, { answer: 'resides' })).status).toBe(403);
    await call('POST', ALT, '/api/v1/admin/clozes/424242/alternatives', { token: adm.accessToken, body: { answer: 'resides' }, expect: 404 });
    await call('POST', ALT, `/api/v1/admin/clozes/${alt}/alternatives`, { token: adm.accessToken, body: { answer: 'vives' }, expect: 400 });
    await call('POST', ALT, `/api/v1/admin/clozes/${alt}/alternatives`, { token: adm.accessToken, body: { answer: 'resides' }, expect: 204 });
    expect((await call('GET', '/api/v1/admin/reports', '/api/v1/admin/reports?resolved=false', { token: adm.accessToken, expect: 200 })).body, 'godkänt förslag är hanterat').toEqual([]);
    // Alternativet godtas av rättningen men finns aldrig i korten (varken som alternativ eller som distraktor).
    const altRev = (await call('POST', '/api/v1/reviews', '/api/v1/reviews', { token, body: { clozeId: alt, mode: 'type', answer: 'resides', elapsedMs: 2000, hintUsed: false, clientId: 'alt1' }, expect: 200 })).body as { verdict: string; rating: string; alternative: string | null };
    expect(altRev).toMatchObject({ verdict: 'alternative', rating: 'good', alternative: 'resides' });
    for (const m of ['choice', 'type', 'listen', 'translate']) {
      const sess = JSON.stringify((await call('GET', '/api/v1/session', `/api/v1/session?mode=${m}&size=50&focus=hard`, { token, expect: 200 })).body);
      expect(sess.includes('resides'), `alternativet läcker inte i ${m}-kort`).toBe(false);
    }
    await call('DELETE', ALT + '/{form}', `/api/v1/admin/clozes/${alt}/alternatives/resides`, { token: adm.accessToken, expect: 204 });
    await call('DELETE', ALT + '/{form}', `/api/v1/admin/clozes/${alt}/alternatives/resides`, { token: adm.accessToken, expect: 404 });

    // --- export (ExportDto) ---
    const exp = (await call('GET', '/api/v1/me/export', '/api/v1/me/export', { token, expect: 200 })).body as { profile: { email: string }; reviews: unknown[]; cards: unknown[] };
    expect(exp.profile.email).toBe(email);
    expect(exp.reviews).toHaveLength(3);   // ett vanligt svar + svaret som inte gick att ångra efter "kan redan" (det ångrade är borta) + alternativsvaret
    expect((exp as unknown as { reports: unknown[] }).reports).toHaveLength(20);
    expect(exp.cards.length).toBeGreaterThan(0);

    // --- export till Anki (E2-10): textfil, strömmad av servern; fel som vanliga JSON-fel ---
    await call('GET', '/api/v1/me/export/anki', '/api/v1/me/export/anki?scope=allt', { token, expect: 400 });
    await call('GET', '/api/v1/me/export/anki', '/api/v1/me/export/anki?scope=collection', { token, expect: 400 });
    const nothing = (await call('GET', '/api/v1/me/export/anki', '/api/v1/me/export/anki?scope=collection&collection=finns-inte', { token, expect: 404 })).body as { code: string; error: string };
    expect(nothing).toMatchObject({ code: 'nothing_to_export', error: 'Inga kort att exportera.' });
    const anki = await call('GET', '/api/v1/me/export/anki', '/api/v1/me/export/anki?scope=seen&tags=true', { token, expect: 200 });
    expect(anki.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(anki.headers.get('content-disposition')).toMatch(/^attachment; filename="hueco-anki-\d{4}-\d{2}-\d{2}\.txt"$/);
    const ankiLines = (anki.body as string).split('\n').filter(Boolean);
    expect(ankiLines.slice(0, 6)).toEqual(['#separator:tab', '#html:true', '#guid column:1', '#notetype:Cloze', '#deck:Hueco', '#tags column:4']);
    expect(ankiLines.length).toBeGreaterThan(6);
    for (const row of ankiLines.slice(6)) {
      expect(row).toMatch(/^hueco:\d+\t.*\{\{c1::[^}]+\}\}.*\t/);
      expect(row).toContain('Tatoeba, <a href=""https://creativecommons.org/licenses/by/2.0/fr/"">CC BY 2.0 FR</a>');
      expect(row).toMatch(/hueco::top-\d+000 pos::\w+ mastery::\d+$/);
    }
    // Servern delar exportgränsen (1 per minut): ett andra anrop direkt efter är 429 med Retry-After.
    const limited = await call('GET', '/api/v1/me/export/anki', '/api/v1/me/export/anki?scope=seen', { token, expect: 429 });
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
    await fetch(`${BASE}/__mock/advance`, { method: 'POST', body: JSON.stringify({ ms: 61000 }) });
    const coll = await call('GET', '/api/v1/me/export/anki', '/api/v1/me/export/anki?scope=collection&collection=top-2000', { token, expect: 200 });
    expect((coll.body as string)).not.toContain('#tags column');
    await fetch(`${BASE}/__mock/advance`, { method: 'POST', body: JSON.stringify({ ms: 61000 }) });
    // "Kan redan" ger stabilitet 60 = inlärd: de korten är med i learned, med nivån 100.
    const learnedRows = ((await call('GET', '/api/v1/me/export/anki', '/api/v1/me/export/anki?scope=learned&tags=true', { token, expect: 200 })).body as string).split('\n').filter((l) => l && !l.startsWith('#'));
    expect(learnedRows.length).toBeGreaterThan(0);
    expect(learnedRows.every((r) => r.endsWith('mastery::100'))).toBe(true);

    // --- påminnelser och push (ADR 0013) ---
    const rem0 = (await call('GET', '/api/v1/reminders', '/api/v1/reminders', { token, expect: 200 })).body as { enabled: boolean; time: string; pushAvailable: boolean; vapidPublicKey: string };
    expect(rem0).toMatchObject({ enabled: false, time: '19:00', pushAvailable: true });
    const EP = 'https://web.push.apple.com/contract-test-endpoint';
    await call('PUT', '/api/v1/push/subscription', '/api/v1/push/subscription', { token, body: { endpoint: 'http://osakert.example/x', p256dh: 'a', auth: 'b' }, expect: 400 });
    await call('PUT', '/api/v1/push/subscription', '/api/v1/push/subscription', { token, body: { endpoint: EP, p256dh: 'a' }, expect: 400 });
    await call('PUT', '/api/v1/push/subscription', '/api/v1/push/subscription', { token, body: { endpoint: EP, p256dh: 'a', auth: 'b' }, expect: 204 });
    await call('PUT', '/api/v1/reminders', '/api/v1/reminders', { token, body: { enabled: true, time: '24:00' }, expect: 400 });
    const rem1 = (await call('PUT', '/api/v1/reminders', '/api/v1/reminders', { token, body: { enabled: true, time: '07:30' }, expect: 200 })).body as { enabled: boolean; time: string; devices: number };
    expect(rem1).toMatchObject({ enabled: true, time: '07:30', devices: 1 });
    await call('POST', '/api/v1/push/unsubscribe', '/api/v1/push/unsubscribe', { token, body: { endpoint: EP }, expect: 204 });
    expect(((await call('GET', '/api/v1/reminders', '/api/v1/reminders', { token, expect: 200 })).body as { devices: number }).devices).toBe(0);
    // Servern kan ha push avstängt: då 409 med kod och valet göms av klienten.
    await fetch(`${BASE}/__mock/push`, { method: 'POST', body: JSON.stringify({ available: false }) });
    expect(((await call('GET', '/api/v1/reminders', '/api/v1/reminders', { token, expect: 200 })).body as { pushAvailable: boolean; vapidPublicKey: unknown })).toMatchObject({ pushAvailable: false, vapidPublicKey: null });
    expect((await call('PUT', '/api/v1/push/subscription', '/api/v1/push/subscription', { token, body: { endpoint: EP, p256dh: 'a', auth: 'b' }, expect: 409 })).body).toMatchObject({ code: 'push_unavailable' });
    await call('PUT', '/api/v1/reminders', '/api/v1/reminders', { token, body: { enabled: true, time: '07:30' }, expect: 409 });
    await fetch(`${BASE}/__mock/push`, { method: 'POST', body: JSON.stringify({ available: true }) });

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
  }, 20000);

  it('e-postflöden: verifiera, glömt lösenord, byt lösenord och e-post följer schemat och reglerna', async () => {
    const email = 'flode@example.com', pw = 'ett-langt-losenord', pw2 = 'ett-annat-langt-losenord';
    const mailsOf = async (to: string) => (await (await fetch(`${BASE}/__mock/mails?to=${encodeURIComponent(to)}`)).json()) as { token: string; purpose: string; link: string }[];
    const last = async (to: string, purpose: string) => (await mailsOf(to)).filter((m) => m.purpose === purpose).at(-1)!.token;
    const advance = (ms: number) => fetch(`${BASE}/__mock/advance`, { method: 'POST', body: JSON.stringify({ ms }) });
    const ok = (r: Res) => r.body as { accessToken: string; refreshToken: string };

    const reg = ok(await call('POST', '/api/v1/auth/register', '/api/v1/auth/register', { body: { email, password: pw, displayName: 'Flöde' }, expect: 201 }));
    let token = reg.accessToken;
    expect(((await call('GET', '/api/v1/me', '/api/v1/me', { token, expect: 200 })).body as { emailVerified: boolean }).emailVerified).toBe(false);

    // Verifieringsmejlet skickades vid registreringen och länken pekar på appen.
    const verifyMail = (await mailsOf(email)).find((m) => m.purpose === 'verify-email')!;
    expect(verifyMail.link).toContain('/verifiera-epost?token=');
    await call('POST', '/api/v1/auth/verify-email', '/api/v1/auth/verify-email', { body: { token: 'skräp' }, expect: 400 });
    const bad = (await call('POST', '/api/v1/auth/verify-email', '/api/v1/auth/verify-email', { body: {}, expect: 400 })).body as { code: string };
    expect(bad.code).toBe('invalid_token');
    // Skicka igen inom en minut: tyst (inget nytt mejl).
    await call('POST', '/api/v1/auth/resend-verification', '/api/v1/auth/resend-verification', { token, expect: 204 });
    expect((await mailsOf(email)).filter((m) => m.purpose === 'verify-email')).toHaveLength(1);
    await call('POST', '/api/v1/auth/verify-email', '/api/v1/auth/verify-email', { body: { token: verifyMail.token }, expect: 204 });
    await call('POST', '/api/v1/auth/verify-email', '/api/v1/auth/verify-email', { body: { token: verifyMail.token }, expect: 400 });   // engångs
    expect(((await call('GET', '/api/v1/me', '/api/v1/me', { token, expect: 200 })).body as { emailVerified: boolean }).emailVerified).toBe(true);

    // --- glömt lösenord ---
    await call('POST', '/api/v1/auth/forgot-password', '/api/v1/auth/forgot-password', { body: { email: 'finns-inte@example.com' }, expect: 204 });
    expect(await mailsOf('finns-inte@example.com')).toHaveLength(0);                 // inget mejl, men samma svar
    await call('POST', '/api/v1/auth/forgot-password', '/api/v1/auth/forgot-password', { body: { email: email.toUpperCase() }, expect: 204 });
    await call('POST', '/api/v1/auth/forgot-password', '/api/v1/auth/forgot-password', { body: { email }, expect: 204 });
    expect((await mailsOf(email)).filter((m) => m.purpose === 'reset-password')).toHaveLength(1);   // throttling: ett mejl
    const resetToken = await last(email, 'reset-password');
    const weak = (await call('POST', '/api/v1/auth/reset-password', '/api/v1/auth/reset-password', { body: { token: resetToken, newPassword: 'kort' }, expect: 400 })).body as { code: string | null };
    expect(weak.code).toBeNull();                                                    // lösenordsfel, inte token-fel
    await call('POST', '/api/v1/auth/reset-password', '/api/v1/auth/reset-password', { body: { token: 'skräp', newPassword: pw2 }, expect: 400 });
    await call('POST', '/api/v1/auth/reset-password', '/api/v1/auth/reset-password', { body: { token: resetToken, newPassword: pw2 }, expect: 204 });   // länken brändes inte av det svaga försöket
    await call('POST', '/api/v1/auth/reset-password', '/api/v1/auth/reset-password', { body: { token: resetToken, newPassword: pw }, expect: 400 });  // engångs
    await call('GET', '/api/v1/me', '/api/v1/me', { token, expect: 401 });            // alla sessioner återkallades
    await call('POST', '/api/v1/auth/login', '/api/v1/auth/login', { body: { email, password: pw }, expect: 401 });
    token = ok(await call('POST', '/api/v1/auth/login', '/api/v1/auth/login', { body: { email, password: pw2 }, expect: 200 })).accessToken;

    // Utgången länk: två timmar och en minut senare.
    await advance(61_000);
    await call('POST', '/api/v1/auth/forgot-password', '/api/v1/auth/forgot-password', { body: { email }, expect: 204 });
    const stale = await last(email, 'reset-password');
    await advance(121 * 60_000);
    await call('POST', '/api/v1/auth/reset-password', '/api/v1/auth/reset-password', { body: { token: stale, newPassword: pw }, expect: 400 });

    // --- byt lösenord: ny session till den här enheten, andra loggas ut ---
    await call('POST', '/api/v1/me/change-password', '/api/v1/me/change-password', { token, body: { currentPassword: 'fel-fel-fel-fel', newPassword: pw }, expect: 403 });
    await call('POST', '/api/v1/me/change-password', '/api/v1/me/change-password', { token, body: { currentPassword: pw2, newPassword: 'kort' }, expect: 400 });
    const other = ok(await call('POST', '/api/v1/auth/login', '/api/v1/auth/login', { body: { email, password: pw2 }, expect: 200 }));
    const changed = ok(await call('POST', '/api/v1/me/change-password', '/api/v1/me/change-password', { token, body: { currentPassword: pw2, newPassword: pw }, expect: 200 }));
    await call('GET', '/api/v1/me', '/api/v1/me', { token: other.accessToken, expect: 401 });
    await call('GET', '/api/v1/me', '/api/v1/me', { token: changed.accessToken, expect: 200 });
    token = changed.accessToken;

    // --- byt e-post: till den NYA adressen, byts först när länken öppnas ---
    await call('POST', '/api/v1/me/change-email', '/api/v1/me/change-email', { token, body: { newEmail: 'ny@example.com', password: 'fel-fel-fel-fel' }, expect: 403 });
    await call('POST', '/api/v1/me/change-email', '/api/v1/me/change-email', { token, body: { newEmail: 'inte-en-adress', password: pw }, expect: 400 });
    await call('POST', '/api/v1/me/change-email', '/api/v1/me/change-email', { token, body: { newEmail: email, password: pw }, expect: 400 });
    await call('POST', '/api/v1/auth/register', '/api/v1/auth/register', { body: { email: 'belagd@example.com', password: pw, displayName: 'B' }, expect: 201 });
    await call('POST', '/api/v1/me/change-email', '/api/v1/me/change-email', { token, body: { newEmail: 'belagd@example.com', password: pw }, expect: 409 });
    await call('POST', '/api/v1/me/change-email', '/api/v1/me/change-email', { token, body: { newEmail: 'Ny@Example.com', password: pw }, expect: 204 });
    expect((await mailsOf('ny@example.com')).filter((m) => m.purpose === 'change-email')).toHaveLength(1);
    expect(((await call('GET', '/api/v1/me', '/api/v1/me', { token, expect: 200 })).body as { email: string }).email).toBe(email);
    await call('POST', '/api/v1/auth/confirm-email-change', '/api/v1/auth/confirm-email-change', { body: { token: 'skräp' }, expect: 400 });
    const changeToken = await last('ny@example.com', 'change-email');
    await call('POST', '/api/v1/auth/confirm-email-change', '/api/v1/auth/confirm-email-change', { body: { token: changeToken }, expect: 204 });
    expect(((await call('GET', '/api/v1/me', '/api/v1/me', { token, expect: 200 })).body as { email: string }).email).toBe('ny@example.com');

    // En adress som hinner tas av någon annan efter att mejlet skickats: 409 vid bekräftelse.
    await advance(61_000);
    await call('POST', '/api/v1/me/change-email', '/api/v1/me/change-email', { token, body: { newEmail: 'upptagen@example.com', password: pw }, expect: 204 });
    const takenToken = await last('upptagen@example.com', 'change-email');
    await call('POST', '/api/v1/auth/register', '/api/v1/auth/register', { body: { email: 'upptagen@example.com', password: pw, displayName: 'X' }, expect: 201 });
    await call('POST', '/api/v1/auth/confirm-email-change', '/api/v1/auth/confirm-email-change', { body: { token: takenToken }, expect: 409 });
  }, 20000);

  it('ordslagningen stoppas av hastighetsgränsen med 429, Retry-After och koden rate_limited, per användare', async () => {
    const port = PORT + 3;
    const c = spawn(process.execPath, [mockPath], { env: { ...process.env, PORT: String(port), MOCK_LOOKUP_LIMIT: '3' }, stdio: ['ignore', 'pipe', 'inherit'] });
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('mocken startade inte')), 8000);
      c.stdout!.on('data', (d: Buffer) => { if (String(d).includes('Hueco-mock')) { clearTimeout(t); resolve(); } });
      c.on('error', reject);
    });
    try {
      const base = `http://127.0.0.1:${port}`;
      const pw = 'ett-langt-losenord';
      const tokenFor = async (email: string) => ((await call('POST', '/api/v1/auth/register', '/api/v1/auth/register', { base, body: { email, password: pw, displayName: 'G' }, expect: 201 })).body as { accessToken: string }).accessToken;
      const a = await tokenFor('gr1@example.com');
      const b = await tokenFor('gr2@example.com');
      for (let i = 0; i < 3; i++) await call('GET', '/api/v1/lookup', '/api/v1/lookup?word=casa', { base, token: a, expect: 200 });   // "casa" finns inte i mockens lilla ordbok: ett okänt ord (200, found=false) räknas också
      const limited = await call('GET', '/api/v1/lookup', '/api/v1/lookup?word=casa', { base, token: a, expect: 429 });
      expect((limited.body as { code: string }).code).toBe('rate_limited');
      expect(Number(limited.headers.get('Retry-After'))).toBeGreaterThan(0);
      await call('GET', '/api/v1/lookup', '/api/v1/lookup?word=casa', { base, token: b, expect: 200 });   // den andra användarens budget är orörd
    } finally {
      c.kill();
    }
  }, 20000);

  it('läsande endpoints delar en gräns per användare med 429, Retry-After och rate_limited, och skrivande påverkas inte', async () => {
    const port = PORT + 4;
    const c = spawn(process.execPath, [mockPath], { env: { ...process.env, PORT: String(port), MOCK_READ_LIMIT: '4' }, stdio: ['ignore', 'pipe', 'inherit'] });
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('mocken startade inte')), 8000);
      c.stdout!.on('data', (d: Buffer) => { if (String(d).includes('Hueco-mock')) { clearTimeout(t); resolve(); } });
      c.on('error', reject);
    });
    try {
      const base = `http://127.0.0.1:${port}`;
      const pw = 'ett-langt-losenord';
      const tokenFor = async (email: string) => ((await call('POST', '/api/v1/auth/register', '/api/v1/auth/register', { base, body: { email, password: pw, displayName: 'L' }, expect: 201 })).body as { accessToken: string }).accessToken;
      const a = await tokenFor('rl1@example.com');
      const b = await tokenFor('rl2@example.com');
      await call('GET', '/api/v1/stats', '/api/v1/stats', { base, token: a, expect: 200 });
      await call('GET', '/api/v1/collections', '/api/v1/collections', { base, token: a, expect: 200 });
      await call('GET', '/api/v1/me/words', '/api/v1/me/words', { base, token: a, expect: 200 });
      await call('GET', '/api/v1/me/achievements', '/api/v1/me/achievements', { base, token: a, expect: 200 });
      for (const [spec, actual] of [['/api/v1/stats', '/api/v1/stats'], ['/api/v1/stats/grammar', '/api/v1/stats/grammar'], ['/api/v1/stats/errors', '/api/v1/stats/errors'], ['/api/v1/session', '/api/v1/session?mode=choice']] as const) {
        const limited = await call('GET', spec, actual, { base, token: a, expect: 429 });
        expect((limited.body as { code: string }).code).toBe('rate_limited');
        expect(Number(limited.headers.get('Retry-After'))).toBeGreaterThan(0);
      }
      await call('GET', '/api/v1/settings', '/api/v1/settings', { base, token: a, expect: 200 });   // inte en läsande endpoint i gränsen
      await call('GET', '/api/v1/stats', '/api/v1/stats', { base, token: b, expect: 200 });          // den andra användarens budget är orörd
    } finally {
      c.kill();
    }
  }, 20000);

  it('registreringslägen invite och closed ger 403 med felkoderna i schemat, och administratörens adress får alltid registrera sig', async () => {
    const code = 'kontraktskod-12345';
    const spawnMock = async (port: number, env: Record<string, string>) => {
      const c = spawn(process.execPath, [mockPath], { env: { ...process.env, PORT: String(port), ...env }, stdio: ['ignore', 'pipe', 'inherit'] });
      await new Promise<void>((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('mocken startade inte')), 8000);
        c.stdout!.on('data', (d: Buffer) => { if (String(d).includes('Hueco-mock')) { clearTimeout(t); resolve(); } });
        c.on('error', reject);
      });
      return c;
    };
    const invite = await spawnMock(PORT + 1, { MOCK_REGISTRATION: 'invite', MOCK_INVITE_CODE: code });
    const closed = await spawnMock(PORT + 2, { MOCK_REGISTRATION: 'closed' });
    try {
      const b1 = `http://127.0.0.1:${PORT + 1}`, b2 = `http://127.0.0.1:${PORT + 2}`;
      const R = '/api/v1/auth/register';
      const pw = 'ett-langt-losenord';
      expect((await call('GET', '/api/v1/auth/registration', '/api/v1/auth/registration', { base: b1, expect: 200 })).body).toEqual({ mode: 'invite' });
      expect(JSON.stringify((await call('GET', '/api/v1/auth/registration', '/api/v1/auth/registration', { base: b1, expect: 200 })).body)).not.toContain(code);
      expect((await call('GET', '/api/v1/auth/registration', '/api/v1/auth/registration', { base: b2, expect: 200 })).body).toEqual({ mode: 'closed' });

      // Utan kod och med fel kod: samma svar, oavsett om adressen redan finns.
      const none = await call('POST', R, R, { base: b1, body: { email: 'ny@example.com', password: pw, displayName: 'N', inviteCode: null }, expect: 403 });
      const wrong = await call('POST', R, R, { base: b1, body: { email: 'ny@example.com', password: pw, displayName: 'N', inviteCode: 'fel' }, expect: 403 });
      expect(none.body).toEqual({ error: 'Registreringen kräver en inbjudningskod', code: 'invite_required' });
      expect(wrong.body).toEqual(none.body);
      await call('POST', R, R, { base: b1, body: { email: 'ny@example.com', password: pw, displayName: 'N', inviteCode: code }, expect: 201 });
      expect((await call('POST', R, R, { base: b1, body: { email: 'ny@example.com', password: pw, displayName: 'N', inviteCode: 'fel' }, expect: 403 })).body).toEqual(none.body);
      await call('POST', R, R, { base: b1, body: { email: 'ny@example.com', password: pw, displayName: 'N', inviteCode: code }, expect: 409 });
      await call('POST', R, R, { base: b1, body: { email: 'admin@example.com', password: pw, displayName: 'A', inviteCode: null }, expect: 201 });

      const shut = await call('POST', R, R, { base: b2, body: { email: 'x@example.com', password: pw, displayName: 'N', inviteCode: code }, expect: 403 });
      expect((shut.body as { code: string }).code).toBe('registration_closed');
      await call('POST', R, R, { base: b2, body: { email: 'admin@example.com', password: pw, displayName: 'A', inviteCode: null }, expect: 201 });
    } finally {
      invite.kill();
      closed.kill();
    }
  }, 30000);

  /**
   * Endpoints som finns i schemat men som mocken och klienten ännu inte har (backend byggdes före frontend). Listan är uttrycklig:
   * en NY endpoint i schemat som ingen medvetet lagt hit fäller testet nedan, och en endpoint som byggts i mocken måste tas bort
   * härifrån (annars fäller testet också, så att listan inte blir kvar och ljuger).
   */
  const NOT_MOCKED_YET: string[] = [];

  it('dina vanligaste fel (ADR 0015): /stats/errors och /session?errorKind= följer schemat och reglerna', async () => {
    const email = 'fel@example.com', pw = 'ett-langt-losenord';
    const reg = (await call('POST', '/api/v1/auth/register', '/api/v1/auth/register', { body: { email, password: pw, displayName: 'Fel' }, expect: 201 })).body as { accessToken: string };
    const token = reg.accessToken;
    const course = `course=${((await call('GET', '/api/v1/me', '/api/v1/me', { token, expect: 200 })).body as { activeCourseId: number }).activeCourseId}`;
    type Errors = { days: number; total: number; minErrors: number; enough: boolean; kinds: { kind: string; count: number; sharePct: number; examples: { before: string; given: string; expected: string; after: string }[] }[] };

    // Tomt läge: inga fel, gränsen står i svaret, och bara 30 och 90 dagar är giltiga.
    const none = (await call('GET', '/api/v1/stats/errors', `/api/v1/stats/errors?${course}`, { token, expect: 200 })).body as Errors;
    expect(none).toEqual({ days: 30, total: 0, minErrors: 10, enough: false, kinds: [], answers: 0, nearly: 0, accuracyPct: null });
    await call('GET', '/api/v1/stats/errors', '/api/v1/stats/errors?days=7', { token, expect: 400 });
    await call('GET', '/api/v1/stats/errors', '/api/v1/stats/errors?course=999', { token, expect: 404 });

    // Riktiga svar klassificeras: saknad accent i Skriv är accent; ett felval i Flerval är ett annat ord; ett stavfel är typo.
    const sess = (await call('GET', '/api/v1/session', '/api/v1/session?mode=type&size=50', { token, expect: 200 })).body as { cards: { clozeId: number; before: string; answer: string }[] };
    const accented = sess.cards.find((c) => c.answer !== c.answer.normalize('NFD').replace(/\p{M}/gu, ''))!;
    const typo = sess.cards.find((c) => c.answer.length >= 6 && c.clozeId !== accented.clozeId)!;
    const plain = accented.answer.normalize('NFD').replace(/\p{M}/gu, '');
    expect(((await call('POST', '/api/v1/reviews', '/api/v1/reviews', { token, body: { clozeId: accented.clozeId, mode: 'type', answer: plain, elapsedMs: 5000, hintUsed: false }, expect: 200 })).body as { verdict: string }).verdict).toBe('accent');
    await call('POST', '/api/v1/reviews', '/api/v1/reviews', { token, body: { clozeId: typo.clozeId, mode: 'type', answer: typo.answer + typo.answer.at(-1), elapsedMs: 5000, hintUsed: false }, expect: 200 });
    const two = (await call('GET', '/api/v1/stats/errors', '/api/v1/stats/errors?days=90', { token, expect: 200 })).body as Errors;
    expect(two).toMatchObject({ days: 90, total: 2, enough: false, kinds: [] });   // under gränsen visas inget, inte ens fördelningen

    // Ur loggen: tio fel räcker, fördelningen följer, högst tre exempel per klass, och rundan tränar just de luckorna.
    const seed = await fetch(`${BASE}/__mock/errors`, { method: 'POST', body: JSON.stringify({ email, errors: [
      { kind: 'accent', clozeId: 1, given: 'esta', count: 4 }, { kind: 'accent', clozeId: 2, given: 'levantarme', count: 1 }, { kind: 'accent', clozeId: 3, given: 'caminar', count: 1 },
      { kind: 'accent', clozeId: 4, given: 'quiero', count: 1 }, { kind: 'typo', clozeId: 5, given: 'trabajaa', count: 2 }, { kind: 'wrong', clozeId: 6, given: 'xyzzy', count: 1 },
      { kind: 'person', clozeId: 7, given: 'vivo', count: 1, daysAgo: 60 }
    ] }) });
    expect((await seed.json() as { logged: number }).logged).toBe(11);
    const r = (await call('GET', '/api/v1/stats/errors', `/api/v1/stats/errors?${course}`, { token, expect: 200 })).body as Errors;
    expect(r).toMatchObject({ days: 30, total: 12, enough: true });   // 10 seedade i 30 dagar + de två riktiga
    expect(r.kinds.map((k) => k.kind)).toEqual(['accent', 'typo', 'wrong']);
    expect(r.kinds[0].examples.length).toBeLessThanOrEqual(3);
    expect(new Set(r.kinds[0].examples.map((e) => e.expected)).size, 'ett exempel per lucka').toBe(r.kinds[0].examples.length);
    expect(r.kinds.reduce((a, k) => a + k.count, 0)).toBe(12);
    const r90 = (await call('GET', '/api/v1/stats/errors', '/api/v1/stats/errors?days=90', { token, expect: 200 })).body as Errors;
    expect(r90.total).toBe(13);   // person-felet för 60 dagar sedan syns bara i 90 dagar
    expect(r90.kinds.map((k) => k.kind)).toContain('person');

    const train = (await call('GET', '/api/v1/session', '/api/v1/session?mode=type&errorKind=accent&size=10', { token, expect: 200 })).body as { cards: { clozeId: number }[] };
    expect(train.cards[0].clozeId, 'luckan med flest fel först').toBe(1);
    expect(train.cards.length).toBeGreaterThanOrEqual(4);
    expect(((await call('GET', '/api/v1/session', '/api/v1/session?mode=type&errorKind=tense', { token, expect: 200 })).body as { cards: unknown[] }).cards).toEqual([]);
    await call('GET', '/api/v1/session', '/api/v1/session?mode=type&errorKind=nonsense', { token, expect: 400 });
    await call('GET', '/api/v1/session', '/api/v1/session?mode=type&errorKind=accent&collection=top-1000', { token, expect: 400 });
    await call('GET', '/api/v1/session', '/api/v1/session?mode=type&errorKind=accent&focus=hard', { token, expect: 400 });
  });

  it('ordförrådet över tid (ADR 0027): /stats/progress följer schemat, ger en stigande serie, äldst först, och avvisar ogiltiga days', async () => {
    const email = 'framsteg@example.com', pw = 'ett-langt-losenord';
    const token = ((await call('POST', '/api/v1/auth/register', '/api/v1/auth/register', { body: { email, password: pw, displayName: 'Framsteg' }, expect: 201 })).body as { accessToken: string }).accessToken;
    type P = { points: { date: string; knownLemmas: number; estimatedVocab: number; coveragePct: number | null; retentionPct: number | null; studyMinutes: number }[] };

    expect(((await call('GET', '/api/v1/stats/progress', '/api/v1/stats/progress', { token, expect: 200 })).body as P).points).toBeInstanceOf(Array);
    await call('GET', '/api/v1/stats/progress', '/api/v1/stats/progress?days=0', { token, expect: 400 });
    await call('GET', '/api/v1/stats/progress', '/api/v1/stats/progress?days=731', { token, expect: 400 });
    await call('GET', '/api/v1/stats/progress', '/api/v1/stats/progress', { expect: 401 });

    const sess = (await call('GET', '/api/v1/session', '/api/v1/session?mode=type&size=5', { token, expect: 200 })).body as { cards: { clozeId: number; answer: string }[] };
    await call('POST', '/api/v1/reviews', '/api/v1/reviews', { token, body: { clozeId: sess.cards[0].clozeId, mode: 'type', answer: sess.cards[0].answer, elapsedMs: 4000, hintUsed: false }, expect: 200 });
    const p = (await call('GET', '/api/v1/stats/progress', '/api/v1/stats/progress?days=90', { token, expect: 200 })).body as P;
    expect(p.points.length).toBeGreaterThan(0);
    const dates = p.points.map((x) => x.date);
    expect([...dates].sort()).toEqual(dates);   // äldst först
    for (let i = 1; i < p.points.length; i++) expect(p.points[i].estimatedVocab).toBeGreaterThanOrEqual(p.points[i - 1].estimatedVocab);
    const short = (await call('GET', '/api/v1/stats/progress', '/api/v1/stats/progress?days=7', { token, expect: 200 })).body as P;
    expect(short.points.length).toBeLessThanOrEqual(p.points.length);
  });

  it('veckorapporten (ADR 0018): /stats/week följer schemat, veckogränserna och reglerna', async () => {
    const email = 'vecka@example.com', pw = 'ett-langt-losenord';
    const reg = (await call('POST', '/api/v1/auth/register', '/api/v1/auth/register', { body: { email, password: pw, displayName: 'Vecka' }, expect: 201 })).body as { accessToken: string };
    const token = reg.accessToken;
    type Week = {
      weekStart: string; weekEnd: string; offset: number; inProgress: boolean; hasData: boolean; days: { date: string; played: boolean; future: boolean }[];
      playedDays: number; goalDays: number; answers: number; prevAnswers: number; accuracyPct: number | null; prevAccuracyPct: number | null;
      newWords: number; coveragePct: number | null; suggestion: { kind: string; days: number | null } | null; weakGrammar: unknown; weakError: unknown;
    };
    const get = async (q = '') => (await call('GET', '/api/v1/stats/week', `/api/v1/stats/week${q}`, { token, expect: 200 })).body as Week;

    // Tomt läge: sju dagar måndag–söndag, inget spelat, ingen träffsäkerhet, förslag bara för pågående vecka.
    const empty = await get();
    expect(empty).toMatchObject({ offset: 0, inProgress: true, hasData: false, playedDays: 0, goalDays: 4, answers: 0, prevAnswers: 0, accuracyPct: null, newWords: 0 });
    expect(empty.days).toHaveLength(7);
    expect(new Date(`${empty.weekStart}T12:00:00Z`).getUTCDay()).toBe(1);
    expect(new Date(`${empty.weekEnd}T12:00:00Z`).getUTCDay()).toBe(0);
    expect(empty.suggestion).not.toBeNull();
    const last = await get('?offset=-1');
    expect(last).toMatchObject({ offset: -1, inProgress: false, suggestion: null, weakGrammar: null, weakError: null, coveragePct: null });
    expect(new Date(`${empty.weekStart}T12:00:00Z`).getTime() - new Date(`${last.weekStart}T12:00:00Z`).getTime()).toBe(7 * 864e5);
    expect((await get('?offset=-2')).offset).toBe(-2);
    for (const bad of ['1', '-3', 'x']) await call('GET', '/api/v1/stats/week', `/api/v1/stats/week?offset=${bad}`, { token, expect: 400 });
    await call('GET', '/api/v1/stats/week', '/api/v1/stats/week?course=999', { token, expect: 404 });

    // Svar i veckan räknas (fem svar ger träffsäkerhet), förra veckans svar jämförs.
    const sess = (await call('GET', '/api/v1/session', '/api/v1/session?mode=type&size=10', { token, expect: 200 })).body as { cards: { clozeId: number; answer: string }[] };
    for (const c of sess.cards.slice(0, 5)) await call('POST', '/api/v1/reviews', '/api/v1/reviews', { token, body: { clozeId: c.clozeId, mode: 'type', answer: c.answer, elapsedMs: 5000, hintUsed: false }, expect: 200 });
    const week = await get();
    expect(week).toMatchObject({ hasData: true, answers: 5, accuracyPct: 100, prevAccuracyPct: null });
    expect(week.playedDays).toBe(1);
    expect(week.days.filter((d) => d.played)).toHaveLength(1);
    await fetch(`${BASE}/__mock/grammar`, { method: 'POST', body: JSON.stringify({ email, tag: 'preteritum', answers: 6, correct: 0, daysAgo: 8 }) });
    const prev = await get('?offset=-1');
    expect(prev).toMatchObject({ answers: 6, prevAnswers: 0, accuracyPct: 0, playedDays: 1 });
  });

  it('böj verbet (ADR 0017): /conjugation följer schemat och reglerna', async () => {
    const reg = (await call('POST', '/api/v1/auth/register', '/api/v1/auth/register', { body: { email: 'boj@example.com', password: 'ett-langt-losenord', displayName: 'Böj' }, expect: 201 })).body as { accessToken: string };
    const token = reg.accessToken;
    type Item = { id: string; lemma: string; gloss: string | null; tense: string; tenseName: string; person: string | null; answer: string; otherForms: { form: string; tense: string; person: string | null }[] };
    type Set = { items: Item[]; tenses: { tense: string; name: string; forms: number; verbs: number; weak: boolean }[] };
    const get = async (q: string, expect = 200) => (await call('GET', '/api/v1/conjugation', `/api/v1/conjugation${q}`, { token, expect })).body as Set & { error?: string; code?: string };

    const set = await get('');
    expect(set.items.length).toBe(10);
    expect(set.tenses.map((t) => t.tense)).toEqual(['presens', 'preteritum', 'imperfekt', 'futurum', 'konditionalis', 'presens-konjunktiv', 'participio', 'gerundio']);
    expect(new Set(set.items.map((i) => i.lemma)).size, 'alla sex verb först, sedan samma verb igen i annat tempus').toBe(6);
    expect(new Set(set.items.map((i) => i.id)).size, 'aldrig samma kort två gånger').toBe(10);
    // Pretéritum: bara de personer som finns bekräftade (ingen 1:a person plural), med övriga former av verbet för rättningen.
    const pret = await get('?tense=preteritum&size=20');
    expect(pret.items.every((i) => i.tense === 'preteritum' && i.person !== '1p')).toBe(true);
    const hablar = pret.items.find((i) => i.lemma === 'hablar' && i.person === '3s')!;
    expect(hablar.answer).toBe('habló');
    expect(hablar.otherForms.map((f) => f.form)).toContain('hablaba');
    expect(hablar.otherForms.map((f) => f.form)).not.toContain('habló');
    // Participio och gerundio har ingen person.
    expect((await get('?tense=participio&size=5')).items.every((i) => i.person === null)).toBe(true);
    // Nyligen rätt kommer sist, om-försök först, och en runda blir aldrig tom bara för att allt nyligen varit rätt.
    const all = (await get('?tense=preteritum&size=20')).items.map((i) => i.id);
    const skipFirst = (await get(`?tense=preteritum&size=5&skip=${encodeURIComponent(all.slice(0, 3).join(','))}`)).items.map((i) => i.id);
    expect(skipFirst.some((id) => all.slice(0, 3).includes(id))).toBe(false);
    expect((await get(`?tense=preteritum&size=5&retry=${encodeURIComponent(all[all.length - 1])}`)).items.map((i) => i.id)).toContain(all[all.length - 1]);
    expect((await get(`?tense=preteritum&size=20&skip=${encodeURIComponent(all.join(','))}`)).items.length).toBe(all.length);
    // Gränser och fel.
    expect((await get('?size=1')).items.length).toBe(5);
    expect((await get('?size=500')).items.length).toBe(20);
    expect((await get('?tense=imperativ', 400)).code).toBe('invalid_tense');
    expect((await get(`?skip=${Array.from({ length: 151 }, (_, i) => `a%7Cb%7C${i}`).join(',')}`, 400)).code).toBe('invalid_list');
    expect((await get(`?retry=${Array.from({ length: 11 }, (_, i) => `a%7Cb%7C${i}`).join(',')}`, 400)).code).toBe('invalid_list');
    await call('GET', '/api/v1/conjugation', '/api/v1/conjugation?course=999', { token, expect: 404 });
    await call('GET', '/api/v1/conjugation', '/api/v1/conjugation', { expect: 401 });
  });

  it('alla endpoints i schemat är täckta av kontraktstesterna, utom de som uttryckligen står som ännu inte mockade', () => {
    const all = Object.entries(spec.paths).flatMap(([p, ops]) => Object.keys(ops).map((m) => `${m.toUpperCase()} ${p}`));
    expect(all.filter((k) => !covered.has(k) && !NOT_MOCKED_YET.includes(k)), 'endpoints i schemat som testet inte anropar och som inte står i NOT_MOCKED_YET').toEqual([]);
    expect(NOT_MOCKED_YET.filter((k) => !all.includes(k)), 'NOT_MOCKED_YET listar endpoints som inte längre finns i schemat').toEqual([]);
    expect(NOT_MOCKED_YET.filter((k) => covered.has(k)), 'NOT_MOCKED_YET listar endpoints som redan täcks: ta bort dem').toEqual([]);
  });

  it('validatorn fångar avvikelser (så testet inte är verkningslöst)', () => {
    const card = spec.components.schemas.CollectionDto;
    const rest = { kind: 'frequency', description: null, level: null };
    expect(validate(card, { slug: 'a', name: 'b', total: 1, seen: 1, learned: 0, ...rest }, '$')).toEqual([]);
    expect(validate(card, { slug: 'a', name: 'b', total: 1, seen: 1, ...rest }, '$')).toEqual(['$.learned: saknas']);
    expect(validate(card, { slug: 'a', name: 'b', total: 1.5, seen: 1, learned: 0, ...rest }, '$')[0]).toMatch(/heltal/);
    expect(validate(card, { slug: 'a', name: 'b', total: 1, seen: 1, learned: 0, extra: 1, ...rest }, '$')).toEqual(['$.extra: finns inte i schemat']);
    expect(validate(card, { slug: null, name: 'b', total: 1, seen: 1, learned: 0, ...rest }, '$')[0]).toMatch(/nullable/);
    expect(validate(spec.components.schemas.CardDto, { audioUrl: null }, '$').some((e) => e.includes('audioUrl'))).toBe(false);
    // Nullable objektegenskap (allOf + nullable): null är tillåtet, men ett objekt med saknade fält fälls.
    const covSchema = spec.components.schemas.StatsDto.properties!.coverage;
    expect(validate(covSchema, null, '$')).toEqual([]);
    expect(validate(covSchema, { pct: 1 }, '$').some((e) => e.includes('learnedLemmas: saknas'))).toBe(true);
  });
});
