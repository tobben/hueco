// Mock av Hueco-API:t v1 enligt docs/API.md. Ren node, inga beroenden.
// Svaren följer docs/openapi.json. src/mock-contract.test.ts validerar varje svar mot schemat.
// Start: npm run mock   (lyssnar på :5080, ändra med PORT)
//   MOCK_NO_RETENTION=1   retentionPct: null
//   MOCK_ACCESS_TTL_MS=N  access-tokens gäller N ms (standard 3 600 000). Kort värde visar förnyelsen i appen.
// Inget konto finns från start: registrera dig. Allt ligger i minnet och försvinner när mocken stoppas.
import crypto from 'node:crypto';
import http from 'node:http';

const PORT = Number(process.env.PORT ?? 5080);
const ACCESS_TTL_MS = Number(process.env.MOCK_ACCESS_TTL_MS ?? 3600e3);
const REFRESH_TTL_MS = 30 * 864e5;
const MIN_PASSWORD = 10;
const V1 = '/api/v1';
const COURSES = [{ id: 1, name: 'Spanska från engelska', targetLanguage: 'es', supportLanguage: 'en' }];

// [före, svar, efter, översättning, lemma, ordklass, rank, distraktorer, samling]
const DATA = [
  ['¿Sabes dónde ', 'está', ' la estación de metro?', 'Do you know where the metro station is?', 'estar', 'VERB', 14, ['esta', 'estaba', 'estén'], 'top-1000'],
  ['Mañana tengo que ', 'levantarme', ' temprano para el tren.', 'Tomorrow I have to get up early for the train.', 'levantar', 'VERB', 812, ['acostarme', 'quedarme', 'despertarse'], 'top-1000'],
  ['Me gusta ', 'caminar', ' por la playa.', 'I like walking on the beach.', 'caminar', 'VERB', 905, ['correr', 'nadar', 'cantar'], 'top-1000'],
  ['No ', 'quiero', ' comer más.', "I don't want to eat any more.", 'querer', 'VERB', 31, ['puedo', 'debo', 'sé'], 'top-1000'],
  ['Ella ', 'trabaja', ' en un hospital.', 'She works in a hospital.', 'trabajar', 'VERB', 410, ['estudia', 'vive', 'come'], 'top-1000'],
  ['¿Dónde ', 'vives', ' ahora?', 'Where do you live now?', 'vivir', 'VERB', 190, ['vienes', 'ves', 'vas'], 'top-1000'],
  ['Hace mucho ', 'frío', ' hoy.', "It's very cold today.", 'frío', 'NOUN', 1312, ['calor', 'viento', 'sol'], 'top-2000'],
  ['Necesito un ', 'billete', ' para Madrid.', 'I need a ticket to Madrid.', 'billete', 'NOUN', 1650, ['coche', 'libro', 'mapa'], 'top-2000'],
  ['Aunque llueva, ', 'iremos', ' al parque.', "Even if it rains, we'll go to the park.", 'ir', 'VERB', 25, ['iban', 'fuimos', 'vamos'], 'top-1000'],
  ['Mi hermano ', 'suele', ' llegar tarde.', 'My brother usually arrives late.', 'soler', 'VERB', 1802, ['sabe', 'debe', 'puede'], 'top-2000'],
  ['La ', 'cocina', ' está muy limpia.', 'The kitchen is very clean.', 'cocina', 'NOUN', 1120, ['sala', 'casa', 'puerta'], 'top-2000'],
  ['Vamos a ', 'quedarnos', ' en casa esta noche.', "We're going to stay home tonight.", 'quedar', 'VERB', 540, ['irnos', 'vernos', 'vestirnos'], 'top-1000'],
  ['El tren ', 'sale', ' a las ocho.', 'The train leaves at eight.', 'salir', 'VERB', 160, ['llega', 'para', 'pasa'], 'top-1000'],
  ['Tengo ', 'hambre', ' y sed.', "I'm hungry and thirsty.", 'hambre', 'NOUN', 2300, ['miedo', 'prisa', 'suerte'], 'top-2000'],
  ['Quiero ', 'aprender', ' español.', 'I want to learn Spanish.', 'aprender', 'VERB', 770, ['enseñar', 'olvidar', 'escribir'], 'top-1000'],
  ['Ayer ', 'compré', ' pan y leche.', 'Yesterday I bought bread and milk.', 'comprar', 'VERB', 630, ['vendí', 'pagué', 'busqué'], 'top-1000'],
  ['¿Puedes ', 'ayudarme', ' con esto?', 'Can you help me with this?', 'ayudar', 'VERB', 520, ['dejarme', 'llamarme', 'verme'], 'top-1000'],
  ['Es ', 'importante', ' dormir bien.', "It's important to sleep well.", 'importante', 'ADJ', 450, ['posible', 'difícil', 'normal'], 'top-1000'],
  ['La reunión es ', 'mañana', ' por la tarde.', 'The meeting is tomorrow afternoon.', 'mañana', 'ADV', 260, ['ayer', 'siempre', 'nunca'], 'top-1000'],
  ['Mi abuela ', 'cocina', ' muy bien.', 'My grandmother cooks very well.', 'cocinar', 'VERB', 1900, ['canta', 'baila', 'pinta'], 'top-2000'],
  ['Nunca he ', 'visto', ' el mar.', "I've never seen the sea.", 'ver', 'VERB', 40, ['dicho', 'hecho', 'sido'], 'top-1000'],
  ['Está ', 'lloviendo', ' desde la mañana.', "It's been raining since the morning.", 'llover', 'VERB', 2100, ['nevando', 'cayendo', 'soplando'], 'top-2000'],
  ['Prefiero el café ', 'sin', ' azúcar.', 'I prefer coffee without sugar.', 'sin', 'ADP', 70, ['con', 'por', 'para'], 'top-1000'],
  ['Los niños ', 'juegan', ' en el patio.', 'The children play in the yard.', 'jugar', 'VERB', 980, ['duermen', 'comen', 'corren'], 'top-1000']
];

