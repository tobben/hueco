import { beforeEach, describe, expect, it } from 'vitest';
import { kv } from '../platform';
import {
  checkForm, conjugationQuery, describeDiff, loadProgress, loadTense, MAX_REMEMBERED, MAX_RETRY, MAX_SKIP, personLabel, remember, retryIds, saveProgress, saveTense, scoreText, skipIds,
  taskText, tenseCounts, totalForms,
} from './conjugation';
import type { ConjugationItem } from './types';

const DAY = 86_400_000;

const item = (over: Partial<ConjugationItem> = {}): ConjugationItem => ({
  id: 'comer|preteritum|1s', lemma: 'comer', gloss: 'to eat', tense: 'preteritum', tenseName: 'Pretérito indefinido', person: '1s', answer: 'comí',
  otherForms: [
    { form: 'comió', tense: 'preteritum', person: '3s' },
    { form: 'comía', tense: 'imperfekt', person: '1s' },
    { form: 'comía', tense: 'imperfekt', person: '3s' },
    { form: 'como', tense: 'presens', person: '1s' },
    { form: 'comido', tense: 'participio', person: null },
  ],
  ...over,
});

describe('rättningen: accent krävs', () => {
  it('rätt form, i vilken skiftläge och med blanksteg runt', () => {
    expect(checkForm('comí', item())).toMatchObject({ verdict: 'correct', message: '' });
    expect(checkForm('  Comí ', item()).verdict).toBe('correct');
    expect(checkForm('COMÍ', item()).verdict).toBe('correct');
  });

  it('samma bokstäver utan accent är fel, och meddelandet säger att accenten avgör', () => {
    const r = checkForm('comi', item());
    expect(r.verdict).toBe('accent');
    expect(r.message).toBe('Accenten avgör formen. Rätt är comí, du skrev comi.');
  });

  it('fel accent (á i stället för í) är också fel accent, inte ett stavfel', () => {
    expect(checkForm('comá', item()).verdict).not.toBe('correct');
    const r = checkForm('comí'.normalize('NFD'), item());   // NFD och NFC är samma form
    expect(r.verdict).toBe('correct');
  });

  it('ñ är en egen bokstav: año är inte ano', () => {
    const r = checkForm('ensenar', item({ answer: 'enseñar', otherForms: [] }));
    expect(r.verdict).not.toBe('correct');
    expect(r.verdict).not.toBe('accent');
  });

  it('en annan känd form av verbet säger vilken: fel tempus eller person, inte ett stavfel', () => {
    const r = checkForm('comió', item());
    expect(r.verdict).toBe('other-form');
    expect(r.otherForm).toEqual({ form: 'comió', tense: 'preteritum', person: '3s' });
    expect(r.message).toBe('comió är Pretérito indefinido, 3:e person singular. Här ska det vara Pretérito indefinido, 1:a person singular: comí.');

    const tense = checkForm('como', item());
    expect(tense.message).toBe('como är Presente, 1:a person singular. Här ska det vara Pretérito indefinido, 1:a person singular: comí.');
  });

  it('en form för två personer (comía) beskrivs med den första personen', () => {
    expect(checkForm('comía', item()).message).toContain('Pretérito imperfecto, 1:a person singular');
  });

  it('en form utan person (participio) beskrivs utan person', () => {
    expect(checkForm('comido', item()).message).toBe('comido är Participio. Här ska det vara Pretérito indefinido, 1:a person singular: comí.');
  });

  it('en annan form med fel accent är den andra formen, inte "fel accent"', () => {
    // hablo (presens) för habló (pretérito 3s): samma bokstäver utan accent, men en egen känd form.
    const it3 = item({ id: 'hablar|preteritum|3s', lemma: 'hablar', person: '3s', answer: 'habló', otherForms: [{ form: 'hablo', tense: 'presens', person: '1s' }] });
    expect(checkForm('hablo', it3).verdict).toBe('other-form');
    expect(checkForm('hablo', { ...it3, otherForms: [] }).verdict).toBe('accent');
  });

  it('ett tryckfel är nästan rätt och säger var', () => {
    const r = checkForm('comii', item());
    expect(r.verdict).toBe('typo');
    expect(r.message).toBe('Nästan rätt: formen har 4 bokstäver, du skrev 5. Rätt form: comí.');
    expect(checkForm('cmí', item()).message).toContain('en bokstav saknas');
    expect(checkForm('comé', item()).message).toBe('Nästan rätt: bokstav 4 ska vara í (du skrev é). Rätt form: comí.');
  });

  it('en helt annan form visar rätt form och var ändelsen börjar', () => {
    const r = checkForm('comeré', item());
    expect(r.verdict).toBe('wrong');
    expect(r.message).toBe('Rätt form: comí. Början stämmer (com), ändelsen ska vara í.');
    expect(checkForm('xyz', item()).message).toBe('Rätt form: comí.');
  });

  it('inget svar och "Visa svaret"', () => {
    expect(checkForm('   ', item())).toMatchObject({ verdict: 'wrong', message: 'Du skrev inget. Rätt form: comí.' });
    expect(checkForm(null, item())).toMatchObject({ verdict: 'shown', given: '', message: 'Rätt form: comí.' });
  });

  it('längre former tål två tryckfel', () => {
    const long = item({ answer: 'estudiaríamos', otherForms: [] });
    expect(checkForm('estudiariamo', long).verdict).toBe('typo');   // accent + en bokstav
    expect(checkForm('estudiarimos', long).verdict).toBe('typo');
    expect(checkForm('estudiasemos', long).verdict).toBe('wrong');
  });
});

