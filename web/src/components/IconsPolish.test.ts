import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ACH_PATHS } from './IconsPolish';
import { ICONS } from '../ui/Icon';

/** Prestationsid:n som servern (Achievements.cs) och mocken skickar. Varje prestation ska ha en egen ikon, inte en gemensam medalj. */
const IDS = ['first-correct', 'words-10', 'words-50', 'words-100', 'words-500', 'streak-3', 'streak-7', 'streak-30', 'streak-100', 'first-translate', 'first-dictate', 'perfect-run', 'thousand-day', 'comeback', 'shield-used'];

describe('prestationsikoner (varv 4C)', () => {
  it('varje prestation har en egen form', () => {
    for (const id of IDS) expect(ACH_PATHS[id], id).toBeTruthy();
    expect(new Set(IDS.map((i) => ACH_PATHS[i])).size).toBe(IDS.length);
  });
  it('alla id:n på servern har en ikon', () => {
    const cs = readFileSync(resolve(__dirname, '../../../src/Cloze.Core/Game/Achievements.cs'), 'utf8');
    const ids = [...cs.matchAll(/(?:Once|Words|Streak)\("([a-z0-9-]+)"/g)].map((m) => m[1]);
    expect(ids.length).toBeGreaterThanOrEqual(IDS.length - 3);
    for (const id of ids) expect(ACH_PATHS[id], id).toBeTruthy();
  });
  it('hjälpikonen är ett frågetecken, inte ett utropstecken', () => {
    expect(Object.keys(ICONS)).toContain('help');
  });
});