const COLLECTION_NAMES = { 'top-1000': 'Topp 1 000 ord', 'top-2000': 'Topp 2 000 ord' };
const COLLECTION_TOTALS = { 'top-1000': 1000, 'top-2000': 1000 };

const cloze = DATA.map((d, i) => ({
  clozeId: i + 1, sentenceId: 1000 + i, before: d[0], answer: d[1], after: d[2], translation: d[3],
  lemma: d[4], partOfSpeech: d[5], frequencyRank: d[6], distractors: d[7], collection: d[8],
  authorEs: 'mock_user', authorEn: 'mock_user_en'
}));
const HIST = [42,55,0,61,48,70,66,52,0,58,74,80,63,71,45,50,68,0,82,60,73,88,79,59,64,85,90,72,81];

/** Spelarens tillstånd. Varje konto får ett eget. */
function newState() {
  // clozeId -> { due: Date, reps, difficulty, seen }
  const cards = new Map();
  // Några kort är redan förfallna så att "att repetera" inte är noll.
  for (let i = 0; i < 6; i++) cards.set(i + 1, { due: new Date(Date.now() - (i + 1) * 3600e3), reps: 3, difficulty: 5 + i / 3, stability: 4 + i, lapses: 0, lastReview: new Date(Date.now() - 5 * 864e5), seen: 3 + i });
  return {
    cards,
    settings: { newPerDay: 20, maxReviewsPerDay: 200, targetRetention: 0.9, preferredVoice: 'es-ES-ElviraNeural', timeZone: 'Europe/Stockholm' },
    reviewsToday: [],
    reviewLog: [],
    seenClientIds: new Set()
  };
}

function shuffle(a) { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; }
const iso = (d) => d.toISOString();
const today = () => new Date().toISOString().slice(0, 10);

function remaining(st) {
  const { cards, reviewsToday, settings } = st;
  const now = Date.now();
  const due = [...cards.values()].filter((c) => c.due.getTime() <= now).length;
  const newToday = reviewsToday.filter((r) => r.wasNew).length;
  return { dueRemaining: Math.max(0, Math.min(due, settings.maxReviewsPerDay - (reviewsToday.length - newToday))), newRemaining: Math.max(0, settings.newPerDay - newToday) };
}

function toCard(c, mode, isNew, state) {
  const { cards, settings } = state;
  const st = cards.get(c.clozeId);
  return {
    clozeId: c.clozeId, sentenceId: c.sentenceId, mode, collection: c.collection, isNew,
    before: c.before, answer: c.answer, after: c.after, translation: c.translation,
    options: mode === 'choice' ? shuffle([c.answer, ...c.distractors]) : null,
    audioUrl: `/audio/${c.sentenceId}.wav`, voice: settings.preferredVoice,
    lemma: c.lemma, partOfSpeech: c.partOfSpeech, frequencyRank: c.frequencyRank,
    seenCount: st?.seen ?? 0, authorEs: c.authorEs, authorEn: c.authorEn
  };
}

