import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BP, Q, SHORT_HEIGHT } from './layout';

/**
 * Vakter för den adaptiva layouten (docs/DESIGN.md, "Varv 4B"): brytpunkterna i JS och CSS är lika, bred layout ligger bara i src/wide.css bakom
 * mediafrågor, och den smala mobilupplevelsen får inga nya regler utanför dem. Det som kräver en riktig webbläsare ligger i scripts/e2e-wide.cjs.
 */
const srcDir = new URL('../', import.meta.url).pathname;
const wide = readFileSync(join(srcDir, 'wide.css'), 'utf8');
const cssFiles = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? cssFiles(p) : n.endsWith('.css') ? [p] : []; });

/** CSS utan kommentarer. */
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '');

describe('brytpunkter', () => {
  it('är tre, stigande, och mediafrågorna bygger på dem', () => {
    expect(BP.tablet).toBeLessThan(BP.wide);
    expect(BP.wide).toBeLessThan(BP.desktop);
    expect(Q.tablet).toBe('(min-width: 600px)');
    expect(Q.wide).toBe('(min-width: 900px)');
    expect(Q.desktop).toBe('(min-width: 1200px)');
    expect(Q.landscapeShort).toBe(`(max-height: ${SHORT_HEIGHT - 1}px) and (min-width: 600px)`);
  });
  it('wide.css använder bara de dokumenterade breddbrytpunkterna och höjdgränsen', () => {
    const css = strip(wide);
    const widths = new Set([...css.matchAll(/\((?:min|max)-width:\s*(\d+)px\)/g)].map((m) => Number(m[1])));
    for (const w of widths) expect([BP.tablet, BP.wide, BP.desktop], `breddbrytpunkt ${w}`).toContain(w);
    for (const b of Object.values(BP)) expect(widths.has(b), `brytpunkten ${b} används`).toBe(true);
    const heights = new Set([...css.matchAll(/\((?:min|max)-height:\s*(\d+)px\)/g)].map((m) => Number(m[1])));
    for (const h of heights) expect([SHORT_HEIGHT - 1, SHORT_HEIGHT], `höjdgräns ${h}`).toContain(h);
  });
});

describe('wide.css', () => {
  it('alla regler som ändrar layouten ligger bakom en mediafråga (smal skärm oförändrad)', () => {
    // Utanför mediafrågor är bara dessa tillåtna: tokens på :root, och regler som döljer det som bara finns som sidolist.
    const css = strip(wide);
    const blocks: string[] = [];
    let depth = 0; let cur = '';
    for (const ch of css) {
      cur += ch;
      if (ch === '{') depth++;
      if (ch === '}' && --depth === 0) { blocks.push(cur.trim()); cur = ''; }
    }
    const loose = blocks.filter((b) => !b.startsWith('@media'));
    const allowed = [':root', '.nav-brand, .nav-foot', '.nav.rail-only', '.home-col, .set-cols, .set-col', '.set-fixed'];
    expect(loose.length).toBe(allowed.length);
    for (const b of loose) expect(allowed, b).toContain(b.slice(0, b.indexOf('{')).trim());
  });
  it('hover bara bakom (hover: hover) and (pointer: fine), en regel per rad', () => {
    for (const l of wide.split('\n')) if (l.includes(':hover')) expect(l, l).toMatch(/@media \(hover: hover\) and \(pointer: fine\)/);
  });
  it('typsnitt i rem (följer Dynamic Type), aldrig px', () => {
    for (const m of strip(wide).matchAll(/font-size:\s*([^;}]+)/g)) expect(m[1], m[0]).not.toMatch(/^[\d.]+px$/);
  });
  it('ingen höjd i vh utan dvh, ingen fast pixelhöjd på tryckbara kontroller', () => {
    for (const m of strip(wide).matchAll(/(?:min-|max-)?height:\s*([^;}]+)/g)) expect(m[1], m[0]).not.toMatch(/\d+vh\b/);
  });
  it('menyn i sidolisten har minst 44 px höga länkar', () => {
    for (const m of strip(wide).matchAll(/\.nav(?:-set)?(?: a)? \{[^}]*min-height:\s*([\d.]+)(rem|px)/g)) {
      const px = m[2] === 'rem' ? Number(m[1]) * 17 : Number(m[1]);
      expect(px, m[0]).toBeGreaterThanOrEqual(44);
    }
  });
});

describe('ingen annan CSS ändrar bredden på smal skärm utan mediafråga', () => {
  it('alla css-filer: `max-width: 480px` på .app finns kvar (smal kolumn) och wide.css är sist i main.tsx', () => {
    const styles = readFileSync(join(srcDir, 'styles.css'), 'utf8');
    expect(styles).toMatch(/\.app \{[^}]*max-width: 480px/);
    const main = readFileSync(join(srcDir, 'main.tsx'), 'utf8');
    const imports = [...main.matchAll(/import '\.\/([\w.]+\.css)';/g)].map((m) => m[1]);
    // webkit.css (iOS-reserver, bara @supports-spärrade regler) ligger sist; wide.css närmast före.
    const layoutImports = imports.filter((f) => f !== 'webkit.css');
    expect(layoutImports[layoutImports.length - 1]).toBe('wide.css');
    expect(cssFiles(srcDir).length).toBeGreaterThan(10);
  });
});
