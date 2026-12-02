import { kv } from '../platform';

/** Avsnitten i Inställningar, i den ordning de visas. */
export const SECTION_IDS = ['ovning', 'utseende', 'konto', 'data', 'ovrigt'] as const;
export type SectionId = (typeof SECTION_IDS)[number];
export type Choices = Partial<Record<SectionId, boolean>>;

/** Standard: Övning och Utseende och ljud öppna, resten hopfällda. */
export const DEFAULT_OPEN: Record<SectionId, boolean> = { ovning: true, utseende: true, konto: false, data: false, ovrigt: false };

const KEY = 'hueco.settings.sections';

/** Hash som öppnar ett avsnitt: avsnittets eget id och några delar inuti det, så att en djuplänk hamnar rätt. */
const HASH_TO_SECTION: Record<string, SectionId> = {
  ovning: 'ovning', utseende: 'utseende', konto: 'konto', data: 'data', 'mina-data': 'data', ovrigt: 'ovrigt',
  losenord: 'konto', epost: 'konto', anki: 'data', niva: 'ovrigt', dolda: 'ovrigt', om: 'ovrigt'
};

/** Avsnittet en hash (`#konto`) hör till, eller null. */
export function sectionForHash(hash: string): SectionId | null {
  const id = hash.replace(/^#/, '').toLowerCase();
  return Object.prototype.hasOwnProperty.call(HASH_TO_SECTION, id) ? HASH_TO_SECTION[id] : null;
}

/** Användarens egna val (bara det hen faktiskt har tryckt på), ur lagrad text. Ogiltigt ger {}. */
export function parseChoices(raw: string | null): Choices {
  if (!raw) return {};
  try {
    const v: unknown = JSON.parse(raw);
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    const out: Choices = {};
    for (const id of SECTION_IDS) { const x = (v as Record<string, unknown>)[id]; if (typeof x === 'boolean') out[id] = x; }
    return out;
  } catch { return {}; }
}

export function loadChoices(): Choices {
  try { return parseChoices(kv.get(KEY)); } catch { return {}; }
}

export function saveChoices(choices: Choices): void {
  try { kv.set(KEY, JSON.stringify(choices)); } catch { /* bara en bekvämlighet per enhet */ }
}

/**
 * Vilka avsnitt som är öppna när skärmen visas: standard, överstyrt av det användaren valt förra gången, och sedan
 * tvingat öppet det som sidan kräver (en hash-länk, eller Konto när e-postadressen inte är bekräftad).
 * Det tvingade sparas aldrig som ett val.
 */
export function initialOpen(choices: Choices, opts: { hash?: string; emailUnverified?: boolean } = {}): Record<SectionId, boolean> {
  const open = { ...DEFAULT_OPEN, ...choices };
  const target = opts.hash ? sectionForHash(opts.hash) : null;
  if (target) open[target] = true;
  if (opts.emailUnverified) open.konto = true;
  return open;
}
