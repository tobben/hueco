import { describe, expect, it } from 'vitest';
import { diffTranslation } from './translateDiff';

const texts = (t: { text: string }[]) => t.map((x) => x.text);
const by = (t: { text: string; status: string }[], s: string) => t.filter((x) => x.status === s).map((x) => x.text);

describe('diffTranslation', () => {
  it('identisk mening: allt är träff', () => {
    const d = diffTranslation('Yo quiero casa.', 'Yo quiero casa.');
    expect(by(d.given, 'hit')).toEqual(['Yo', 'quiero', 'casa']);
    expect(by(d.reference, 'hit')).toEqual(['Yo', 'quiero', 'casa']);
    expect(d.hits).toBe(3);
  });
  it('ignorerar skiftläge, accenter och ¿?¡!.,;:- vid träffmarkering', () => {
    const d = diffTranslation('¿como estas, tu?', '¡Cómo estás tú!');
    expect(d.given.every((t) => t.status === 'hit')).toBe(true);
    expect(d.reference.every((t) => t.status === 'hit')).toBe(true);
    // Texten behåller användarens och exemplets stavning, utan skiljetecken.
    expect(texts(d.given)).toEqual(['como', 'estas', 'tu']);
    expect(texts(d.reference)).toEqual(['Cómo', 'estás', 'tú']);
  });
  it('markerar extra ord hos dig och saknade ord i exemplet', () => {
    const d = diffTranslation('Yo realmente quiero una casa', 'Yo quiero la casa grande');
    expect(by(d.given, 'extra')).toEqual(['realmente', 'una']);
    expect(by(d.reference, 'missing')).toEqual(['la', 'grande']);
    expect(d.hits).toBe(3);
  });
  it('ñ är inte samma ord som n', () => {
    const d = diffTranslation('un ano', 'un año');
    expect(by(d.given, 'extra')).toEqual(['ano']);
    expect(by(d.reference, 'missing')).toEqual(['año']);
  });
  it('tomt eller bara skiljetecken ger inga ord hos dig och allt saknas', () => {
    expect(diffTranslation('', 'Hola mundo').reference.map((t) => t.status)).toEqual(['missing', 'missing']);
    expect(diffTranslation('¿¡?!', 'Hola').given).toEqual([]);
    expect(diffTranslation(null, 'Hola').hits).toBe(0);
  });
  it('upprepat ord matchar bara så många gånger som exemplet har det', () => {
    const d = diffTranslation('casa casa casa', 'la casa');
    expect(by(d.given, 'hit')).toHaveLength(1);
    expect(by(d.given, 'extra')).toHaveLength(2);
  });
  it('ord i annan ordning: bara den längsta gemensamma följden markeras', () => {
    const d = diffTranslation('grande casa', 'casa grande');
    expect(d.hits).toBe(1);
  });
});