function session(url, state) {
  const { cards } = state;
  const mode = url.searchParams.get('mode') ?? 'choice';
  const size = Math.min(50, Number(url.searchParams.get('size') ?? 10));
  const col = url.searchParams.get('collection');
  const pool = cloze.filter((c) => !col || c.collection === col);
  const now = Date.now();
  const due = pool.filter((c) => cards.has(c.clozeId) && cards.get(c.clozeId).due.getTime() <= now)
    .sort((a, b) => cards.get(a.clozeId).due - cards.get(b.clozeId).due).map((c) => toCard(c, mode, false, state));
  const fresh = pool.filter((c) => !cards.has(c.clozeId)).sort((a, b) => a.frequencyRank - b.frequencyRank).map((c) => toCard(c, mode, true, state));
  return { cards: [...due, ...fresh].slice(0, size), today: remaining(state) };
}

// --- rättning (samma regler som docs/API.md)
const norm = (s) => s.normalize('NFC').trim().toLowerCase();
const strip = (s) => s.normalize('NFD').replace(/[́̈]/g, '').normalize('NFC');
function lev(a, b) { const p = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { let prev = p[0]; p[0] = i; for (let j = 1; j <= b.length; j++) { const t = p[j]; p[j] = Math.min(p[j] + 1, p[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; } } return p[b.length]; }
function grade(answer, correct) {
  if (answer == null || answer.trim() === '') return 'shown';
  const a = norm(answer), c = norm(correct);
  if (a === c) return 'correct';
  if (strip(a) === strip(c)) return 'accent';
  return lev(strip(a), strip(c)) <= 1 ? 'almost' : 'wrong';
}
function rate(v, mode, ms, hint) {
  if (v === 'wrong' || v === 'shown') return 'again';
  if (v === 'accent' || v === 'almost') return 'hard';
  if (hint || ms > 15000) return 'hard';
  return mode !== 'choice' && ms < 4000 ? 'easy' : 'good';
}
const DAYS = { again: 1, hard: 2, good: 4, easy: 9 };
const RATING_NUM = { again: 1, hard: 2, good: 3, easy: 4 };

function review(body, state) {
  const { cards, reviewsToday, seenClientIds } = state;
  const c = cloze.find((x) => x.clozeId === body.clozeId);
  if (!c) return [404, { error: 'Okänd cloze.' }];
  if (!['choice', 'type', 'listen'].includes(body.mode)) return [400, { error: 'Ogiltigt läge.' }];
  const verdict = grade(body.answer, c.answer);
  const rating = rate(verdict, body.mode, body.elapsedMs ?? 0, !!body.hintUsed);
  const st = cards.get(c.clozeId) ?? { reps: 0, seen: 0, difficulty: 5 };
  const days = DAYS[rating] * Math.max(1, Math.ceil(st.reps / 2));
  const due = new Date((body.answeredAt ? new Date(body.answeredAt).getTime() : Date.now()) + days * 864e5);
  if (!(body.clientId && seenClientIds.has(body.clientId))) {
    const wasNew = !cards.has(c.clozeId);
    reviewsToday.push({ wasNew, rating });
    state.reviewLog.push({ clozeId: c.clozeId, mode: body.mode, rating: RATING_NUM[rating], verdict, answer: body.answer ?? null, elapsedMs: body.elapsedMs ?? 0, hintUsed: !!body.hintUsed, wasNew, reviewedAt: body.answeredAt ?? iso(new Date()) });
    cards.set(c.clozeId, { ...st, due, reps: st.reps + 1, seen: st.seen + 1, stability: st.stability ?? days, lapses: (st.lapses ?? 0) + (rating === 'again' ? 1 : 0), lastReview: new Date() });
    if (body.clientId) seenClientIds.add(body.clientId);
  }
  return [200, { verdict, rating, correctAnswer: c.answer, nextDueAt: iso(due), intervalDays: days }];
}

function stats(state) {
  const { cards, reviewsToday, settings } = state;
  const perDay = [];
  for (let i = 29; i >= 0; i--) {
    const d = new Date(Date.now() - i * 864e5);
    perDay.push({ date: d.toISOString().slice(0, 10), count: i === 0 ? reviewsToday.length : HIST[29 - i] ?? 0 });
  }
  const tomorrowDue = [...cards.values()].filter((c) => c.due.getTime() <= Date.now() + 864e5).length;
  return {
    streak: 12, learnedLemmas: 1248 + cards.size, learnedThisWeek: 18, retentionPct: process.env.MOCK_NO_RETENTION ? null : 91, targetRetentionPct: Math.round(settings.targetRetention * 100),
    perDay, today: { reviewed: reviewsToday.length, ...remaining(state) }, tomorrow: { due: 41 + tomorrowDue, new: settings.newPerDay },
    hardest: ['por / para', 'quedarse', 'aunque', 'soler']
  };
}

function collections(state) {
  const { cards } = state;
  return Object.keys(COLLECTION_NAMES).map((slug) => ({
    slug, name: COLLECTION_NAMES[slug], total: COLLECTION_TOTALS[slug],
    seen: (slug === 'top-1000' ? 640 : 240) + cloze.filter((c) => c.collection === slug && cards.has(c.clozeId)).length
  }));
}

// 1 s sinuston som WAV, så ljudspelaren går att testa.
function wav(seed) {
  const rate = 16000, n = rate, buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  const f = 300 + (seed % 7) * 60;
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * f * i) / rate) * 3000 * Math.min(1, (n - i) / 2000)), 44 + i * 2);
  return buf;
}

