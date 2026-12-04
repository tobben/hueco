// Mock av Hueco-API:t v1 enligt docs/API.md. Ren node, inga beroenden.
// Svaren följer docs/openapi.json. src/mock-contract.test.ts validerar varje svar mot schemat.
// Start: npm run mock   (lyssnar på :5080, ändra med PORT)
//   MOCK_NO_RETENTION=1   retentionPct: null
//   MOCK_ACCESS_TTL_MS=N  access-tokens gäller N ms (standard 3 600 000). Kort värde visar förnyelsen i appen.
//   MOCK_FRESH=1  nya konton är helt nya: inga kort, ingen streak, inga poäng (annars har de en veteranhistorik)
//   MOCK_REQUIRE_VERIFIED=1  obekräftad e-post får bara GET /me, /auth/* och /me/change-* (annars 403, code email_not_verified)
//   MOCK_EMAIL_THROTTLE_MS=N  minsta tid mellan två mejl av samma sort till samma användare (standard 60 000, som servern)
//   MOCK_REGISTRATION=open|invite|closed  vem som får registrera sig (standard open, som Development). MOCK_INVITE_CODE=...  koden i läget invite
//                         (standard mock-inbjudan-2026). Adressen MOCK_ADMIN_EMAIL får alltid registrera sig, som AdminEmails på servern.
//   MOCK_PUBLIC_URL=...   bas för länkarna i mejlen (standard http://localhost:4173)
//   MOCK_SUPPORT_URL=https://ko-fi.com/hueco   slår på donationslänken i GET /about (som Support__Url; tomt = av). MOCK_SUPPORT_LABEL=...  knappens text.
//                         POST /__mock/support {url, label} ändrar det under körning.
//   MOCK_ACCOUNT_AGE_DAYS=N  nya konton räknas som N dagar gamla (createdAt i GET /me; standard 0). POST /__mock/support {accountAgeDays} ändrar det.
// Mejl skrivs i konsolen och finns dev-only på GET /__mock/mails?to=<epost> (DELETE rensar). POST /__mock/advance {ms} flyttar
// mockens klocka framåt (för token-utgång).
// Inget konto finns från start: registrera dig. Allt ligger i minnet och försvinner när mocken stoppas.
import crypto from 'node:crypto';
import http from 'node:http';
import { MIN_ANSWERS_TO_SHOW, percent, tally } from './accuracy.mjs';
import { conjugationSet } from './conjugation.mjs';
import { classifyError, confusableFor, ERROR_KINDS, grade, gradeDictation, isErrorKind, norm, rate, wordsOf, strip } from './grading.mjs';
import { suggestWeek } from './week.mjs';

/** Mockens "byggtid": när mocken startade (servern svarar med sin riktiga byggtid). */
const MOCK_BUILD_TIME = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
const PORT = Number(process.env.PORT ?? 5080);
const ACCESS_TTL_MS = Number(process.env.MOCK_ACCESS_TTL_MS ?? 3600e3);
const REFRESH_TTL_MS = 30 * 864e5;
const MIN_PASSWORD = 10;
const REQUIRE_VERIFIED = process.env.MOCK_REQUIRE_VERIFIED === '1';
const FRESH_ACCOUNTS = process.env.MOCK_FRESH === '1';
const EMAIL_THROTTLE_MS = Number(process.env.MOCK_EMAIL_THROTTLE_MS ?? 60000);
const PUBLIC_URL = (process.env.MOCK_PUBLIC_URL ?? 'http://localhost:4173').replace(/\/+$/, '');
const V1 = '/api/v1';
const COURSES = [{ id: 1, name: 'Spanska från engelska', targetLanguage: 'es', supportLanguage: 'en' }];

// [före, svar, efter, översättning, lemma, ordklass, rank, distraktorer, samling, (grammarTag, morph)]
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
  ['Los niños ', 'juegan', ' en el patio.', 'The children play in the yard.', 'jugar', 'VERB', 980, ['duermen', 'comen', 'corren'], 'top-1000'],
  // Grammatikspår (ADR 0011): [..., samling, grammarTag, morph]. Samma texter och namn som servern (src/Cloze.Api/GrammarTracks.cs).
  ['Ayer ', 'entró', ' en la casa sin hacer ruido.', 'Yesterday he entered the house without making a noise.', 'entrar', 'VERB', 300, ['entraba', 'entra', 'entrará'], 'gram-preteritum', 'preteritum', 'Mood=Ind|Tense=Past|Person=3|Number=Sing'],
  ['Anoche ', 'comí', ' demasiado en la cena.', 'Last night I ate too much at dinner.', 'comer', 'VERB', 120, ['comía', 'como', 'comeré'], 'gram-preteritum', 'preteritum', 'Mood=Ind|Tense=Past|Person=1|Number=Sing'],
  ['Ellos ', 'llegaron', ' tarde a la fiesta.', 'They arrived late to the party.', 'llegar', 'VERB', 450, ['llegaban', 'llegan', 'llegarán'], 'gram-preteritum', 'preteritum', 'Mood=Ind|Tense=Past|Person=3|Number=Plur'],
  ['Tú ', 'hablaste', ' con el jefe ayer.', 'You spoke with the boss yesterday.', 'hablar', 'VERB', 100, ['hablabas', 'hablas', 'hablarás'], 'gram-preteritum', 'preteritum', 'Mood=Ind|Tense=Past|Person=2|Number=Sing'],
  ['El sábado él ', 'fue', ' al mercado.', 'On Saturday he went to the market.', 'ir', 'VERB', 25, ['iba', 'va', 'irá'], 'gram-preteritum', 'preteritum', 'Mood=Ind|Tense=Past|Person=3|Number=Sing'],
  ['Ella ', 'dijo', ' la verdad.', 'She told the truth.', 'decir', 'VERB', 60, ['decía', 'dice', 'dirá'], 'gram-preteritum', 'preteritum', 'Mood=Ind|Tense=Past|Person=3|Number=Sing'],
  ['Cuando era niño, ', 'jugaba', ' todos los días.', 'When I was a child, I played every day.', 'jugar', 'VERB', 980, ['jugué', 'juega', 'jugaría'], 'gram-imperfekt', 'imperfekt', 'Mood=Ind|Tense=Imp|Person=1/3|Number=Sing'],
  ['Mientras ella ', 'cocinaba', ', él leía el periódico.', 'While she was cooking, he read the paper.', 'cocinar', 'VERB', 1900, ['cocinó', 'cocina', 'cocinará'], 'gram-imperfekt', 'imperfekt', 'Mood=Ind|Tense=Imp|Person=1/3|Number=Sing'],
  ['Nosotros ', 'vivíamos', ' cerca del mar.', 'We lived near the sea.', 'vivir', 'VERB', 190, ['vivimos', 'viviremos', 'vivieron'], 'gram-imperfekt', 'imperfekt', 'Mood=Ind|Tense=Imp|Person=1|Number=Plur'],
  ['Nunca he ', 'comido', ' pulpo.', "I have never eaten octopus.", 'comer', 'VERB', 120, ['comer', 'comiendo', 'comió'], 'gram-participio', 'participio', 'VerbForm=Part|Tense=Past'],
  ['Ya han ', 'llegado', ' los invitados.', 'The guests have already arrived.', 'llegar', 'VERB', 450, ['llegar', 'llegando', 'llegó'], 'gram-participio', 'participio', 'VerbForm=Part|Tense=Past'],
  ['Mañana ', 'hablaré', ' con ella.', "Tomorrow I'll talk to her.", 'hablar', 'VERB', 100, ['hablo', 'hablaría', 'hablé'], 'gram-futurum', 'futurum', 'Mood=Ind|Tense=Fut|Person=1|Number=Sing'],
  ['Me ', 'gustaría', ' viajar a Chile.', 'I would like to travel to Chile.', 'gustar', 'VERB', 700, ['gustará', 'gustaba', 'gusta'], 'gram-konditionalis', 'konditionalis', 'Mood=Cnd|Person=1/3|Number=Sing'],
  ['Quiero que ', 'vengas', ' a la fiesta.', 'I want you to come to the party.', 'venir', 'VERB', 200, ['vienes', 'vendrás', 'veniste'], 'gram-presens-konjunktiv', 'presens-konjunktiv', 'Mood=Sub|Tense=Pres|Person=2|Number=Sing'],
  ['Por favor, ', 'espere', ' un momento.', 'Please wait a moment.', 'esperar', 'VERB', 600, ['espera', 'esperar', 'esperó'], 'gram-imperativ', 'imperativ', 'Mood=Imp'],
  ['Los niños están ', 'jugando', ' en el parque.', 'The children are playing in the park.', 'jugar', 'VERB', 980, ['jugar', 'jugado', 'juegan'], 'gram-gerundio', 'gerundio', 'VerbForm=Ger'],
  ['La tienda ', 'está', ' cerca de la estación.', 'The shop is near the station.', 'estar', 'VERB', 14, ['es', 'estaba', 'era'], 'gram-ser-estar', 'ser-estar', 'Mood=Ind|Tense=Pres|Person=3|Number=Sing'],
  ['Mi hermana ', 'es', ' médica.', 'My sister is a doctor.', 'ser', 'VERB', 4, ['está', 'era', 'estaba'], 'gram-ser-estar', 'ser-estar', 'Mood=Ind|Tense=Pres|Person=3|Number=Sing'],
  ['Ellos ', 'son', ' de Argentina.', 'They are from Argentina.', 'ser', 'VERB', 4, ['están', 'eran', 'estaban'], 'gram-ser-estar', 'ser-estar', 'Mood=Ind|Tense=Pres|Person=3|Number=Plur'],
  ['Cuando llegué, ', 'llovía', ' mucho.', 'When I arrived, it was raining a lot.', 'llover', 'VERB', 2400, ['llovió', 'llueve', 'lloverá'], 'gram-preteritum-imperfekt', 'preteritum-imperfekt', 'Mood=Ind|Tense=Imp|Person=1/3|Number=Sing'],
  ['Mientras cocinaba, ', 'sonó', ' el teléfono.', 'While I was cooking, the phone rang.', 'sonar', 'VERB', 1500, ['sonaba', 'suena', 'sonará'], 'gram-preteritum-imperfekt', 'preteritum-imperfekt', 'Mood=Ind|Tense=Past|Person=3|Number=Sing'],
  ['Quería que ', 'vinieras', ' a mi casa.', 'I wanted you to come to my house.', 'venir', 'VERB', 200, ['vendrías', 'vengas', 'viniste'], 'gram-imperfekt-konjunktiv', 'imperfekt-konjunktiv', 'Mood=Sub|Tense=Imp|Person=2|Number=Sing'],
  ['Si ', 'tuviera', ' tiempo, viajaría más.', 'If I had time, I would travel more.', 'tener', 'VERB', 50, ['tendría', 'tengo', 'tuvo'], 'gram-imperfekt-konjunktiv', 'imperfekt-konjunktiv', 'Mood=Sub|Tense=Imp|Person=1/3|Number=Sing'],
  ['Gracias ', 'por', ' tu ayuda.', 'Thanks for your help.', 'por', 'ADP', 10, ['para', 'en', 'de'], 'gram-por-para', 'por-para', null],
  ['Necesito dinero ', 'para', ' comprar un regalo.', 'I need money to buy a present.', 'para', 'ADP', 11, ['por', 'con', 'en'], 'gram-por-para', 'por-para', null],
  ['Este regalo es ', 'para', ' ti.', 'This present is for you.', 'para', 'ADP', 11, ['por', 'de', 'con'], 'gram-por-para', 'por-para', null],
  // Ett andra uppslagsord för vivir (långt ner i rangen, så att vanliga rundor inte berörs): Mina ord kan då träna en mening som inte redan är besvarad.
  ['Mi tío ', 'vive', ' en Madrid.', 'My uncle lives in Madrid.', 'vivir', 'VERB', 9500, ['viva', 'vivió', 'vivía'], 'top-2000']
];

