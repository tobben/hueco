import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { AccentMode } from './grading';
import type { Mode, Rating, Verdict } from './types';

/** Ett delat rättningsfall (tests/shared/grading-cases.json). Bara testerna läser filen. */
export interface GradingCase {
  name: string; mode: Mode; given: string | null; expected: string; reference: string | null; accents: AccentMode;
  known: string[]; alternatives: string[]; accentsMatter?: boolean; elapsedMs: number; hint: boolean;
  verdict: Verdict; lenient: boolean; meaningChanged: boolean; alternative: string | null; rating: Rating;
}

export const gradingCases = JSON.parse(readFileSync(fileURLToPath(new URL('../../../tests/shared/grading-cases.json', import.meta.url)), 'utf8')) as GradingCase[];
