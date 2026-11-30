import { describe, expect, it } from 'vitest';
import { damerauLevenshtein, deriveRating, gradeAnswer, gradeAnswerFull, isMeaningPair, levenshtein, maxTypos, minTranslateWords, stripAccents, words } from './grading';

describe('gradeAnswer', () => {
  it('exakt svar är correct, oavsett skiftläge och blanksteg', () => {
    expect(gradeAnswer('está', 'está')).toBe('correct');
    expect(gradeAnswer('  Está ', 'está')).toBe('correct');
  });
  it('NFC-normaliserar (a + kombinerande accent = á)', () => {
    expect(gradeAnswer('está', 'está')).toBe('correct');
  });
  it('saknad accent ger accent', () => {
    expect(gradeAnswer('esta', 'está')).toBe('accent');
    expect(gradeAnswer('ESTA', 'está')).toBe('accent');
  });
  it('ñ är inte en accent (och ett kort ord tillåter inget stavfel)', () => {
    expect(gradeAnswer('ano', 'año')).toBe('wrong');
    expect(gradeAnswer('manana', 'mañana')).toBe('almost');
  });
  it('stavfelstolerans växer med ordets längd: 10 bokstäver tål två fel, men inte tre', () => {
    expect(gradeAnswer('levantarm', 'levantarme')).toBe('almost');
    expect(gradeAnswer('levantar', 'levantarme')).toBe('almost');
    expect(gradeAnswer('levanta', 'levantarme')).toBe('wrong');
  });
  it('tomt svar är shown', () => {
    expect(gradeAnswer('', 'está')).toBe('shown');
    expect(gradeAnswer(null, 'está')).toBe('shown');
    expect(gradeAnswer('   ', 'está')).toBe('shown');
  });
});

describe('deriveRating', () => {
  it('fel och visa svaret ger again', () => {
    expect(deriveRating('wrong', 'type', 1000, false)).toBe('again');
    expect(deriveRating('shown', 'choice', 1000, false)).toBe('again');
  });
  it('accent och almost ger hard', () => {
    expect(deriveRating('accent', 'type', 1000, false)).toBe('hard');
    expect(deriveRating('almost', 'type', 1000, false)).toBe('hard');
  });
  it('ledtråd eller över 15 s ger hard', () => {
    expect(deriveRating('correct', 'type', 2000, true)).toBe('hard');
    expect(deriveRating('correct', 'choice', 15001, false)).toBe('hard');
  });
  it('easy bara i skriv/lyssna under 4 s utan ledtråd', () => {
    expect(deriveRating('correct', 'type', 3999, false)).toBe('easy');
    expect(deriveRating('correct', 'listen', 3000, false)).toBe('easy');
    expect(deriveRating('correct', 'type', 4000, false)).toBe('good');
  });
  it('flerval ger aldrig easy', () => {
    expect(deriveRating('correct', 'choice', 500, false)).toBe('good');
  });
});