const COLLECTION_NAMES = { 'top-1000': 'Topp 1 000 ord', 'top-2000': 'Topp 2 000 ord' };
/** Grammatikspåren i läroplansordning (A2 till B2), med samma namn, förklaringar och nivåer som servern (src/Cloze.Api/GrammarTracks.cs). */
const GRAMMAR_TRACKS = [
  ['ser-estar', 'Ser eller estar', 'Båda betyder "vara". Ser för vad något är, estar för hur något är just nu eller var det finns.', 'A2'],
  ['gerundio', 'Gerundio', 'Något som pågår, ofta med estar: estoy comiendo.', 'A2'],
  ['participio', 'Pretérito perfecto', 'Haber + participio, det som har hänt: he comido, ha llegado.', 'A2'],
  ['preteritum', 'Pretérito indefinido', 'Avslutade händelser i det förflutna: ayer entró, comió, fue.', 'A2'],
  ['imperfekt', 'Pretérito imperfecto', 'Vanor och pågående eller beskrivande tillstånd i det förflutna: hablaba, era, tenía.', 'A2'],
  ['imperativ', 'Imperativo', 'Uppmaningar och order, jakande och nekande: mira, dime, no hables.', 'A2'],
  ['futurum', 'Futuro simple', 'Det som kommer att hända: hablaré, vendrá.', 'B1'],
  ['konditionalis', 'Condicional', 'Det som skulle hända, och artiga önskemål: hablaría, me gustaría.', 'B1'],
  ['por-para', 'Por eller para', 'Por för orsak, väg och tid, para för syfte, mål och mottagare.', 'B1'],
  ['preteritum-imperfekt', 'Pretérito o imperfecto', 'Valet mellan de två förflutna tiderna när båda finns i samma mening: Cuando llegué, llovía.', 'B1'],
  ['presens-konjunktiv', 'Presente de subjuntivo', 'Önskan, tvivel och känslor, ofta efter que: quiero que vengas.', 'B1'],
  ['imperfekt-konjunktiv', 'Imperfecto de subjuntivo', 'Konjunktiv i förfluten tid och "om jag vore": quería que vinieras, si tuviera tiempo.', 'B2']
];
const GRAMMAR_MIN_ANSWERS = 10;
const COLLECTION_TOTALS = { 'top-1000': 1000, 'top-2000': 1000 };
const COLLECTION_LEARNED_BASE = { 'top-1000': 212, 'top-2000': 31 };

const cloze = DATA.map((d, i) => ({
  clozeId: i + 1, sentenceId: 1000 + i, before: d[0], answer: d[1], after: d[2], translation: d[3],
  lemma: d[4], partOfSpeech: d[5], frequencyRank: d[6], distractors: d[7], collection: d[8], grammarTag: d[9] ?? null, morph: d[10] ?? null,
  authorEs: 'mock_user', authorEn: 'mock_user_en'
}));
/**
 * Kända ord (IWordList på servern): alla ord i meningarna, svaren och distraktorerna, plus några som finns för att visa skillnaden mellan
 * ett stavfel och ett annat riktigt ord (pero/perro, sala/sale).
 */
const KNOWN = new Set([
  ...cloze.flatMap((c) => wordsOf(c.before + c.answer + c.after)),
  ...cloze.flatMap((c) => c.distractors),
  'pero', 'perro', 'casa', 'caza', 'tengo', 'necesito', 'sala', 'salen', 'cocinar', 'billetes', 'esta', 'está', 'si', 'sí'
].map((w) => norm(w)));
/** Godtagbara alternativ per lucka (ClozeAlternatives på servern): 'No quiero comer más' / 'No deseo comer más'; 'El tren sale' / 'El tren parte'. */
const alternatives = new Map([[4, new Set(['deseo'])], [13, new Set(['parte'])]]);
const alternativesOf = (clozeId) => [...(alternatives.get(clozeId) ?? [])];
const HIST = [42,55,0,61,48,70,66,52,0,58,74,80,63,71,45,50,68,0,82,60,73,88,79,59,64,85,90,72,81];

/** Spelarens tillstånd. Varje konto får ett eget. */
function newState() {
  // clozeId -> { due: Date, reps, difficulty, seen }
  const cards = new Map();
  // Några kort är redan förfallna så att "att repetera" inte är noll. MOCK_FRESH=1: nya konton är helt nya (inga kort, ingen streak, inga poäng), som på servern (förstagångsflödet, e2e-first).
  if (!FRESH_ACCOUNTS) for (let i = 0; i < 6; i++) cards.set(i + 1, { due: new Date(Date.now() - (i + 1) * 3600e3), reps: 3, difficulty: 5 + i / 3, stability: 4 + i * 3, state: 'review', lapses: 0, lastReview: new Date(Date.now() - 5 * 864e5), seen: 3 + i });
  return {
    cards,
    settings: { newPerDay: 20, maxReviewsPerDay: 200, targetRetention: 0.9, preferredVoice: 'es-ES-ElviraNeural', timeZone: 'Europe/Stockholm', roundSize: 10, maxReviewsPerRound: 50, dailyGoalPoints: 100, accents: 'forgiving', weeklyDays: 4, goalTheme: null, dailyMinutes: null, dialect: null },
    // Spelkänsla (E6). Styrs av tester via POST /__mock/game: streak, skydd, poäng före, vilka dagar som spelats (dagar sedan idag).
    game: FRESH_ACCOUNTS
      ? { streak: 0, shields: { count: 0, max: 2, daysToNext: 7, savedDays: [] }, pointsBase: 0, learned: 0, today: null, playedDaysAgo: null, comeback: false, shieldUsed: false }
      : { streak: 12, shields: { count: 1, max: 2, daysToNext: 2, savedDays: [] }, pointsBase: 5000, learned: 1248, today: null, playedDaysAgo: null, comeback: false, shieldUsed: false },
    reviewsToday: [],
    reviewLog: [],
    pointsLog: [],            // { at: ms, points } (finns inte i exporten)
    seenClientIds: new Map(),  // clientId -> sparat svar (idempotens, som servern)
    undo: new Map(),           // clientId -> { clozeId, prev, wasNew, answeredAt, today, log, points } för 'Ångra'
    placements: [],
    placementServed: null,
    startRank: 0,
    reminder: { enabled: false, minute: 19 * 60, pausedUntil: null },
    pushSubs: new Map(),       // endpoint -> { kind }
    notes: new Map(),          // clozeId -> { text, updatedAt }
    words: new Map(),          // Mina ord (ADR 0014): lemma -> { lemma, form, savedAt, sourceClozeId }
    hidden: new Map(),         // clozeId -> hiddenAt (ISO)
    reports: [],               // { clozeId, reason, comment, createdAt, resolved }
    feedback: [],              // Ge feedback: { id, kind, message, context, createdAt, handled, handledAt }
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
  if (verdict !== 'correct' && verdict !== 'accent' && verdict !== 'alternative') return 0;
  let p = (mode === 'choice' ? 4 : 8) * Math.max(1, Math.floor(masteryAfter / 25));
  if (hint) p = Math.floor(p / 2);
  if (early) p = Math.floor(p / 2);
  return Math.max(1, p);
}

/** Delat för alla användare, som på servern. */
const disabledClozes = new Set();
const explainCache = new Set();    // `${språk}:${clozeId}`
/** Styrs via POST /__mock/explain så att tester kan simulera av, fel och dagsgräns. */
/** Push och påminnelser (ADR 0013). Styrs via POST /__mock/push {available}. Publik VAPID-nyckel: ett giltigt exempel, ingen riktig hemlighet. */
const pushCtl = { available: process.env.MOCK_PUSH !== 'off', publicKey: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM' };
/** Frivilliga donationer (Support__Url på servern). Samma regler som SupportPolicy: bara https, högst 300 tecken, annars av. */
const supportCtl = { url: '', label: '', accountAgeDays: Number(process.env.MOCK_ACCOUNT_AGE_DAYS ?? 0) };
const supportOk = (u) => typeof u === 'string' && u.length <= 300 && /^https:\/\/[^\s"<>\\@]+\.[^\s"<>\\@]+$/.test(u);
if (process.env.MOCK_SUPPORT_URL) { if (!supportOk(process.env.MOCK_SUPPORT_URL.trim())) throw new Error('MOCK_SUPPORT_URL måste vara en https-adress (högst 300 tecken)'); supportCtl.url = process.env.MOCK_SUPPORT_URL.trim(); }
supportCtl.label = (process.env.MOCK_SUPPORT_LABEL ?? '').trim();
const explainCtl = { enabled: process.env.MOCK_EXPLAIN !== 'off', fail: false, dailyLimit: 30 };
const ADMIN_EMAIL = (process.env.MOCK_ADMIN_EMAIL ?? 'admin@example.com').toLowerCase();
const REGISTRATION = process.env.MOCK_REGISTRATION ?? 'open';
if (!['open', 'invite', 'closed'].includes(REGISTRATION)) throw new Error(`MOCK_REGISTRATION måste vara open, invite eller closed (fick ${REGISTRATION})`);
const INVITE_CODE = process.env.MOCK_INVITE_CODE ?? 'mock-inbjudan-2026';
const FEEDBACK_KINDS = ['bug', 'idea', 'content', 'praise'];
let feedbackSeq = 0;
const REPORT_REASONS = ['bad-sentence', 'wrong-translation', 'wrong-audio', 'other', 'alternative-answer', 'unknown-word'];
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
    options: mode === 'choice' ? shuffle([c.answer, ...c.distractors.filter((d) => !alternativesOf(c.clozeId).includes(norm(d)))]) : null,
    audioUrl: NO_AUDIO ? null : `/audio/${c.sentenceId}.wav`, voice: settings.preferredVoice,
    lemma: c.lemma, partOfSpeech: c.partOfSpeech, frequencyRank: c.frequencyRank,
    seenCount: st?.seen ?? 0, authorEs: c.authorEs, authorEn: c.authorEn, masteryPct: isNew ? 0 : mastery(st), note: state.notes.get(c.clozeId)?.text ?? null,
    // Lookalikes (aldrig alternativen): bara i lägen där ett ord skrivs, och Flerval (man kan byta till Skriv).
    confusable: mode === 'dictate' ? null : confusableFor(c.answer, KNOWN).filter((w) => !alternativesOf(c.clozeId).includes(w)),
    grammarTag: c.grammarTag, morph: c.morph, reason: null, reasonLabel: null
  };
}

