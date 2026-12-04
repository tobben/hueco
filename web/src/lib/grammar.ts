/**
 * Grammatikspåren (ADR 0011): förklaringen av en form ur `Morph`, och de korta reglerna för ser/estar och por/para.
 * Ren logik utan React, så att den testas i vitest. Alla texter är skrivna försiktigt: tumregler, inte hela sanningen.
 */

export type GrammarTag =
  | 'preteritum' | 'imperfekt' | 'presens-konjunktiv' | 'futurum' | 'konditionalis' | 'imperativ' | 'participio' | 'gerundio'
  | 'ser-estar' | 'por-para' | 'imperfekt-konjunktiv' | 'preteritum-imperfekt';

/** Spår där luckan är en böjd form av ett verb som visas som "Verb: lemma" före svar (inte ser/estar och por/para: lemmat skulle avslöja svaret). */
export const VERB_TRACKS: ReadonlySet<string> = new Set(['preteritum', 'imperfekt', 'presens-konjunktiv', 'futurum', 'konditionalis', 'imperativ', 'participio', 'gerundio', 'imperfekt-konjunktiv', 'preteritum-imperfekt']);

export const isVerbTrack = (tag: string | null | undefined): boolean => !!tag && VERB_TRACKS.has(tag);

/** `Mood=Ind|Tense=Past|Person=3` → {Mood: 'Ind', Tense: 'Past', Person: '3'}. Tomt eller null ger ett tomt objekt. */
export function parseMorph(morph: string | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (morph ?? '').split('|')) {
    const eq = part.indexOf('=');
    if (eq > 0) out[part.slice(0, eq)] = part.slice(eq + 1);
  }
  return out;
}

/** Tempus/modus på spanska och svenska, ur Morph. Null om formen inte känns igen. */
export function tenseLabel(morph: string | null | undefined): string | null {
  const m = parseMorph(morph);
  if (m.VerbForm === 'Part') return 'Participio (perfektparticip)';
  if (m.VerbForm === 'Ger') return 'Gerundio';
  if (m.VerbForm === 'Inf') return 'Infinitivo';
  if (m.Mood === 'Imp') return 'Imperativo';
  if (m.Mood === 'Cnd') return 'Condicional';
  if (m.Mood === 'Sub' && m.Tense === 'Pres') return 'Presente de subjuntivo';
  if (m.Mood === 'Sub' && m.Tense === 'Imp') return 'Imperfecto de subjuntivo';
  if (m.Mood === 'Ind') {
    switch (m.Tense) {
      case 'Past': return 'Pretérito indefinido';
      case 'Imp': return 'Pretérito imperfecto';
      case 'Pres': return 'Presente';
      case 'Fut': return 'Futuro simple';
    }
  }
  return null;
}

const ORDINAL: Record<string, string> = { '1': '1:a', '2': '2:a', '3': '3:e' };

/**
 * Person och tal på svenska: "3:e person singular". `1/3` (samma form för jag och han/hon, som hablaba och hable) blir "1:a eller 3:e person singular".
 * Null när Morph inte har någon person (participio, gerundio, imperativ).
 */
export function personLabel(morph: string | null | undefined): string | null {
  const m = parseMorph(morph);
  if (!m.Person || !m.Number) return null;
  const persons = m.Person.split('/').map((p) => ORDINAL[p]);
  if (persons.some((p) => !p)) return null;
  const number = m.Number === 'Plur' ? 'plural' : m.Number === 'Sing' ? 'singular' : null;
  return number ? `${persons.join(' eller ')} person ${number}` : null;
}

/** Delarna av förklaringsraden, så att komponenten kan sätta `lang="es"` på de spanska orden. */
export interface FormExplanation {
  /** "Pretérito indefinido". */
  tense: string | null;
  /** "3:e person singular". */
  person: string | null;
  /** Verbets lemma, och svaret: "entrar → entró". Null för por/para. */
  lemma: string | null;
  answer: string;
}

export function explainForm(tag: string | null | undefined, morph: string | null | undefined, lemma: string, answer: string): FormExplanation | null {
  if (!tag) return null;
  if (tag === 'por-para') return { tense: null, person: null, lemma: null, answer };
  return { tense: tenseLabel(morph), person: personLabel(morph), lemma, answer };
}

