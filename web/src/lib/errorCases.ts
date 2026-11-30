import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { AccentMode } from './grading';
import type { Mode } from './types';

/** Ett delat felklassningsfall (tests/shared/error-cases.json). Bara testerna läser filen; servern kör samma fall i ErrorClassifierTests. */
export interface ErrorCase {
  name: string; mode: Mode; given: string | null; expected: string; accents: AccentMode; known: string[]; alternatives: string[];
  accentsMatter: boolean; lemma: string | null; morph: string | null; grammarTag: string | null;
  forms: { lemma: string; morph: string | null }[]; kind: string | null;
}

export const errorCases = JSON.parse(readFileSync(fileURLToPath(new URL('../../../tests/shared/error-cases.json', import.meta.url)), 'utf8')) as ErrorCase[];