function session(url, state) {
  const { cards } = state;
  const mode = url.searchParams.get('mode') ?? 'choice';
  const size = Math.max(1, Math.min(50, Number(url.searchParams.get('size') ?? state.settings.roundSize)));
  const col = url.searchParams.get('collection');
  const focus = url.searchParams.get('focus');
  const smart = url.searchParams.get('smart') === 'true';
  if (smart && (col || focus)) return [400, { error: 'smart kan inte kombineras med collection eller focus.', code: 'invalid_smart' }];
  const errorKind = url.searchParams.get('errorKind');
  if (smart && errorKind) return [400, { error: 'errorKind kan inte kombineras med smart.' }];
  if (!['choice', 'type', 'listen', 'translate', 'dictate'].includes(mode)) return [400, { error: 'mode måste vara choice, type, listen, translate eller dictate.' }];
  if (focus !== null && focus !== 'hard') return [400, { error: 'Okänt focus.' }];
  if (errorKind) {
    // Träna ett felmönster (ADR 0015): luckorna där felet gjorts senaste 90 dagarna, flest fel först, sedan senaste. Fristående från collection och focus.
    if (!isErrorKind(errorKind)) return [400, { error: 'errorKind är okänd.' }];
    if (col || focus) return [400, { error: 'errorKind kan inte kombineras med collection eller focus.' }];
    const since = Date.now() - 90 * 864e5;
    const per = new Map();
    for (const l of state.reviewLog) {
      if (l.errorKind !== errorKind || Date.parse(l.reviewedAt) < since) continue;
      const e = per.get(l.clozeId) ?? { n: 0, last: 0 };
      e.n++; e.last = Math.max(e.last, Date.parse(l.reviewedAt));
      per.set(l.clozeId, e);
    }
    const picks = [...per.entries()].sort((a, b) => b[1].n - a[1].n || b[1].last - a[1].last || a[0] - b[0])
      .map(([id]) => cloze.find((c) => c.clozeId === id)).filter((c) => c && visible(c, state) && cards.has(c.clozeId))
      .slice(0, size).map((c) => toCard(c, mode, false, state));
    return [200, { cards: picks, today: remaining(state), accents: state.settings.accents }];
  }
  if ((mode === 'listen' || mode === 'dictate') && NO_AUDIO && url.searchParams.get('tts') !== 'true') return [200, { cards: [], today: { dueRemaining: 0, newRemaining: 0 }, accents: state.settings.accents }];
  if (smart) return [200, smartSession(mode, size, state)];
  // Som servern: nya grammatikkort bara när ett spår är valt (och startrangen gäller inte grammatik); förfallna grammatikkort repeteras överallt.
  // "mina-ord" är virtuell (ADR 0014): frekvensluckor vars lemma är sparat; startrangen gäller inte; korta meningar först, en runda över orden.
  const mine = col === MY_WORDS;
  const pool = cloze.filter((c) => (mine ? !c.grammarTag && state.words.has(c.lemma) : !col || c.collection === col) && visible(c, state));
  const now = Date.now();
  if (focus === 'hard') {
    const hard = pool.filter((c) => (cards.get(c.clozeId)?.seen ?? 0) >= 2)
      .sort((a, b) => (cards.get(b.clozeId).difficulty ?? 0) - (cards.get(a.clozeId).difficulty ?? 0) || (cards.get(b.clozeId).lapses ?? 0) - (cards.get(a.clozeId).lapses ?? 0))
      .slice(0, size).map((c) => toCard(c, mode, false, state));
    return [200, { cards: hard, today: remaining(state), accents: state.settings.accents }];
  }
  if (mine) {
    const dueMine = pool.filter((c) => cards.has(c.clozeId) && cards.get(c.clozeId).due.getTime() <= now).slice(0, Math.min(size, state.settings.maxReviewsPerRound));
    const byLemma = new Map();
    for (const c of pool.filter((x) => !cards.has(x.clozeId)).sort((a, b) => (a.before + a.answer + a.after).length - (b.before + b.answer + b.after).length || a.frequencyRank - b.frequencyRank)) {
      byLemma.set(c.lemma, [...(byLemma.get(c.lemma) ?? []), c]);
    }
    const picks = [];
    for (let i = 0; picks.length < size && [...byLemma.values()].some((l) => i < l.length); i++) for (const l of byLemma.values()) if (i < l.length) picks.push(l[i]);
    return [200, { cards: [...dueMine.map((c) => toCard(c, mode, false, state)), ...picks.map((c) => toCard(c, mode, true, state))].slice(0, size), today: remaining(state), accents: state.settings.accents }];
  }
  const due = pool.filter((c) => cards.has(c.clozeId) && cards.get(c.clozeId).due.getTime() <= now)
    .sort((a, b) => cards.get(a.clozeId).due - cards.get(b.clozeId).due).map((c) => toCard(c, mode, false, state));
  const fresh = pool.filter((c) => !cards.has(c.clozeId) && (col ? true : !c.grammarTag) && (c.grammarTag || state.startRank === 0 || c.frequencyRank >= state.startRank)).sort((a, b) => a.frequencyRank - b.frequencyRank).map((c) => toCard(c, mode, true, state));
  // Högst maxReviewsPerRound förfallna kort (0 = bara nya), resten fylls med nya.
  const dueTake = due.slice(0, Math.min(size, state.settings.maxReviewsPerRound));
  return [200, { cards: [...dueTake, ...fresh].slice(0, size), today: remaining(state), accents: state.settings.accents }];
}

/**
 * Dagens runda (ADR 0016), samma blandning som SmartRoundService/SmartRound på servern: kvot 60/20/20 (största rest), omfördelning
 * i ordningen förfallna, svaga punkter, nya, aldrig samma lucka eller mening två gånger, nya frekvensord högst ett per lemma,
 * dagens gränser för repetitioner och nya. Svag punkt = spår under 80 % med minst tio svar (weakPoints).
 */
function smartSession(mode, size, state) {
  const { cards, settings, reviewsToday } = state;
  const now = Date.now();
  const sod = new Date(); sod.setHours(0, 0, 0, 0);
  const newToday = reviewsToday.filter((r) => r.wasNew).length;
  const maxNew = Math.max(0, settings.newPerDay - newToday);
  const maxRep = Math.min(Math.max(0, settings.maxReviewsPerDay - (reviewsToday.length - newToday)), settings.maxReviewsPerRound);
  const pool = cloze.filter((c) => visible(c, state));
  const isDue = (c) => cards.has(c.clozeId) && cards.get(c.clozeId).due.getTime() <= now;
  const cand = (c, reason, label, isNew, unique = false) => ({ c, reason, label, isNew, unique });
  const byDue = (a, b) => cards.get(a.clozeId).due - cards.get(b.clozeId).due || a.clozeId - b.clozeId;
  const saved = (c) => !c.grammarTag && state.words.has(c.lemma);

  const due = maxRep === 0 ? [] : pool.filter(isDue).sort(byDue).slice(0, size * 2).map((c) => (saved(c) ? cand(c, 'mine', 'mina ord', false) : cand(c, 'due', 'repetition', false)));

  const weak = [];
  for (const t of weakPoints(state).filter((w) => w.accuracyPct < 80).slice(0, 2)) {
    const label = `svag punkt: ${t.name}`, inTrack = pool.filter((c) => c.collection === t.collection);
    if (maxRep > 0) {
      weak.push(...inTrack.filter(isDue).sort(byDue).slice(0, size).map((c) => cand(c, 'weak', label, false)));
      weak.push(...inTrack.filter((c) => cards.has(c.clozeId) && !isDue(c) && cards.get(c.clozeId).lastReview < sod.getTime())
        .sort((a, b) => (cards.get(b.clozeId).difficulty ?? 0) - (cards.get(a.clozeId).difficulty ?? 0) || (cards.get(b.clozeId).lapses ?? 0) - (cards.get(a.clozeId).lapses ?? 0) || a.clozeId - b.clozeId)
        .slice(0, size).map((c) => cand(c, 'weak', label, false)));
    }
    if (maxNew > 0) weak.push(...inTrack.filter((c) => !cards.has(c.clozeId)).sort((a, b) => a.frequencyRank - b.frequencyRank || a.clozeId - b.clozeId).slice(0, size).map((c) => cand(c, 'weak', label, true)));
  }

  const fresh = [];
  if (maxNew > 0) {
    const mine = state.words.size === 0 ? [] : pool.filter((c) => saved(c) && !cards.has(c.clozeId))
      .sort((a, b) => (a.before + a.answer + a.after).length - (b.before + b.answer + b.after).length || a.frequencyRank - b.frequencyRank)
      .map((c) => cand(c, 'mine', 'mina ord', true));
    const freq = pool.filter((c) => !c.grammarTag && !cards.has(c.clozeId) && (state.startRank === 0 || c.frequencyRank >= state.startRank))
      .sort((a, b) => a.frequencyRank - b.frequencyRank || a.clozeId - b.clozeId).slice(0, size * 4).map((c) => cand(c, 'new', 'nytt ord', true, true));
    for (let i = 0; i < Math.max(mine.length, freq.length); i++) { if (i < mine.length) fresh.push(mine[i]); if (i < freq.length) fresh.push(freq[i]); }
  }

  // Kvot: 60/20/20 med största rest (vid lika går den tidigare källan först).
  const pct = [60, 20, 20], quota = pct.map((p) => Math.floor(size * p / 100));
  [...pct.keys()].sort((a, b) => (size * pct[b] % 100) - (size * pct[a] % 100) || a - b).slice(0, size - quota.reduce((x, y) => x + y, 0)).forEach((i) => quota[i]++);
  const sources = [due, weak, fresh], taken = [[], [], []], ids = new Set(), sentences = new Set(), lemmas = new Set();
  let reps = 0, news = 0, total = 0;
  const fill = (s, limit) => {
    for (const k of sources[s]) {
      if (taken[s].length >= limit || total >= size) return;
      if (k.isNew ? news >= maxNew : reps >= maxRep) continue;
      if (ids.has(k.c.clozeId) || sentences.has(k.c.sentenceId) || (k.unique && lemmas.has(k.c.lemma))) continue;
      taken[s].push(k); ids.add(k.c.clozeId); sentences.add(k.c.sentenceId); lemmas.add(k.c.lemma);
      if (k.isNew) news++; else reps++;
      total++;
    }
  };
  for (let s = 0; s < 3; s++) fill(s, quota[s]);
  for (let s = 0; s < 3 && total < size; s++) fill(s, Infinity);
  const out = taken.flat().map((k) => ({ ...toCard(k.c, mode, k.isNew, state), reason: k.reason, reasonLabel: k.label }));
  return { cards: out, today: remaining(state), accents: settings.accents };
}

