import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
// @ts-expect-error mocken är vanlig .mjs utan typer
import { MIN_ANSWERS_TO_SHOW, classify, percent, tally } from '../dev-mock/accuracy.mjs';

interface Row { verdict: string; gap: string; n: number }
interface Summary { answers: number; right: number; nearly: number; pct: number | null }
interface Shared {
  classify: { verdict: string; gap: string; outcome: string }[];
  percent: { right: number; answers: number; min: number; pct: number | null }[];
  histories: { name: string; rows: Row[]; all: Summary; grammar: Summary | null }[];
}
const shared = JSON.parse(readFileSync(fileURLToPath(new URL('../../tests/shared/accuracy-cases.json', import.meta.url)), 'utf8')) as Shared;

/** Mockens träffsäkerhet körs mot samma delade fall som servern (AccuracyTests, AccuracyConsistencyTests, tests/shared/accuracy-cases.json). */
describe('mockens träffsäkerhet speglar servern (delade fall, ADR 0020)', () => {
  it.each(shared.classify.map((c) => [`${c.verdict}/${c.gap}`, c] as const))('%s', (_n, c) => {
    expect(classify(c.verdict, c.gap === 'grammar')).toBe(c.outcome);
  });

  it.each(shared.percent.map((c) => [`${c.right}/${c.answers} (min ${c.min})`, c] as const))('procent %s', (_n, c) => {
    expect(percent(c.right, c.answers, c.min)).toBe(c.pct);
  });

  it.each(shared.histories.map((h) => [h.name, h] as const))('historik: %s', (_n, h) => {
    const rows = h.rows.flatMap((r) => Array.from({ length: r.n }, () => ({ verdict: r.verdict, grammarGap: r.gap === 'grammar' })));
    const all = tally(rows);
    expect({ answers: all.answers, right: all.right, nearly: all.nearly, pct: percent(all.right, all.answers, MIN_ANSWERS_TO_SHOW) }).toEqual(h.all);
    const g = tally(rows.filter((r) => r.grammarGap));
    if (h.grammar === null) expect(g.answers).toBeLessThan(10);
    else expect({ answers: g.answers, right: g.right, nearly: g.nearly, pct: percent(g.right, g.answers) }).toEqual(h.grammar);
  });
});
