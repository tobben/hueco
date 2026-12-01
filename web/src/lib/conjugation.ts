/**
 * Böj verbet (E15-06, ADR 0017): rättning, felmeddelanden och det klienten minns. Ren logik utan React, så att den testas i vitest.
 *
 * Servern ger kort med facit (`answer`) och de andra bekräftade formerna av verbet (`otherForms`); rättningen görs här, med accent som krav
 * (som i grammatikspåren). Inget skickas tillbaka: en träning här skapar inga FSRS-kort och inga loggrader (ADR 0017), så det som gick bra eller
 * dåligt minns bara den här enheten, per användare.
 */
import { kv } from '../platform';
import { damerauLevenshtein, normalize, stripAccents } from './grading';
import type { ConjugationForm, ConjugationItem } from './types';

/** Tempusen i standardordning (samma som servern) och deras namn. Servern skickar `tenseName` på varje kort; detta är för former av andra tempus i rättningen. */
export const TENSE_NAMES: Readonly<Record<string, string>> = {
  presens: 'Presente',
  preteritum: 'Pretérito indefinido',
  imperfekt: 'Pretérito imperfecto',
  futurum: 'Futuro simple',
  konditionalis: 'Condicional',
  'presens-konjunktiv': 'Presente de subjuntivo',
  participio: 'Participio',
  gerundio: 'Gerundio',
};

export const tenseName = (tense: string): string => TENSE_NAMES[tense] ?? tense;

/** Personen på spanska och svenska. `es` är pronomenet man skulle säga, `sv` är vad det betyder. */
export const PERSONS: Readonly<Record<string, { es: string; sv: string; label: string }>> = {
  '1s': { es: 'yo', sv: 'jag', label: '1:a person singular' },
  '2s': { es: 'tú', sv: 'du', label: '2:a person singular' },
  '3s': { es: 'él / ella / usted', sv: 'han / hon', label: '3:e person singular' },
  '1p': { es: 'nosotros', sv: 'vi', label: '1:a person plural' },
  '2p': { es: 'vosotros', sv: 'ni', label: '2:a person plural' },
  '3p': { es: 'ellos / ellas / ustedes', sv: 'de', label: '3:e person plural' },
};

/** "3:e person singular", eller null för participio och gerundio. */
export const personLabel = (person: string | null): string | null => (person ? PERSONS[person]?.label ?? null : null);

/** Det som visas som uppgift: tempus och person som text för skärmläsare och tester ("Pretérito indefinido, 3:e person singular"). */
export function taskText(item: Pick<ConjugationItem, 'tenseName' | 'person'>): string {
  const p = personLabel(item.person);
  return p ? `${item.tenseName}, ${p}` : item.tenseName;
}

/** Hur en form beskrivs i rättningen: "imperfekt, 1:a person singular". */
function formDescription(f: ConjugationForm): string {
  const p = personLabel(f.person);
  return p ? `${tenseName(f.tense)}, ${p}` : tenseName(f.tense);
}

export type FormVerdict = 'correct' | 'accent' | 'other-form' | 'typo' | 'wrong' | 'shown';

export interface FormCheck {
  verdict: FormVerdict;
  given: string;
  answer: string;
  /** Förklaringen på svenska: vad som skilde och vad rätt form är. Tom vid rätt svar. */
  message: string;
  /** Om svaret var en annan känd form av verbet: vilken. */
  otherForm?: ConjugationForm;
}

const norm = (s: string) => normalize(s).trim();

/** Längden på gemensam början (i tecken, med accent). */
function commonPrefix(a: string, b: string): number {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}

