import { beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as unknown as { window: EventTarget }).window = new EventTarget();

const { clearAuth, setMe, setTokens } = await import('./auth');
const { SAVED_WORDS_TTL_MS, clearSavedWords, isWordSaved, noteWordRemoved, noteWordSaved, primeSavedWords } = await import('./savedWords');

const tokens = (id: string) => ({
  accessToken: `a-${id}`, expiresAt: '2099-01-01T00:00:00Z', refreshToken: `r-${id}`,
  user: { id, email: `${id}@x.se`, displayName: id, role: 'user' }
});
const me = (id: string, course: number) => ({
  id, email: `${id}@x.se`, displayName: id, role: 'user', emailVerified: true, activeCourseId: course,
  courses: [{ id: course, name: 'Spanska', targetLanguage: 'es', supportLanguage: 'en', startRank: 0, estimatedVocabulary: null, cefr: null, placementAt: null }]
});
const list = (...lemmas: string[]) => ({ words: lemmas.map((lemma) => ({ lemma })) });

beforeEach(() => {
  clearSavedWords();
  clearAuth();
  setTokens(tokens('u1') as never);
  setMe(me('u1', 1) as never);
});

describe('cache över sparade ord', () => {
  it('hämtar listan en gång och svarar sedan ur minnet', async () => {
    const load = vi.fn(async () => list('perro', 'Madrid'));
    expect(await isWordSaved('perro', load)).toBe(true);
    expect(await isWordSaved('madrid', load)).toBe(true);   // versaler spelar ingen roll
    expect(await isWordSaved('gato', load)).toBe(false);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('samtidiga frågor delar ett anrop', async () => {
    let release!: () => void;
    const load = vi.fn(() => new Promise<ReturnType<typeof list>>((r) => { release = () => r(list('perro')); }));
    const a = isWordSaved('perro', load);
    const b = isWordSaved('gato', load);
    release();
    expect(await a).toBe(true);
    expect(await b).toBe(false);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('spara och ta bort syns direkt utan ny hämtning', async () => {
    const load = vi.fn(async () => list('perro'));
    await isWordSaved('perro', load);
    noteWordSaved('gato');
    expect(await isWordSaved('gato', load)).toBe(true);
    noteWordRemoved('perro');
    expect(await isWordSaved('perro', load)).toBe(false);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('en hämtning som började före en ändring kastas, så att ändringen inte försvinner', async () => {
    let release!: () => void;
    const load = vi.fn(() => new Promise<ReturnType<typeof list>>((r) => { release = () => r(list('perro')); }));
    const first = isWordSaved('gato', load);
    noteWordSaved('gato');
    release();
    await first;
    const reload = vi.fn(async () => list('perro', 'gato'));
    expect(await isWordSaved('gato', reload)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);   // den gamla hämtningen cachades inte
  });

  it('cachen går ut efter en stund, och ett fel cachas inte', async () => {
    const now = 1_000_000;
    const load = vi.fn(async () => list('perro'));
    await isWordSaved('perro', load, now);
    await isWordSaved('perro', load, now + SAVED_WORDS_TTL_MS - 1);
    expect(load).toHaveBeenCalledTimes(1);
    await isWordSaved('perro', load, now + SAVED_WORDS_TTL_MS + 1);
    expect(load).toHaveBeenCalledTimes(2);

    clearSavedWords();
    const bad = vi.fn(async () => { throw new Error('nät'); });
    await expect(isWordSaved('perro', bad)).rejects.toThrow('nät');
    expect(await isWordSaved('perro', load)).toBe(true);   // nästa fråga försöker igen
  });

  it('är skild per användare och kurs, och Mina ord-listan kan fylla cachen', async () => {
    primeSavedWords([{ lemma: 'perro' }]);
    const load = vi.fn(async () => list());
    expect(await isWordSaved('perro', load)).toBe(true);
    expect(load).not.toHaveBeenCalled();

    setMe(me('u1', 2) as never);   // annan kurs
    expect(await isWordSaved('perro', load)).toBe(false);
    expect(load).toHaveBeenCalledTimes(1);

    clearAuth();
    setTokens(tokens('u2') as never);
    setMe(me('u2', 1) as never);   // annan användare, samma kurs som först
    expect(await isWordSaved('perro', load)).toBe(false);
    expect(load).toHaveBeenCalledTimes(2);
  });
});