describe('Översätt (E14-06): gradeTranslation', () => {
  const g = (answer: string | null, target: string) => gradeAnswer(answer, target, 'translate');
  it('målordet som helt ord i meningen är correct, oavsett skiftläge och skiljetecken', () => {
    expect(g('Mañana tengo que levantarme temprano.', 'levantarme')).toBe('correct');
    expect(g('¿DÓNDE ESTÁ LA CASA?', 'casa')).toBe('correct');
    expect(g('¡Qué casa!', 'casa')).toBe('correct');
    expect(g('hola,casa', 'casa')).toBe('correct');
    expect(g('  Yo   vivo   en   mi   casa  ', 'casa')).toBe('correct');
    expect(g('casa casa casa', 'casa')).toBe('correct');
  });
  it('rätt ord utan accent är accent, men ñ är ingen accent', () => {
    expect(g('¿Como estas tu?', 'estás')).toBe('accent');
    expect(g('Tengo un ano', 'año')).toBe('wrong');
  });
  it('liten redigeringsdistans är almost, men casa i casas är aldrig en träff', () => {
    expect(g('Quiero hablasta mañana', 'hablaste')).toBe('almost');
    expect(g('Las casas son grandes', 'casa')).toBe('almost');
    expect(g('Me gusta la casaca', 'casa')).toBe('wrong');
  });
  it('korta ord tillåter ingen felstavning, och fel ord eller bara skiljetecken är wrong', () => {
    expect(g('El perro es bonito', 'en')).toBe('wrong');
    expect(g('Vivo en un piso', 'casa')).toBe('wrong');
    expect(g('¿¡?!...', 'casa')).toBe('wrong');
  });
  it('tomt är shown, och resten av meningen påverkar inte betyget', () => {
    expect(g('', 'casa')).toBe('shown');
    expect(g(null, 'casa')).toBe('shown');
    expect(g('Tomorrow I casa early', 'casa')).toBe('correct');
  });
  it('frasmål måste stå i ordning som hela ord', () => {
    expect(g('Voy a por ello ahora', 'por ello')).toBe('correct');
    expect(g('ello por', 'por ello')).toBe('wrong');
  });
  it('words ignorerar skiljetecken men behåller bindestreck och apostrof inuti ord', () => {
    expect(words("¿Cómo? ¡ex-novio! — d'accord.")).toEqual(['Cómo', 'ex-novio', "d'accord"]);
    expect(words(null)).toEqual([]);
  });
});

describe('Översätt: det ska vara en mening', () => {
  const ref = 'Mañana tengo que levantarme temprano para el tren.'; // 8 olika ord, krav 4
  const g = (a: string | null) => gradeAnswer(a, 'levantarme', 'translate', ref);
  it('bara ordet, upprepningar och skiljetecken ger almost', () => {
    expect(g('levantarme')).toBe('almost');
    expect(g('¡Levantarme!')).toBe('almost');
    expect(g('levantarme levantarme levantarme levantarme')).toBe('almost');
    expect(g('Me levantarme LEVANTARME me')).toBe('almost');
    expect(g('Quiero levantarme ya')).toBe('almost');
  });
  it('exakt gränsen räcker', () => {
    expect(g('Quiero levantarme ya mismo')).toBe('correct');
  });
  it('saknad accent i för kort svar är almost, i lång mening accent', () => {
    expect(gradeAnswer('esta', 'está', 'translate', 'Mi casa está aquí ahora.')).toBe('almost');
    expect(gradeAnswer('mi casa esta', 'está', 'translate', 'Mi casa está aquí ahora.')).toBe('accent');
  });
  it('wrong och shown påverkas inte', () => {
    expect(g('hola')).toBe('wrong');
    expect(g('')).toBe('shown');
  });
  it('minTranslateWords: halva referensen uppåt, aldrig fler än referensen', () => {
    expect(minTranslateWords('Hola')).toBe(1);
    expect(minTranslateWords('Hola, amigo.')).toBe(1);
    expect(minTranslateWords('Una dos tres')).toBe(2);
    expect(minTranslateWords('¿Dónde está la casa de la abuela?')).toBe(3);
    expect(minTranslateWords('¿¡?!')).toBe(0);
  });
  it('en kort referens godtar ett kort svar, och utan referens gäller bara ordet', () => {
    expect(gradeAnswer('Hola', 'hola', 'translate', 'Hola.')).toBe('correct');
    expect(gradeAnswer('casa', 'casa', 'translate')).toBe('correct');
  });
});

describe('Översätt: betyg skalar med antalet ord', () => {
  it('ett ord som i Skriv', () => {
    expect(deriveRating('correct', 'translate', 3999, false, 1)).toBe('easy');
    expect(deriveRating('correct', 'translate', 4000, false, 1)).toBe('good');
  });
  it('sex ord: easy under 11,5 s, svårt över 35 s', () => {
    expect(deriveRating('correct', 'translate', 11499, false, 6)).toBe('easy');
    expect(deriveRating('correct', 'translate', 11500, false, 6)).toBe('good');
    expect(deriveRating('correct', 'translate', 35000, false, 6)).toBe('good');
    expect(deriveRating('correct', 'translate', 35001, false, 6)).toBe('hard');
    expect(deriveRating('correct', 'translate', 5000, true, 6)).toBe('hard');
  });
  it('andra lägen ignorerar ordantalet', () => {
    expect(deriveRating('correct', 'type', 15001, false, 10)).toBe('hard');
  });
});

