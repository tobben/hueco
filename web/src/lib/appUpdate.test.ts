import { describe, expect, it, vi } from 'vitest';
import { createAppUpdate } from './appUpdate';
import { createUpdateChannel } from '../platform';

const T0 = Date.parse('2026-12-01T10:00:00Z');
const iso = (ms: number) => new Date(T0 + ms).toISOString();

function setup(over: Parameters<typeof createAppUpdate>[0] = {}) {
  const channel = createUpdateChannel();
  const apply = vi.fn(async () => undefined);
  const hard = vi.fn(async () => undefined);
  const reg = { update: vi.fn(async () => undefined) };
  channel.setRegistration(reg);
  const au = createAppUpdate({
    channel, clientBuild: iso(0), serverBuild: async () => iso(0), route: () => '/', dirty: () => false,
    lastReloadAt: () => null, lastHard: () => null, hardRefresh: hard, sleep: async () => undefined, now: () => T0 + 10 * 3600_000, ...over
  });
  return { channel, apply, hard, reg, au };
}

describe('appUpdate.tryActivate', () => {
  it('tar en väntande version i bruk på Hem utan tryck, men inte mitt i en runda', () => {
    const a = setup();
    a.channel.markAvailable(a.apply);
    expect(a.au.tryActivate()).toBe(true);
    expect(a.apply).toHaveBeenCalledWith(true);

    const b = setup({ route: () => '/runda/choice' });
    b.channel.markAvailable(b.apply);
    expect(b.au.tryActivate()).toBe(false);
    expect(b.au.tryActivate(60_000)).toBe(true);              // återupptagning efter en minut: rundan sparas och tas upp igen
  });
  it('gör inget när ingen version väntar, eller vid osparad text', () => {
    const a = setup();
    expect(a.au.tryActivate()).toBe(false);
    const b = setup({ dirty: () => true });
    b.channel.markAvailable(b.apply);
    expect(b.au.tryActivate()).toBe(false);
    expect(b.apply).not.toHaveBeenCalled();
  });
});

describe('appUpdate.check', () => {
  it('en version som blir klar strax efter en återupptagning (30 s+) tas i bruk även i en runda', async () => {
    let t = T0 + 10 * 3600_000;
    const a = setup({ route: () => '/runda/choice', now: () => t });
    await a.au.check(40_000);
    a.channel.markAvailable(a.apply);                          // workern blev klar några sekunder senare
    t += 8_000;
    expect(a.au.tryActivate()).toBe(true);
    const b = setup({ route: () => '/runda/choice', now: () => t });
    await b.au.check(40_000);
    t += 60_000;                                               // för sent: inte längre "nyss"
    b.channel.markAvailable(b.apply);
    expect(b.au.tryActivate()).toBe(false);
  });
  it('kollar workern och tar en hittad version i bruk', async () => {
    const a = setup();
    a.reg.update.mockImplementation(async () => { a.channel.markAvailable(a.apply); });
    await a.au.check(0);
    expect(a.reg.update).toHaveBeenCalled();
    expect(a.apply).toHaveBeenCalled();
    expect(a.hard).not.toHaveBeenCalled();
  });
  it('hoppar över korta byten till en annan app (under 30 s)', async () => {
    const a = setup();
    await a.au.check(5_000);
    expect(a.reg.update).not.toHaveBeenCalled();
    await a.au.check(30_000);
    expect(a.reg.update).toHaveBeenCalled();
  });
  it('hård uppdatering när servern är nyare och ingen ny worker hittats', async () => {
    const a = setup({ serverBuild: async () => iso(3 * 3600_000) });
    await a.au.check(0);
    expect(a.hard).toHaveBeenCalledWith(iso(3 * 3600_000));
  });
  it('ingen hård uppdatering om workern hann hitta en ny version inom väntetiden', async () => {
    const a = setup({ serverBuild: async () => iso(3 * 3600_000), sleep: async () => { a.channel.markAvailable(a.apply); } });
    await a.au.check(0);
    expect(a.hard).not.toHaveBeenCalled();
    expect(a.apply).toHaveBeenCalled();
  });
  it('spärr: inte igen inom 10 minuter eller för samma serverbygge, och inte mitt i en runda', async () => {
    const server = iso(3 * 3600_000);
    const recent = setup({ serverBuild: async () => server, lastHard: () => ({ at: T0 + 10 * 3600_000 - 60_000, serverBuild: 'annat' }) });
    await recent.au.check(0);
    expect(recent.hard).not.toHaveBeenCalled();
    const same = setup({ serverBuild: async () => server, lastHard: () => ({ at: T0, serverBuild: server }) });
    await same.au.check(0);
    expect(same.hard).not.toHaveBeenCalled();
    const round = setup({ serverBuild: async () => server, route: () => '/runda/choice' });
    await round.au.check(0);
    expect(round.hard).not.toHaveBeenCalled();
  });
  it('nödutgång: appen mer än 7 dygn äldre än servern', async () => {
    const a = setup({ serverBuild: async () => iso(8 * 24 * 3600_000) });
    await a.au.check(0);
    expect(a.hard).toHaveBeenCalledOnce();
  });
  it('tyst offline och utan jämförbara tider', async () => {
    const a = setup({ serverBuild: async () => { throw new TypeError('Load failed'); } });
    await a.au.check(0);
    const b = setup({ clientBuild: null, serverBuild: async () => iso(9 * 24 * 3600_000) });
    await b.au.check(0);
    expect(a.hard).not.toHaveBeenCalled();
    expect(b.hard).not.toHaveBeenCalled();
  });
});

describe('updates.check (Om-sidan)', () => {
  it('latest, updating, offline och unsupported', async () => {
    const ch = createUpdateChannel();
    expect(await ch.check()).toBe('unsupported');
    const reg: { update: () => Promise<void>; waiting?: object | null } = { update: async () => undefined };
    ch.setRegistration(reg);
    expect(await ch.check()).toBe('latest');
    reg.waiting = {};
    expect(await ch.check()).toBe('updating');
    ch.setRegistration({ update: async () => { throw new TypeError('Load failed'); } });
    expect(await ch.check()).toBe('offline');
  });
});
