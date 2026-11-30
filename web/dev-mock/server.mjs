// Mock av Hueco-API:t v1 enligt docs/API.md. Ren node, inga beroenden.
// Svaren följer docs/openapi.json. src/mock-contract.test.ts validerar varje svar mot schemat.
// Start: npm run mock   (lyssnar på :5080, ändra med PORT)
//   MOCK_NO_RETENTION=1   retentionPct: null
//   MOCK_ACCESS_TTL_MS=N  access-tokens gäller N ms (standard 3 600 000). Kort värde visar förnyelsen i appen.
//   MOCK_REQUIRE_VERIFIED=1  obekräftad e-post får bara GET /me, /auth/* och /me/change-* (annars 403, code email_not_verified)
//   MOCK_EMAIL_THROTTLE_MS=N  minsta tid mellan två mejl av samma sort till samma användare (standard 60 000, som servern)
//   MOCK_REGISTRATION=open|invite|closed  vem som får registrera sig (standard open, som Development). MOCK_INVITE_CODE=...  koden i läget invite
//                         (standard mock-inbjudan-2026). Adressen MOCK_ADMIN_EMAIL får alltid registrera sig, som AdminEmails på servern.
//   MOCK_PUBLIC_URL=...   bas för länkarna i mejlen (standard http://localhost:4173)
// Mejl skrivs i konsolen och finns dev-only på GET /__mock/mails?to=<epost> (DELETE rensar). POST /__mock/advance {ms} flyttar
// mockens klocka framåt (för token-utgång).
// Inget konto finns från start: registrera dig. Allt ligger i minnet och försvinner när mocken stoppas.
import crypto from 'node:crypto';
import http from 'node:http';