function readBody(req) {
  return new Promise((resolve) => { let d = ''; req.on('data', (c) => (d += c)); req.on('end', () => { try { resolve(d ? JSON.parse(d) : {}); } catch { resolve(null); } }); });
}

// ---------- konton och tokens (i minnet) ----------
const users = new Map();          // id -> { id, email, password, displayName, role, state }
const byEmail = new Map();        // e-post -> id
const access = new Map();         // token -> { userId, exp }
const refresh = new Map();        // token -> { userId, family, used, exp }
const rand = () => crypto.randomBytes(24).toString('base64url');

function publicUser(u) { return { id: u.id, email: u.email, displayName: u.displayName, role: u.role }; }
function meOf(u) { return { ...publicUser(u), courses: COURSES, activeCourseId: COURSES[0].id }; }

function issue(u, family = crypto.randomUUID()) {
  const accessToken = rand(), refreshToken = rand();
  access.set(accessToken, { userId: u.id, exp: Date.now() + ACCESS_TTL_MS });
  refresh.set(refreshToken, { userId: u.id, family, used: false, exp: Date.now() + REFRESH_TTL_MS });
  return { accessToken, expiresAt: iso(new Date(Date.now() + ACCESS_TTL_MS)), refreshToken, user: publicUser(u) };
}
function revokeFamily(family) { for (const [t, r] of refresh) if (r.family === family) refresh.delete(t); }
function revokeUser(userId) {
  for (const [t, r] of refresh) if (r.userId === userId) refresh.delete(t);
  for (const [t, a] of access) if (a.userId === userId) access.delete(t);
}
function authed(req) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization ?? '');
  const a = m && access.get(m[1]);
  if (!a || a.exp <= Date.now()) return null;
  return users.get(a.userId) ?? null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const send = (code, obj, extra = {}) => {
    res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', ...extra });
    res.end(code === 204 || obj === undefined ? undefined : JSON.stringify(obj));
  };
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type,authorization', 'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS' });
    return res.end();
  }

  const audio = /^\/audio\/(\d+)\.wav$/.exec(url.pathname);
  if (audio) { res.writeHead(200, { 'Content-Type': 'audio/wav', 'Access-Control-Allow-Origin': '*' }); return res.end(wav(Number(audio[1]))); }

  const path = url.pathname;
  if (req.method === 'GET' && path === '/healthz') return send(200, { status: 'ok' });
  if (!path.startsWith(V1 + '/')) return send(404, { error: 'Hittades inte.' });
  const p = path.slice(V1.length);

  // ----- auth (ingen token) -----
  if (p.startsWith('/auth/')) {
    const b = await readBody(req);
    if (b === null) return send(400, { error: 'Ogiltig JSON.' });
    if (req.method !== 'POST') return send(404, { error: 'Hittades inte.' });

    if (p === '/auth/register') {
      const email = String(b.email ?? '').trim().toLowerCase();
      if (!EMAIL.test(email) || String(b.password ?? '').length < MIN_PASSWORD) return send(400, { error: `Ogiltig e-post eller lösenord (minst ${MIN_PASSWORD} tecken).` });
      if (byEmail.has(email)) return send(409, { error: 'E-posten används redan.' });
      const u = { id: crypto.randomUUID(), email, password: b.password, displayName: String(b.displayName ?? '').trim() || email.split('@')[0], role: 'user', state: newState() };
      users.set(u.id, u); byEmail.set(email, u.id);
      return send(201, issue(u));
    }
    if (p === '/auth/login') {
      const u = users.get(byEmail.get(String(b.email ?? '').trim().toLowerCase()));
      if (!u || u.password !== b.password) return send(401, { error: 'Fel e-post eller lösenord.' });
      return send(200, issue(u));
    }
    if (p === '/auth/refresh') {
      const r = refresh.get(b.refreshToken);
      if (!r || r.exp <= Date.now()) return send(401, { error: 'Ogiltig refresh-token.' });
      if (r.used) { revokeFamily(r.family); return send(401, { error: 'Återanvänd refresh-token: logga in igen.' }); }
      r.used = true;
      const u = users.get(r.userId);
      if (!u) return send(401, { error: 'Okänd användare.' });
      return send(200, issue(u, r.family));
    }
    if (p === '/auth/logout') {
      const r = refresh.get(b.refreshToken);
      if (r) revokeFamily(r.family);
      return send(204);
    }
    if (p === '/auth/logout-all') {
      const u = authed(req);
      if (!u) return send(401, { error: 'Ogiltig eller saknad token.' });
      revokeUser(u.id);
      return send(204);
    }
    return send(404, { error: 'Hittades inte.' });
  }

  // ----- allt annat kräver bearer -----
  const user = authed(req);
  if (!user) return send(401, { error: 'Ogiltig eller saknad token.' });
  const st = user.state;

  if (req.method === 'GET' && p === '/me') return send(200, meOf(user));
  if (req.method === 'PUT' && p === '/me') {
    const b = await readBody(req);
    const name = String(b?.displayName ?? '').trim();
    if (!name || name.length > 60) return send(400, { error: 'Ogiltigt visningsnamn.' });
    user.displayName = name;
    return send(200, meOf(user));
  }
  if (req.method === 'GET' && p === '/me/export') {
    return send(200, {
      exportedAt: iso(new Date()), profile: publicUser(user), settings: st.settings,
      cards: [...st.cards].map(([clozeId, c]) => ({ clozeId, state: 'Review', stability: c.stability ?? 1, difficulty: c.difficulty ?? 5, due: iso(c.due), lastReview: c.lastReview ? iso(c.lastReview) : null, reps: c.reps, lapses: c.lapses ?? 0 })),
      reviews: st.reviewLog
    },
      { 'Content-Disposition': 'attachment; filename="hueco-min-data.json"' });
  }
  if (req.method === 'DELETE' && p === '/me') {
    const b = await readBody(req);
    if (!b || b.password !== user.password) return send(403, { error: 'Fel lösenord.' }); // 401 betyder alltid ogiltig token
    revokeUser(user.id); users.delete(user.id); byEmail.delete(user.email);
    return send(204);
  }

  // ----- innehåll: kurs -----
  const course = url.searchParams.get('course');
  if (course !== null && !COURSES.some((c) => String(c.id) === course)) return send(404, { error: 'Okänd kurs.' });

  if (req.method === 'GET' && p === '/session') return send(200, session(url, st));
  if (req.method === 'GET' && p === '/stats') return send(200, stats(st));
  if (req.method === 'GET' && p === '/collections') return send(200, collections(st));
  if (req.method === 'GET' && p === '/settings') return send(200, st.settings);
  if (req.method === 'GET' && p === '/about') return send(200, { sources: [{ name: 'Tatoeba', url: 'https://tatoeba.org', license: 'CC BY 2.0 FR', licenseUrl: 'https://creativecommons.org/licenses/by/2.0/fr/' }] });
  if (req.method === 'PUT' && p === '/settings') {
    const b = await readBody(req);
    if (!b || typeof b.newPerDay !== 'number' || b.newPerDay < 0) return send(400, { error: 'Ogiltiga inställningar.' });
    st.settings = { ...st.settings, ...b }; return send(200, st.settings);
  }
  if (req.method === 'POST' && p === '/reviews') {
    const b = await readBody(req); if (!b) return send(400, { error: 'Ogiltig JSON.' });
    const [code, out] = review(b, st); return send(code, out);
  }
  const known = /^\/cards\/(\d+)\/known$/.exec(p);
  if (req.method === 'POST' && known) {
    const id = Number(known[1]); if (!cloze.some((c) => c.clozeId === id)) return send(404, { error: 'Okänd cloze.' });
    const prev = st.cards.get(id) ?? { seen: 0, reps: 0 };
    st.cards.set(id, { ...prev, reps: 1, due: new Date(Date.now() + 60 * 864e5) });
    return send(200, { nextDueAt: iso(new Date(Date.now() + 60 * 864e5)), intervalDays: 60 });
  }
  send(404, { error: 'Hittades inte.' });
});

server.listen(PORT, () => console.log(`Hueco-mock v1 på http://localhost:${PORT} (${cloze.length} meningar, access-token ${ACCESS_TTL_MS} ms, inga konton: registrera dig)`));