/** Var två former skiljer sig, i en mening: "bokstav 4 ska vara é (du skrev e)", "en bokstav saknas" och så vidare. Null om formerna är lika. */
export function describeDiff(given: string, answer: string): string | null {
  const g = [...given], a = [...answer];
  if (given === answer) return null;
  if (g.length === a.length) {
    const at = g.findIndex((c, i) => c !== a[i]);
    const diffs = g.filter((c, i) => c !== a[i]).length;
    if (diffs === 1) return `bokstav ${at + 1} ska vara ${a[at]} (du skrev ${g[at]})`;
    // Två ombytta grannar är ett vanligt tryckfel.
    if (diffs === 2 && g[at] === a[at + 1] && g[at + 1] === a[at]) return `bokstav ${at + 1} och ${at + 2} är ombytta`;
    return 'flera bokstäver skiljer sig';
  }
  if (g.length === a.length - 1 && damerauLevenshtein(given, answer) === 1) return 'en bokstav saknas';
  if (g.length === a.length + 1 && damerauLevenshtein(given, answer) === 1) return 'en bokstav är för mycket';
  return `formen har ${a.length} bokstäver, du skrev ${g.length}`;
}

/** Tolerans för "nästan": ett tecken för korta former, två för långa. Samma rättning ger fortfarande ett fel; det styr bara hur förklaringen formuleras. */
const typoLimit = (len: number) => (len >= 9 ? 2 : 1);

/**
 * Rättar ett svar. Exakt form med rätt accent krävs: allt annat är fel (som i grammatikspåren, ADR 0011). Förklaringen skiljer fyra fall åt, så att man
 * ser *vad* som var fel: en annan känd form av verbet (fel tempus eller person), rätt bokstäver men fel accent, ett tryckfel, eller en helt annan form.
 */
export function checkForm(given: string | null | undefined, item: Pick<ConjugationItem, 'answer' | 'otherForms' | 'tenseName' | 'person'>): FormCheck {
  const answer = norm(item.answer);
  if (given == null) return { verdict: 'shown', given: '', answer, message: `Rätt form: ${answer}.` };
  const g = norm(given).toLocaleLowerCase('es');
  if (g === answer) return { verdict: 'correct', given: g, answer, message: '' };
  if (g === '') return { verdict: 'wrong', given: g, answer, message: `Du skrev inget. Rätt form: ${answer}.` };

  // En annan känd form av samma verb (hablo i stället för habló): fel tempus eller fel person, inte ett stavfel.
  const other = item.otherForms.find((f) => norm(f.form) === g);
  if (other) {
    return {
      verdict: 'other-form', given: g, answer, otherForm: other,
      message: `${g} är ${formDescription(other)}. Här ska det vara ${taskText(item)}: ${answer}.`,
    };
  }
  if (stripAccents(g) === stripAccents(answer)) {
    return { verdict: 'accent', given: g, answer, message: `Accenten avgör formen. Rätt är ${answer}, du skrev ${g}.` };
  }
  const distance = damerauLevenshtein(stripAccents(g), stripAccents(answer));
  if (distance <= typoLimit([...answer].length)) {
    const why = describeDiff(g, answer);
    return { verdict: 'typo', given: g, answer, message: `Nästan rätt${why ? `: ${why}` : ''}. Rätt form: ${answer}.` };
  }
  const prefix = commonPrefix(g, answer);
  const hint = prefix >= 2 && prefix < [...answer].length ? ` Början stämmer (${answer.slice(0, prefix)}), ändelsen ska vara ${answer.slice(prefix)}.` : '';
  return { verdict: 'wrong', given: g, answer, message: `Rätt form: ${answer}.${hint}` };
}

// ---------------------------------------------------------------------------------------------------------------- det enheten minns

const KEY = 'hueco.conj';
/** Så många kort minns enheten som mest (de senaste). */
export const MAX_REMEMBERED = 400;
/** Nyligen rätt = rätt de senaste så här många dagar. Servern tar sådana kort sist. */
export const SKIP_DAYS = 14;
/** Nyligen fel = fel de senaste så här många dagar. Servern tar sådana kort först (högst hälften av rundan). */
export const RETRY_DAYS = 3;
export const MAX_SKIP = 150;
export const MAX_RETRY = 10;
const DAY = 86_400_000;

export interface Remembered { ok: boolean; at: number }
export type Progress = Record<string, Remembered>;

const progressKey = (userId: string) => `${KEY}:${userId}`;

