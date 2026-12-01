import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
// @ts-expect-error mocken är vanlig .mjs utan typer
import { suggestWeek } from '../dev-mock/week.mjs';

interface Case {
  name: string; dayIndex: number; playedToday: boolean; playedDays: number; goal: number;
  grammar: { name: string; collection: string; accuracyPct: number } | null; error: { kind: string; name: string; sharePct: number } | null;
  kind: string; days: number | null; collection: string | null; errorKind: string | null; text: string;
}
const cases = JSON.parse(readFileSync(fileURLToPath(new URL('../../tests/shared/week-suggestions.json', import.meta.url)), 'utf8')) as Case[];

/** Mockens veckoförslag körs mot samma delade fall som servern (WeekSuggestionTests, tests/shared/week-suggestions.json). */
describe('mockens veckoförslag speglar servern (delade fall)', () => {
  it('fallen täcker alla slags förslag', () => {
    expect(new Set(cases.map((c) => c.kind))).toEqual(new Set(['finish-week', 'days', 'grammar', 'errors', 'keep']));
  });

  it.each(cases.map((c) => [c.name, c] as const))('%s', (_n, c) => {
    const s = suggestWeek(c.dayIndex, c.playedToday, c.playedDays, c.goal, c.grammar, c.error);
    expect(s).toEqual({ kind: c.kind, text: c.text, days: c.days, collection: c.collection, errorKind: c.errorKind });
  });
});