describe('describeDiff', () => {
  it.each([
    ['habla', 'habla', null],
    ['hable', 'habla', 'bokstav 5 ska vara a (du skrev e)'],
    ['hbala', 'habla', 'bokstav 2 och 3 är ombytta'],
    ['hbla', 'habla', 'en bokstav saknas'],
    ['hablaa', 'habla', 'en bokstav är för mycket'],
    ['xyzxy', 'habla', 'flera bokstäver skiljer sig'],
    ['ha', 'habla', 'formen har 5 bokstäver, du skrev 2'],
  ])('%s mot %s', (given, answer, expected) => expect(describeDiff(given, answer)).toBe(expected));
});

describe('uppgiften som text', () => {
  it('tempus och person, eller bara tempus utan person', () => {
    expect(taskText({ tenseName: 'Pretérito indefinido', person: '1p' })).toBe('Pretérito indefinido, 1:a person plural');
    expect(taskText({ tenseName: 'Gerundio', person: null })).toBe('Gerundio');
    expect(personLabel('3p')).toBe('3:e person plural');
    expect(personLabel(null)).toBeNull();
    expect(personLabel('9x')).toBeNull();
  });
});

describe('det enheten minns', () => {
  beforeEach(() => { kv.remove('hueco.conj:u1'); kv.remove('hueco.conj:u2'); kv.remove('hueco.conj.tense:u1'); });

  it('sparas per användare och läses tillbaka', () => {
    saveProgress('u1', remember({}, 'a|b|1s', true, 1000));
    expect(loadProgress('u1')).toEqual({ 'a|b|1s': { ok: true, at: 1000 } });
    expect(loadProgress('u2')).toEqual({});
    expect(loadProgress(undefined)).toEqual({});
  });

  it('skräp i lagringen ger tomt, inte ett fel', () => {
    kv.set('hueco.conj:u1', 'inte json');
    expect(loadProgress('u1')).toEqual({});
    kv.set('hueco.conj:u1', '[1,2]');
    expect(loadProgress('u1')).toEqual({});
    kv.set('hueco.conj:u1', JSON.stringify({ ok: { ok: true, at: 5 }, bad: { ok: 'ja', at: 5 }, nan: { ok: true, at: 'x' } }));
    expect(loadProgress('u1')).toEqual({ ok: { ok: true, at: 5 } });
  });

  it('det senaste utfallet gäller, och bara de senaste 400 kommer ihåg', () => {
    let p = remember({}, 'x', false, 1);
    p = remember(p, 'x', true, 2);
    expect(p.x).toEqual({ ok: true, at: 2 });
    let many = {};
    for (let i = 0; i < MAX_REMEMBERED + 25; i++) many = remember(many, `id${i}`, true, i);
    expect(Object.keys(many)).toHaveLength(MAX_REMEMBERED);
    expect(many).not.toHaveProperty('id0');
    expect(many).toHaveProperty(`id${MAX_REMEMBERED + 24}`);
  });

  it('skip är det som gick bra de senaste 14 dagarna, retry det som gick fel de senaste 3', () => {
    const now = 100 * DAY;
    const p = {
      'ok-new': { ok: true, at: now - 1 * DAY },
      'ok-old': { ok: true, at: now - 15 * DAY },
      'bad-new': { ok: false, at: now - 2 * DAY },
      'bad-old': { ok: false, at: now - 4 * DAY },
    };
    expect(skipIds(p, now)).toEqual(['ok-new']);
    expect(retryIds(p, now)).toEqual(['bad-new']);
  });

  it('listorna är senast först och inom serverns gränser', () => {
    const now = 100 * DAY;
    const p: Record<string, { ok: boolean; at: number }> = {};
    for (let i = 0; i < 200; i++) p[`ok${i}`] = { ok: true, at: now - i * 1000 };
    for (let i = 0; i < 20; i++) p[`bad${i}`] = { ok: false, at: now - i * 1000 };
    const skip = skipIds(p, now), retry = retryIds(p, now);
    expect(skip).toHaveLength(MAX_SKIP);
    expect(skip[0]).toBe('ok0');
    expect(retry).toHaveLength(MAX_RETRY);
    expect(retry[0]).toBe('bad0');
  });

  it('valt tempus sparas per användare och ogiltiga värden ger Anpassat', () => {
    expect(loadTense('u1', ['auto', 'presens'])).toBe('auto');
    saveTense('u1', 'presens');
    expect(loadTense('u1', ['auto', 'presens'])).toBe('presens');
    expect(loadTense('u1', ['auto', 'futurum'])).toBe('auto');
    expect(loadTense('u2', ['auto', 'presens'])).toBe('auto');
  });
});

describe('frågetexten och småtexter', () => {
  it('utelämnar tomma delar och Anpassat', () => {
    expect(conjugationQuery({})).toBe('');
    expect(conjugationQuery({ tense: 'auto', size: 5 })).toBe('?size=5');
    expect(conjugationQuery({ tense: 'preteritum', skip: ['a|b|1s', 'c|d|-'], retry: ['x|y|3p'], course: 1 }))
      .toBe('?tense=preteritum&skip=a%7Cb%7C1s%2Cc%7Cd%7C-&retry=x%7Cy%7C3p&course=1');
  });

  it('former och verb i singular och plural', () => {
    expect(tenseCounts({ forms: 1, verbs: 1 })).toBe('1 form, 1 verb');
    expect(tenseCounts({ forms: 412, verbs: 87 })).toBe('412 former, 87 verb');
    expect(totalForms([{ forms: 0 }, { forms: 3 }])).toBe(3);
    expect(scoreText(8, 10)).toBe('8 av 10 rätt');
  });
});
