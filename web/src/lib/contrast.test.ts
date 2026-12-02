import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * WCAG 1.4.11: ramar och spår på interaktiva kontroller (inputfält, textarea, flerval, segmentkontroller, progressbarens spår)
 * ska ha minst 3:1 mot omgivande yta, i båda teman. Kvoten räknas ur de faktiska färgerna i styles.css, så att en
 * justerad token inte tyst kan regrediera. Dekorativa kortramar (--border) omfattas inte.
 */
const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');

function lum(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
export function ratio(a: string, b: string): number {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Läser en token ur ett block som börjar med `selector {` (första förekomsten). */
function token(selector: string, name: string): string {
  const start = css.indexOf(`${selector} {`);
  expect(start, `blocket ${selector} finns`).toBeGreaterThanOrEqual(0);
  const end = css.indexOf('}', start);
  const m = new RegExp(`${name}:\\s*(#[0-9A-Fa-f]{6})`).exec(css.slice(start, end));
  expect(m, `${name} i ${selector}`).not.toBeNull();
  return m![1];
}

const THEMES = [
  { name: 'mörkt', sel: ':root' },
  { name: 'ljust', sel: ":root[data-theme='light']" },
  { name: 'ljust (auto)', sel: "  :root[data-theme='auto']" }
];

describe('UI-kontrast (3:1)', () => {
  for (const t of THEMES) {
    it(`${t.name}: --ctl-border mot bakgrund och yta`, () => {
      const ctl = token(t.sel.trim(), '--ctl-border');
      const bg = token(t.sel.trim(), '--bg');
      const surface = token(t.sel.trim(), '--surface');
      expect(ratio(ctl, bg)).toBeGreaterThanOrEqual(3);
      expect(ratio(ctl, surface)).toBeGreaterThanOrEqual(3);
    });
  }

  // Designgrunden (docs/DESIGN.md): rätt/nästan/fel och dämpad text är brödtext och måste klara 4,5:1 mot sin egen bakgrund och mot kortytan.
  for (const t of THEMES) {
    it(`${t.name}: rätt, nästan, fel och dämpad text klarar 4,5:1`, () => {
      const sel = t.sel.trim();
      const surface = token(sel, '--surface');
      for (const k of ['good', 'warn', 'bad']) {
        expect(ratio(token(sel, `--${k}`), token(sel, `--${k}-bg`)), `${k} mot ${k}-bg`).toBeGreaterThanOrEqual(4.5);
        expect(ratio(token(sel, `--${k}`), surface), `${k} mot yta`).toBeGreaterThanOrEqual(4.5);
      }
      expect(ratio(token(sel, '--muted'), token(sel, '--bg'))).toBeGreaterThanOrEqual(4.5);
      expect(ratio(token(sel, '--muted'), surface)).toBeGreaterThanOrEqual(4.5);
      expect(ratio(token(sel, '--muted'), token(sel, '--surface-2'))).toBeGreaterThanOrEqual(4.5);
      expect(ratio(token(sel, '--text'), token(sel, '--surface-2'))).toBeGreaterThanOrEqual(7);
    });
  }

  it('kvoten räknas rätt (kontrollvärden)', () => {
    expect(ratio('#000000', '#FFFFFF')).toBeCloseTo(21, 1);
    expect(ratio('#2A2E34', '#111315')).toBeCloseTo(1.36, 1); // gamla ramen: för låg
  });

  it('interaktiva kontroller använder --ctl-border, inte den dekorativa --border', () => {
    const rule = (sel: string) => {
      const i = css.indexOf(`${sel} {`);
      expect(i, sel).toBeGreaterThanOrEqual(0);
      return css.slice(i, css.indexOf('}', i));
    };
    for (const sel of ['.text-input', '.option', '.seg', '.tabs', '.bar', '.cprog', '.bandbar', '.field input, .field select', '.chart .chart-bar', '.bars div']) {
      expect(rule(sel), sel).toMatch(/var\(--ctl-border\)/);
    }
  });
});
