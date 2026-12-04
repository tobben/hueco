import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  TRACK_NAMES, VERB_TRACKS, accuracyText, explainForm, explanationText, grammarCollectionName, grammarRule, isVerbTrack, parseMorph,
  personLabel, plainRule, promptVerb, splitMarked, splitName, tenseLabel
} from './grammar';

describe('Morph', () => {
  it('tolkas till egenskaper, och tomt eller null ger ett tomt objekt', () => {
    expect(parseMorph('Mood=Ind|Tense=Past|Person=3|Number=Sing')).toEqual({ Mood: 'Ind', Tense: 'Past', Person: '3', Number: 'Sing' });
    expect(parseMorph('')).toEqual({});
    expect(parseMorph(null)).toEqual({});
    expect(parseMorph('skräp|=x|a=')).toEqual({ a: '' });
  });

  it.each([
    ['Mood=Ind|Tense=Past|Person=3|Number=Sing', 'Pretérito indefinido'],
    ['Mood=Ind|Tense=Imp|Person=1/3|Number=Sing', 'Pretérito imperfecto'],
    ['Mood=Ind|Tense=Pres|Person=3|Number=Sing', 'Presente'],
    ['Mood=Ind|Tense=Fut|Person=1|Number=Sing', 'Futuro simple'],
    ['Mood=Cnd|Person=1/3|Number=Sing', 'Condicional'],
    ['Mood=Sub|Tense=Pres|Person=2|Number=Sing', 'Presente de subjuntivo'],
    ['Mood=Sub|Tense=Imp|Person=1/3|Number=Sing', 'Imperfecto de subjuntivo'],
    ['Mood=Imp', 'Imperativo'],
    ['VerbForm=Part|Tense=Past', 'Participio (perfektparticip)'],
    ['VerbForm=Ger', 'Gerundio'],
  ])('%s är %s', (morph, label) => expect(tenseLabel(morph)).toBe(label));

  it('okänd eller saknad böjning ger null, aldrig ett påhittat tempus', () => {
    expect(tenseLabel(null)).toBeNull();
    expect(tenseLabel('')).toBeNull();
    expect(tenseLabel('Mood=Ind|Tense=Pqp')).toBeNull();
    expect(tenseLabel('Mood=Sub|Tense=Past')).toBeNull();   // imperfekt konjunktiv finns inte som spår
  });

  it.each([
    ['Person=3|Number=Sing', '3:e person singular'],
    ['Person=1|Number=Plur', '1:a person plural'],
    ['Person=2|Number=Sing', '2:a person singular'],
    ['Person=1/3|Number=Sing', '1:a eller 3:e person singular'],
    ['Person=3|Number=Plur', '3:e person plural'],
  ])('%s blir "%s"', (morph, text) => expect(personLabel(morph)).toBe(text));

  it('ingen person (participio, gerundio, imperativ) eller trasig person ger null', () => {
    expect(personLabel('VerbForm=Ger')).toBeNull();
    expect(personLabel('Mood=Imp')).toBeNull();
    expect(personLabel('Person=4|Number=Sing')).toBeNull();
    expect(personLabel('Person=3')).toBeNull();
    expect(personLabel(null)).toBeNull();
  });
});

describe('förklaringsraden', () => {
  it('följer exemplet i specen: tempus · person och tal · lemma → svar', () => {
    const e = explainForm('preteritum', 'Mood=Ind|Tense=Past|Person=3|Number=Sing', 'entrar', 'entró')!;
    expect(explanationText(e)).toBe('Pretérito indefinido · 3:e person singular · entrar → entró');
    expect(e).toEqual({ tense: 'Pretérito indefinido', person: '3:e person singular', lemma: 'entrar', answer: 'entró' });
  });

  it('participio och gerundio har ingen person', () => {
    expect(explanationText(explainForm('participio', 'VerbForm=Part|Tense=Past', 'comer', 'comido')!)).toBe('Participio (perfektparticip) · comer → comido');
    expect(explanationText(explainForm('gerundio', 'VerbForm=Ger', 'comer', 'comiendo')!)).toBe('Gerundio · comer → comiendo');
  });

  it('en lucka utan grammatikspår får ingen förklaring', () => {
    expect(explainForm(null, 'Mood=Ind|Tense=Past', 'entrar', 'entró')).toBeNull();
    expect(explainForm(undefined, null, 'casa', 'casa')).toBeNull();
  });

  it('en grammatiklucka utan morph (por/para) visar bara svaret, och ett okänt tempus utelämnas i stället för att gissas', () => {
    expect(explainForm('por-para', null, 'por', 'por')).toEqual({ tense: null, person: null, lemma: null, answer: 'por' });
    expect(explanationText(explainForm('preteritum', 'Mood=Ind|Tense=Pqp', 'entrar', 'entró')!)).toBe('entrar → entró');
  });
});