// --- rättning: samma regler som servern, se dev-mock/grading.mjs (som tests/shared/grading-cases.json körs mot)
const gradeCtx = (st, c) => ({ accents: st.settings.accents ?? 'forgiving', known: KNOWN, alternatives: alternativesOf(c.clozeId), accentsMatter: !!c.grammarTag });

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

  let verdict, rating, alternative = null;
  const accents = state.settings.accents ?? 'forgiving';
  if (body.mode === 'dictate') {
    // Diktamen: meningen rättas ordvis, betyget gäller målordet. Fel målord ger aldrig bättre än hard. Bara accentläget påverkar.
    const d = gradeDictation(body.answer, c.before + c.answer + c.after, c.before.length, c.answer.length, accents);
    verdict = d.verdict;
    rating = rate(verdict, body.mode, body.elapsedMs ?? 0, !!body.hintUsed, Math.max(1, d.refWords), d.lenient);
    if (d.target === 'missed' && (rating === 'good' || rating === 'easy')) rating = 'hard';
  } else {
    // Flerval släpper bara igenom exakt träff: inga alternativ, ingen ordlista.
    const g = grade(body.answer, c.answer, body.mode, c.before + c.answer + c.after, body.mode === 'choice' ? { accents } : gradeCtx(state, c));
    verdict = g.verdict; alternative = g.alternative;
    rating = rate(verdict, body.mode, body.elapsedMs ?? 0, !!body.hintUsed, Math.max(1, wordsOf(body.answer).length), g.lenient);
  }
  // Felklass (ADR 0015): efter rättningen, läser bara. Ordtabellen (Words) är mockens luckor med samma lemma.
  let errorKind = null;
  if (body.mode !== 'dictate' && body.mode !== 'translate') {
    const g = norm(body.answer ?? '');
    const lemmas = c.grammarTag === 'ser-estar' ? [c.lemma, 'ser', 'estar'] : [c.lemma];
    const forms = verdict === 'wrong' ? cloze.filter((x) => lemmas.includes(x.lemma) && norm(x.answer) === g).map((x) => ({ lemma: x.lemma, morph: x.morph })) : [];
    errorKind = classifyError(body.mode, verdict, body.answer, c.answer, { lemma: c.lemma, morph: c.morph, grammarTag: c.grammarTag, givenKnown: body.mode === 'choice' || KNOWN.has(g), forms });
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
  const logEntry = { clozeId: c.clozeId, mode: body.mode, rating: RATING_NUM[rating], verdict, answer: body.answer ?? null, errorKind, elapsedMs: body.elapsedMs ?? 0, hintUsed: !!body.hintUsed, wasNew, reviewedAt: body.answeredAt ?? iso(new Date()) };
  const pointsEntry = { at: Date.now(), points };
  reviewsToday.push(todayEntry);
  state.reviewLog.push(logEntry);
  state.pointsLog.push(pointsEntry);
  cards.set(c.clozeId, next);
  if (body.clientId) state.undo.set(body.clientId, { clozeId: c.clozeId, prev, wasNew, next, today: todayEntry, log: logEntry, points: pointsEntry, at: Date.now() });

  const out = { verdict, rating, correctAnswer: c.answer, nextDueAt: iso(due), intervalDays: days, masteryPct: masteryAfter, points, alternative };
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

// ---------- ordslagning och täckning (E3) ----------
// En liten ordbok för meningarna ovan: grundform -> ordklasser med översättningar (som WordGlosses på servern), och böjda former -> grundform.
// Ord som saknas ger 404 unknown_word (t.ex. "sed", "aunque"), så att klienten kan visa det läget.
const DICT_ENTRIES = [
  ['estar', 'verb', null, ['to be (located; a temporary state)', 'to be (feeling)'], 14],
  ['ser', 'verb', null, ['(copulative) to be (essentially)', 'to exist; to occur'], 4],
  ['tener', 'verb', null, ['to have', 'to be (age)'], 22],
  ['hacer', 'verb', null, ['to do; to make', '(of weather) to be'], 20],
  ['saber', 'verb', null, ['to know (a fact)', 'to taste'], 33],
  ['querer', 'verb', null, ['to want', 'to love'], 31],
  ['ir', 'verb', null, ['(intransitive) to go (away from speaker and listener)', 'to be suitable'], 18],
  ['levantar', 'verb', null, ['to lift; to raise', '(reflexive) to get up'], 812],
  ['caminar', 'verb', null, ['to walk'], 905],
  ['trabajar', 'verb', null, ['to work'], 410],
  ['vivir', 'verb', null, ['(intransitive) to live; to be alive', 'to make a living, to live on'], 190, ['noun', 'm', ['life; lifestyle']]],
  ['soler', 'verb', null, ['to be accustomed to; to usually (+ infinitive)'], 1802],
  ['quedar', 'verb', null, ['to remain; to be left', '(reflexive) to stay'], 540],
  ['salir', 'verb', null, ['to leave; to go out', 'to appear'], 160],
  ['aprender', 'verb', null, ['to learn'], 770],
  ['comprar', 'verb', null, ['to buy'], 630],
  ['ayudar', 'verb', null, ['to help'], 520],
  ['ver', 'verb', null, ['to see', 'to watch'], 40],
  ['llover', 'verb', null, ['to rain'], 2100],
  ['jugar', 'verb', null, ['to play'], 980],
  ['cocinar', 'verb', null, ['to cook'], 1900],
  ['necesitar', 'verb', null, ['to need'], 130],
  ['poder', 'verb', null, ['to be able to; can', 'may'], 28],
  ['comer', 'verb', null, ['to eat'], 330],
  ['gustar', 'verb', null, ['to please; to be liked', '(to like, with an indirect object)'], 300],
  ['frío', 'noun', 'm', ['cold (low temperature)'], 1312, ['adj', null, ['cold']]],
  ['billete', 'noun', 'm', ['ticket', 'banknote'], 1650],
  ['cocina', 'noun', 'f', ['kitchen', 'cuisine'], 1120],
  ['hambre', 'noun', 'f', ['hunger'], 2300],
  ['playa', 'noun', 'f', ['beach'], 1500],
  ['tren', 'noun', 'm', ['train'], 900],
  ['estación', 'noun', 'f', ['station', 'season'], 850],
  ['metro', 'noun', 'm', ['subway; metro', 'metre'], 1900],
  ['hospital', 'noun', 'm', ['hospital'], 1700],
  ['parque', 'noun', 'm', ['park'], 1800],
  ['patio', 'noun', 'm', ['yard; courtyard'], 3400],
  ['niño', 'noun', 'm', ['boy; child'], 280],
  ['hermano', 'noun', 'm', ['brother'], 700],
  ['abuela', 'noun', 'f', ['grandmother'], 2600],
  ['pan', 'noun', 'm', ['bread'], 1400],
  ['leche', 'noun', 'f', ['milk'], 2200],
  ['mar', 'noun', 'mf', ['sea'], 1100],
  ['café', 'noun', 'm', ['coffee', 'cafe'], 1200],
  ['azúcar', 'noun', 'mf', ['sugar'], 3000],
  ['español', 'noun', 'm', ['Spanish (language)'], 600, ['adj', null, ['Spanish']]],
  ['importante', 'adj', null, ['important'], 450],
  ['limpio', 'adj', null, ['clean'], 2400],
  ['mañana', 'adv', null, ['tomorrow'], 260, ['noun', 'f', ['morning']]],
  ['hoy', 'adv', null, ['today'], 120],
  ['ahora', 'adv', null, ['now'], 100],
  ['tarde', 'adv', null, ['late'], 380, ['noun', 'f', ['afternoon; evening']]],
  ['más', 'adv', null, ['more'], 27],
  ['muy', 'adv', null, ['very'], 30],
  ['mucho', 'adv', null, ['a lot; much'], 60],
  ['no', 'adv', null, ['no; not'], 3],
  ['bien', 'adv', null, ['well'], 50],
  ['siempre', 'adv', null, ['always'], 90],
  ['nunca', 'adv', null, ['never'], 110],
  ['ayer', 'adv', null, ['yesterday'], 400],
  ['el', 'art', 'm', ['the (masculine singular)'], 1],
  ['la', 'art', 'f', ['the (feminine singular)'], 1],
  ['los', 'art', 'm', ['the (masculine plural)'], 1],
  ['un', 'art', 'm', ['a; an (masculine)'], 8],
  ['una', 'art', 'f', ['a; an (feminine)'], 8],
  ['de', 'prep', null, ['of; from', 'about'], 2],
  ['en', 'prep', null, ['in; on; at'], 11],
  ['a', 'prep', null, ['to; at', '(personal a, untranslated)'], 8],
  ['por', 'prep', null, ['for; by; through', 'because of'], 16],
  ['para', 'prep', null, ['for; in order to'], 15],
  ['con', 'prep', null, ['with'], 25],
  ['sin', 'prep', null, ['without'], 70],
  ['desde', 'prep', null, ['from; since'], 150],
  ['que', 'conj', null, ['that', 'than', 'because'], 2, ['pron', null, ['who; that', 'which']]],
  ['y', 'conj', null, ['and'], 9],
  ['me', 'pron', null, ['me; to me', 'myself'], 40],
  ['ella', 'pron', null, ['she; her'], 90],
  ['mi', 'det', null, ['my'], 45],
  ['esto', 'pron', null, ['this (neuter)'], 60],
  ['este', 'det', null, ['this (masculine)'], 19],
  ['dónde', 'adv', null, ['where'], 100],
  ['madrid', 'prop', 'm', ['Madrid (capital of Spain)'], 5248]
];
const DICT = new Map(DICT_ENTRIES.map(([lemma, pos, gender, glosses, rank, extra]) => [lemma, { lemma, rank, senses: [{ pos, gender, glosses }, ...(extra ? [{ pos: extra[0], gender: extra[1], glosses: extra[2] }] : [])] }]));
// Böjda former -> [grundform, relation som ordboken säger själv (eller null), ordklassen formen oftast har]
const DICT_FORMS = new Map([
  ['está', ['estar', null, 'verb']], ['es', ['ser', null, 'verb']], ['tengo', ['tener', null, 'verb']], ['hace', ['hacer', null, 'verb']], ['sabes', ['saber', null, 'verb']],
  ['quiero', ['querer', null, 'verb']], ['iremos', ['ir', null, 'verb']], ['vamos', ['ir', null, 'verb']], ['levantarme', ['levantar', null, 'verb']], ['trabaja', ['trabajar', null, 'verb']],
  ['vives', ['vivir', null, 'verb']], ['vive', ['vivir', null, 'verb']], ['suele', ['soler', null, 'verb']], ['quedarnos', ['quedar', null, 'verb']], ['sale', ['salir', null, 'verb']], ['compré', ['comprar', null, 'verb']],
  ['ayudarme', ['ayudar', null, 'verb']], ['visto', ['ver', 'perfekt particip av ver', 'verb']], ['lloviendo', ['llover', null, 'verb']], ['llueva', ['llover', null, 'verb']], ['juegan', ['jugar', null, 'verb']],
  ['necesito', ['necesitar', null, 'verb']], ['puedes', ['poder', null, 'verb']], ['gusta', ['gustar', null, 'verb']],
  ['niños', ['niño', 'plural av niño', 'noun']], ['limpia', ['limpio', 'femininum singular av limpio', 'adj']], ['esta', ['este', 'femininum singular av este', 'det']]
]);
const LOOKUP_LIMIT = Number(process.env.MOCK_LOOKUP_LIMIT ?? 60);
// Läsgränsen (Security:ReadRateLimitPerMinute, 240 som standard, 0 = av): en räknare per användare över alla läsande endpoints.
const READ_LIMIT = Number(process.env.MOCK_READ_LIMIT ?? 240);
const READ_PATHS = new Set(['/session', '/stats', '/stats/progress', '/stats/grammar', '/stats/errors', '/me/words', '/me/achievements', '/collections']);
const MOCK_SOURCE = { name: 'Wiktionary via doozan/spanish_data', license: 'CC BY-SA 3.0', url: 'https://github.com/doozan/spanish_data', licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0/' };

/** Tillägg till svaret (ADR 0023). Ett vanligt ord har found=true, kind=entry och tomma tillägg. */
const LOOKUP_EXTRA = { found: true, kind: 'entry', rule: null, note: null, parts: null, hint: null, suggestions: null };
const stripAccents = (x) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC');
const editDistance = (a, b) => {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length];
};

/** [status, body]: som GET /lookup på servern (400 invalid_word; ett okänt ord är 200 med found=false, ADR 0023). `start`: ordet börjar en mening. */
function lookup(rawWord, start = false) {
  const word = String(rawWord ?? '').trim();
  if (word.length === 0 || word.length > 64) return [400, { error: 'Skriv ett ord på högst 64 tecken.', code: 'invalid_word' }];
  const edged = word.normalize('NFC').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  const w = edged.toLowerCase();
  const unknown = (hint, suggestions = []) => [200, {
    word: w, lemma: '', partOfSpeech: '', glosses: [], gender: null, frequencyRank: null, inflectedFrom: null, relation: null, otherSenses: [], source: MOCK_SOURCE,
    ...LOOKUP_EXTRA, found: false, kind: 'unknown', hint, suggestions
  }];
  if (!w) return unknown('Det där ser inte ut som ett ord. Skriv eller tryck på ett ord.');
  const find = (x) => { const f = DICT_FORMS.get(x); const e = DICT.get(f ? f[0] : x); return e ? { entry: e, form: f } : null; };
  let hit = find(w);
  let rule = null;
  let note = null;
  if (!hit) {
    if (/^\d[\d.,:/%º°ª€$-]*$/.test(w)) return [200, { ...unknown(null)[1], lemma: w, partOfSpeech: 'num', hint: null, suggestions: null, found: true, kind: 'number', note: /^\d{4}$/.test(w) ? 'Ett tal. Fyra siffror kan vara ett årtal.' : 'Ett tal.' }];
    if (edged[0] !== edged[0].toLowerCase() && !start && /^[\p{L}'’.-]+$/u.test(edged))
      return [200, { ...unknown(null)[1], lemma: edged, partOfSpeech: 'prop', hint: null, suggestions: null, found: true, kind: 'name', note: 'Ett namn (en person, en plats eller en titel). Namn finns inte i ordboken och behöver inte slås upp.' }];
    const plain = stripAccents(w);
    const accented = [...DICT.keys(), ...DICT_FORMS.keys()].find((k) => k !== w && stripAccents(k) === plain);
    if (accented) { hit = find(accented); rule = 'accent'; note = `Ordet stavas vanligen ”${accented}”.`; }
  }
  if (!hit) {
    const near = [...new Set([...DICT.keys(), ...DICT_FORMS.keys()])]
      .map((k) => [k, editDistance(stripAccents(k), stripAccents(w))]).filter(([, d]) => d <= (w.length <= 4 ? 1 : 2)).sort((x, y) => x[1] - y[1] || x[0].localeCompare(y[0])).slice(0, 3).map(([k]) => k);
    return unknown('Kontrollera stavningen, eller prova ordets grundform (infinitiv för verb, singular för substantiv).', near);
  }
  const { entry, form } = hit;
  const pref = form?.[2];
  const senses = [...entry.senses].sort((a, b) => (b.pos === pref) - (a.pos === pref));
  const [first, ...rest] = senses;
  const inflected = form && form[0] !== w;
  if (!note && !start && edged[0] !== edged[0].toLowerCase() && /\p{Ll}/u.test(edged) && first.pos !== 'prop') note = 'Skrivs med stor bokstav här, så det kan vara ett namn eller en titel.';
  return [200, {
    word: w, lemma: entry.lemma, partOfSpeech: first.pos, glosses: first.glosses, gender: first.gender,
    frequencyRank: entry.rank <= 20000 ? entry.rank : null,
    inflectedFrom: inflected ? entry.lemma : null, relation: inflected ? form[1] : null,
    otherSenses: rest.map((s) => ({ partOfSpeech: s.pos, gender: s.gender, glosses: s.glosses })),
    source: MOCK_SOURCE, ...LOOKUP_EXTRA, rule, note
  }];
}

// Täckning: en Zipf-lik frekvenskurva över 20 000 lemman (antal ∝ 1/rang). De vanligaste orden ger mest, som på riktigt.
const COVERAGE_TOP = 20000;
const ZIPF = (() => { const c = new Float64Array(COVERAGE_TOP); let s = 0; for (let i = 0; i < COVERAGE_TOP; i++) c[i] = s += 1 / (i + 1); return c; })();
const zipfPct = (n) => Math.round((ZIPF[Math.min(Math.max(n, 1), COVERAGE_TOP) - 1] / ZIPF[COVERAGE_TOP - 1]) * 1000) / 10;
const zipfWordsFor = (pct) => ZIPF.findIndex((c) => c * 100 >= ZIPF[COVERAGE_TOP - 1] * pct) + 1;
function coverage(learnedLemmas) {
  // En tänkt användare lär sig inte exakt de vanligaste orden: dra av lite så att pricken ligger under kurvan.
  const pct = learnedLemmas === 0 ? 0 : Math.round(zipfPct(learnedLemmas) * 0.93 * 10) / 10;
  const goals = [80, 90, 95].map((t) => { const words = zipfWordsFor(t); return { targetPct: t, words, missing: Math.max(0, words - learnedLemmas), reached: pct >= t }; });
  const curve = [50, 100, 250, 500, 1000, 2000, 3000, 5000, 8000, 12000, 16000, 20000].map((words) => ({ words, pct: zipfPct(words) }));
  return { pct, learnedLemmas, ofTop: COVERAGE_TOP, goals, curve };
}

/**
 * Ordförrådet över tid (GET /stats/progress, ADR 0027): en bild per dag med aktivitet, äldst först. Påhittad historik (ungefär +24 ord i veckan bakåt från
 * nuläget, var tredje dag) så att demon har en kurva; ett konto utan kort och svar har ingen serie (som servern). `days` 1-730, standard 90.
 */
function progressSeries(state, days) {
  const known = state.game.learned + state.cards.size;
  if (known === 0 && state.reviewsToday.length === 0) return { points: [] };
  const out = [];
  for (let back = Math.min(days, 90) - 1; back >= 0; back--) {
    if (back % 3 !== 0) continue;
    const d = new Date(Date.now() - back * 864e5);
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const k = Math.max(0, known - Math.round(back * 3.4));
    out.push({ date, knownLemmas: k, estimatedVocab: k, coveragePct: k === 0 ? 0 : coverage(k).pct, retentionPct: process.env.MOCK_NO_RETENTION ? null : 91, studyMinutes: back === 0 ? Math.round(state.reviewsToday.length * 0.2 * 10) / 10 : 8 });
  }
  return { points: out };
}

/** Produktmätning (GET /admin/metrics, ADR 0027): bara aggregat, påhittade men stabila siffror plus antalet registrerade i minnet. */
function adminMetrics(total) {
  const pt = (eligible, returned) => ({ eligible, returned, pct: eligible === 0 ? null : Math.round((1000 * returned) / eligible) / 10 });
  return {
    generatedAt: new Date().toISOString(), totalUsers: total, active: { day1: 3, day7: 9, day30: 21 },
    cohorts: [
      { weekStart: '2026-11-23', size: 6, d1: 66.7, d7: null, d30: null },
      { weekStart: '2026-11-16', size: 9, d1: 55.6, d7: 33.3, d30: null },
      { weekStart: '2026-11-09', size: 12, d1: 50, d7: 25, d30: null }
    ],
    retention: { d1: pt(24, 13), d7: pt(18, 5), d30: pt(0, 0) },
    studyWeeks: [
      { weekStart: '2026-11-02', activeUsers: 14, medianMinutes: 18.5 }, { weekStart: '2026-11-09', activeUsers: 17, medianMinutes: 21 },
      { weekStart: '2026-11-16', activeUsers: 19, medianMinutes: 24.5 }, { weekStart: '2026-11-23', activeUsers: 21, medianMinutes: 22 }
    ]
  };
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
    level: levelOf(pointsStats(state).total),
    coverage: withProgress ? coverage(state.game.learned + cards.size) : null
  };
}

function collections(state) {
  const { cards } = state;
  const frequency = Object.keys(COLLECTION_NAMES).map((slug) => ({
    slug, name: COLLECTION_NAMES[slug], total: COLLECTION_TOTALS[slug],
    seen: (slug === 'top-1000' ? 640 : 240) + cloze.filter((c) => c.collection === slug && cards.has(c.clozeId)).length,
    learned: COLLECTION_LEARNED_BASE[slug] + cloze.filter((c) => c.collection === slug && mastery(cards.get(c.clozeId)) === 100).length,
    kind: 'frequency', description: null, level: null
  }));
  const grammar = GRAMMAR_TRACKS.map(([tag, name, description, level]) => {
    const own = cloze.filter((c) => c.grammarTag === tag);
    return { slug: `gram-${tag}`, name, total: own.length, seen: own.filter((c) => cards.has(c.clozeId)).length, learned: own.filter((c) => mastery(cards.get(c.clozeId)) === 100).length, kind: 'grammar', description, level };
  }).filter((c) => c.total > 0);
  const mine = state.words.size > 0 ? [myWordsCollection(state)] : [];
  return [...mine, ...frequency, ...grammar];
}

const MY_WORDS = 'mina-ord';
const MY_WORDS_MAX = 500;
const mineClozes = (st) => cloze.filter((c) => !c.grammarTag && st.words.has(c.lemma) && visible(c, st));
function myWordsCollection(st) {
  const own = mineClozes(st);
  return {
    slug: MY_WORDS, name: 'Mina ord', total: own.length, seen: own.filter((c) => st.cards.has(c.clozeId)).length, learned: own.filter((c) => mastery(st.cards.get(c.clozeId)) === 100).length,
    kind: 'personal', description: `${st.words.size} sparade ord. Tränar meningar där just de orden är luckan.`, level: null
  };
}
function wordDto(st, w) {
  const entry = DICT.get(w.lemma.toLowerCase());
  const first = entry?.senses[0];
  return { lemma: w.lemma, form: w.form, partOfSpeech: first?.pos ?? '', glosses: first?.glosses ?? [], savedAt: w.savedAt, sentences: mineClozes(st).filter((c) => c.lemma === w.lemma).length, sourceClozeId: w.sourceClozeId };
}

/** Rätt/nästan/fel för loggrader (ADR 0020): grammatikluckan avgör hur saknad accent räknas. */
const tallyLog = (rows) => tally(rows.map((l) => ({ verdict: l.verdict, grammarGap: !!cloze.find((x) => x.clozeId === l.clozeId)?.grammarTag })));

/** Svagpunkter (GET /stats/grammar): träffsäkerhet per spår de senaste 30 dagarna ur svarsloggen, som servern. Rätt enligt accuracy.mjs (ADR 0020). */
function weakPoints(state) {
  const since = Date.now() - 30 * 864e5;
  const per = new Map();
  for (const l of state.reviewLog) {
    const c = cloze.find((x) => x.clozeId === l.clozeId);
    if (!c?.grammarTag || Date.parse(l.reviewedAt) < since) continue;
    const e = per.get(c.grammarTag) ?? [];
    e.push({ verdict: l.verdict, grammarGap: true });
    per.set(c.grammarTag, e);
  }
  return [...per.entries()].map(([tag, rows]) => [tag, tally(rows)]).filter(([, e]) => e.answers >= GRAMMAR_MIN_ANSWERS)
    .map(([tag, e]) => {
      const t = GRAMMAR_TRACKS.find((x) => x[0] === tag);
      return { tag, collection: `gram-${tag}`, name: t[1], answers: e.answers, correct: e.right, accuracyPct: percent(e.right, e.answers), nearly: e.nearly };
    })
    .sort((a, b) => a.accuracyPct - b.accuracyPct || b.answers - a.answers || (a.tag < b.tag ? -1 : 1));
}

/** Dina vanligaste fel (GET /stats/errors): som servern (ErrorStatsService), ur svarsloggens errorKind. */
const MIN_ERRORS = 10;
function errorStats(state, days) {
  const since = Date.now() - days * 864e5;
  const inWindow = state.reviewLog.filter((l) => Date.parse(l.reviewedAt) >= since);
  const rows = inWindow.filter((l) => l.errorKind);
  const total = rows.length;
  // Samma träffsäkerhet som veckorapporten och svagpunkterna (ADR 0020).
  const t = tallyLog(inWindow);
  const acc = { answers: t.answers, nearly: t.nearly, accuracyPct: percent(t.right, t.answers, MIN_ANSWERS_TO_SHOW) };
  if (total < MIN_ERRORS) return { days, total, minErrors: MIN_ERRORS, enough: false, kinds: [], ...acc };
  const counts = new Map();
  for (const l of rows) counts.set(l.errorKind, (counts.get(l.errorKind) ?? 0) + 1);
  const order = ERROR_KINDS.map((k) => k[0]);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1] || order.indexOf(a[0]) - order.indexOf(b[0])).slice(0, 5);
  const kinds = top.map(([kind, count]) => {
    const meta = ERROR_KINDS.find((k) => k[0] === kind);
    const seen = new Set();
    const examples = [];
    for (const l of [...rows].reverse().filter((x) => x.errorKind === kind && x.answer != null)) {
      if (seen.has(l.clozeId)) continue;
      const c = cloze.find((x) => x.clozeId === l.clozeId);
      if (!c || disabledClozes.has(c.clozeId)) continue;
      seen.add(l.clozeId);
      examples.push({ before: c.before, given: String(l.answer).trim(), expected: c.answer, after: c.after });
      if (examples.length === 3) break;
    }
    return { kind, name: meta[1], description: meta[2], count, sharePct: Math.round(100 * count / total), examples };
  });
  return { days, total, minErrors: MIN_ERRORS, enough: true, kinds, ...acc };
}