const PORT = Number(process.env.PORT ?? 5080);
const ACCESS_TTL_MS = Number(process.env.MOCK_ACCESS_TTL_MS ?? 3600e3);
const REFRESH_TTL_MS = 30 * 864e5;
const MIN_PASSWORD = 10;
const REQUIRE_VERIFIED = process.env.MOCK_REQUIRE_VERIFIED === '1';
const EMAIL_THROTTLE_MS = Number(process.env.MOCK_EMAIL_THROTTLE_MS ?? 60000);
const PUBLIC_URL = (process.env.MOCK_PUBLIC_URL ?? 'http://localhost:4173').replace(/\/+$/, '');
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
const COLLECTION_LEARNED_BASE = { 'top-1000': 212, 'top-2000': 31 };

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
  for (let i = 0; i < 6; i++) cards.set(i + 1, { due: new Date(Date.now() - (i + 1) * 3600e3), reps: 3, difficulty: 5 + i / 3, stability: 4 + i * 3, state: 'review', lapses: 0, lastReview: new Date(Date.now() - 5 * 864e5), seen: 3 + i });
  return {
    cards,
    settings: { newPerDay: 20, maxReviewsPerDay: 200, targetRetention: 0.9, preferredVoice: 'es-ES-ElviraNeural', timeZone: 'Europe/Stockholm', roundSize: 10, maxReviewsPerRound: 50, dailyGoalPoints: 100, weeklyDays: 4 },
    // Spelkänsla (E6). Styrs av tester via POST /__mock/game: streak, skydd, poäng före, vilka dagar som spelats (dagar sedan idag).
    game: { streak: 12, shields: { count: 1, max: 2, daysToNext: 2, savedDays: [] }, pointsBase: 5000, learned: 1248, today: null, playedDaysAgo: null, comeback: false, shieldUsed: false },
    reviewsToday: [],
    reviewLog: [],
    pointsLog: [],            // { at: ms, points } (finns inte i exporten)
    seenClientIds: new Map(),  // clientId -> sparat svar (idempotens, som servern)
    undo: new Map(),           // clientId -> { clozeId, prev, wasNew, answeredAt, today, log, points } för 'Ångra'
    placements: [],
    placementServed: null,
    startRank: 0,
    notes: new Map(),          // clozeId -> { text, updatedAt }
    hidden: new Map(),         // clozeId -> hiddenAt (ISO)
    reports: [],               // { clozeId, reason, comment, createdAt, resolved }
    explainLog: []             // { at: ms } nya (inte cachade) förklaringar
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

/** % mastered ur stabilitet, som i docs/API.md (0 för nytt kort eller första svaret fel). */
function mastery(c) {
  if (!c || c.state === 'new' || c.state === 'learning') return 0;
  const s = c.stability ?? 0;
  return s < 7 ? 25 : s < 21 ? 50 : s < 60 ? 75 : 100;
}
/** Poäng som i docs/API.md: (4 flerval, 8 skriv/lyssna) × (nivå efter ÷ 25). Ledtråd och för tidig repetition halverar. */
function pointsFor(verdict, mode, masteryAfter, hint, early) {
  if (verdict !== 'correct' && verdict !== 'accent') return 0;
  let p = (mode === 'choice' ? 4 : 8) * Math.max(1, Math.floor(masteryAfter / 25));
  if (hint) p = Math.floor(p / 2);
  if (early) p = Math.floor(p / 2);
  return Math.max(1, p);
}

/** Delat för alla användare, som på servern. */
const disabledClozes = new Set();
const explainCache = new Set();    // `${språk}:${clozeId}`
/** Styrs via POST /__mock/explain så att tester kan simulera av, fel och dagsgräns. */
const explainCtl = { enabled: process.env.MOCK_EXPLAIN !== 'off', fail: false, dailyLimit: 30 };
const ADMIN_EMAIL = (process.env.MOCK_ADMIN_EMAIL ?? 'admin@example.com').toLowerCase();
const REGISTRATION = process.env.MOCK_REGISTRATION ?? 'open';
if (!['open', 'invite', 'closed'].includes(REGISTRATION)) throw new Error(`MOCK_REGISTRATION måste vara open, invite eller closed (fick ${REGISTRATION})`);
const INVITE_CODE = process.env.MOCK_INVITE_CODE ?? 'mock-inbjudan-2026';
const REPORT_REASONS = ['bad-sentence', 'wrong-translation', 'wrong-audio', 'other'];
const visible = (c, state) => !disabledClozes.has(c.clozeId) && !state.hidden.has(c.clozeId);
const explainLeft = (state) => {
  const sod = new Date(); sod.setHours(0, 0, 0, 0);
  return Math.max(0, explainCtl.dailyLimit - state.explainLog.filter((e) => e.at >= sod.getTime()).length);
};

/** MOCK_NO_AUDIO=1: inga meningar har ljudfil (som en import utan TTS). Lyssningsläget kräver då ?tts=true, som på servern. */
const NO_AUDIO = process.env.MOCK_NO_AUDIO === '1';

function toCard(c, mode, isNew, state) {
  const { cards, settings } = state;
  const st = cards.get(c.clozeId);
  return {
    clozeId: c.clozeId, sentenceId: c.sentenceId, mode, collection: c.collection, isNew,
    before: c.before, answer: c.answer, after: c.after, translation: c.translation,
    options: mode === 'choice' ? shuffle([c.answer, ...c.distractors]) : null,
    audioUrl: NO_AUDIO ? null : `/audio/${c.sentenceId}.wav`, voice: settings.preferredVoice,
    lemma: c.lemma, partOfSpeech: c.partOfSpeech, frequencyRank: c.frequencyRank,
    seenCount: st?.seen ?? 0, authorEs: c.authorEs, authorEn: c.authorEn, masteryPct: isNew ? 0 : mastery(st), note: state.notes.get(c.clozeId)?.text ?? null
  };
}

function session(url, state) {
  const { cards } = state;
  const mode = url.searchParams.get('mode') ?? 'choice';
  const size = Math.max(1, Math.min(50, Number(url.searchParams.get('size') ?? state.settings.roundSize)));
  const col = url.searchParams.get('collection');
  const focus = url.searchParams.get('focus');
  if (!['choice', 'type', 'listen', 'translate', 'dictate'].includes(mode)) return [400, { error: 'mode måste vara choice, type, listen, translate eller dictate.' }];
  if (focus !== null && focus !== 'hard') return [400, { error: 'Okänt focus.' }];
  if ((mode === 'listen' || mode === 'dictate') && NO_AUDIO && url.searchParams.get('tts') !== 'true') return [200, { cards: [], today: { dueRemaining: 0, newRemaining: 0 } }];
  const pool = cloze.filter((c) => (!col || c.collection === col) && visible(c, state));
  const now = Date.now();
  if (focus === 'hard') {
    const hard = pool.filter((c) => (cards.get(c.clozeId)?.seen ?? 0) >= 2)
      .sort((a, b) => (cards.get(b.clozeId).difficulty ?? 0) - (cards.get(a.clozeId).difficulty ?? 0) || (cards.get(b.clozeId).lapses ?? 0) - (cards.get(a.clozeId).lapses ?? 0))
      .slice(0, size).map((c) => toCard(c, mode, false, state));
    return [200, { cards: hard, today: remaining(state) }];
  }
  const due = pool.filter((c) => cards.has(c.clozeId) && cards.get(c.clozeId).due.getTime() <= now)
    .sort((a, b) => cards.get(a.clozeId).due - cards.get(b.clozeId).due).map((c) => toCard(c, mode, false, state));
  const fresh = pool.filter((c) => !cards.has(c.clozeId) && (state.startRank === 0 || c.frequencyRank >= state.startRank)).sort((a, b) => a.frequencyRank - b.frequencyRank).map((c) => toCard(c, mode, true, state));
  // Högst maxReviewsPerRound förfallna kort (0 = bara nya), resten fylls med nya.
  const dueTake = due.slice(0, Math.min(size, state.settings.maxReviewsPerRound));
  return [200, { cards: [...dueTake, ...fresh].slice(0, size), today: remaining(state) }];
}

// --- rättning (samma regler som docs/API.md)
const norm = (s) => s.normalize('NFC').trim().toLowerCase();
const strip = (s) => s.normalize('NFD').replace(/[́̈]/g, '').normalize('NFC');
function lev(a, b) { const p = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { let prev = p[0]; p[0] = i; for (let j = 1; j <= b.length; j++) { const t = p[j]; p[j] = Math.min(p[j] + 1, p[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; } } return p[b.length]; }
/** Ord som på servern: bokstäver och siffror, med enstaka bindestreck/apostrof inuti. Skiljetecken räknas inte. */
const wordsOf = (t) => (t && t.trim() ? t.normalize('NFC').match(/[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*/gu) ?? [] : []);
function gradeWord(a0, c0) {
  const a = norm(a0), c = norm(c0);
  if (a === c) return 'correct';
  if (strip(a) === strip(c)) return 'accent';
  return strip(c).length >= 4 && lev(strip(a), strip(c)) === 1 ? 'almost' : 'wrong';
}
/** Översätt (E14-06): bara målordet som helt ord i meningen avgör. */
const MIN_WORDS_DIVISOR = 2;   // som AnswerChecker.MinWordsDivisor på servern
const distinctCount = (t) => new Set(wordsOf(t).map((w) => strip(norm(w)))).size;
const minWords = (ref) => { const n = distinctCount(ref); return Math.min(n, Math.ceil(n / MIN_WORDS_DIVISOR)); };
function gradeTranslation(answer, correct, reference) {
  const v = gradeTarget(answer, correct);
  // Bara målordet räcker inte: det ska vara en mening. För kort svar blir det högst almost.
  return (v === 'correct' || v === 'accent') && reference != null && distinctCount(answer) < minWords(reference) ? 'almost' : v;
}
function gradeTarget(answer, correct) {
  if (answer == null || answer.trim() === '') return 'shown';
  const t = wordsOf(correct), w = wordsOf(answer);
  if (t.length === 0 || w.length < t.length) return 'wrong';
  const order = ['correct', 'accent', 'almost', 'wrong'];
  let best = 'wrong';
  for (let i = 0; i + t.length <= w.length; i++) {
    const v = gradeWord(w.slice(i, i + t.length).join(' '), t.join(' '));
    if (order.indexOf(v) < order.indexOf(best)) best = v;
    if (best === 'correct') break;
  }
  return best;
}
/**
 * Diktamen (E14-05): hela meningen ordvis mot referensen, som AnswerChecker.CheckDictation på servern. Orden paras ihop med längsta gemensamma
 * delföljd (accent- och skiftlägesokänsligt). correct = alla exakta och inga extra; accent = alla rätta, minst en med fel accent;
 * almost = minst 80 % av det större antalet ord; annars wrong; tomt = shown. Returnerar också målordets utfall (för betyget).
 */
function gradeDictation(answer, reference, targetStart, targetLength) {
  const r = wordsOf(reference), g = wordsOf(answer);
  const n = r.length, m = g.length;
  if (answer == null || answer.trim() === '') return { verdict: 'shown', refWords: n, target: null };
  const key = (w) => strip(w.toLowerCase());
  const gk = g.map(key), rk = r.map(key);
  const lcs = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) lcs[i][j] = gk[i] === rk[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const match = new Array(n).fill('missed');
  for (let i = 0, j = 0; i < m && j < n;) {
    if (gk[i] === rk[j]) { match[j] = g[i].toLowerCase() === r[j].toLowerCase() ? 'exact' : 'accent'; i++; j++; }
    else if (lcs[i + 1][j] >= lcs[i][j + 1]) i++;
    else j++;
  }
  const right = lcs[0][0], exact = match.filter((x) => x === 'exact').length;
  const verdict = n === 0 ? 'wrong' : m === n && exact === n ? 'correct' : m === n && right === n ? 'accent' : right * 5 >= Math.max(n, m) * 4 ? 'almost' : 'wrong';
  // Målordets utfall: sämsta utfallet bland referensorden som överlappar målets tecken.
  let target = null;
  const order = ['exact', 'accent', 'missed'];
  let j = 0;
  for (const mt of reference.normalize('NFC').matchAll(/[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*/gu)) {
    if (targetLength > 0 && mt.index + mt[0].length > targetStart && mt.index < targetStart + targetLength && (target === null || order.indexOf(match[j]) > order.indexOf(target))) target = match[j];
    j++;
  }
  return { verdict, refWords: n, target };
}
function grade(answer, correct, mode, reference) {
  if (mode === 'translate') return gradeTranslation(answer, correct, reference);
  if (answer == null || answer.trim() === '') return 'shown';
  const a = norm(answer), c = norm(correct);
  if (a === c) return 'correct';
  if (strip(a) === strip(c)) return 'accent';
  return lev(strip(a), strip(c)) <= 1 ? 'almost' : 'wrong';
}
/** Översätt skalar tiden med antalet ord som skrevs: easy < 4 s + 1,5 s per extra ord, svårt > 15 s + 4 s per extra ord. */
function rate(v, mode, ms, hint, words = 1) {
  if (v === 'wrong' || v === 'shown') return 'again';
  if (v === 'accent' || v === 'almost') return 'hard';
  const scales = mode === 'translate' || mode === 'dictate';
  const extra = scales ? Math.max(0, words - 1) : 0;
  const slow = 15000 + (scales ? 4000 : 0) * extra, fast = 4000 + (scales ? 1500 : 0) * extra;
  if (hint || ms > slow) return 'hard';
  return mode !== 'choice' && ms < fast ? 'easy' : 'good';
}
const DAYS = { again: 1, hard: 2, good: 4, easy: 9 };
const RATING_NUM = { again: 1, hard: 2, good: 3, easy: 4 };
const EARLY_MS = 12 * 3600e3;

function review(body, state) {
  const { cards, reviewsToday, seenClientIds } = state;
  const c = cloze.find((x) => x.clozeId === body.clozeId);
  if (!c) return [404, { error: 'Okänd cloze.' }];
  if (!['choice', 'type', 'listen', 'translate', 'dictate'].includes(body.mode)) return [400, { error: 'mode måste vara choice, type, listen, translate eller dictate.' }];
  if (typeof body.answer === 'string' && body.answer.length > 200) return [400, { error: 'answer är för långt.' }];
  // Samma clientId igen: samma svar, ingen ny skrivning (idempotens per användare, som servern).
  if (body.clientId && seenClientIds.has(body.clientId)) return [200, seenClientIds.get(body.clientId)];

  let verdict, rating;
  if (body.mode === 'dictate') {
    // Diktamen: meningen rättas ordvis, betyget gäller målordet. Fel målord ger aldrig bättre än hard.
    const d = gradeDictation(body.answer, c.before + c.answer + c.after, c.before.length, c.answer.length);
    verdict = d.verdict;
    rating = rate(verdict, body.mode, body.elapsedMs ?? 0, !!body.hintUsed, Math.max(1, d.refWords));
    if (d.target === 'missed' && (rating === 'good' || rating === 'easy')) rating = 'hard';
  } else {
    verdict = grade(body.answer, c.answer, body.mode, c.before + c.answer + c.after);
    rating = rate(verdict, body.mode, body.elapsedMs ?? 0, !!body.hintUsed, Math.max(1, wordsOf(body.answer).length));
  }
  const prev = cards.get(c.clozeId);
  const wasNew = !prev;
  const st = prev ?? { reps: 0, seen: 0, difficulty: 5, stability: 0, state: 'new' };
  const answeredAt = body.answeredAt ? new Date(body.answeredAt).getTime() : Date.now();

  // Förenklad minnesmodell: stabiliteten växer med varje rätt svar, så att nivån syns stiga i appen.
  const correct = rating !== 'again';
  const stability = !correct
    ? Math.max(1, (st.stability ?? 0) * 0.3)
    : st.state === 'review' && st.stability > 0 ? st.stability * 2.2 + DAYS[rating] : DAYS[rating];
  const newState = correct ? 'review' : st.state === 'review' ? 'relearning' : 'learning';
  const days = Math.max(1, Math.round(stability));
  const due = new Date(answeredAt + days * 864e5);

  const next = { ...st, due, reps: st.reps + 1, seen: st.seen + 1, stability, state: newState, lapses: (st.lapses ?? 0) + (rating === 'again' && st.state === 'review' ? 1 : 0), lastReview: new Date() };
  const masteryAfter = mastery(next);
  const early = !wasNew && st.due.getTime() - answeredAt > EARLY_MS;
  const points = pointsFor(verdict, body.mode, masteryAfter, !!body.hintUsed, early);

  const todayEntry = { wasNew, rating };
  const logEntry = { clozeId: c.clozeId, mode: body.mode, rating: RATING_NUM[rating], verdict, answer: body.answer ?? null, elapsedMs: body.elapsedMs ?? 0, hintUsed: !!body.hintUsed, wasNew, reviewedAt: body.answeredAt ?? iso(new Date()) };
  const pointsEntry = { at: Date.now(), points };
  reviewsToday.push(todayEntry);
  state.reviewLog.push(logEntry);
  state.pointsLog.push(pointsEntry);
  cards.set(c.clozeId, next);
  if (body.clientId) state.undo.set(body.clientId, { clozeId: c.clozeId, prev, wasNew, next, today: todayEntry, log: logEntry, points: pointsEntry, at: Date.now() });

  const out = { verdict, rating, correctAnswer: c.answer, nextDueAt: iso(due), intervalDays: days, masteryPct: masteryAfter, points };
  if (body.clientId) seenClientIds.set(body.clientId, out);
  return [200, out];
}

function pointsStats(state) {
  const sod = new Date(); sod.setHours(0, 0, 0, 0);
  const sum = (from) => state.pointsLog.filter((p) => p.at >= from).reduce((a, p) => a + p.points, 0);
  const today = sum(sod.getTime());
  // Veckan och totalen innehåller en påhittad historik så att demon inte börjar på noll.
  return { today, week: sum(Date.now() - 7 * 864e5) + 300, total: sum(0) + state.game.pointsBase };
}

function goalOf(state) {
  const target = state.settings.dailyGoalPoints ?? 100, points = pointsStats(state).today;
  return { target, points, reached: target > 0 && points >= target };   // target 0 = inget mål, reached då alltid false
}

// Påhittad veckohistorik (äldst först) så att demon har något att visa. Sista veckan följer alltid learnedLemmas och veckans riktiga poäng.
const WEEK_LEARNED_GAIN = [31, 24, 28, 19, 35, 22, 17, 26, 21, 30, 18];   // nya ord per vecka, elva veckor
const WEEK_POINTS = [310, 420, 380, 150, 560, 610, 480, 520, 300, 640, 700];

function perWeek(state, learnedNow) {
  const day = new Date(); day.setHours(12, 0, 0, 0);
  const monday = new Date(day.getTime() - ((day.getDay() + 6) % 7) * 864e5);
  const sod = new Date(); sod.setHours(0, 0, 0, 0);
  const weekStart = sod.getTime() - ((sod.getDay() + 6) % 7) * 864e5;
  const learned = [learnedNow];
  for (let i = WEEK_LEARNED_GAIN.length - 1; i >= 0; i--) learned.unshift(learned[0] - WEEK_LEARNED_GAIN[i]);
  const thisWeekPoints = state.pointsLog.filter((p) => p.at >= weekStart).reduce((a, p) => a + p.points, 0);
  return learned.map((l, i) => {
    const d = new Date(monday.getTime() - (11 - i) * 7 * 864e5);
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return { weekStart: date, learnedLemmas: l, points: i === 11 ? thisWeekPoints : WEEK_POINTS[i] };
  });
}

// ----- spelkänsla (E6): samma kurva och prestationer som servern (src/Cloze.Core/Game) -----
function levelThreshold(level) { if (level <= 1) return 0; const n = level - 1; return 5 * Math.round(20 * (n * Math.sqrt(n))); }
function levelName(level) { return level < 5 ? 'Nybörjare' : level < 10 ? 'Resenär' : level < 20 ? 'Samtalspartner' : level < 35 ? 'Berättare' : 'Mästare'; }
function levelOf(points) {
  let level = 1; while (levelThreshold(level + 1) <= points) level++;
  const start = levelThreshold(level), next = levelThreshold(level + 1);
  return { level, name: levelName(level), points, intoLevel: points - start, pointsToNext: next - points, nextLevel: level + 1, nextName: levelName(level + 1), nextLevelAt: next, pct: Math.floor(100 * (points - start) / (next - start)) };
}
const isoDay = (msAgo = 0) => new Date(Date.now() - msAgo).toISOString().slice(0, 10);

function achievements(state) {
  const g = state.game, log = state.reviewLog;
  const ok = (l) => l.verdict === 'correct' || l.verdict === 'accent';
  let run = 0, perfect = false;
  for (const l of log) { run = ok(l) ? run + 1 : 0; if (run >= 10) perfect = true; }
  const today = isoDay();
  const once = (id, name, description, done) => ({ id, name, description, earned: !!done, earnedOn: done ? today : null, progress: done ? 1 : 0, target: 1 });
  const words = (id, name, target) => ({ id, name, description: `Lär dig ${target} ord så stadigt att du väntas minnas dem i ungefär två månader.`, earned: g.learned >= target, earnedOn: null, progress: Math.min(g.learned, target), target });
  const streak = (id, name, target) => ({ id, name, description: `Spela ${target} dagar i rad (streakskyddade dagar bryter inte).`, earned: g.streak >= target, earnedOn: g.streak >= target ? isoDay((g.streak - target) * 864e5) : null, progress: Math.min(g.streak, target), target });
  const items = [
    once('first-correct', 'Första steget', 'Svara rätt på din första mening.', log.some(ok)),
    words('words-10', 'Ordsamlare', 10), words('words-50', 'Ordkännare', 50), words('words-100', 'Hundra ord', 100), words('words-500', 'Ordmästare', 500),
    streak('streak-3', 'Tre i rad', 3), streak('streak-7', 'En hel vecka', 7), streak('streak-30', 'En hel månad', 30), streak('streak-100', 'Hundra dagar', 100),
    once('first-translate', 'Översättaren', 'Översätt din första mening från svenska till spanska.', log.some((l) => l.mode === 'translate')),
    once('first-dictate', 'Gott öra', 'Gör din första diktamen.', log.some((l) => l.mode === 'dictate')),
    once('perfect-run', 'Felfri tia', 'Svara rätt på 10 meningar i följd.', perfect),
    once('thousand-day', 'Tusenpoängsdagen', 'Samla 1 000 poäng på en dag.', pointsStats(state).today >= 1000),
    once('comeback', 'Välkommen tillbaka', 'Spela igen efter minst 7 dagars uppehåll.', g.comeback),
    once('shield-used', 'Räddad av skyddet', 'Låt ett streakskydd rädda din streak efter en missad dag.', g.shieldUsed || g.shields.savedDays.length > 0)
  ];
  return { items, earned: items.filter((i) => i.earned).length, total: items.length };
}

function stats(state, withProgress = false) {
  const { cards, reviewsToday, settings } = state;
  const perDay = [];
  for (let i = 29; i >= 0; i--) {
    const d = new Date((state.game.today ? Date.parse(`${state.game.today}T12:00:00Z`) : Date.now()) - i * 864e5);
    const played = state.game.playedDaysAgo;
    perDay.push({ date: d.toISOString().slice(0, 10), count: i === 0 ? reviewsToday.length : played ? (played.includes(i) ? 5 : 0) : HIST[29 - i] ?? 0 });
  }
  const tomorrowDue = [...cards.values()].filter((c) => c.due.getTime() <= Date.now() + 864e5).length;
  return {
    streak: state.game.streak, learnedLemmas: state.game.learned + cards.size, learnedThisWeek: 18, retentionPct: process.env.MOCK_NO_RETENTION ? null : 91, targetRetentionPct: Math.round(settings.targetRetention * 100),
    perDay, today: { reviewed: reviewsToday.length, ...remaining(state) }, tomorrow: { due: 41 + tomorrowDue, new: settings.newPerDay },
    hardest: ['por / para', 'quedarse', 'aunque', 'soler'],
    points: pointsStats(state),
    goal: goalOf(state),
    perWeek: withProgress ? perWeek(state, state.game.learned + cards.size) : [],
    shields: state.game.shields,
    level: levelOf(pointsStats(state).total)
  };
}

function collections(state) {
  const { cards } = state;
  return Object.keys(COLLECTION_NAMES).map((slug) => ({
    slug, name: COLLECTION_NAMES[slug], total: COLLECTION_TOTALS[slug],
    seen: (slug === 'top-1000' ? 640 : 240) + cloze.filter((c) => c.collection === slug && cards.has(c.clozeId)).length,
    learned: COLLECTION_LEARNED_BASE[slug] + cloze.filter((c) => c.collection === slug && mastery(cards.get(c.clozeId)) === 100).length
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
function courseOf(u, c) {
  const last = u.state.placements.at(-1);
  return { ...c, startRank: u.state.startRank, estimatedVocabulary: last?.estimatedVocabulary ?? null, cefr: last?.cefr ?? null, placementAt: last?.takenAt ?? null };
}
function meOf(u) { return { ...publicUser(u), courses: COURSES.map((c) => courseOf(u, c)), activeCourseId: COURSES[0].id, emailVerified: !!u.emailVerifiedAt }; }

// ---------- placeringstest (docs/API.md) ----------
const BANDS = [[1, 500], [501, 1500], [1501, 3000], [3001, 6000], [6001, 12000]];
const bandOf = (rank) => BANDS.findIndex(([a, b]) => rank >= a && rank <= b);
const cefrFor = (v) => (v < 1000 ? 'A1' : v < 2000 ? 'A2' : v < 3500 ? 'B1' : v < 5500 ? 'B2' : v < 9000 ? 'C1' : 'C2');

function placementStart(st) {
  // Osedda meningar, lätt först. Svaret skickas aldrig separat, bara som ett av alternativen.
  const items = cloze.filter((c) => !st.cards.has(c.clozeId) && visible(c, st) && bandOf(c.frequencyRank) >= 0)
    .sort((a, b) => a.frequencyRank - b.frequencyRank).slice(0, 20)
    .map((c) => ({ clozeId: c.clozeId, before: c.before, after: c.after, translation: c.translation, options: shuffle([c.answer, ...c.distractors]), band: bandOf(c.frequencyRank) }));
  st.placementServed = new Set(items.map((i) => i.clozeId));
  return { items, bands: BANDS.map(([fromRank, toRank]) => ({ fromRank, toRank })) };
}

function placementSubmit(b, st) {
  const answers = b?.answers;
  if (!Array.isArray(answers) || answers.length === 0 || answers.length > 60) return [400, { error: 'Skicka mellan 1 och 60 svar.' }];
  const seen = new Set();
  for (const a of answers) {
    if (seen.has(a.clozeId)) return [400, { error: 'Dubbletter bland svaren.' }];
    seen.add(a.clozeId);
    if (!st.placementServed?.has(a.clozeId)) return [400, { error: 'Okänd mening, eller en som inte ingår i testet.' }];
  }
  const per = BANDS.map(([fromRank, toRank]) => ({ fromRank, toRank, items: 0, correct: 0, knownShare: 0 }));
  for (const a of answers) {
    const c = cloze.find((x) => x.clozeId === a.clozeId);
    const band = per[bandOf(c.frequencyRank)];
    band.items++;
    if (a.answer != null && a.answer === c.answer) band.correct++;
  }
  let partial = false, vocab = 0;
  for (const band of per) {
    if (band.items === 0) { partial = true; continue; }
    // Korrigera för gissning (flerval med fyra alternativ: 25 % slump).
    band.knownShare = Math.max(0, Math.min(1, (band.correct / band.items - 0.25) / 0.75));
    vocab += (band.toRank - band.fromRank + 1) * band.knownShare;
  }
  const tested = per.filter((x) => x.items > 0);
  const weak = tested.find((x) => x.knownShare < 0.8);
  const suggestedStartRank = weak ? (weak === tested[0] ? 0 : weak.fromRank) : (tested.at(-1)?.toRank ?? 0) + 1;
  const estimatedVocabulary = Math.round(vocab);
  const result = {
    id: st.placements.length + 1, takenAt: iso(new Date(now())), estimatedVocabulary, cefr: cefrFor(estimatedVocabulary), partial,
    suggestedStartRank, items: answers.length, correct: per.reduce((a, x) => a + x.correct, 0), bands: per
  };
  st.placements.push(result);
  return [200, result];
}

// ---------- Anki-export (E2-10): samma format och regler som servern, se src/Cloze.Api/Services/AnkiFormat.cs ----------
const ANKI_LICENSE_URL = 'https://creativecommons.org/licenses/by/2.0/fr/';
const ANKI_MAX_ROWS = Number(process.env.MOCK_ANKI_MAX_ROWS ?? 20000);
const ankiEsc = (s, { inCloze = false, keepBr = false } = {}) =>
  s.normalize('NFC').replace(/\r\n|[\r\n]/g, keepBr ? '<br>' : ' ').replace(/\t/g, ' ').replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[&<>{}:]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '{': '&#123;', '}': '&#125;', ':': inCloze ? '&#58;' : ':' })[ch]);
const ankiField = (s) => (s.includes('"') ? `"${s.replace(/"/g, '""')}"` : s);
const ankiTag = (s) => s.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}_-]/gu, '-') || 'okand';
function ankiRows(state, scope, collection, tags) {
  let list;
  if (scope === 'collection') list = cloze.filter((c) => c.collection === collection);
  else {
    const have = cloze.filter((c) => state.cards.has(c.clozeId));
    if (scope === 'learned') list = have.filter((c) => mastery(state.cards.get(c.clozeId)) === 100);
    else if (scope === 'hard') list = have.filter((c) => state.cards.get(c.clozeId).reps >= 2).sort((a, b) => state.cards.get(b.clozeId).difficulty - state.cards.get(a.clozeId).difficulty).slice(0, 200);
    else list = have;
  }
  list = list.filter((c) => visible(c, state));
  const withNote = scope !== 'collection';
  return {
    count: list.length,
    lines: () => list.map((c) => {
      const card = state.cards.get(c.clozeId);
      const note = withNote ? state.notes.get(c.clozeId)?.text : null;
      const front = ankiEsc(c.before) + '{{c1::' + ankiEsc(c.answer, { inCloze: true }) + '}}' + ankiEsc(c.after);
      let back = `<b>${ankiEsc(c.translation)}</b><br>${ankiEsc(c.lemma)} (${ankiEsc(c.partOfSpeech.toLowerCase())})`;
      if (note) back += '<br>' + ankiEsc(note, { keepBr: true });
      back += `<br><small>Tatoeba, <a href="${ANKI_LICENSE_URL}">CC BY 2.0 FR</a>, es: ${ankiEsc(c.authorEs)} · en: ${ankiEsc(c.authorEn)} · <a href="https://tatoeba.org/sentences/show/${c.sentenceId}">tatoeba.org/sentences/show/${c.sentenceId}</a></small>`;
      const cols = [`hueco:${c.clozeId}`, ankiField(front), ankiField(back)];
      if (tags) cols.push([`hueco::${ankiTag(c.collection)}`, `pos::${ankiTag(c.partOfSpeech)}`, card ? `mastery::${mastery(card)}` : ''].filter(Boolean).join(' '));
      return cols.join('\t');
    })
  };
}

// ---------- e-post (engångstoken, som servern) ----------
const clock = { offset: 0 };
const now = () => Date.now() + clock.offset;
const mails = [];                  // { to, subject, purpose, token, link, at }
const emailTokens = new Map();     // token -> { userId, purpose, newEmail, createdAt, expires, used }
const TTL = { 'verify-email': 48 * 3600e3, 'reset-password': 120 * 60e3, 'change-email': 120 * 60e3 };
const LINK = { 'verify-email': '/verifiera-epost', 'reset-password': '/aterstall-losenord', 'change-email': '/bekrafta-epost' };
const SUBJECT = { 'verify-email': 'Bekräfta din e-postadress', 'reset-password': 'Återställ ditt lösenord', 'change-email': 'Bekräfta din nya e-postadress' };

/** Skapar en token och "skickar" mejlet. Returnerar null om samma sorts mejl nyss skickades (throttling). */
function sendMail(to, purpose, user, newEmail = null) {
  const recent = [...emailTokens.values()].some((t) => t.userId === user.id && t.purpose === purpose && !t.used && now() - t.createdAt < EMAIL_THROTTLE_MS);
  if (recent) return null;
  // Bara den senaste länken fungerar.
  for (const t of emailTokens.values()) if (t.userId === user.id && t.purpose === purpose && !t.used) t.used = true;
  const token = rand();
  emailTokens.set(token, { userId: user.id, purpose, newEmail, createdAt: now(), expires: now() + TTL[purpose], used: false });
  const link = `${PUBLIC_URL}${LINK[purpose]}?token=${token}`;
  mails.push({ to, subject: SUBJECT[purpose], purpose, token, link, at: iso(new Date()) });
  console.log(`[mejl] till ${to}: ${SUBJECT[purpose]} ${link}`);
  return token;
}
/** Förbrukar en token (engångs). Returnerar null om den är okänd, använd, utgången eller av fel sort. */
function consume(token, purpose) {
  const t = emailTokens.get(String(token ?? ''));
  if (!t || t.purpose !== purpose || t.used || t.expires <= now()) return null;
  t.used = true;
  return t;
}
const INVALID_TOKEN = { error: 'Länken är ogiltig eller har gått ut.', code: 'invalid_token' };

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
    // Felkroppar har alltid `code` (null när det inte finns någon), som servern.
    if (code >= 400 && obj && typeof obj.error === 'string' && !('code' in obj)) obj = { ...obj, code: null };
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
  // ----- bara för utveckling och test -----
  if (path === '/__mock/mails') {
    if (req.method === 'DELETE') { mails.length = 0; emailTokens.clear(); return send(204); }
    const to = url.searchParams.get('to')?.toLowerCase();
    return send(200, mails.filter((m) => !to || m.to === to));
  }
  if (path === '/__mock/explain' && req.method === 'POST') {
    const b = await readBody(req);
    if (typeof b?.enabled === 'boolean') explainCtl.enabled = b.enabled;
    if (typeof b?.fail === 'boolean') explainCtl.fail = b.fail;
    if (Number.isInteger(b?.dailyLimit)) explainCtl.dailyLimit = b.dailyLimit;
    return send(200, explainCtl);
  }
  if (path === '/__mock/game' && req.method === 'POST') {
    // Sätter spelkänslans tillstånd för ett konto: { email, streak, shields: {count, daysToNext, savedDays}, pointsBase, learned, today: 'YYYY-MM-DD' (serverns "idag", för veckotester), playedDaysAgo: [..], comeback, shieldUsed }.
    const b = await readBody(req);
    const u = [...users.values()].find((x) => x.email === String(b?.email ?? '').toLowerCase());
    if (!u) return send(404, { error: 'Okänt konto.' });
    const { email: _e, shields, ...rest } = b;
    u.state.game = { ...u.state.game, ...rest, ...(shields ? { shields: { ...u.state.game.shields, ...shields } } : {}) };
    return send(200, u.state.game);
  }
  if (path === '/__mock/advance' && req.method === 'POST') {
    const b = await readBody(req);
    clock.offset += Number(b?.ms ?? 0);
    return send(200, { offsetMs: clock.offset });
  }
  if (!path.startsWith(V1 + '/')) return send(404, { error: 'Hittades inte.' });
  const p = path.slice(V1.length);

  // ----- vem som får registrera sig (anonymt, som servern; avslöjar aldrig koden) -----
  if (p === '/auth/registration' && req.method === 'GET') return send(200, { mode: REGISTRATION });

  // ----- auth (ingen token) -----
  if (p.startsWith('/auth/')) {
    const b = await readBody(req);
    if (b === null) return send(400, { error: 'Ogiltig JSON.' });
    if (req.method !== 'POST') return send(404, { error: 'Hittades inte.' });

    if (p === '/auth/register') {
      const email = String(b.email ?? '').trim().toLowerCase();
      // Som servern: läget och koden kontrolleras FÖRST, före validering och före uppslaget av adressen (ingen kontouppräkning).
      if (REGISTRATION !== 'open' && email !== ADMIN_EMAIL) {
        if (REGISTRATION === 'closed') return send(403, { error: 'Registreringen är stängd.', code: 'registration_closed' });
        if (String(b.inviteCode ?? '').trim() !== INVITE_CODE) return send(403, { error: 'Registreringen kräver en inbjudningskod', code: 'invite_required' });
      }
      if (!EMAIL.test(email) || String(b.password ?? '').length < MIN_PASSWORD) return send(400, { error: `Ogiltig e-post eller lösenord (minst ${MIN_PASSWORD} tecken).` });
      if (byEmail.has(email)) return send(409, { error: 'E-posten används redan.' });
      const u = { id: crypto.randomUUID(), email, password: b.password, displayName: String(b.displayName ?? '').trim() || email.split('@')[0], role: email === ADMIN_EMAIL ? 'admin' : 'user', emailVerifiedAt: null, state: newState() };
      users.set(u.id, u); byEmail.set(email, u.id);
      sendMail(u.email, 'verify-email', u);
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
    if (p === '/auth/verify-email') {
      const t = consume(b.token, 'verify-email');
      if (!t) return send(400, INVALID_TOKEN);
      const u = users.get(t.userId);
      if (u && !u.emailVerifiedAt) u.emailVerifiedAt = iso(new Date(now()));
      return send(204);
    }
    if (p === '/auth/forgot-password') {
      // Alltid 204, oavsett om adressen finns.
      const u = users.get(byEmail.get(String(b.email ?? '').trim().toLowerCase()));
      if (u) sendMail(u.email, 'reset-password', u);
      return send(204);
    }
    if (p === '/auth/reset-password') {
      // Lösenordet kontrolleras före token förbrukas: ett för svagt lösenord bränner inte länken.
      if (String(b.newPassword ?? '').length < MIN_PASSWORD) return send(400, { error: `Lösenordet måste vara minst ${MIN_PASSWORD} tecken.` });
      const t = consume(b.token, 'reset-password');
      if (!t) return send(400, INVALID_TOKEN);
      const u = users.get(t.userId);
      if (!u) return send(400, INVALID_TOKEN);
      u.password = b.newPassword;
      u.emailVerifiedAt ??= iso(new Date(now()));
      revokeUser(u.id);   // alla sessioner återkallas
      return send(204);
    }
    if (p === '/auth/confirm-email-change') {
      const t = consume(b.token, 'change-email');
      if (!t || !t.newEmail) return send(400, INVALID_TOKEN);
      const u = users.get(t.userId);
      if (!u) return send(400, INVALID_TOKEN);
      if (byEmail.has(t.newEmail)) return send(409, { error: 'E-postadressen används redan.' });
      byEmail.delete(u.email); u.email = t.newEmail; byEmail.set(u.email, u.id);
      u.emailVerifiedAt = iso(new Date(now()));
      return send(204);
    }
    if (p === '/auth/resend-verification') {
      const u = authed(req);
      if (!u) return send(401, { error: 'Ogiltig eller saknad token.' });
      // Tyst om adressen redan är bekräftad eller om ett mejl nyss skickades.
      if (!u.emailVerifiedAt) sendMail(u.email, 'verify-email', u);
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

  // Källor och licenser är publik information (Om-sidan visas även utloggad).
  if (req.method === 'GET' && p === '/about') return send(200, { sources: [
    { name: 'Tatoeba', url: 'https://tatoeba.org', license: 'CC BY 2.0 FR', licenseUrl: 'https://creativecommons.org/licenses/by/2.0/fr/', description: 'Meningar och översättningar. Författare anges på varje kort.' },
    { name: 'FrequencyWords (Hermit Dave)', url: 'https://github.com/hermitdave/FrequencyWords', license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/', description: 'Frekvenslista byggd på filmundertexter (OpenSubtitles). Används bara för att rangordna orden efter hur vanliga de är; själva listan delas inte vidare.' },
  ] });

  // ----- allt annat kräver bearer -----
  const user = authed(req);
  if (!user) return send(401, { error: 'Ogiltig eller saknad token.' });
  const st = user.state;

  // Spärr för obekräftad e-post: bara GET /me, /auth/* (ovan) och /me/change-* släpps igenom.
  if (REQUIRE_VERIFIED && !user.emailVerifiedAt && !((req.method === 'GET' && p === '/me') || p.startsWith('/me/change-'))) {
    return send(403, { error: 'Bekräfta din e-postadress först.', code: 'email_not_verified' });
  }

  if (req.method === 'POST' && p === '/me/change-password') {
    const b = await readBody(req);
    if (!b || b.currentPassword !== user.password) return send(403, { error: 'Fel lösenord.' });
    if (String(b.newPassword ?? '').length < MIN_PASSWORD) return send(400, { error: `Lösenordet måste vara minst ${MIN_PASSWORD} tecken.` });
    user.password = b.newPassword;
    revokeUser(user.id);   // alla andra enheter loggas ut ...
    return send(200, issue(user));   // ... men den här får en ny session
  }
  if (req.method === 'POST' && p === '/me/change-email') {
    const b = await readBody(req);
    if (!b || b.password !== user.password) return send(403, { error: 'Fel lösenord.' });
    const next = String(b.newEmail ?? '').trim().toLowerCase();
    if (!EMAIL.test(next)) return send(400, { error: 'Ogiltig e-postadress.' });
    if (next === user.email) return send(400, { error: 'Det är redan din e-postadress.' });
    if (byEmail.has(next)) return send(409, { error: 'E-postadressen används redan.' });
    sendMail(next, 'change-email', user, next);   // till den NYA adressen
    return send(204);
  }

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
      reviews: st.reviewLog,
      notes: [...st.notes].map(([clozeId, n]) => ({ clozeId, text: n.text, updatedAt: n.updatedAt })),
      reports: st.reports.map((r) => ({ clozeId: r.clozeId, reason: r.reason, comment: r.comment, createdAt: r.createdAt, resolved: r.resolved })),
      hiddenClozeIds: [...st.hidden.keys()],
      llmUsage: st.explainLog.map((e) => ({ at: iso(new Date(e.at)), kind: 'explain', inputTokens: 120, outputTokens: 180 })),
      placementResults: st.placements
    },
      { 'Content-Disposition': 'attachment; filename="hueco-min-data.json"' });
  }
  if (req.method === 'GET' && p === '/me/export/anki') {
    // Som servern: scope krävs, omfånget kontrolleras innan något skrivs, och gränsen är en export per minut (servern delar den med /me/export).
    const scope = url.searchParams.get('scope'); const collection = url.searchParams.get('collection');
    const withTags = url.searchParams.get('tags') === 'true';
    if (!['learned', 'seen', 'hard', 'collection'].includes(scope ?? '')) return send(400, { error: 'scope måste vara learned, seen, hard eller collection.' });
    if (scope === 'collection' && !collection) return send(400, { error: 'collection krävs när scope=collection.' });
    const left = Math.ceil(((st.lastAnkiExport ?? -Infinity) + 60000 - now()) / 1000);
    if (left > 0) return send(429, { error: `För många anrop. Försök igen om ${left} sekunder.`, code: 'rate_limited' }, { 'Retry-After': String(left) });
    const rows = ankiRows(st, scope, collection, withTags);
    if (rows.count === 0) return send(404, { error: 'Inga kort att exportera.', code: 'nothing_to_export' });
    if (rows.count > ANKI_MAX_ROWS) return send(422, { error: `För många kort för en fil (högst ${ANKI_MAX_ROWS}). Välj ett snävare omfång, till exempel en samling.`, code: 'export_too_large' });
    st.lastAnkiExport = now();
    const header = ['#separator:tab', '#html:true', '#guid column:1', '#notetype:Cloze', '#deck:Hueco', ...(withTags ? ['#tags column:4'] : [])];
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': `attachment; filename="hueco-anki-${today()}.txt"`, 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'Content-Disposition' });
    return res.end(header.join('\n') + '\n' + rows.lines().join('\n') + '\n');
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

  if (req.method === 'GET' && p === '/session') { const [code, out] = session(url, st); return send(code, out); }
  if (req.method === 'GET' && p === '/stats') return send(200, stats(st, url.searchParams.get('progress') === 'true'));
  if (req.method === 'GET' && p === '/me/achievements') return send(200, achievements(st));
  if (req.method === 'GET' && p === '/collections') return send(200, collections(st));
  if (req.method === 'GET' && p === '/settings') return send(200, st.settings);

  if (req.method === 'PUT' && p === '/settings') {
    const b = await readBody(req);
    if (!b || typeof b.newPerDay !== 'number' || b.newPerDay < 0) return send(400, { error: 'Ogiltiga inställningar.' });
    // Som servern: utelämnade rundfält blir 10 respektive 50. roundSize 5–50, maxReviewsPerRound 0–50.
    const roundSize = b.roundSize ?? 10, maxReviewsPerRound = b.maxReviewsPerRound ?? 50;
    if (!Number.isInteger(roundSize) || roundSize < 5 || roundSize > 50) return send(400, { error: 'roundSize måste vara 5–50.' });
    if (!Number.isInteger(maxReviewsPerRound) || maxReviewsPerRound < 0 || maxReviewsPerRound > 50) return send(400, { error: 'maxReviewsPerRound måste vara 0–50.' });
    const dailyGoalPoints = b.dailyGoalPoints ?? 100;   // utelämnat blir 100, som servern
    if (!Number.isInteger(dailyGoalPoints) || dailyGoalPoints < 0 || dailyGoalPoints > 10000) return send(400, { error: 'dailyGoalPoints måste vara 0–10 000.' });
    const weeklyDays = b.weeklyDays ?? 4;   // utelämnat blir 4, som servern
    if (!Number.isInteger(weeklyDays) || weeklyDays < 1 || weeklyDays > 7) return send(400, { error: 'weeklyDays måste vara 1–7.' });
    st.settings = { ...st.settings, ...b, roundSize, maxReviewsPerRound, dailyGoalPoints, weeklyDays }; return send(200, st.settings);
  }
  if (req.method === 'POST' && p === '/reviews') {
    const b = await readBody(req); if (!b) return send(400, { error: 'Ogiltig JSON.' });
    const [code, out] = review(b, st); return send(code, out);
  }
  if (req.method === 'GET' && p === '/placement') return send(200, placementStart(st));
  if (req.method === 'POST' && p === '/placement/results') {
    const [code, out] = placementSubmit(await readBody(req), st); return send(code, out);
  }
  if (req.method === 'GET' && p === '/placement/results') return send(200, [...st.placements].reverse());
  const sr = /^\/courses\/(\d+)\/start-rank$/.exec(p);
  if (req.method === 'PUT' && sr) {
    if (!COURSES.some((c) => String(c.id) === sr[1])) return send(404, { error: 'Okänd kurs.' });
    const b = await readBody(req);
    if (!b || !Number.isInteger(b.startRank) || b.startRank < 0 || b.startRank > 50000) return send(400, { error: 'startRank måste vara 0–50 000.' });
    st.startRank = b.startRank;
    return send(204);
  }
  // ----- förklaringar (AI) -----
  if (req.method === 'GET' && p === '/explain/status') return send(200, { enabled: explainCtl.enabled, dailyLimit: explainCtl.dailyLimit, remainingToday: explainLeft(st), languages: ['sv', 'en'] });
  if (req.method === 'POST' && p === '/explain') {
    const b = await readBody(req);
    const language = b?.language ?? 'sv';
    if (!b || !['sv', 'en'].includes(language)) return send(400, { error: 'Okänt språk.' });
    // Kostnadsbärande: servern kräver bekräftad e-post för förklaringar oavsett Auth:RequireVerifiedEmail.
    if (!user.emailVerifiedAt) return send(403, { error: 'Bekräfta din e-postadress först.', code: 'email_not_verified' });
    const c = cloze.find((x) => x.clozeId === b.clozeId);
    if (!c) return send(404, { error: 'Okänd cloze.' });
    const key = `${language}:${c.clozeId}`;
    const text = language === 'sv'
      ? `I meningen "${c.before}___${c.after}" passar "${c.answer}" eftersom den grammatiska formen måste stämma med subjektet. Översättning: ${c.translation}`
      : `In "${c.before}___${c.after}" the word "${c.answer}" fits because the form must agree with the subject. Translation: ${c.translation}`;
    const cached = explainCache.has(key);
    if (!cached) {
      if (!explainCtl.enabled) return send(501, { error: 'Förklaringar är avstängda.', code: 'feature_disabled' });
      if (explainLeft(st) <= 0) return send(429, { error: 'Dagens gräns är nådd.', code: 'limit_reached' });
      if (explainCtl.fail) return send(502, { error: 'Förklaringen kunde inte skapas just nu.', code: 'explain_failed' });
      explainCache.add(key); st.explainLog.push({ at: Date.now() });
    }
    return send(200, { text, language, cached, aiGenerated: true, remainingToday: explainLeft(st) });
  }

  // ----- anteckning, dölj, rapportera -----
  const cardAct = /^\/cards\/(\d+)\/(note|hide|report)$/.exec(p);
  if (cardAct) {
    const id = Number(cardAct[1]), kind = cardAct[2];
    const known404 = cloze.some((c) => c.clozeId === id);
    if (kind === 'note' && req.method === 'PUT') {
      const b = await readBody(req);
      if (!known404) return send(404, { error: 'Okänd cloze.' });
      const text = String(b?.text ?? '').trim();
      if (text.length > 500) return send(400, { error: 'Anteckningen får vara högst 500 tecken.' });
      if (text) st.notes.set(id, { text, updatedAt: iso(new Date()) }); else st.notes.delete(id);
      return send(204);
    }
    if (kind === 'hide' && req.method === 'POST') {
      if (!known404) return send(404, { error: 'Okänd cloze.' });
      if (!st.hidden.has(id)) st.hidden.set(id, iso(new Date()));
      return send(204);
    }
    if (kind === 'hide' && req.method === 'DELETE') { st.hidden.delete(id); return send(204); }
    if (kind === 'report' && req.method === 'POST') {
      const b = await readBody(req);
      if (!known404) return send(404, { error: 'Okänd cloze.' });
      if (!REPORT_REASONS.includes(b?.reason)) return send(400, { error: 'Okänd orsak.' });
      const comment = String(b.comment ?? '').trim();
      if (comment.length > 300) return send(400, { error: 'Kommentaren får vara högst 300 tecken.' });
      const sod = Date.now() - 864e5;
      if (st.reports.filter((r) => Date.parse(r.createdAt) >= sod).length >= 20) return send(429, { error: 'För många rapporter idag.', code: 'limit_reached' });
      st.reports.push({ clozeId: id, reason: b.reason, comment: comment || null, createdAt: iso(new Date()), resolved: false });
      if (!st.hidden.has(id)) st.hidden.set(id, iso(new Date()));
      return send(204);
    }
  }
  if (req.method === 'GET' && p === '/cards/hidden') {
    return send(200, [...st.hidden].map(([clozeId, hiddenAt]) => { const c = cloze.find((x) => x.clozeId === clozeId); return { clozeId, before: c.before, answer: c.answer, after: c.after, hiddenAt }; }).reverse());
  }

  // ----- administration -----
  if (p.startsWith('/admin/')) {
    if (user.role !== 'admin') return send(403, { error: 'Bara administratörer.' });
    if (req.method === 'GET' && p === '/admin/reports') {
      const wantResolved = url.searchParams.get('resolved') === 'true';
      const groups = new Map();
      for (const u of users.values()) for (const r of u.state.reports) {
        if (r.resolved !== wantResolved) continue;
        const g = groups.get(r.clozeId) ?? [];
        g.push(r); groups.set(r.clozeId, g);
      }
      const out = [...groups].map(([clozeId, rs]) => {
        const c = cloze.find((x) => x.clozeId === clozeId);
        const reasons = {}; for (const r of rs) reasons[r.reason] = (reasons[r.reason] ?? 0) + 1;
        return {
          clozeId, sentenceWithGap: `${c.before}____${c.after}`, answer: c.answer, translation: c.translation, disabled: disabledClozes.has(clozeId),
          reports: rs.length, reasons, comments: rs.map((r) => r.comment).filter(Boolean).slice(0, 3), latestAt: rs.map((r) => r.createdAt).sort().at(-1)
        };
      });
      return send(200, out.sort((a, b) => b.reports - a.reports));
    }
    const ar = /^\/admin\/reports\/(\d+)\/resolve$/.exec(p);
    if (req.method === 'POST' && ar) {
      for (const u of users.values()) for (const r of u.state.reports) if (r.clozeId === Number(ar[1])) r.resolved = true;
      return send(204);
    }
    const ad = /^\/admin\/clozes\/(\d+)\/disabled$/.exec(p);
    if (req.method === 'PUT' && ad) {
      const id = Number(ad[1]); const b = await readBody(req);
      if (!cloze.some((c) => c.clozeId === id)) return send(404, { error: 'Okänd cloze.' });
      if (b?.disabled) { disabledClozes.add(id); for (const u of users.values()) for (const r of u.state.reports) if (r.clozeId === id) r.resolved = true; }
      else disabledClozes.delete(id);
      return send(204);
    }
  }

  const undo = /^\/reviews\/([^/]+)\/undo$/.exec(p);
  if (req.method === 'POST' && undo) {
    const u = st.undo.get(decodeURIComponent(undo[1]));
    if (!u) return send(404, { error: 'Svaret finns inte.' });
    if (Date.now() - u.at > 2 * 60e3) return send(409, { error: 'Det är för sent att ångra svaret.' });
    // Som servern: bara det senaste svaret på kortet, och bara om kortet inte ändrats sedan (till exempel via "kan redan").
    const newer = [...st.undo.values()].some((o) => o !== u && o.clozeId === u.clozeId && o.at > u.at);
    if (newer || st.cards.get(u.clozeId) !== u.next) return send(409, { error: 'Kortet har ändrats sedan svaret, så det går inte att ångra.' });
    if (u.wasNew) st.cards.delete(u.clozeId); else st.cards.set(u.clozeId, u.prev);
    for (const [arr, item] of [[st.reviewsToday, u.today], [st.reviewLog, u.log], [st.pointsLog, u.points]]) { const i = arr.indexOf(item); if (i >= 0) arr.splice(i, 1); }
    for (const [k, v] of st.undo) if (v === u) st.undo.delete(k);
    for (const [k] of st.seenClientIds) if (k === decodeURIComponent(undo[1])) st.seenClientIds.delete(k);
    return send(204);
  }

  const known = /^\/cards\/(\d+)\/known$/.exec(p);
  if (req.method === 'POST' && known) {
    const id = Number(known[1]); if (!cloze.some((c) => c.clozeId === id)) return send(404, { error: 'Okänd cloze.' });
    const prev = st.cards.get(id) ?? { seen: 0, reps: 0 };
    st.cards.set(id, { ...prev, reps: 1, stability: 60, state: 'review', due: new Date(Date.now() + 60 * 864e5) });
    return send(200, { nextDueAt: iso(new Date(Date.now() + 60 * 864e5)), intervalDays: 60, masteryPct: 100 });
  }
  send(404, { error: 'Hittades inte.' });
});

server.listen(PORT, () => console.log(`Hueco-mock v1 på http://localhost:${PORT} (${cloze.length} meningar, access-token ${ACCESS_TTL_MS} ms, inga konton: registrera dig)`));