export function loadProgress(userId: string | undefined): Progress {
  if (!userId) return {};
  try {
    const raw = kv.get(progressKey(userId));
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Progress = {};
    for (const [id, v] of Object.entries(parsed as Record<string, unknown>)) {
      const r = v as Partial<Remembered> | null;
      if (r && typeof r.ok === 'boolean' && typeof r.at === 'number' && Number.isFinite(r.at)) out[id] = { ok: r.ok, at: r.at };
    }
    return out;
  } catch {
    return {};
  }
}

/** Det senaste utfallet per kort; äldre än taket (de äldsta) glöms. */
export function remember(p: Progress, id: string, ok: boolean, now: number): Progress {
  const next: Progress = { ...p, [id]: { ok, at: now } };
  const ids = Object.keys(next);
  if (ids.length <= MAX_REMEMBERED) return next;
  const keep = ids.sort((a, b) => next[b].at - next[a].at).slice(0, MAX_REMEMBERED);
  return Object.fromEntries(keep.map((k) => [k, next[k]]));
}

export function saveProgress(userId: string | undefined, p: Progress): void {
  if (!userId) return;
  try { kv.set(progressKey(userId), JSON.stringify(p)); } catch { /* ignorera: det som minns är en bekvämlighet */ }
}

/** Id:n som gick bra nyligen (senast först), till `skip`. */
export function skipIds(p: Progress, now: number): string[] {
  return Object.entries(p).filter(([, r]) => r.ok && now - r.at <= SKIP_DAYS * DAY).sort((a, b) => b[1].at - a[1].at).slice(0, MAX_SKIP).map(([id]) => id);
}

/** Id:n som gick fel nyligen (senast först), till `retry`. */
export function retryIds(p: Progress, now: number): string[] {
  return Object.entries(p).filter(([, r]) => !r.ok && now - r.at <= RETRY_DAYS * DAY).sort((a, b) => b[1].at - a[1].at).slice(0, MAX_RETRY).map(([id]) => id);
}

/** Valt tempus ("auto" = Anpassat) minns enheten också, per användare. */
const TENSE_KEY = 'hueco.conj.tense';
export function loadTense(userId: string | undefined, valid: readonly string[]): string {
  if (!userId) return 'auto';
  try {
    const v = kv.get(`${TENSE_KEY}:${userId}`);
    return v && valid.includes(v) ? v : 'auto';
  } catch {
    return 'auto';
  }
}
export function saveTense(userId: string | undefined, tense: string): void {
  if (!userId) return;
  try { kv.set(`${TENSE_KEY}:${userId}`, tense); } catch { /* ignorera */ }
}

/** Frågetexten i en query-sträng för `GET /conjugation`. Tomma listor utelämnas. */
export function conjugationQuery(opts: { tense?: string; size?: number; skip?: string[]; retry?: string[]; course?: number }): string {
  const q = new URLSearchParams();
  if (opts.tense && opts.tense !== 'auto') q.set('tense', opts.tense);
  if (opts.size) q.set('size', String(opts.size));
  if (opts.skip?.length) q.set('skip', opts.skip.join(','));
  if (opts.retry?.length) q.set('retry', opts.retry.join(','));
  if (opts.course !== undefined) q.set('course', String(opts.course));
  const s = q.toString();
  return s ? `?${s}` : '';
}

/** Antal bekräftade former totalt (för tomt läge). */
export const totalForms = (tenses: readonly { forms: number }[]): number => tenses.reduce((n, t) => n + t.forms, 0);

/** En rad om hur många former och verb ett tempus har: "412 former, 87 verb". */
export function tenseCounts(t: { forms: number; verbs: number }): string {
  return `${t.forms} ${t.forms === 1 ? 'form' : 'former'}, ${t.verbs} ${t.verbs === 1 ? 'verb' : 'verb'}`;
}

/** Sammanfattningen efter en runda: "8 av 10 rätt". */
export function scoreText(correct: number, total: number): string {
  return `${correct} av ${total} rätt`;
}
