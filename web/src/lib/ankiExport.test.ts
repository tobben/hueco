import { beforeEach, describe, expect, it, vi } from 'vitest';

const { api, ApiError } = await import('../api');
const { clearAuth, setTokens } = await import('./auth');
const A = await import('./ankiExport');

const user = { id: 'u1', email: 'a@b.se', displayName: 'T', role: 'user' };

beforeEach(() => {
  vi.restoreAllMocks();
  clearAuth();
  setTokens({ accessToken: 'a', expiresAt: '2099-01-01T00:00:00Z', refreshToken: 'r', user });
});

describe('Anki-export: ren logik', () => {
  it('filnamnet tas ur Content-Disposition, annars lokalt datum', () => {
    expect(A.ankiFilename('attachment; filename="hueco-anki-2026-11-30.txt"')).toBe('hueco-anki-2026-11-30.txt');
    expect(A.ankiFilename('attachment; filename=hueco-anki-2026-11-30.txt')).toBe('hueco-anki-2026-11-30.txt');
    expect(A.ankiFilename(null, new Date(2026, 0, 5))).toBe('hueco-anki-2026-01-05.txt');
    expect(A.ankiFilename('attachment', new Date(2026, 10, 30))).toBe('hueco-anki-2026-11-30.txt');
  });

  it('ett skumt filnamn från servern används aldrig (inga snedstreck eller bakåtsteg)', () => {
    expect(A.ankiFilename('attachment; filename="../../etc/passwd"', new Date(2026, 10, 30))).toBe('hueco-anki-2026-11-30.txt');
    expect(A.ankiFilename('attachment; filename="a b.txt"', new Date(2026, 10, 30))).toBe('hueco-anki-2026-11-30.txt');
  });

  it('räknar bara kortrader, inte filhuvudet eller tomma rader', () => {
    const file = '#separator:tab\n#html:true\n#deck:Hueco\nhueco:1\ta\tb\nhueco:2\tc\td\n\n';
    expect(A.countAnkiRows(file)).toBe(2);
    expect(A.countAnkiRows('#separator:tab\n')).toBe(0);
  });

  it('felmeddelanden är begripliga: 429 vänta, tomt omfång, nät och serverns egen text', () => {
    expect(A.ankiErrorMessage(new ApiError('För många anrop.', 429, false, 'rate_limited', null))).toMatch(/^Vänta en minut/);
    expect(A.ankiErrorMessage(new ApiError('För många anrop.', 429, false, 'rate_limited', 42))).toMatch(/^Vänta 42 sekunder/);
    expect(A.ankiErrorMessage(new ApiError('x', 404, false, 'nothing_to_export'))).toBe('Inga kort att exportera.');
    expect(A.ankiErrorMessage(new ApiError('x', 404))).toBe('Samlingen finns inte.');
    expect(A.ankiErrorMessage(new ApiError('För många kort för en fil (högst 20000).', 422, false, 'export_too_large'))).toContain('För många kort');
    expect(A.ankiErrorMessage(new ApiError('nät', 0, true))).toContain('kräver nät');
    expect(A.ankiErrorMessage(new Error('okänt'))).toBe('Något gick fel. Försök igen.');
  });

  it('alla fyra omfången finns med svenska namn och förklaring', () => {
    expect(A.ANKI_SCOPES.map((s) => s.id)).toEqual(['learned', 'seen', 'hard', 'collection']);
    expect(A.ANKI_SCOPES.every((s) => s.label.length > 0 && s.hint.length > 0)).toBe(true);
  });
});

describe('Anki-export: anropet', () => {
  const textFile = (status = 200) => new Response('#separator:tab\nhueco:1\ta\tb\n', { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': 'attachment; filename="hueco-anki-2026-11-30.txt"' } });

  it('skickar scope, samling och taggar, och ger tillbaka filen och filnamnet', async () => {
    let url = '';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (u) => { url = String(u); return textFile(); });
    const r = await api.exportAnki('collection', { collection: 'top-1000', tags: true });
    expect(url).toContain('/api/v1/me/export/anki?scope=collection&collection=top-1000&tags=true');
    expect(await r.blob.text()).toContain('hueco:1');
    expect(r.disposition).toContain('hueco-anki-2026-11-30.txt');
  });

  it('skickar bara samlingen när omfånget är samling, och inga taggar när de är av', async () => {
    let url = '';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (u) => { url = String(u); return textFile(); });
    await api.exportAnki('seen', { collection: 'top-1000', tags: false });
    expect(url).toMatch(/me\/export\/anki\?scope=seen$/);
  });

  it('429 ger ett ApiError med Retry-After, och 404 behåller felkoden', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({ error: 'För många anrop. Försök igen om 30 sekunder.', code: 'rate_limited' }), { status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': '30' } }));
    await expect(api.exportAnki('seen')).rejects.toMatchObject({ status: 429, retryAfter: 30, code: 'rate_limited' });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({ error: 'Inga kort att exportera.', code: 'nothing_to_export' }), { status: 404, headers: { 'Content-Type': 'application/json' } }));
    await expect(api.exportAnki('learned')).rejects.toMatchObject({ status: 404, code: 'nothing_to_export' });
  });
});