/** Raden som en vanlig sträng (för skärmläsare och tester): "Pretérito indefinido · 3:e person singular · entrar → entró". */
export function explanationText(e: FormExplanation): string {
  return [e.tense, e.person, e.lemma ? `${e.lemma} → ${e.answer}` : null].filter(Boolean).join(' · ');
}

const SER = 'Ser används för vad någon eller något är: identitet, yrke, ursprung, material, klockslag och egenskaper som ses som varaktiga.';
const ESTAR = 'Estar används för tillstånd som kan ändras, för var något befinner sig och för pågående handlingar.';
const CAVEAT = 'Det är en tumregel: vissa adjektiv byter betydelse, till exempel *ser aburrido* (tråkig) och *estar aburrido* (uttråkad).';
const POR = 'Por används för orsak (*gracias por*), väg (*pasar por*), tid (*por una hora*), byte (*por diez euros*) och "åt någon" (*hazlo por mí*).';
const PARA = 'Para används för syfte (*para comer*), mål och riktning (*para Madrid*), mottagare (*para ti*) och tidsgräns (*para mañana*).';
const BOTH = 'Båda kan passa grammatiskt, men betydelsen skiljer: översättningen visar vilken som menas.';

/** Den korta regeln för ser/estar eller por/para, eller null för övriga spår. Väljs på lemma (ser/estar) eller svaret (por/para). */
export function grammarRule(tag: string | null | undefined, lemma: string, answer: string): string | null {
  if (tag === 'ser-estar') return `${lemma === 'estar' ? ESTAR : lemma === 'ser' ? SER : `${SER} ${ESTAR}`} ${CAVEAT}`;
  if (tag === 'por-para') return `${answer.toLowerCase() === 'para' ? PARA : POR} ${BOTH}`;
  return null;
}

/** Texten före svar ("Verb: entrar") för verbspåren; annars null. Visar aldrig svaret. */
export function promptVerb(tag: string | null | undefined, lemma: string): string | null {
  return isVerbTrack(tag) ? lemma : null;
}

/** En del av en text där de spanska orden (markerade med *…* i reglerna) får `lang="es"`. */
export interface TextPart { text: string; es: boolean }

/** Delar en regeltext vid *…* i delar, så att komponenten kan märka de spanska orden. `*` ingår aldrig i resultatet. */
export function splitMarked(text: string): TextPart[] {
  return text.split('*').map((t, i) => ({ text: t, es: i % 2 === 1 })).filter((p) => p.text.length > 0);
}

/** Regeln utan markeringar, för tester och skärmläsartext. */
export const plainRule = (text: string): string => text.replace(/\*/g, '');

/** Spårens namn på kortet (samma som `/collections` ger; här så att en runda utan listan kan visa dem). */
export const TRACK_NAMES: Readonly<Record<string, string>> = {
  preteritum: 'Pretérito indefinido',
  imperfekt: 'Pretérito imperfecto',
  participio: 'Pretérito perfecto',
  futurum: 'Futuro simple',
  konditionalis: 'Condicional',
  'presens-konjunktiv': 'Presente de subjuntivo',
  imperativ: 'Imperativo',
  gerundio: 'Gerundio',
  'ser-estar': 'Ser eller estar',
  'por-para': 'Por eller para',
  'imperfekt-konjunktiv': 'Imperfecto de subjuntivo',
  'preteritum-imperfekt': 'Pretérito o imperfecto',
};

/** Namnet på en samling om den är ett grammatikspår (`gram-preteritum`), annars null. */
export function grammarCollectionName(slug: string): string | null {
  return slug.startsWith('gram-') ? (TRACK_NAMES[slug.slice(5)] ?? null) : null;
}

/** Ett spårnamn i delar där de spanska orden får `lang="es"`: "Ser eller estar" → [Ser][ eller ][estar]. */
export function splitName(name: string): TextPart[] {
  const parts = name.split(' eller ');
  if (parts.length === 1) return [{ text: name, es: true }];
  return parts.flatMap((p, i) => (i === 0 ? [{ text: p, es: true }] : [{ text: ' eller ', es: false }, { text: p, es: true }]));
}

/** Träffsäkerhet som text: "40 % rätt, 4 av 10 svar" (och "2 nästan" om något var nästan rätt, ADR 0020). */
export function accuracyText(correct: number, answers: number, nearly = 0): string {
  const pct = answers ? Math.round((correct / answers) * 100) : 0;
  return `${pct} % rätt, ${correct} av ${answers} svar${nearly > 0 ? `, ${nearly} nästan` : ''}`;
}