// ---------- veckorapporten (E15-07, ADR 0018) ----------
// Som servern (WeekReportService), ur svarsloggen: veckan är måndag–söndag i processens tidszon. Det som servern räknar ur kortens historik
// (nya ord, täckningsändring, rekord) styrs av tester via POST /__mock/game: weekNewWords, weekNewWordSamples, weekCoverageChange, weekRecord.
const pad2 = (n) => String(n).padStart(2, '0');
const localDay = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

function weekReport(state, offset) {
  const g = state.game;
  const now = new Date();
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dayIndex = (midnight.getDay() + 6) % 7;
  const shift = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const monday = shift(midnight, -dayIndex + 7 * offset), next = shift(monday, 7), prev = shift(monday, -7);
  const between = (from, to) => state.reviewLog.filter((l) => { const t = Date.parse(l.reviewedAt); return t >= from.getTime() && t < to.getTime(); });
  const rows = between(monday, next), prevRows = between(prev, monday);
  const thisT = tallyLog(rows), prevT = tallyLog(prevRows);
  const accuracy = (t) => percent(t.right, t.answers, MIN_ANSWERS_TO_SHOW);

  const playedSet = new Set(state.reviewLog.map((l) => localDay(new Date(l.reviewedAt))));
  const todayIso = localDay(now);
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = localDay(shift(monday, i));
    const played = playedSet.has(date);
    return { date, played, saved: !played && (g.shields.savedDays ?? []).includes(date), future: date > todayIso };
  });
  const playedDays = days.filter((d) => d.played).length;
  const inProgress = offset === 0;

  let run = 0;
  for (let d = shift(monday, 6); playedSet.has(localDay(d)); d = shift(d, -1)) run++;
  const streakEnd = inProgress ? g.streak : run;

  const sunday = localDay(shift(monday, 6)), mondayIso = localDay(monday);
  const earned = achievements(state).items.filter((a) => a.earned && a.earnedOn && a.earnedOn >= mondayIso && a.earnedOn <= sunday)
    .map((a) => ({ id: a.id, name: a.name, description: a.description, earnedOn: a.earnedOn }));

  const grammar = inProgress ? weakPoints(state)[0] ?? null : null;
  const errs = inProgress ? errorStats(state, 30) : null;
  const top = errs?.enough ? errs.kinds[0] : null;
  const weakError = top ? { kind: top.kind, name: top.name, count: top.count, sharePct: top.sharePct, total: errs.total } : null;
  const learned = g.learned + state.cards.size;

  return {
    weekStart: mondayIso, weekEnd: sunday, offset, inProgress, hasData: rows.length > 0, days, playedDays, goalDays: state.settings.weeklyDays,
    answers: rows.length, prevAnswers: prevRows.length, accuracyPct: accuracy(thisT), prevAccuracyPct: accuracy(prevT), nearly: thisT.nearly,
    newWords: inProgress ? g.weekNewWords ?? 0 : 0, newWordSamples: inProgress ? (g.weekNewWordSamples ?? []).slice(0, 8) : [],
    coverageChangePp: inProgress ? g.weekCoverageChange ?? 0 : 0, coveragePct: inProgress ? coverage(learned).pct : null,
    streakEnd, bestStreak: Math.max(g.streak, streakEnd), newRecord: inProgress && !!g.weekRecord,
    achievements: earned, weakGrammar: grammar, weakError,
    suggestion: inProgress ? suggestWeek(dayIndex, days[dayIndex].played, playedDays, state.settings.weeklyDays, grammar, weakError) : null
  };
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
function meOf(u) { return { ...publicUser(u), createdAt: new Date(u.createdAt ?? Date.now()).toISOString(), courses: COURSES.map((c) => courseOf(u, c)), activeCourseId: COURSES[0].id, emailVerified: !!u.emailVerifiedAt }; }

