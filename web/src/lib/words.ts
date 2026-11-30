/**
 * Ordslagning (E3): meningen delas i ord som går att trycka på, utan att något tecken går förlorat.
 *
 * Ett ord är en följd av bokstäver (med accenter och kombinerande tecken). Allt annat (¿, ¡, kommatecken, citattecken, siffror,
 * bindestreck, blanksteg) är inte ett ord. Skiljetecken följer med det ord de sitter ihop med, så att en knapp kan visa "¿Cómo" och
 * "estás?" utan att ¿ eller ? hamnar på en rad för sig.
 */

export interface Chunk {
  /** Blanksteg före ordet (det som skilde det från föregående ord). */
  sep: string;
  /** Tecken direkt före ordet, utan blanksteg emellan: ¿ ¡ « " ( */
  before: string;
  word: string;
  /** Tecken direkt efter ordet, utan blanksteg emellan: , . ? ! … » ) */
  after: string;
  /** Ordets läge i texten (start inklusive, slut exklusive). */
  start: number;
  end: number;
}

const WORD = /[\p{L}\p{M}]+/gu;

/**
 * Delar texten i ord med sina skiljetecken. Sammanfogat ger det exakt texten: `chunks.map(c => c.sep + c.before + c.word + c.after).join('') + tail`.
 * `tail` är blanksteg efter sista ordet (annars tom).
 */
export function chunkSentence(text: string): { chunks: Chunk[]; tail: string } {
  const matches = [...text.matchAll(WORD)];
  if (matches.length === 0) return { chunks: [], tail: text };

  const chunks: Chunk[] = [];
  let prevEnd = 0;
  matches.forEach((m, i) => {
    const start = m.index!;
    const gap = text.slice(prevEnd, start);
    let sep = '';
    let before = '';
    if (i === 0) {
      before = gap; // allt före första ordet hör till det (¿, ¡, citattecken)
    } else {
      const prev = chunks[i - 1];
      const firstWs = gap.search(/\s/);
      if (firstWs < 0) {
        prev.after = gap; // "sí,no" och "bien-estar": allt hör till föregående ord
      } else {
        // Tecken före första blanksteget hör till föregående ord, tecken efter det sista till nästa; allt däremellan (blanksteg och
        // lösa siffror eller tecken) är mellanrum.
        let lastWsEnd = 0;
        for (let k = gap.length - 1; k >= 0; k--) if (/\s/.test(gap[k])) { lastWsEnd = k + 1; break; }
        prev.after = gap.slice(0, firstWs);
        sep = gap.slice(firstWs, lastWsEnd);
        before = gap.slice(lastWsEnd);
      }
    }
    chunks.push({ sep, before, word: m[0], after: '', start, end: start + m[0].length });
    prevEnd = start + m[0].length;
  });

  const last = chunks[chunks.length - 1];
  const trailing = text.slice(prevEnd);
  const trimmed = trailing.trimEnd();
  last.after = trimmed;
  return { chunks, tail: trailing.slice(trimmed.length) };
}

/** Är det här ordet luckans ord (helt eller delvis)? Ordet kan vara större än luckan när lemmatiseringen delat ett ord (dá + melo). */
export function overlapsRange(c: Pick<Chunk, 'start' | 'end'>, from: number, length: number): boolean {
  return c.start < from + length && c.end > from;
}

/** Ordet som det skickas till ordboken: gemener, NFC, utan omgivande blanksteg. */
export function lookupKey(word: string): string {
  return word.normalize('NFC').toLocaleLowerCase('es').trim();
}

/** Länk till ordet på engelska Wiktionary, spanska avsnittet (där ordboken kommer ifrån). */
export function wiktionaryUrl(word: string): string {
  return `https://en.wiktionary.org/wiki/${encodeURIComponent(lookupKey(word))}#Spanish`;
}
