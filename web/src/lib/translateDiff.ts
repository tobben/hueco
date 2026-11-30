import { stripAccents, words } from './grading';

/** `hit` = ordet finns i båda, `extra` = bara i din mening, `missing` = bara i exemplet. */
export type DiffStatus = 'hit' | 'extra' | 'missing';

export interface DiffToken {
  text: string;
  status: DiffStatus;
}

export interface TranslateDiff {
  /** Dina ord i din ordning, med `hit` eller `extra`. */
  given: DiffToken[];
  /** Exemplets ord i exemplets ordning, med `hit` eller `missing`. */
  reference: DiffToken[];
  hits: number;
}

/** Jämförelsenyckel: accent- och skiftlägesokänslig. ñ behålls (año och ano är olika ord). */
const key = (w: string) => stripAccents(w.normalize('NFC').toLowerCase());

/**
 * Ordvis jämförelse mellan din mening och Tatoebas exempel (E14-06). Bara information: påverkar aldrig betyget.
 * Längsta gemensamma delföljd, så att ord i samma ordning matchar även om något annat skjutits in. Skiljetecken ignoreras.
 */
export function diffTranslation(given: string | null | undefined, reference: string): TranslateDiff {
  const g = words(given);
  const r = words(reference);
  const gk = g.map(key);
  const rk = r.map(key);

  // lcs[i][j] = längden på längsta gemensamma delföljden av g[i..] och r[j..]
  const lcs: number[][] = Array.from({ length: g.length + 1 }, () => new Array<number>(r.length + 1).fill(0));
  for (let i = g.length - 1; i >= 0; i--) {
    for (let j = r.length - 1; j >= 0; j--) {
      lcs[i][j] = gk[i] === rk[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }

  const gs: DiffStatus[] = g.map(() => 'extra');
  const rs: DiffStatus[] = r.map(() => 'missing');
  let i = 0;
  let j = 0;
  while (i < g.length && j < r.length) {
    if (gk[i] === rk[j]) { gs[i] = 'hit'; rs[j] = 'hit'; i++; j++; }
    else if (lcs[i + 1][j] >= lcs[i][j + 1]) i++;
    else j++;
  }

  return {
    given: g.map((text, n) => ({ text, status: gs[n] })),
    reference: r.map((text, n) => ({ text, status: rs[n] })),
    hits: lcs[0][0]
  };
}