// ---------- placeringstest (docs/API.md) ----------
const BANDS = [[1, 500], [501, 1500], [1501, 3000], [3001, 6000], [6001, 12000]];
const bandOf = (rank) => BANDS.findIndex(([a, b]) => rank >= a && rank <= b);
const cefrFor = (v) => (v < 1000 ? 'A1' : v < 2000 ? 'A2' : v < 3500 ? 'B1' : v < 5500 ? 'B2' : v < 9000 ? 'C1' : 'C2');

function placementStart(st) {
  // Osedda meningar, lätt först. Svaret skickas aldrig separat, bara som ett av alternativen.
  const items = cloze.filter((c) => !c.grammarTag && !st.cards.has(c.clozeId) && visible(c, st) && bandOf(c.frequencyRank) >= 0)   // grammatikluckor ingår aldrig i placeringstestet, som på servern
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
  if (scope === 'collection') list = collection === MY_WORDS ? mineClozes(state) : cloze.filter((c) => c.collection === collection);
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
  if (path === '/__mock/support' && req.method === 'POST') {
    const b = await readBody(req);
    if (typeof b?.url === 'string') { if (b.url.trim() && !supportOk(b.url.trim())) return send(400, { error: 'Ogiltig adress.' }); supportCtl.url = b.url.trim(); }
    if (typeof b?.label === 'string') supportCtl.label = b.label.trim();
    if (typeof b?.accountAgeDays === 'number') supportCtl.accountAgeDays = b.accountAgeDays;
    return send(200, { ...supportCtl });
  }
  if (path === '/__mock/push' && req.method === 'POST') {
    const b = await readBody(req);
    if (typeof b?.available === 'boolean') pushCtl.available = b.available;
    return send(200, { ...pushCtl });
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
  if (path === '/__mock/words' && req.method === 'POST') {
    // Sparar de N första orden ur den lilla ordboken för ett konto (Mina ord med en lång lista): { email, count }. count 0 tömmer listan.
    const b = await readBody(req);
    const u = [...users.values()].find((x) => x.email === String(b?.email ?? '').toLowerCase());
    if (!u) return send(404, { error: 'Okänt konto.' });
    u.state.words.clear();
    const n = Math.max(0, Math.min(MY_WORDS_MAX, Number(b?.count ?? 0)));
    [...DICT.values()].slice(0, n).forEach((e, i) => u.state.words.set(e.lemma, { lemma: e.lemma, form: e.lemma, savedAt: iso(new Date(Date.now() - i * 36e5)), sourceClozeId: null }));
    return send(200, { saved: u.state.words.size });
  }
  if (path === '/__mock/grammar' && req.method === 'POST') {
    // Lägger rader i svarsloggen för ett konto så att svagpunkter kan testas utan tio rundor: { email, tag, answers, correct, daysAgo }.
    const b = await readBody(req);
    const u = [...users.values()].find((x) => x.email === String(b?.email ?? '').toLowerCase());
    const target = cloze.find((c) => c.grammarTag === b?.tag);
    if (!u || !target) return send(404, { error: 'Okänt konto eller spår.' });
    for (let i = 0; i < b.answers; i++) {
      u.state.reviewLog.push({ clozeId: target.clozeId, mode: 'choice', rating: i < b.correct ? 3 : 1, verdict: i < b.correct ? 'correct' : 'wrong', answer: null, elapsedMs: 3000, hintUsed: false, wasNew: false, reviewedAt: iso(new Date(Date.now() - (b.daysAgo ?? 0) * 864e5)) });
    }
    return send(200, { logged: b.answers });
  }
  if (path === '/__mock/errors' && req.method === 'POST') {
    // Lägger klassade fel i svarsloggen för ett konto (och ett kort per lucka, som riktiga svar): { email, errors: [{ kind, clozeId, given, count, daysAgo }] }.
    const b = await readBody(req);
    const u = [...users.values()].find((x) => x.email === String(b?.email ?? '').toLowerCase());
    if (!u || !Array.isArray(b.errors)) return send(404, { error: 'Okänt konto.' });
    let logged = 0;
    for (const e of b.errors) {
      const c = cloze.find((x) => x.clozeId === e.clozeId);
      if (!c || !isErrorKind(e.kind)) return send(400, { error: 'Okänd lucka eller felklass.' });
      if (!u.state.cards.has(c.clozeId)) u.state.cards.set(c.clozeId, { due: new Date(Date.now() + 864e5), reps: 1, difficulty: 6, stability: 2, state: 'learning', lapses: 0, lastReview: new Date(), seen: 1 });
      for (let i = 0; i < (e.count ?? 1); i++) {
        u.state.reviewLog.push({ clozeId: c.clozeId, mode: 'type', rating: 1, verdict: 'wrong', answer: e.given ?? 'fel', errorKind: e.kind, elapsedMs: 3000, hintUsed: false, wasNew: false, reviewedAt: iso(new Date(Date.now() - (e.daysAgo ?? 0) * 864e5 + i)) });
        logged++;
      }
    }
    return send(200, { logged });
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
      const u = { id: crypto.randomUUID(), email, password: b.password, displayName: String(b.displayName ?? '').trim() || email.split('@')[0], role: email === ADMIN_EMAIL ? 'admin' : 'user', emailVerifiedAt: null, createdAt: Date.now() - supportCtl.accountAgeDays * 864e5, state: newState() };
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
    { name: 'FrequencyWords (Hermit Dave)', url: 'https://github.com/hermitdave/FrequencyWords', license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/', description: 'Frekvenslista byggd på filmundertexter (OpenSubtitles). Används bara för att rangordna orden efter hur vanliga de är och för att räkna ut hur stor del av vanlig text dina ord täcker; själva listan delas inte vidare.' },
    { name: 'Wiktionary via doozan/spanish_data', url: 'https://github.com/doozan/spanish_data', license: 'CC BY-SA 3.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0/', description: 'Ordbok för ordslagning: grundform, ordklass, genus och engelska översättningar, ur den spansk–engelska Wiktionary-ordboken. Ordboken delas inte som fil, bara som uppslag i appen. Ordet kan slås upp direkt på Wiktionary, som har originalet och dess författare.' },
  ], version: { buildTimeUtc: MOCK_BUILD_TIME, environment: 'Development' },
    content: { ready: true, seeding: false, clozes: 17126 },
    supportUrl: supportCtl.url || null, supportLabel: supportCtl.url ? (supportCtl.label || 'Stötta Hueco') : null });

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
      reviews: st.reviewLog.map(({ errorKind: _k, ...r }) => r),   // felklassen (ADR 0015) är härledd och ingår inte i exporten, som på servern
      notes: [...st.notes].map(([clozeId, n]) => ({ clozeId, text: n.text, updatedAt: n.updatedAt })),
      reports: st.reports.map((r) => ({ clozeId: r.clozeId, reason: r.reason, comment: r.comment, createdAt: r.createdAt, resolved: r.resolved })),
      feedback: st.feedback.map((f) => ({ kind: f.kind, message: f.message, context: JSON.stringify(f.context), createdAt: f.createdAt, handled: f.handled })),
      progress: progressSeries(st, 730).points.map((x) => ({ courseId: 1, ...x })),
      hiddenClozeIds: [...st.hidden.keys()],
      llmUsage: st.explainLog.map((e) => ({ at: iso(new Date(e.at)), kind: 'explain', inputTokens: 120, outputTokens: 180 })),
      placementResults: st.placements,
      words: [...st.words.values()].map((w) => ({ courseId: 1, lemma: w.lemma, form: w.form, savedAt: w.savedAt, sourceClozeId: w.sourceClozeId }))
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

  if (req.method === 'GET' && READ_LIMIT > 0 && READ_PATHS.has(p)) {
    const t = Date.now();
    const w = (user.readWindow = user.readWindow && t - user.readWindow.start < 60000 ? user.readWindow : { start: t, n: 0 });
    if (++w.n > READ_LIMIT) {
      const wait = Math.max(1, Math.ceil((w.start + 60000 - t) / 1000));
      return send(429, { error: `För många anrop. Försök igen om ${wait} sekunder.`, code: 'rate_limited' }, { 'Retry-After': String(wait) });
    }
  }

  // ----- innehåll: kurs -----
  const course = url.searchParams.get('course');
  if (course !== null && !COURSES.some((c) => String(c.id) === course)) return send(404, { error: 'Okänd kurs.' });

  if (req.method === 'GET' && p === '/session') { const [code, out] = session(url, st); return send(code, out); }
  if (req.method === 'GET' && p === '/stats') return send(200, stats(st, url.searchParams.get('progress') === 'true'));
  if (req.method === 'GET' && p === '/lookup') {
    // 60 uppslag per minut och användare, som servern (MOCK_LOOKUP_LIMIT för att prova gränsen).
    const now = Date.now();
    const w = (user.lookupWindow = user.lookupWindow && now - user.lookupWindow.start < 60000 ? user.lookupWindow : { start: now, n: 0 });
    if (++w.n > LOOKUP_LIMIT) {
      const wait = Math.max(1, Math.ceil((w.start + 60000 - now) / 1000));
      return send(429, { error: `För många anrop. Försök igen om ${wait} sekunder.`, code: 'rate_limited' }, { 'Retry-After': String(wait) });
    }
    const [code, out] = lookup(url.searchParams.get('word'), url.searchParams.get('start') === 'true');
    return send(code, out);
  }
  // Mina ord (ADR 0014)
  if (req.method === 'GET' && p === '/me/words') {
    return send(200, { words: [...st.words.values()].sort((a, b) => b.savedAt.localeCompare(a.savedAt) || a.lemma.localeCompare(b.lemma)).map((w) => wordDto(st, w)), max: MY_WORDS_MAX });
  }
  const wordPath = /^\/me\/words\/([^/]+)$/.exec(p);
  if (req.method === 'PUT' && wordPath) {
    const [code, found] = lookup(decodeURIComponent(wordPath[1]));
    if (code !== 200) return send(code, found);
    if (found.kind !== 'entry') return send(404, { error: 'Ordet finns inte i ordboken.', code: 'unknown_word' });   // som servern: bara riktiga ordboksord kan sparas
    const existing = st.words.get(found.lemma);
    if (!existing) {
      if (st.words.size >= MY_WORDS_MAX) return send(409, { error: `Du kan spara högst ${MY_WORDS_MAX} ord. Ta bort några först.`, code: 'words_limit' });
      const src = Number(url.searchParams.get('clozeId'));
      st.words.set(found.lemma, { lemma: found.lemma, form: found.word, savedAt: iso(new Date()), sourceClozeId: cloze.some((c) => c.clozeId === src) ? src : null });
    }
    return send(200, wordDto(st, st.words.get(found.lemma)));
  }
  if (req.method === 'DELETE' && wordPath) {
    const k = decodeURIComponent(wordPath[1]).normalize('NFC');
    st.words.delete(k); st.words.delete(k.toLowerCase());
    return send(204);
  }
  if (req.method === 'GET' && p === '/me/achievements') return send(200, achievements(st));
  if (req.method === 'GET' && p === '/collections') return send(200, collections(st));
  if (req.method === 'GET' && p === '/stats/grammar') return send(200, weakPoints(st));
  if (req.method === 'GET' && p === '/stats/progress') {
    const d = url.searchParams.get('days');
    const days = d === null ? 90 : Number(d);
    if (!Number.isInteger(days) || days < 1 || days > 730) return send(400, { error: 'days måste vara 1-730.' });
    return send(200, progressSeries(st, days));
  }
  if (req.method === 'GET' && p === '/stats/week') {
    const o = url.searchParams.get('offset');
    if (o !== null && o !== '0' && o !== '-1' && o !== '-2') return send(400, { error: 'offset måste vara 0, -1 eller -2.' });
    return send(200, weekReport(st, Number(o ?? 0)));
  }
  // Böj verbet (ADR 0017): ingen skrivning, så ingen state utöver svagpunkterna.
  if (req.method === 'GET' && p === '/conjugation') { const [status, body] = conjugationSet(url.searchParams, weakPoints(st)); return send(status, body); }
  if (req.method === 'GET' && p === '/stats/errors') {
    const d = url.searchParams.get('days');
    if (d !== null && d !== '30' && d !== '90') return send(400, { error: 'days måste vara 30 eller 90.' });
    return send(200, errorStats(st, Number(d ?? 30)));
  }
  if (req.method === 'GET' && p === '/settings') return send(200, st.settings);

  // ----- påminnelser och push (ADR 0013) -----
  const reminderDto = () => ({
    enabled: st.reminder.enabled, time: `${String(Math.floor(st.reminder.minute / 60)).padStart(2, '0')}:${String(st.reminder.minute % 60).padStart(2, '0')}`,
    timeZone: st.settings.timeZone, pausedUntil: st.reminder.pausedUntil, pushAvailable: pushCtl.available,
    vapidPublicKey: pushCtl.available ? pushCtl.publicKey : null, devices: st.pushSubs.size
  });
  const pushOff = () => send(409, { error: 'Påminnelser är inte påslagna på servern.', code: 'push_unavailable' });
  if (req.method === 'GET' && p === '/reminders') return send(200, reminderDto());
  if (req.method === 'PUT' && p === '/reminders') {
    if (!pushCtl.available) return pushOff();
    const b = await readBody(req);
    const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(b?.time ?? '');
    if (!m) return send(400, { error: 'time måste anges som HH:mm.' });
    let paused = null;
    if (b.pausedUntil) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(b.pausedUntil) || Number.isNaN(Date.parse(b.pausedUntil))) return send(400, { error: 'pausedUntil måste vara ÅÅÅÅ-MM-DD.' });
      if (Date.parse(b.pausedUntil) > Date.now() + 365 * 864e5) return send(400, { error: 'pausedUntil får vara högst 365 dagar framåt.' });
      if (Date.parse(b.pausedUntil) >= new Date().setUTCHours(0, 0, 0, 0)) paused = b.pausedUntil;
    }
    st.reminder = { enabled: !!b.enabled, minute: Number(m[1]) * 60 + Number(m[2]), pausedUntil: paused };
    return send(200, reminderDto());
  }
  if (req.method === 'PUT' && p === '/push/subscription') {
    if (!pushCtl.available) return pushOff();
    const b = await readBody(req);
    const kind = b?.kind ?? 'webpush';
    if (!['webpush', 'apns', 'fcm'].includes(kind)) return send(400, { error: 'kind måste vara webpush, apns eller fcm.' });
    if (typeof b?.endpoint !== 'string' || !b.endpoint.trim() || b.endpoint.length > 2000) return send(400, { error: 'endpoint saknas eller är för lång.' });
    if (kind === 'webpush') {
      if (!b.endpoint.startsWith('https://')) return send(400, { error: 'endpoint måste vara en https-adress.' });
      if (!b.p256dh || !b.auth) return send(400, { error: 'p256dh och auth krävs för webbpush.' });
    }
    st.pushSubs.set(b.endpoint.trim(), { kind });
    return send(204);
  }
  if (req.method === 'POST' && p === '/push/unsubscribe') {
    const b = await readBody(req);
    if (typeof b?.endpoint === 'string') st.pushSubs.delete(b.endpoint);
    return send(204);
  }

  if (req.method === 'PUT' && p === '/settings') {
    const b = await readBody(req);
    if (!b || typeof b.newPerDay !== 'number' || b.newPerDay < 0) return send(400, { error: 'Ogiltiga inställningar.' });
    // Som servern: utelämnade rundfält blir 10 respektive 50. roundSize 5–50, maxReviewsPerRound 0–50.
    const roundSize = b.roundSize ?? 10, maxReviewsPerRound = b.maxReviewsPerRound ?? 50;
    if (!Number.isInteger(roundSize) || roundSize < 5 || roundSize > 50) return send(400, { error: 'roundSize måste vara 5–50.' });
    if (!Number.isInteger(maxReviewsPerRound) || maxReviewsPerRound < 0 || maxReviewsPerRound > 50) return send(400, { error: 'maxReviewsPerRound måste vara 0–50.' });
    const dailyGoalPoints = b.dailyGoalPoints ?? 100;   // utelämnat blir 100, som servern
    if (!Number.isInteger(dailyGoalPoints) || dailyGoalPoints < 0 || dailyGoalPoints > 10000) return send(400, { error: 'dailyGoalPoints måste vara 0–10 000.' });
    const weeklyDays = b.weeklyDays ?? st.settings.weeklyDays;   // utelämnat lämnar värdet oförändrat, som servern
    if (!Number.isInteger(weeklyDays) || weeklyDays < 1 || weeklyDays > 7) return send(400, { error: 'weeklyDays måste vara 1–7.' });
    if (b.accents != null && !['forgiving', 'strict'].includes(b.accents)) return send(400, { error: 'accents måste vara forgiving eller strict.' });
    // Mål och plan (ADR 0024): utelämnat lämnar värdet oförändrat; tom sträng respektive 0 rensar.
    if (b.goalTheme != null && b.goalTheme !== '' && !['resa', 'jobb', 'vanner', 'skoj'].includes(b.goalTheme)) return send(400, { error: 'goalTheme måste vara resa, jobb, vanner eller skoj.' });
    if (b.dailyMinutes != null && ![0, 5, 10, 20].includes(b.dailyMinutes)) return send(400, { error: 'dailyMinutes måste vara 5, 10 eller 20.' });
    if (b.dialect != null && b.dialect !== '' && !['es-ES', 'es-MX', 'es-AR'].includes(b.dialect)) return send(400, { error: 'dialect måste vara es-ES, es-MX eller es-AR.' });
    const dialect = b.dialect == null ? st.settings.dialect : (b.dialect === '' ? null : b.dialect);
    const goalTheme = b.goalTheme == null ? st.settings.goalTheme : (b.goalTheme === '' ? null : b.goalTheme);
    const dailyMinutes = b.dailyMinutes == null ? st.settings.dailyMinutes : (b.dailyMinutes === 0 ? null : b.dailyMinutes);
    st.settings = { ...st.settings, ...b, accents: b.accents ?? st.settings.accents, roundSize, maxReviewsPerRound, dailyGoalPoints, weeklyDays, goalTheme, dailyMinutes, dialect }; return send(200, st.settings);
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

  // ----- ge feedback (som FeedbackService: sort, längd, inga kontrolltecken eller HTML, 10 per timme, sammanhanget byggs rent) -----
  if (req.method === 'POST' && p === '/feedback') {
    const b = await readBody(req);
    if (!FEEDBACK_KINDS.includes(b?.kind)) return send(400, { error: `kind måste vara någon av: ${FEEDBACK_KINDS.join(', ')}.`, code: 'invalid_kind' });
    const message = String(b?.message ?? '').trim();
    if (!message) return send(400, { error: 'Skriv något först.', code: 'empty' });
    if (message.length > 2000) return send(400, { error: 'Meddelandet får vara högst 2000 tecken.', code: 'too_long' });
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(message)) return send(400, { error: 'Texten innehåller ett tecken som inte går att hantera.', code: 'invalid_text' });
    if (/<\s*\/?\s*[a-zA-Z!?]/.test(message)) return send(400, { error: 'Skriv vanlig text, utan HTML-taggar.', code: 'no_html' });
    const hourAgo = Date.now() - 36e5;
    const recent = st.feedback.filter((f) => Date.parse(f.createdAt) >= hourAgo);
    if (recent.length >= 10) {
      const wait = Math.max(1, Math.ceil((Date.parse(recent[0].createdAt) + 36e5 - Date.now()) / 1000));
      return send(429, { error: `För många anrop. Försök igen om ${wait} sekunder.`, code: 'rate_limited' }, { 'Retry-After': String(wait) });
    }
    const route = typeof b.route === 'string' ? b.route.split(/[?#]/)[0] : '';
    const ua = String(req.headers['user-agent'] ?? '');
    const os = /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Macintosh|Mac OS X/.test(ua) ? 'macOS' : /Linux|X11/.test(ua) ? 'Linux' : 'okänd enhet';
    const browser = /Edg\/|EdgA\/|EdgiOS\//.test(ua) ? 'Edge' : /Firefox\/|FxiOS\//.test(ua) ? 'Firefox' : /Chrome\/|CriOS\//.test(ua) ? 'Chrome' : /Safari\/|AppleWebKit/.test(ua) ? 'Safari' : 'okänd webbläsare';
    const context = {};
    if (/^\/[A-Za-z0-9/_\-.:]{0,119}$/.test(route)) context.route = route;
    if (typeof b.build === 'string' && /^[A-Za-z0-9._-]{1,40}$/.test(b.build)) context.build = b.build;
    context.device = `${os} ${browser}`;
    if (Number.isInteger(b.clozeId) && cloze.some((c) => c.clozeId === b.clozeId)) context.clozeId = b.clozeId;
    const word = typeof b.word === 'string' ? b.word.trim() : '';
    if (word && word.length <= 60) context.word = word;
    feedbackSeq += 1;
    st.feedback.push({ id: feedbackSeq, userId: user.id, from: user.displayName, kind: b.kind, message, context, createdAt: iso(new Date()), handled: false, handledAt: null });
    return send(204);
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
      if (b.reason === 'alternative-answer') {
        // "Mitt svar borde ha godkänts": kommentaren är svaret, ett enda ord, inte målordet. Döljer inte meningen. En rapport per användare, lucka och svar.
        const target = cloze.find((c) => c.clozeId === id).answer;
        const ws = wordsOf(comment);
        if (!comment) return send(400, { error: 'Svaret saknas.' });
        if (ws.length !== 1) return send(400, { error: 'Ett alternativ ska vara ett enda ord.' });
        const form = norm(ws[0]);
        if (strip(form) === strip(norm(target))) return send(400, { error: 'Det är redan målordet (eller målordet med fel accent).' });
        if (alternativesOf(id).includes(form) || st.reports.some((r) => r.clozeId === id && r.reason === b.reason && r.comment === form)) return send(204);
        st.reports.push({ clozeId: id, reason: b.reason, comment: form, createdAt: iso(new Date()), resolved: false });
        return send(204);
      }
      st.reports.push({ clozeId: id, reason: b.reason, comment: comment || null, createdAt: iso(new Date()), resolved: false });
      if (b.reason === 'unknown-word') return send(204);   // ordet saknas i ordboken (ADR 0023): meningen döljs inte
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
    if (req.method === 'GET' && p === '/admin/metrics') return send(200, adminMetrics(users.size));
    if (req.method === 'GET' && p === '/admin/feedback') {
      const kind = url.searchParams.get('kind');
      if (kind && !FEEDBACK_KINDS.includes(kind)) return send(400, { error: `kind måste vara någon av: ${FEEDBACK_KINDS.join(', ')}.` });
      const handled = url.searchParams.get('handled') === 'true';
      const page = Math.max(1, Number(url.searchParams.get('page') ?? 1) || 1);
      const pageSize = Math.min(50, Math.max(1, Number(url.searchParams.get('pageSize') ?? 20) || 20));
      const all = [...users.values()].flatMap((u) => u.state.feedback);
      const rows = all.filter((f) => f.handled === handled && (!kind || f.kind === kind)).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id);
      const items = rows.slice((page - 1) * pageSize, page * pageSize).map((f) => ({
        id: f.id, createdAt: f.createdAt, kind: f.kind, message: f.message,
        context: { route: f.context.route ?? null, build: f.context.build ?? null, device: f.context.device ?? null, clozeId: f.context.clozeId ?? null, word: f.context.word ?? null },
        from: f.from, handled: f.handled, handledAt: f.handledAt
      }));
      return send(200, { items, total: rows.length, page, pageSize, unhandled: all.filter((f) => !f.handled).length });
    }
    const afb = /^\/admin\/feedback\/(\d+)\/handled$/.exec(p);
    if (afb && req.method === 'POST') {
      const f = [...users.values()].flatMap((u) => u.state.feedback).find((x) => x.id === Number(afb[1]));
      if (!f) return send(404, { error: 'Feedbacken finns inte.' });
      if (!f.handled) { f.handled = true; f.handledAt = iso(new Date()); }
      return send(204);
    }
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
          reports: rs.length, reasons, comments: rs.filter((r) => r.reason !== 'alternative-answer').map((r) => r.comment).filter(Boolean).slice(0, 3), latestAt: rs.map((r) => r.createdAt).sort().at(-1),
          suggestions: [...rs.filter((r) => r.reason === 'alternative-answer' && r.comment).reduce((m, r) => m.set(r.comment, (m.get(r.comment) ?? 0) + 1), new Map())]
            .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 10).map(([answer, reports]) => ({ answer, reports })),
          alternatives: alternativesOf(clozeId).sort()
        };
      });
      return send(200, out.sort((a, b) => b.reports - a.reports));
    }
    const ar = /^\/admin\/reports\/(\d+)\/resolve$/.exec(p);
    if (req.method === 'POST' && ar) {
      for (const u of users.values()) for (const r of u.state.reports) if (r.clozeId === Number(ar[1])) r.resolved = true;
      return send(204);
    }
    const aa = /^\/admin\/clozes\/(\d+)\/alternatives(?:\/([^/]+))?$/.exec(p);
    if (aa && (req.method === 'POST' || req.method === 'DELETE')) {
      const id = Number(aa[1]);
      const c = cloze.find((x) => x.clozeId === id);
      if (!c) return send(404, { error: 'Meningen finns inte.' });
      if (req.method === 'DELETE') {
        const form = norm(decodeURIComponent(aa[2] ?? ''));
        return alternatives.get(id)?.delete(form) ? send(204) : send(404, { error: 'Alternativet finns inte.' });
      }
      const b = await readBody(req);
      const ws = wordsOf(String(b?.answer ?? ''));
      if (ws.length !== 1) return send(400, { error: ws.length === 0 ? 'Svaret saknas.' : 'Ett alternativ ska vara ett enda ord.' });
      const form = norm(ws[0]);
      if (strip(form) === strip(norm(c.answer))) return send(400, { error: 'Det är redan målordet (eller målordet med fel accent).' });
      if (!alternatives.has(id)) alternatives.set(id, new Set());
      alternatives.get(id).add(form);
      c.distractors = c.distractors.filter((d) => norm(d) !== form);   // ett alternativ är aldrig en distraktor
      for (const u of users.values()) for (const r of u.state.reports) if (r.clozeId === id && r.reason === 'alternative-answer' && r.comment === form) r.resolved = true;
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
