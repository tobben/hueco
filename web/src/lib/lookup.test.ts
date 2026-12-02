import { beforeEach, describe, expect, it, vi } from 'vitest';

const { ApiError, api } = await import('../api');
const { clearLookupCache, dictPosLabel, genderLabel, inflectionText, loadLookupMode, lookupErrorMessage, lookupWord, partsLine, posLine, rankText, saveLookupMode, sheetView, unknownTitle } = await import('./lookup');
type Lookup = import('./types').Lookup;

const found = (over: Partial<Lookup> = {}): Lookup => ({
  word: 'vive', lemma: 'vivir', partOfSpeech: 'verb', glosses: ['to live'], gender: null, frequencyRank: 138, inflectedFrom: 'vivir', relation: null, otherSenses: [],
  found: true, kind: 'entry', rule: null, note: null, parts: null, hint: null, suggestions: null,
  source: { name: 'Wiktionary via doozan/spanish_data', license: 'CC BY-SA 3.0', url: 'https://github.com/doozan/spanish_data', licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0/' }, ...over
});

const plain = (s: string) => s.replace(/\s/g, ' ');   // thousands() skriver icke-brytande mellanslag

beforeEach(() => { clearLookupCache(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('texter för ordboksposten', () => {
  it('ordklasser och genus på svenska', () => {
    expect(dictPosLabel('noun')).toBe('substantiv');
    expect(dictPosLabel('adj')).toBe('adjektiv');
    expect(dictPosLabel('okänd-nyckel')).toBe('okänd-nyckel');   // aldrig tomt
    expect(genderLabel('f')).toBe('femininum');
    expect(genderLabel('mf')).toBe('maskulinum eller femininum');
    expect(genderLabel(null)).toBeNull();
    expect(posLine('noun', 'f')).toBe('substantiv · femininum');
    expect(posLine('verb', null)).toBe('verb');
  });

  it('frekvensen: vanligaste ord nr N, eller ovanligt', () => {
    expect(rankText(250)).toBe('Vanligaste ord nr 250');
    expect(plain(rankText(1250))).toBe('Vanligaste ord nr 1 250');
    expect(rankText(null)).toMatch(/^Ovanligt ord/);
  });

  it('böjning: ordbokens egen relation, annars en allmän, och inget för grundformen', () => {
    expect(inflectionText({ inflectedFrom: null, relation: null })).toBeNull();
    expect(inflectionText({ inflectedFrom: 'vivir', relation: null })).toBe('böjd form av vivir');
    expect(inflectionText({ inflectedFrom: 'casa', relation: 'plural av casa' })).toBe('plural av casa');
  });
});

describe('lookupErrorMessage', () => {
  it('offline: begripligt, med nytt försök, utan statuskod', () => {
    const m = lookupErrorMessage(new ApiError('Kan inte nå servern.', 0, true));
    expect(m.text).toBe('Kan inte slå upp just nu. Ordslagning kräver nät.');
    expect(m.retry).toBe(true);
  });

  it('okänt ord är inget fel att försöka om, och gränsen säger vänta', () => {
    expect(lookupErrorMessage(new ApiError('Ordet finns inte i ordboken.', 404, false, 'unknown_word'))).toEqual({ text: 'Det här ordet finns inte i ordboken.', retry: false });
    expect(lookupErrorMessage(new ApiError('För många anrop.', 429, false, 'rate_limited', 30)).text).toMatch(/för snabbt/);
    expect(lookupErrorMessage(new ApiError('x', 401)).retry).toBe(false);
  });

  it('allt annat: allmänt fel utan serverns text eller statuskod', () => {
    const m = lookupErrorMessage(new ApiError('Servern svarade 502 Bad Gateway: <html>', 502));
    expect(m.text).toBe('Kan inte slå upp just nu. Försök igen om en stund.');
    expect(m.text).not.toMatch(/502|html/i);
    expect(lookupErrorMessage(new Error('något annat')).text).toMatch(/Kan inte slå upp/);
  });
});

describe('lookupWord', () => {
  it('normaliserar ordet och kommer ihåg svaret (ett uppslag per ord)', async () => {
    const spy = vi.spyOn(api, 'lookup').mockResolvedValue(found());
    expect(await lookupWord('vive')).toEqual({ kind: 'found', data: found() });
    await lookupWord('  vive ');
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith('vive', false);
  });

  it('ett okänt ord blir "unknown" och kommer också ihåg', async () => {
    const spy = vi.spyOn(api, 'lookup').mockRejectedValue(new ApiError('Ordet finns inte.', 404, false, 'unknown_word'));
    expect(await lookupWord('sed')).toEqual({ kind: 'unknown' });
    await lookupWord('sed');
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('ett okänt ord är 200 med found=false: "unknown" med serverns tips och förslag, och det kommer ihåg', async () => {
    const data = found({ found: false, kind: 'unknown', lemma: '', glosses: [], hint: 'Prova grundformen ”pero”.', suggestions: ['pero', 'perro'] });
    const spy = vi.spyOn(api, 'lookup').mockResolvedValue(data);
    expect(await lookupWord('peroz')).toEqual({ kind: 'unknown', data });
    await lookupWord('peroz');
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('ett namn och ett tal är "found" (inget fel)', async () => {
    vi.spyOn(api, 'lookup').mockResolvedValue(found({ kind: 'name', lemma: 'María', glosses: [], note: 'Ett namn.' }));
    expect((await lookupWord('María')).kind).toBe('found');
  });

  it('ett ord med stor bokstav skickas med den, och start=true ger ett eget svar i minnet', async () => {
    const spy = vi.spyOn(api, 'lookup').mockResolvedValue(found());
    await lookupWord('María', false);
    await lookupWord('María', true);
    await lookupWord('María', true);
    expect(spy.mock.calls).toEqual([['María', false], ['María', true]]);
    await lookupWord('casa', false);
    await lookupWord('casa', true);   // gemener: start spelar ingen roll
    expect(spy).toHaveBeenCalledTimes(3);
  });

  it('nätfel och gränsen cachas aldrig och kastas vidare, så att nästa tryck försöker igen', async () => {
    const spy = vi.spyOn(api, 'lookup').mockRejectedValueOnce(new ApiError('Kan inte nå servern.', 0, true)).mockResolvedValueOnce(found());
    await expect(lookupWord('vive')).rejects.toBeInstanceOf(ApiError);
    expect((await lookupWord('vive')).kind).toBe('found');
    expect(spy).toHaveBeenCalledTimes(2);

    vi.spyOn(api, 'lookup').mockRejectedValue(new ApiError('För många anrop.', 429, false, 'rate_limited'));
    await expect(lookupWord('annat')).rejects.toMatchObject({ status: 429 });
  });

  it('ett 404 utan koden unknown_word (till exempel "kursen finns inte") är ett fel, inte ett okänt ord', async () => {
    vi.spyOn(api, 'lookup').mockRejectedValue(new ApiError('Kursen finns inte.', 404));
    await expect(lookupWord('vive')).rejects.toBeInstanceOf(ApiError);
  });
});

describe('läget "Slå upp ord"', () => {
  it('sparas per enhet', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
    expect(loadLookupMode()).toBe(false);   // av som standard
    saveLookupMode(true);
    expect(store.get('hueco.lookupMode')).toBe('1');
    expect(loadLookupMode()).toBe(true);
    saveLookupMode(false);
    expect(loadLookupMode()).toBe(false);
  });

  it('tål att lagringen är blockerad (privat läge): ingen krasch, valet gäller visningen ut', () => {
    saveLookupMode(false);
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blockerad'); }, setItem: () => { throw new Error('blockerad'); }, removeItem: () => { throw new Error('blockerad'); } });
    expect(loadLookupMode()).toBe(false);
    expect(() => saveLookupMode(true)).not.toThrow();
    expect(loadLookupMode()).toBe(true);
    vi.unstubAllGlobals();
    saveLookupMode(false);
  });
});

describe('sheetView: den vänliga vyn (ADR 0023)', () => {
  it('ett okänt ord ger rubrik, tips, förslag som knappar, rapport (om meningen finns) och aldrig bara "finns inte i ordboken"', () => {
    const data = found({ found: false, kind: 'unknown', lemma: '', hint: 'Prova grundformen ”pero”.', suggestions: ['pero', 'perro', 'pelo', 'peor'] });
    const v = sheetView({ kind: 'unknown', data }, 'peros', true);
    expect(v).toMatchObject({ type: 'unknown', title: 'Hittar inte ”peros”.', hint: 'Prova grundformen ”pero”.', suggestions: ['pero', 'perro', 'pelo', 'peor'], canReport: true, wiktionary: true });
    expect(JSON.stringify(v)).not.toMatch(/finns inte i ordboken/);
    expect(sheetView({ kind: 'unknown', data }, 'peros', false)).toMatchObject({ canReport: false });
  });

  it('förslag utan dubbletter, utan ordet självt och högst fyra', () => {
    const data = found({ found: false, kind: 'unknown', suggestions: ['a', 'a', 'peros', 'b', 'c', 'd', 'e'] });
    expect((sheetView({ kind: 'unknown', data }, 'peros', false) as { suggestions: string[] }).suggestions).toEqual(['a', 'b', 'c', 'd']);
  });

  it('en äldre server (404 unknown_word utan data) ger ett standardtips och inga förslag', () => {
    const v = sheetView({ kind: 'unknown' }, 'sed', false);
    expect(v).toMatchObject({ type: 'unknown', suggestions: [], canReport: false });
    expect((v as { hint: string }).hint).toMatch(/stavningen/);
  });

  it('tal och namn är förklaringar, inte fel; ett namn visas med sin versal; en sammandragning kan inte sparas', () => {
    expect(sheetView({ kind: 'found', data: found({ kind: 'number', note: 'Ett tal.' }) }, '1984', false)).toEqual({ type: 'special', label: 'Tal', note: 'Ett tal.', title: '1984' });
    expect(sheetView({ kind: 'found', data: found({ kind: 'name', lemma: 'María', note: 'Ett namn.' }) }, 'maría', false)).toEqual({ type: 'special', label: 'Namn', note: 'Ett namn.', title: 'María' });
    expect(sheetView({ kind: 'found', data: found({ kind: 'contraction' }) }, 'del', false)).toMatchObject({ type: 'entry', save: false });
    expect(sheetView({ kind: 'found', data: found() }, 'vive', false)).toMatchObject({ type: 'entry', save: true });
    expect(sheetView({ kind: 'found', data: { ...found(), kind: undefined as unknown as string } }, 'vive', false)).toMatchObject({ type: 'entry' });   // svar från en äldre server
  });

  it('rubrik och delar', () => {
    expect(unknownTitle('x')).toBe('Hittar inte ”x”.');
    expect(partsLine([{ form: 'di' }, { form: 'me' }, { form: 'lo' }])).toBe('di + me + lo');
    expect(partsLine(null)).toBeNull();
    expect(partsLine([])).toBeNull();
  });
});
