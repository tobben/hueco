import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ICONS } from './Icon';

/**
 * Designgrunden (docs/DESIGN.md) som statiska kontroller: att tokens finns i alla tre temablocken, att primitiverna är exporterade
 * och att rörelsen respekterar prefers-reduced-motion. Det som kräver en webbläsare (layout, animation) ligger i scripts/e2e-ios.cjs och e2e-design.cjs.
 */
const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
const index = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');

describe('designtokens', () => {
  it('färgtokens finns i mörkt, ljust och ljust (auto)', () => {
    for (const sel of [':root {', ":root[data-theme='light'] {", ":root[data-theme='auto'] {"]) {
      const a = css.indexOf(sel);
      expect(a, sel).toBeGreaterThanOrEqual(0);
      const block = css.slice(a, css.indexOf('}', a));
      for (const t of ['--surface-2', '--e1', '--e2', '--e3', '--hero', '--focus']) expect(block, `${t} i ${sel}`).toContain(`${t}:`);
    }
  });
  it('skalor för avstånd, radier, typ och rörelse finns', () => {
    for (const t of ['--sp-1', '--sp-12', '--r-sm', '--r-xl', '--fs-caption', '--fs-hero', '--ease-out', '--ease-spring', '--d-fast', '--d-slow', '--font-num']) expect(css).toContain(`${t}:`);
  });
  it('ingen animation utan skydd: keyframe-animationer ligger i no-preference eller stängs av av den globala regeln', () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{[^}]*animation-duration: \.01ms/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{ \.confetti \{ display: none; \} \}/);
  });
  it('fokusringen använder --focus och :active ersätter hover', () => {
    expect(css).toContain(':focus-visible { outline: 2px solid var(--focus)');
    expect(css).toContain('.btn-primary:active');
  });
});

describe('primitiver', () => {
  it('alla primitiver exporteras', () => {
    for (const n of ['Badge', 'Button', 'Card', 'Chip', 'Confetti', 'EmptyState', 'Icon', 'ListRow', 'ProgressBar', 'ProgressRing', 'Sheet', 'Skeleton', 'Toast']) expect(index).toContain(n);
  });
  it('ikonsystemet har lägesikonerna och utfallsformerna', () => {
    for (const n of ['choice', 'pencil', 'headphones', 'waveform', 'language', 'check', 'almost', 'retry', 'flame-fill']) expect(Object.keys(ICONS)).toContain(n);
  });
});
