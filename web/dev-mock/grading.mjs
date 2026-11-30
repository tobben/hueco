// Rättningen i mocken: samma regler som servern (src/Cloze.Core/Grading) och klienten (src/lib/grading.ts).
// Egen modul så att src/mock-grading.test.ts kan köra tests/shared/grading-cases.json mot den: mocken får inte glida från servern.
// Ren node, inga beroenden.

export const norm = (s) => s.normalize('NFC').trim().toLowerCase();
export const strip = (s) => {
  let out = '';
  for (const ch of s.normalize('NFD')) {
    if (/\p{Mn}/u.test(ch)) { if (ch === '\u0303' && /[nN]$/.test(out)) out += ch; continue; }   // behåll ñ
    out += ch;
  }
  return out.normalize('NFC');
};

/** Damerau-Levenshtein (optimal string alignment): en förväxlad grannbokstav är ETT fel. */
export function dl(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const d = Array.from({ length: a.length + 1 }, (_, i) => { const r = new Array(b.length + 1).fill(0); r[0] = i; return r; });
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}
/** Ord som på servern: bokstäver och siffror, med enstaka bindestreck/apostrof inuti. Skiljetecken räknas inte. */
export const wordsOf = (t) => (t && t.trim() ? t.normalize('NFC').match(/[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*/gu) ?? [] : []);

/** ≤ 3 bokstäver: inget fel; 4–7: ett; ≥ 8: två. */
export const maxTypos = (len) => (len <= 3 ? 0 : len <= 7 ? 1 : 2);
/** Accentpar där accenten byter betydelse (orden utan accent). Samma lista som AccentPairs på servern. */
const PAIR_BASES = new Set(['esta', 'si', 'el', 'tu', 'mas', 'solo', 'se', 'de', 'te', 'mi', 'aun']);
export const isMeaningPair = (w) => PAIR_BASES.has(strip(norm(w)));

const plain = (verdict) => ({ verdict, lenient: false, meaningChanged: false, alternative: null });

/** ctx: { accents: 'forgiving'|'strict', known: Set<string>, alternatives: string[], accentsMatter: boolean (grammatiklucka) } */
export function gradeWord(a0, c0, ctx = {}) {
  const a = norm(a0), c = norm(c0);
  if (a === c) return plain('correct');
  if (strip(a) === strip(c)) {
    const meaningChanged = ctx.accentsMatter === true || isMeaningPair(c);
    return { verdict: 'accent', lenient: !meaningChanged && (ctx.accents ?? 'forgiving') === 'forgiving', meaningChanged, alternative: null };
  }
  if ((ctx.alternatives ?? []).some((x) => norm(x) === a)) return { verdict: 'alternative', lenient: false, meaningChanged: false, alternative: a };
  const max = maxTypos(strip(c).length);
  if (max > 0 && dl(strip(a), strip(c)) <= max && !(ctx.known && ctx.known.has(a))) return plain('almost');
  return plain('wrong');
}

/** Översätt (E14-06): bara målordet som helt ord i meningen avgör. */
const MIN_WORDS_DIVISOR = 2;   // som AnswerChecker.MinWordsDivisor på servern
const distinctCount = (t) => new Set(wordsOf(t).map((w) => strip(norm(w)))).size;
const minWords = (ref) => { const n = distinctCount(ref); return Math.min(n, Math.ceil(n / MIN_WORDS_DIVISOR)); };
const ORDER = ['correct', 'accent', 'alternative', 'almost', 'wrong'];
const better = (a, b) => ORDER.indexOf(a.verdict) < ORDER.indexOf(b.verdict) || (a.verdict === b.verdict && a.verdict === 'accent' && a.lenient && !b.lenient);

function gradeTarget(answer, correct, ctx) {
  if (answer == null || answer.trim() === '') return plain('shown');
  const t = wordsOf(correct), w = wordsOf(answer);
  if (t.length === 0 || w.length < t.length) return plain('wrong');
  let best = plain('wrong');
  for (let i = 0; i + t.length <= w.length; i++) {
    const g = gradeWord(w.slice(i, i + t.length).join(' '), t.join(' '), ctx);
    if (better(g, best)) best = g;
    if (best.verdict === 'correct') break;
  }
  return best;
}
export function gradeTranslation(answer, correct, reference, ctx) {
  const v = gradeTarget(answer, correct, ctx);
  // Bara målordet räcker inte: det ska vara en mening. För kort svar blir det högst almost.
  return ['correct', 'accent', 'alternative'].includes(v.verdict) && reference != null && distinctCount(answer) < minWords(reference) ? plain('almost') : v;
}

/**
 * Diktamen (E14-05): hela meningen ordvis mot referensen, som AnswerChecker.CheckDictation på servern. Orden paras ihop med längsta gemensamma
 * delföljd (accent- och skiftlägesokänsligt). correct = alla exakta och inga extra; accent = alla rätta, minst en med fel accent;
 * almost = minst 80 % av det större antalet ord; annars wrong; tomt = shown. Returnerar också målordets utfall (för betyget)
 * och om accenten är ett betydelsepar.
 */
export function gradeDictation(answer, reference, targetStart, targetLength, accents = 'forgiving') {
  const r = wordsOf(reference), g = wordsOf(answer);
  const n = r.length, m = g.length;
  if (answer == null || answer.trim() === '') return { verdict: 'shown', refWords: n, target: null, lenient: false, meaningChanged: false };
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
  const meaningChanged = r.some((w, k) => match[k] === 'accent' && isMeaningPair(w));
  return { verdict, refWords: n, target, meaningChanged, lenient: verdict === 'accent' && !meaningChanged && accents === 'forgiving' };
}

/** Skriv/Lyssna/Översätt/Flerval. Flerval släpper bara igenom exakt träff. */
export function grade(answer, correct, mode, reference, ctx = {}) {
  if (mode === 'translate') return gradeTranslation(answer, correct, reference, ctx);
  if (answer == null || answer.trim() === '') return plain('shown');
  if (mode === 'choice') return plain(norm(answer) === norm(correct) ? 'correct' : 'wrong');
  return gradeWord(answer, correct, ctx);
}

/**
 * Tabellen verdict × tid × ledtråd → betyg (RatingDeriver.Derive). Översätt och Diktamen skalar tiden med antalet ord.
 * `lenient`: accenten förlåts (räknas som rätt, aldrig Easy).
 */
export function rate(v, mode, ms, hint, words = 1, lenient = false) {
  if (v === 'wrong' || v === 'shown') return 'again';
  if (v === 'almost') return 'hard';
  if (v === 'accent' && !lenient) return 'hard';
  const scales = mode === 'translate' || mode === 'dictate';
  const extra = scales ? Math.max(0, words - 1) : 0;
  const slow = 15000 + (scales ? 4000 : 0) * extra, fast = 4000 + (scales ? 1500 : 0) * extra;
  if (hint || ms > slow) return 'hard';
  return mode !== 'choice' && v === 'correct' && ms < fast ? 'easy' : 'good';
}

/** Kända ord som liknar `answer` men är andra ord (CardDto.confusable): inom stavfelsmarginalen, utan samma ord med annan accent. */
export function confusableFor(answer, known) {
  const e = norm(answer), ep = strip(e), max = maxTypos(ep.length);
  if (max === 0) return [];
  return [...known].filter((w) => strip(w) !== ep && dl(strip(w), ep) <= max).sort().slice(0, 60);
}

// ----- felklasser (ADR 0015): samma regler som src/Cloze.Core/Grading/ErrorClassifier.cs; delade fall i tests/shared/error-cases.json -----

/** Slug, namn och förklaring, i samma ordning som ErrorKinds.All på servern. */
export const ERROR_KINDS = [
  ['accent', 'Accent', 'Rätt ord, men accenten saknas eller är fel (está/esta, habló/hablo).'],
  ['typo', 'Stavfel', 'Nästan rätt ord: en bokstav för mycket, för lite eller ombytt.'],
  ['tense', 'Fel tempus eller modus', 'Rätt verb men en annan tid eller sätt (hablaba i stället för habló).'],
  ['person', 'Fel person eller tal', 'Rätt verb och tempus men en annan person (hablo i stället för habla).'],
  ['inflection', 'Fel böjning av rätt ord', 'Samma ord i en annan form, till exempel singular för plural eller en annan genus.'],
  ['ser-estar', 'Ser eller estar', 'Ser i stället för estar, eller tvärtom.'],
  ['por-para', 'Por eller para', 'Por i stället för para, eller tvärtom.'],
  ['other-word', 'Ett annat ord', 'Ett riktigt spanskt ord, men ett annat än det som passar.'],
  ['wrong', 'Helt fel', 'Svaret liknar inte något ord som passar.']
];
export const isErrorKind = (k) => typeof k === 'string' && ERROR_KINDS.some((e) => e[0] === k);

const parseMorph = (m) => Object.fromEntries((m ?? '').split('|').map((p) => { const i = p.indexOf('='); return i > 0 ? [p.slice(0, i), p.slice(i + 1)] : null; }).filter(Boolean));

/** Annat tempus/modus/verbform = 'tense'; annars annan person eller annat tal = 'person'; annars (eller saknad böjning) null. */
export function compareMorph(expected, given) {
  if (!expected || !given) return null;
  const e = parseMorph(expected), g = parseMorph(given);
  for (const k of ['VerbForm', 'Mood', 'Tense']) if ((e[k] ?? '') !== (g[k] ?? '')) return 'tense';
  const ep = e.Person ?? '', gp = g.Person ?? '';
  if (ep && gp && !ep.split('/').some((x) => gp.split('/').includes(x))) return 'person';
  if ((e.Number ?? '') && (g.Number ?? '') && e.Number !== g.Number) return 'person';
  return null;
}

/**
 * facts: { lemma, morph, grammarTag, givenKnown: boolean, forms: [{ lemma, morph }] }. Översätt och Diktamen klassificeras inte;
 * rätt, alternativ och "visa svaret" är inga fel.
 */
export function classifyError(mode, verdict, given, expected, facts = {}) {
  if (mode === 'translate' || mode === 'dictate') return null;
  if (verdict === 'accent') return 'accent';
  if (verdict === 'almost') return 'typo';
  if (verdict !== 'wrong' || !given || !given.trim()) return null;
  const g = norm(given), gPlain = strip(g);
  if (facts.grammarTag === 'por-para' && (gPlain === 'por' || gPlain === 'para') && gPlain !== strip(norm(expected))) return 'por-para';
  const forms = facts.forms ?? [];
  if (facts.lemma && forms.length > 0) {
    const same = forms.filter((f) => f.lemma === facts.lemma);
    if (same.length > 0) return same.map((f) => compareMorph(facts.morph, f.morph)).find((k) => k) ?? 'inflection';
    if (facts.grammarTag === 'ser-estar' && forms.some((f) => f.lemma === 'ser' || f.lemma === 'estar')) return 'ser-estar';
  }
  return facts.givenKnown || forms.length > 0 ? 'other-word' : 'wrong';
}
