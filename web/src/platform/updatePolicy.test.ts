import { describe, expect, it } from 'vitest';
import {
  ANCIENT_MS, HARD_REFRESH_COOLDOWN_MS, MIN_AWAY_FOR_CHECK_MS, RELOAD_COOLDOWN_MS, SERVER_NEWER_TOLERANCE_MS,
  compareBuilds, domDirty, isRoundRoute, shouldActivateNow, shouldHardRefresh
} from './updatePolicy';

const base = { route: '/', dirty: false, hiddenMs: 0, lastReloadAt: null, now: 1_000_000 };

describe('shouldActivateNow', () => {
  it('tar i bruk direkt på Hem, Statistik och Samlingar', () => {
    for (const route of ['/', '/statistik', '/samlingar', '/installningar', '/om']) expect(shouldActivateNow({ ...base, route })).toBe(true);
  });
  it('väntar mitt i en runda, tills rundan lämnas', () => {
    expect(shouldActivateNow({ ...base, route: '/runda/choice' })).toBe(false);
    expect(shouldActivateNow({ ...base, route: '/', roundActive: true })).toBe(false);
    expect(shouldActivateNow({ ...base, route: '/', roundActive: false })).toBe(true);
  });
  it('tar i bruk i en runda vid återupptagning efter minst 30 s (rundan sparas och tas upp igen)', () => {
    expect(shouldActivateNow({ ...base, route: '/runda/choice', hiddenMs: MIN_AWAY_FOR_CHECK_MS - 1 })).toBe(false);
    expect(shouldActivateNow({ ...base, route: '/runda/choice', hiddenMs: MIN_AWAY_FOR_CHECK_MS })).toBe(true);
    expect(shouldActivateNow({ ...base, route: '/runda/choice', hiddenMs: Infinity })).toBe(true);
  });
  it('nivåtestet och böjningen sparar inte mitt i: de får vänta tills man lämnar dem', () => {
    expect(shouldActivateNow({ ...base, route: '/placering', hiddenMs: 10 * 60_000 })).toBe(false);
    expect(shouldActivateNow({ ...base, route: '/bojning', hiddenMs: 10 * 60_000 })).toBe(false);
  });
  it('aldrig med osparad text', () => {
    expect(shouldActivateNow({ ...base, dirty: true })).toBe(false);
    expect(shouldActivateNow({ ...base, route: '/runda/x', dirty: true, hiddenMs: Infinity })).toBe(false);
  });
  it('skydd mot omladdningsloop', () => {
    expect(shouldActivateNow({ ...base, lastReloadAt: base.now - (RELOAD_COOLDOWN_MS - 1) })).toBe(false);
    expect(shouldActivateNow({ ...base, lastReloadAt: base.now - RELOAD_COOLDOWN_MS })).toBe(true);
  });
  it('isRoundRoute känner igen rundskärmarna men inte lika namn', () => {
    expect(isRoundRoute('/runda/choice')).toBe(true);
    expect(isRoundRoute('/placering')).toBe(true);
    expect(isRoundRoute('/rundan-hem')).toBe(false);
    expect(isRoundRoute('/')).toBe(false);
  });
});

describe('compareBuilds / shouldHardRefresh', () => {
  const t0 = Date.parse('2026-12-01T10:00:00Z');
  const at = (ms: number) => new Date(t0 + ms).toISOString();
  it('samma deploy (bygg-stegen skiljer minuter) är samma version', () => {
    expect(compareBuilds(at(0), at(5 * 60_000)).verdict).toBe('same');
    expect(compareBuilds(at(0), at(-60_000)).verdict).toBe('same');
  });
  it('servern nyare än toleransen, och mer än 7 dygn', () => {
    expect(compareBuilds(at(0), at(SERVER_NEWER_TOLERANCE_MS + 1)).verdict).toBe('server-newer');
    expect(compareBuilds(at(0), at(ANCIENT_MS + 1)).verdict).toBe('ancient');
  });
  it('okänt när en tid saknas eller är trasig', () => {
    expect(compareBuilds(null, at(0)).verdict).toBe('unknown');
    expect(compareBuilds(at(0), 'skräp').verdict).toBe('unknown');
  });
  it('hård uppdatering högst en gång per 10 minuter och aldrig två gånger för samma serverbygge', () => {
    const now = t0 + 10 * 60 * 60_000;
    const input = { verdict: 'server-newer' as const, serverBuild: 'B2', now };
    expect(shouldHardRefresh({ ...input, last: null })).toBe(true);
    expect(shouldHardRefresh({ ...input, last: { at: now - HARD_REFRESH_COOLDOWN_MS + 1, serverBuild: 'B1' } })).toBe(false);
    expect(shouldHardRefresh({ ...input, last: { at: now - HARD_REFRESH_COOLDOWN_MS, serverBuild: 'B1' } })).toBe(true);
    expect(shouldHardRefresh({ ...input, last: { at: now - 60 * 60_000, serverBuild: 'B2' } })).toBe(false);
    expect(shouldHardRefresh({ ...input, verdict: 'same', last: null })).toBe(false);
    expect(shouldHardRefresh({ ...input, verdict: 'unknown', last: null })).toBe(false);
    expect(shouldHardRefresh({ ...input, verdict: 'ancient', last: null })).toBe(true);
  });
});

describe('domDirty', () => {
  const doc = (active: object | null, dirtyMark = false) => ({ activeElement: active, querySelector: () => (dirtyMark ? {} : null) });
  it('fokuserat textfält med text är osparat, tomt är det inte', () => {
    expect(domDirty(doc({ tagName: 'INPUT', type: 'text', value: 'hola' }))).toBe(true);
    expect(domDirty(doc({ tagName: 'INPUT', type: 'text', value: '' }))).toBe(false);
    expect(domDirty(doc({ tagName: 'TEXTAREA', value: 'x' }))).toBe(true);
    expect(domDirty(doc({ tagName: 'INPUT', type: 'checkbox', value: 'on' }))).toBe(false);
    expect(domDirty(doc({ tagName: 'BUTTON' }))).toBe(false);
  });
  it('data-dirty och saknad dokument', () => {
    expect(domDirty(doc(null, true))).toBe(true);
    expect(domDirty(undefined)).toBe(false);
  });
});
