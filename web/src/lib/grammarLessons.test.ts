import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import { TRACK_NAMES, VERB_TRACKS, plainRule, splitMarked } from './grammar';

const { clearAuth, setTokens } = await import('./auth');
const { LEVELS, lessonFor, lessonSeen, lessonTags, markLessonSeen, shouldAutoShowLesson, trackOfCollection } = await import('./grammarLessons');

const tokens = (id: string) => ({ accessToken: `a-${id}`, expiresAt: '2099-01-01T00:00:00Z', refreshToken: `r-${id}`, user: { id, email: `${id}@x.se`, displayName: id, role: 'user' } });

describe('lärarförklaringar (ADR 0026)', () => {
  it('varje grammatikspår har en förklaring, och inga andra nycklar finns', () => {
    expect(lessonTags().sort()).toEqual(Object.keys(TRACK_NAMES).sort());
  });

  it.each(Object.keys(TRACK_NAMES))('%s: 3–6 rader, tre exempel med översättning och en rad om ett vanligt misstag', (tag) => {
    const l = lessonFor(tag)!;
    expect(l.lines.length).toBeGreaterThanOrEqual(3);
    expect(l.lines.length).toBeLessThanOrEqual(6);
    expect(l.examples).toHaveLength(3);
    for (const e of l.examples) { expect(e.es.length).toBeGreaterThan(8); expect(e.sv.length).toBeGreaterThan(8); expect(e.es).not.toBe(e.sv); }
    expect(l.mistake.length).toBeGreaterThan(30);
  });

  it('markeringarna *…* går jämnt upp (annars hamnar lang="es" fel) och inga rader är tomma', () => {
    for (const tag of lessonTags()) {
      const l = lessonFor(tag)!;
      for (const text of [...l.lines, l.mistake]) {
        expect((text.match(/\*/g) ?? []).length % 2, `${tag}: ${text}`).toBe(0);
        expect(plainRule(text).trim().length).toBeGreaterThan(10);
      }
      expect(splitMarked(l.mistake).some((p) => p.es), `${tag}: spanska ord ska vara markerade`).toBe(true);
    }
  });

  it('subjuntivo förklaras med WEIRDO, ojalá, para que, cuando framåtblickande och jämförelsen med svenskans "att"', () => {
    const text = lessonFor('presens-konjunktiv')!.lines.join(' ');
    for (const needle of ['WEIRDO', 'ojalá', 'para que', 'cuando', 'att', 'tvivel', 'känslor', 'önskan']) expect(text, needle).toContain(needle);
    const past = lessonFor('imperfekt-konjunktiv')!.lines.join(' ');
    expect(past).toContain('*si*');
    expect(past).toContain('*-ra*');
  });

  it('spårnamnen finns på servern och alla verbspår har en förklaring', () => {
    const cs = readFileSync(fileURLToPath(new URL('../../../src/Cloze.Api/GrammarTracks.cs', import.meta.url)), 'utf8');
    for (const tag of Object.keys(TRACK_NAMES)) expect(cs, tag).toContain(`"${TRACK_NAMES[tag]}"`);
    expect([...VERB_TRACKS].every((t) => lessonFor(t))).toBe(true);
  });

  it('samlingens slug blir spårets tag', () => {
    expect(trackOfCollection('gram-preteritum')).toBe('preteritum');
    expect(trackOfCollection('gram-presens-konjunktiv')).toBe('presens-konjunktiv');
    expect(trackOfCollection('top-1000')).toBeNull();
    expect(trackOfCollection(null)).toBeNull();
    expect(lessonFor(null)).toBeNull();
    expect(lessonFor('finns-inte')).toBeNull();
  });

  it('nivåerna är A2 till B2 i ordning', () => {
    expect([...LEVELS]).toEqual(['A2', 'B1', 'B2']);
  });
});

describe('första rundan i ett spår', () => {
  beforeEach(() => { clearAuth(); });

  it('förklaringen visas av sig själv första gången och inte efter att den stängts', () => {
    setTokens(tokens('lektion1'));
    expect(shouldAutoShowLesson('gram-presens-konjunktiv')).toBe('presens-konjunktiv');
    expect(lessonSeen('presens-konjunktiv')).toBe(false);
    markLessonSeen('presens-konjunktiv');
    expect(lessonSeen('presens-konjunktiv')).toBe(true);
    expect(shouldAutoShowLesson('gram-presens-konjunktiv')).toBeNull();
    // ett annat spår är oberört
    expect(shouldAutoShowLesson('gram-imperfekt')).toBe('imperfekt');
  });

  it('sparas per användare: ett kontobyte på samma enhet ärver inte', () => {
    setTokens(tokens('lektion2'));
    markLessonSeen('futurum');
    clearAuth();
    setTokens(tokens('lektion3'));
    expect(shouldAutoShowLesson('gram-futurum')).toBe('futurum');
  });

  it('ordförrådssamlingar, Dagens runda och utloggad visar ingen förklaring', () => {
    setTokens(tokens('lektion4'));
    expect(shouldAutoShowLesson('top-1000')).toBeNull();
    expect(shouldAutoShowLesson(undefined)).toBeNull();
    expect(shouldAutoShowLesson('gram-okänt')).toBeNull();
    clearAuth();
    expect(shouldAutoShowLesson('gram-futurum')).toBeNull();
  });
});
