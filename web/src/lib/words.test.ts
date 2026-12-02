import { describe, expect, it } from 'vitest';
import { chunkSentence, lookupKey, lookupParam, overlapsRange, sentenceStarts, wiktionaryUrl } from './words';

const rebuild = (text: string) => {
  const { chunks, tail } = chunkSentence(text);
  return chunks.map((c) => c.sep + c.before + c.word + c.after).join('') + tail;
};

describe('chunkSentence', () => {
  it('delar en vanlig mening i ord utan att tappa ett enda tecken', () => {
    for (const s of [
      'Mi hermano suele llegar tarde.',
      '¿Sabes dónde está la estación de metro?',
      '¡Qué bien, no lo sabía!',
      'Dijo: «hola», y se fue... luego, nada.',
      'Tengo 2 hermanos y 10 años.',
      '  mellanslag i början och slutet  ',
      'bien-estar y sí,no',
      'El "perro" (grande) corre; ¿no?',
      'Ñandú, pingüino y camión.',
      'a',
      '',
      '123 !!! ...'
    ]) expect(rebuild(s), JSON.stringify(s)).toBe(s);
  });

  it('håller ¿ ¡ och skiljetecken kvar vid sitt ord, aldrig som egna ord', () => {
    const { chunks } = chunkSentence('¿Cómo estás, amigo? ¡Bien!');
    expect(chunks.map((c) => [c.before, c.word, c.after])).toEqual([
      ['¿', 'Cómo', ''],
      ['', 'estás', ','],
      ['', 'amigo', '?'],
      ['¡', 'Bien', '!']
    ]);
    expect(chunks.map((c) => c.sep)).toEqual(['', ' ', ' ', ' ']);
  });

  it('tar med accenter, ñ, ü och kombinerande tecken i ordet', () => {
    expect(chunkSentence('Ñandú pingüino camión').chunks.map((c) => c.word)).toEqual(['Ñandú', 'pingüino', 'camión']);
    // á som a + kombinerande accent (NFD) är ett ord, inte två
    expect(chunkSentence('cuál es').chunks.map((c) => c.word)).toEqual(['cuál', 'es']);
  });

  it('siffror och tecken är inte ord', () => {
    const { chunks, tail } = chunkSentence('Tengo 2 hermanos... ');
    expect(chunks.map((c) => c.word)).toEqual(['Tengo', 'hermanos']);
    expect(chunks[1].sep).toBe(' 2 ');          // siffran är mellanrum, inget ord att slå upp
    expect(chunks[1].after).toBe('...');
    expect(tail).toBe(' ');
  });

  it('en mening utan ord ger inga ord', () => {
    expect(chunkSentence('123 !!! ...').chunks).toEqual([]);
    expect(chunkSentence('').chunks).toEqual([]);
  });

  it('ordens läge stämmer med texten', () => {
    const text = '¿Sabes dónde está?';
    for (const c of chunkSentence(text).chunks) expect(text.slice(c.start, c.end)).toBe(c.word);
  });
});

describe('overlapsRange', () => {
  it('hittar ordet som luckan sitter i, och bara det', () => {
    const text = 'Mi hermano suele llegar tarde.';
    const at = text.indexOf('suele');
    const hits = chunkSentence(text).chunks.filter((c) => overlapsRange(c, at, 'suele'.length)).map((c) => c.word);
    expect(hits).toEqual(['suele']);
  });

  it('en lucka som bara är en del av ordet (delad lemmatisering) markerar hela ordet', () => {
    const text = 'Dímelo ahora.';
    const hits = chunkSentence(text).chunks.filter((c) => overlapsRange(c, 0, 2)).map((c) => c.word);
    expect(hits).toEqual(['Dímelo']);
  });

  it('ett ord som bara tangerar luckan räknas inte', () => {
    const text = 'a b';
    expect(chunkSentence(text).chunks.filter((c) => overlapsRange(c, 0, 1)).map((c) => c.word)).toEqual(['a']);
  });
});

describe('lookupKey och wiktionaryUrl', () => {
  it('gemener och NFC', () => {
    expect(lookupKey('  Cuál ')).toBe('cuál');
    expect(lookupKey('CUÁL')).toBe('cuál');
    expect(lookupKey('ÑANDÚ')).toBe('ñandú');
  });

  it('länken går till spanska avsnittet på engelska Wiktionary med ordet kodat', () => {
    expect(wiktionaryUrl('Vives')).toBe('https://en.wiktionary.org/wiki/vives#Spanish');
    expect(wiktionaryUrl('camión')).toBe('https://en.wiktionary.org/wiki/cami%C3%B3n#Spanish');
    expect(wiktionaryUrl('a/b?c')).not.toContain('a/b?c');   // inget tecken i ordet kan bryta sig ur adressen
  });
});

describe('sentenceStarts och lookupParam (ADR 0023)', () => {
  it('första ordet och orden efter ett meningsslut eller ¿ ¡ börjar en mening, övriga inte', () => {
    const { chunks } = chunkSentence('Tom vio a María. ¿Dónde está Pedro? Sí: Hola, Mary.');
    expect(chunks.map((c, i) => [c.word, sentenceStarts(chunks)[i]])).toEqual([
      ['Tom', true], ['vio', false], ['a', false], ['María', false], ['Dónde', true], ['está', false], ['Pedro', false], ['Sí', true], ['Hola', true], ['Mary', false]
    ]);
  });

  it('ett ord med stor bokstav skickas med den (för namn), annars som gemener och NFC', () => {
    expect(lookupParam('María')).toBe('María');
    expect(lookupParam('  Tom ')).toBe('Tom');
    expect(lookupParam('Cómo')).toBe('Cómo');
    expect(lookupParam('vives')).toBe('vives');
    expect(lookupParam('cuál')).toBe('cuál');
    expect(lookupParam('')).toBe('');
  });
});
