import { beforeEach, describe, expect, it, vi } from 'vitest';

const { ApiError, api } = await import('../api');
const { clearLookupCache, dictPosLabel, genderLabel, inflectionText, loadLookupMode, lookupErrorMessage, lookupWord, posLine, rankText, saveLookupMode } = await import('./lookup');
type Lookup = import('./types').Lookup;

const found = (over: Partial<Lookup> = {}): Lookup => ({
  word: 'vive', lemma: 'vivir', partOfSpeech: 'verb', glosses: ['to live'], gender: null, frequencyRank: 138, inflectedFrom: 'vivir', relation: null, otherSenses: [],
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
    expect(await lookupWord('Vive')).toEqual({ kind: 'found', data: found() });
    await lookupWord('  VIVE ');
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith('vive');
  });

  it('ett okänt ord blir "unknown" och kommer också ihåg', async () => {
    const spy = vi.spyOn(api, 'lookup').mockRejectedValue(new ApiError('Ordet finns inte.', 404, false, 'unknown_word'));
    expect(await lookupWord('sed')).toEqual({ kind: 'unknown' });
    await lookupWord('sed');
    expect(spy).toHaveBeenCalledTimes(1);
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