describe('regler för ser/estar och por/para', () => {
  it('estar och ser har var sin regel, med varningen att det är en tumregel', () => {
    const estar = plainRule(grammarRule('ser-estar', 'estar', 'está')!);
    expect(estar).toMatch(/^Estar används för tillstånd som kan ändras/);
    expect(estar).toContain('tumregel');
    const ser = plainRule(grammarRule('ser-estar', 'ser', 'es')!);
    expect(ser).toMatch(/^Ser används för vad någon eller något är/);
    expect(ser).not.toContain('Estar används');
  });

  it('por och para väljs på svaret', () => {
    expect(plainRule(grammarRule('por-para', 'por', 'por')!)).toMatch(/^Por används för orsak/);
    expect(plainRule(grammarRule('por-para', 'para', 'Para')!)).toMatch(/^Para används för syfte/);
    expect(plainRule(grammarRule('por-para', 'por', 'por')!)).toContain('Båda kan passa grammatiskt');
  });

  it('verbspåren har ingen regelrad, bara formen', () => {
    for (const tag of VERB_TRACKS) expect(grammarRule(tag, 'hablar', 'habló')).toBeNull();
    expect(grammarRule(null, 'ser', 'es')).toBeNull();
  });

  it('de spanska orden i en regel markeras så att de kan få lang="es"', () => {
    const parts = splitMarked(grammarRule('por-para', 'por', 'por')!);
    expect(parts.some((p) => p.es && p.text === 'gracias por')).toBe(true);
    expect(parts.filter((p) => !p.es).every((p) => !p.text.includes('*'))).toBe(true);
    expect(plainRule(parts.map((p) => p.text).join('')).includes('*')).toBe(false);
    expect(splitMarked('bara svenska')).toEqual([{ text: 'bara svenska', es: false }]);
  });
});

describe('före svar', () => {
  it('verbspåren visar verbet, men ser/estar och por/para visar inget som avslöjar svaret', () => {
    expect(promptVerb('preteritum', 'entrar')).toBe('entrar');
    expect(promptVerb('gerundio', 'comer')).toBe('comer');
    expect(promptVerb('ser-estar', 'estar')).toBeNull();      // lemmat estar skulle avslöja svaret
    expect(promptVerb('por-para', 'por')).toBeNull();
    expect(promptVerb(null, 'casa')).toBeNull();
    expect(isVerbTrack('futurum')).toBe(true);
    expect(isVerbTrack('ser-estar')).toBe(false);
  });
});

describe('namn och text', () => {
  it('spårens namn på kortet är samma som servern ger i /collections', () => {
    const cs = readFileSync(fileURLToPath(new URL('../../../src/Cloze.Api/GrammarTracks.cs', import.meta.url)), 'utf8');
    for (const [tag, name] of Object.entries(TRACK_NAMES)) expect(cs, `${tag}: "${name}"`).toContain(`"${name}"`);
    expect(Object.keys(TRACK_NAMES)).toHaveLength(12);
  });

  it('en samling är ett grammatikspår bara om den heter gram-<spår>', () => {
    expect(grammarCollectionName('gram-preteritum')).toBe('Pretérito indefinido');
    expect(grammarCollectionName('gram-ser-estar')).toBe('Ser eller estar');
    expect(grammarCollectionName('gram-okänd')).toBeNull();
    expect(grammarCollectionName('top-1000')).toBeNull();
  });

  it('spårnamn delas så att bara de spanska orden får lang="es"', () => {
    expect(splitName('Pretérito indefinido')).toEqual([{ text: 'Pretérito indefinido', es: true }]);
    expect(splitName('Ser eller estar')).toEqual([{ text: 'Ser', es: true }, { text: ' eller ', es: false }, { text: 'estar', es: true }]);
  });

  it('träffsäkerhet som text', () => {
    expect(accuracyText(4, 10)).toBe('40 % rätt, 4 av 10 svar');
    expect(accuracyText(0, 0)).toBe('0 % rätt, 0 av 0 svar');
  });
});
