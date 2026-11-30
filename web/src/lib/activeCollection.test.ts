import { beforeEach, describe, expect, it } from 'vitest';

const { clearAuth, setMe, setTokens } = await import('./auth');
const { activeCollectionKey, currentScope, getActiveCollection, roundQuery, setActiveCollection } = await import('./activeCollection');

const tokens = (id: string) => ({ accessToken: `a-${id}`, expiresAt: '2099-01-01T00:00:00Z', refreshToken: `r-${id}`, user: { id, email: `${id}@x.se`, displayName: id, role: 'user' } });
const me = (id: string, course: number) => ({
  id, email: `${id}@x.se`, displayName: id, role: 'user', emailVerified: true, activeCourseId: course,
  courses: [{ id: course, name: 'K', targetLanguage: 'es', supportLanguage: 'en', startRank: 0, estimatedVocabulary: null, cefr: null, placementAt: null }]
});

describe('aktiv samling', () => {
  beforeEach(() => {
    clearAuth();
    for (const u of ['u1', 'u2']) for (const c of [0, 1, 2]) setActiveCollection(null, { userId: u, courseId: c || null });
  });

  it('är null (alla samlingar) från början, och utan inloggning', () => {
    setTokens(tokens('u1'));
    expect(getActiveCollection()).toBeNull();
    clearAuth();
    expect(getActiveCollection()).toBeNull();
    expect(currentScope()).toBeNull();
  });

  it('sparas per användare: ett kontobyte på samma enhet ärver inte valet', () => {
    setTokens(tokens('u1'));
    setMe(me('u1', 1));
    setActiveCollection('top-1000');
    expect(getActiveCollection()).toBe('top-1000');

    clearAuth();
    setTokens(tokens('u2'));
    setMe(me('u2', 1));
    expect(getActiveCollection()).toBeNull();

    clearAuth();
    setTokens(tokens('u1'));
    setMe(me('u1', 1));
    expect(getActiveCollection()).toBe('top-1000');   // u1:s val finns kvar
  });

  it('sparas per kurs', () => {
    setTokens(tokens('u1'));
    setMe(me('u1', 1));
    setActiveCollection('top-1000');
    setMe(me('u1', 2));
    expect(getActiveCollection()).toBeNull();
    setActiveCollection('top-5000');
    setMe(me('u1', 1));
    expect(getActiveCollection()).toBe('top-1000');
  });

  it('null nollställer valet (alla samlingar)', () => {
    setTokens(tokens('u1'));
    setActiveCollection('top-2000');
    setActiveCollection(null);
    expect(getActiveCollection()).toBeNull();
  });

  it('nyckeln innehåller användare och kurs', () => {
    expect(activeCollectionKey({ userId: 'u9', courseId: 3 })).toBe('hueco.collection:u9:3');
    expect(activeCollectionKey({ userId: 'u9', courseId: null })).toBe('hueco.collection:u9:0');
  });

  it('bygger söksträngen för en runda', () => {
    expect(roundQuery(null)).toBe('');
    expect(roundQuery(undefined)).toBe('');
    expect(roundQuery('top-1000')).toBe('?collection=top-1000');
    expect(roundQuery('a b')).toBe('?collection=a%20b');
    expect(roundQuery(null, { focus: 'hard' })).toBe('?focus=hard');
    expect(roundQuery('top-1000', { focus: 'hard' })).toBe('?collection=top-1000&focus=hard');
    // Dagens runda väljer själv: en vald samling hör inte till den.
    expect(roundQuery('top-1000', { smart: true })).toBe('?smart=1');
    expect(roundQuery(null, { smart: true })).toBe('?smart=1');
  });
});