describe('hjälpfunktioner', () => {
  it('levenshtein', () => {
    expect(levenshtein('kitten', 'sitting')).toBe(3);
    expect(levenshtein('', 'abc')).toBe(3);
  });
  it('stripAccents behåller ñ', () => {
    expect(stripAccents('pingüino')).toBe('pinguino');
    expect(stripAccents('señor')).toBe('señor');
  });
});

describe('Damerau-Levenshtein och stavfelsgränser', () => {
  it('en förväxlad grannbokstav är ett fel, där ren Levenshtein ger två', () => {
    expect(damerauLevenshtein('recieve', 'receive')).toBe(1);
    expect(levenshtein('recieve', 'receive')).toBe(2);
    expect(damerauLevenshtein('hbalar', 'hablar')).toBe(1);
  });
  it.each([['kitten', 'sitting', 3], ['', 'abc', 3], ['abc', '', 3], ['abc', 'abc', 0], ['flaw', 'lawn', 2], ['ca', 'abc', 3]] as const)('%s → %s = %i', (a, b, d) => {
    expect(damerauLevenshtein(a, b)).toBe(d);
    expect(damerauLevenshtein(b, a)).toBe(d);
  });
  it('tillåtna fel per längd: ≤ 3 inget, 4–7 ett, ≥ 8 två (gränserna 3/4/7/8)', () => {
    expect([3, 4, 7, 8].map(maxTypos)).toEqual([0, 1, 1, 2]);
  });
  it('accentpar: bara listan, med eller utan accent', () => {
    for (const w of ['esta', 'está', 'si', 'sí', 'él', 'tu', 'mas', 'sólo', 'sé', 'dé', 'té', 'mí', 'aun', 'aún', 'ESTÁ']) expect(isMeaningPair(w), w).toBe(true);
    for (const w of ['que', 'qué', 'como', 'cómo', 'canción', 'casa']) expect(isMeaningPair(w), w).toBe(false);
  });
});

describe('förlåtande rättning', () => {
  it('annat riktigt ord är inte ett stavfel (pero/perro), men utan ordlista är det det', () => {
    expect(gradeAnswer('pero', 'perro', 'type', undefined, { known: ['pero'] })).toBe('wrong');
    expect(gradeAnswer('pero', 'perro')).toBe('almost');
  });
  it('accent: förlåtande standard, strikt, och betydelsepar förlåts aldrig', () => {
    expect(gradeAnswerFull('cancion', 'canción')).toMatchObject({ verdict: 'accent', lenient: true, meaningChanged: false });
    expect(gradeAnswerFull('cancion', 'canción', 'type', undefined, { accents: 'strict' })).toMatchObject({ verdict: 'accent', lenient: false });
    expect(gradeAnswerFull('esta', 'está')).toMatchObject({ verdict: 'accent', lenient: false, meaningChanged: true });
  });
  it('alternativ godtas i skrivlägen men aldrig i flerval', () => {
    expect(gradeAnswerFull('necesito', 'tengo', 'type', undefined, { alternatives: ['necesito'] })).toMatchObject({ verdict: 'alternative', alternative: 'necesito' });
    expect(gradeAnswer('necesito', 'tengo', 'choice', undefined, { alternatives: ['necesito'] })).toBe('wrong');
  });
  it('betyg: förlåten accent och alternativ blir aldrig easy, ostrikt accent är hard', () => {
    expect(deriveRating('accent', 'type', 1000, false, 1, true)).toBe('good');
    expect(deriveRating('accent', 'type', 1000, false, 1, false)).toBe('hard');
    expect(deriveRating('alternative', 'type', 1000, false)).toBe('good');
    expect(deriveRating('alternative', 'type', 1000, true)).toBe('hard');
    expect(deriveRating('almost', 'type', 1000, false)).toBe('hard');
  });
});
