import { beforeEach, describe, expect, it } from 'vitest';
import { kv } from '../platform';
import { clearAuth, getActiveCourseId, getAuth, isLoggedIn, returnPathAfterLogin, setMe, setTokens, signOut } from './auth';

const user = (id: string) => ({ id, email: `${id}@x.se`, displayName: id, role: 'user' });
const tokens = (id: string, n = 1) => ({ accessToken: `a${n}`, expiresAt: '2099-01-01T00:00:00Z', refreshToken: `r${n}`, user: user(id) });
const me = (id: string, course = 1) => ({ ...user(id), courses: [{ id: course, name: 'Spanska', targetLanguage: 'es', supportLanguage: 'en', startRank: 0, estimatedVocabulary: null, cefr: null, placementAt: null }], activeCourseId: course, emailVerified: true });

beforeEach(() => clearAuth());

describe('auth-lagret', () => {
  it('är utloggat från start och efter clearAuth', () => {
    expect(isLoggedIn()).toBe(false);
    expect(getAuth().user).toBeNull();
    expect(kv.get('hueco.auth')).toBeNull();
  });

  it('setTokens loggar in och sparar via plattformsadaptern', () => {
    setTokens(tokens('u1'));
    expect(isLoggedIn()).toBe(true);
    const saved = JSON.parse(kv.get('hueco.auth')!);
    expect(saved.refreshToken).toBe('r1');
    expect(saved.user.id).toBe('u1');
  });

  it('clearAuth tar bort allt sparat', () => {
    setTokens(tokens('u1'));
    clearAuth();
    expect(kv.get('hueco.auth')).toBeNull();
    expect(getAuth().refreshToken).toBe('');
  });

  it('en förnyelse (samma användare) behåller kontoprofilen och kursen', () => {
    setTokens(tokens('u1'));
    setMe(me('u1', 3));
    setTokens(tokens('u1', 2));
    expect(getAuth().me?.activeCourseId).toBe(3);
    expect(getActiveCourseId()).toBe(3);
  });

  it('en annan användare får aldrig den förras profil eller kurs', () => {
    setTokens(tokens('u1'));
    setMe(me('u1', 3));
    setTokens(tokens('u2'));
    expect(getAuth().me).toBeNull();
    expect(getActiveCourseId()).toBeUndefined();
  });

  it('setMe för någon annan än den inloggade ignoreras', () => {
    setTokens(tokens('u1'));
    setMe(me('u2'));
    expect(getAuth().me).toBeNull();
  });

  it('setMe uppdaterar visningsnamnet på användaren', () => {
    setTokens(tokens('u1'));
    setMe({ ...me('u1'), displayName: 'Nytt namn' });
    expect(getAuth().user?.displayName).toBe('Nytt namn');
  });
});

describe('vart man hamnar efter inloggning', () => {
  it('efter utgången session: tillbaka dit man var', () => {
    setTokens(tokens('u1'));
    clearAuth();
    expect(returnPathAfterLogin('/statistik')).toBe('/statistik');
  });

  it('efter medveten utloggning: Hem', () => {
    setTokens(tokens('u1'));
    signOut();
    expect(isLoggedIn()).toBe(false);
    expect(returnPathAfterLogin('/installningar')).toBe('/');
  });

  it('en ny inloggning nollställer minnet av utloggningen', () => {
    signOut();
    setTokens(tokens('u1'));
    clearAuth(); // sessionen går ut senare
    expect(returnPathAfterLogin('/samlingar')).toBe('/samlingar');
  });
});
