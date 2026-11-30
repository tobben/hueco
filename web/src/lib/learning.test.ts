import { beforeEach, describe, expect, it, vi } from 'vitest';

const { api, ApiError } = await import('../api');
const { clearAuth, setTokens } = await import('./auth');
const L = await import('./learning');

const user = { id: 'u1', email: 'a@b.se', displayName: 'T', role: 'user' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
  vi.restoreAllMocks();
  clearAuth();
  setTokens({ accessToken: 'a', expiresAt: '2099-01-01T00:00:00Z', refreshToken: 'r', user });
});

describe('placeringstest: klienten', () => {
  it('skickar "Vet inte" som answer: null och behåller ordningen', async () => {
    let sent: unknown;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => { sent = { url: String(url), body: JSON.parse(String(init?.body)) }; return json({}); });
    await api.submitPlacement([{ clozeId: 3, answer: 'está' }, { clozeId: 9, answer: null }]);
    expect(sent).toMatchObject({ url: expect.stringContaining('/api/v1/placement/results'), body: { answers: [{ clozeId: 3, answer: 'está' }, { clozeId: 9, answer: null }] } });
  });

  it('startrang skickas till rätt kurs, 0 = från början', async () => {
    let call: { url: string; method?: string; body: unknown } | undefined;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => { call = { url: String(url), method: init?.method, body: JSON.parse(String(init?.body)) }; return new Response(null, { status: 204 }); });
    await api.setStartRank(7, 0);
    expect(call).toMatchObject({ url: expect.stringContaining('/api/v1/courses/7/start-rank'), method: 'PUT', body: { startRank: 0 } });
  });

  it('uppskattningen skrivs med mellanrum och avrundas till 50', () => {
    expect(L.estimateText(3512)).toMatch(/^≈ 3\s500 ord$/);
    expect(L.estimateText(480)).toBe('≈ 500 ord');
  });

  it('progress visar x av N och aldrig mer än N', () => {
    expect(L.placementProgress(0, 20).text).toBe('1 av 20');
    expect(L.placementProgress(19, 20).text).toBe('20 av 20');
    expect(L.placementProgress(20, 20)).toMatchObject({ text: '20 av 20', pct: 100 });
  });

  it('textalternativet till diagrammet nämner varje band utan att förlita sig på färg, och tunna band flaggas', () => {
    const bands = [
      { fromRank: 1, toRank: 500, items: 4, correct: 4, knownShare: 1 },
      { fromRank: 501, toRank: 1500, items: 0, correct: 0, knownShare: 0 },
      { fromRank: 1501, toRank: 3000, items: 4, correct: 1, knownShare: 0.25 }
    ];
    const text = L.bandsSummary(bands);
    expect(text).toContain('100 % kända (4 av 4)');
    expect(text).toContain('inga frågor');
    expect(text).toContain('25 % kända (1 av 4)');
    expect(L.hasThinBand(bands)).toBe(true);
    expect(L.hasThinBand(bands.filter((b) => b.items > 0))).toBe(false);
  });
});

describe('dagligt mål', () => {
  it('visas som "x av y poäng" och dolts helt när målet är 0', () => {
    expect(L.goalText({ target: 100, points: 80, reached: false })).toMatchObject({ label: 'Dagens mål: 80 av 100 poäng', pct: 80, reached: false });
    expect(L.goalText({ target: 0, points: 50, reached: false })).toBeNull();
  });
  it('går inte över 100 % och bär med sig reached', () => {
    expect(L.goalText({ target: 100, points: 140, reached: true })).toMatchObject({ pct: 100, reached: true });
  });
});

describe('AI-förklaring', () => {
  it('felmeddelandena är tydliga för 429, 501, 502 och offline', () => {
    expect(L.explainErrorMessage(new ApiError('x', 429, false, 'limit_reached'))).toMatch(/gräns är nådd.*redan hämtade/i);
    expect(L.explainErrorMessage(new ApiError('Många förklaringar skapas just nu.', 429, false, 'busy'))).toBe('Många förklaringar skapas just nu.');
    expect(L.explainErrorMessage(new ApiError('x', 501, false, 'feature_disabled'))).toMatch(/avstängda/);
    expect(L.explainErrorMessage(new ApiError('x', 502, false, 'explain_failed'))).toMatch(/inte skapas/);
    expect(L.explainErrorMessage(new ApiError('x', 0, true))).toBe(L.NEEDS_NETWORK);
  });

  it('skickar vald språkkod och köar aldrig: nätfel kastas vidare', async () => {
    let body: unknown;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_u, init) => { body = JSON.parse(String(init?.body)); return json({ text: 't', language: 'en', cached: false, aiGenerated: true, remainingToday: 1 }); });
    await api.explain(12, 'en');
    expect(body).toEqual({ clozeId: 12, language: 'en' });
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
    await expect(api.explain(12, 'sv')).rejects.toMatchObject({ network: true });
  });
});

describe('anteckning, dölj och rapportera', () => {
  it('anteckningens gräns är 500 tecken och räknaren visar kvarvarande', () => {
    expect(L.NOTE_MAX).toBe(500);
    expect(L.noteLeft('')).toBe(500);
    expect(L.noteLeft('x'.repeat(120))).toBe(380);
  });

  it('tom anteckning skickas som tom text (raderar) och kommentar utan innehåll som null', async () => {
    const sent: { url: string; body: unknown }[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (u, init) => { sent.push({ url: String(u), body: init?.body ? JSON.parse(String(init.body)) : undefined }); return new Response(null, { status: 204 }); });
    await api.saveNote(5, '');
    await api.report(5, 'wrong-audio', '   ');
    expect(sent[0]).toMatchObject({ url: expect.stringContaining('/cards/5/note'), body: { text: '' } });
    expect(sent[1]).toMatchObject({ url: expect.stringContaining('/cards/5/report'), body: { reason: 'wrong-audio', comment: null } });
  });

  it('rapportorsakerna är exakt de som servern känner till', () => {
    expect(L.REPORT_REASONS.map((r) => r.id)).toEqual(['bad-sentence', 'wrong-translation', 'wrong-audio', 'other']);
    expect(L.actionErrorMessage(new ApiError('x', 0, true))).toBe(L.NEEDS_NETWORK);
  });

  it('fokus på svåra ord läggs på sessionsanropet', async () => {
    let url = '';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (u) => { url = String(u); return json({ cards: [], today: { dueRemaining: 0, newRemaining: 0 } }); });
    await api.session('choice', undefined, null, 'hard');
    expect(url).toContain('focus=hard');
    await api.session('choice');
    expect(url).not.toContain('focus');
  });
});
