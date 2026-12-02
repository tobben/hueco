import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { THEME_COLORS, themeColors } from './settings';
import splash from './splashLinks.json';

/**
 * Statiska iOS-kontroller på CSS och index.html (docs/IOS.md). De prövar att reglerna finns och inte glider bort;
 * det som kräver en riktig webbläsare (layout, tangentbord, tryckytor) ligger i scripts/e2e-ios.cjs.
 */
const root = new URL('../../', import.meta.url);
// styles.css plus varv 2D:s egna filer (auth, onboarding, shell): samma regler gäller dem. Raderna i styles.css kommer först (find tar första träffen).
// styles.css först (reglerna där ska hittas först), därefter ALLA övriga css-filer under src/ (varv 2: auth, onboarding, shell, screens/*.css), så att en ny
// fil aldrig hamnar utanför vaktprovet (horisontell scroll, hover utan (hover: hover), små tryckytor och så vidare).
const cssFiles = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? cssFiles(p) : n.endsWith('.css') ? [p] : []; });
const srcDir = new URL('src/', root).pathname;
const css = [join(srcDir, 'styles.css'), ...cssFiles(srcDir).filter((f) => f !== join(srcDir, 'styles.css')).sort()].map((f) => readFileSync(f, 'utf8')).join('\n');
const html = readFileSync(new URL('index.html', root), 'utf8');
const pub = new URL('public/', root).pathname;

/** Alla deklarationer av en egenskap: [selektor-rad, värde]. */
function decls(prop: string): Array<{ line: string; value: string }> {
  const out: Array<{ line: string; value: string }> = [];
  for (const line of css.split('\n')) {
    const re = new RegExp(`(?:^|[;{\\s])${prop}:\\s*([^;}]+)`, 'g');
    let m: RegExpExecArray | null;
    while ((m = re.exec(line))) out.push({ line, value: m[1].trim() });
  }
  return out;
}

describe('index.html', () => {
  it('viewport-fit=cover och ingen avstängd zoom', () => {
    const v = /<meta name="viewport" content="([^"]+)"/.exec(html)![1];
    expect(v).toContain('viewport-fit=cover');
    expect(v).not.toMatch(/maximum-scale|user-scalable/);
  });
  it('theme-color för både mörkt och ljust läge, lika med sidans bakgrund', () => {
    expect(html).toContain(`<meta name="theme-color" content="${THEME_COLORS.dark}" media="(prefers-color-scheme: dark)">`);
    expect(html).toContain(`<meta name="theme-color" content="${THEME_COLORS.light}" media="(prefers-color-scheme: light)">`);
    expect(css).toMatch(new RegExp(`--bg: ${THEME_COLORS.dark}`, 'i'));
    expect(css).toMatch(new RegExp(`--bg: ${THEME_COLORS.light}`, 'i'));
  });
  it('hemskärmsmetan finns', () => {
    expect(html).toContain('<meta name="apple-mobile-web-app-capable" content="yes">');
    expect(html).toMatch(/apple-mobile-web-app-status-bar-style" content="(default|black|black-translucent)"/);
    expect(html).toContain('apple-mobile-web-app-title');
  });
  it('apple-touch-icon i 120, 152, 167 och 180, och filerna finns med rätt storlek', () => {
    for (const n of [120, 152, 167, 180]) {
      expect(html).toContain(`<link rel="apple-touch-icon" sizes="${n}x${n}" href="/apple-touch-icon-${n}.png">`);
      const buf = readFileSync(join(pub, `apple-touch-icon-${n}.png`));
      expect(buf.readUInt32BE(16)).toBe(n); // PNG: bredd
      expect(buf.readUInt32BE(20)).toBe(n);
    }
    expect(existsSync(join(pub, 'apple-touch-icon.png'))).toBe(true);
  });
  it('startskärmsbilder: en länk per bild, filerna finns, har rätt pixelmått och är små', () => {
    expect(splash.length).toBeGreaterThanOrEqual(20);
    for (const s of splash) {
      expect(html).toContain(`href="/${s.file}"`);
      expect(html).toContain(`(device-width: ${s.width}px) and (device-height: ${s.height}px) and (-webkit-device-pixel-ratio: ${s.dpr})`);
      const f = join(pub, s.file);
      const buf = readFileSync(f);
      expect(buf.readUInt32BE(16)).toBe(s.width * s.dpr);
      expect(buf.readUInt32BE(20)).toBe(s.height * s.dpr);
      expect(statSync(f).size).toBeLessThan(60_000);
    }
    expect(readdirSync(join(pub, 'splash')).length).toBe(splash.length);
  });
});

describe('theme-color per valt tema', () => {
  it('auto lämnar mediafrågorna, mörkt/ljust tvingar båda', () => {
    expect(themeColors('auto')).toEqual({ dark: THEME_COLORS.dark, light: THEME_COLORS.light });
    expect(themeColors('light')).toEqual({ dark: THEME_COLORS.light, light: THEME_COLORS.light });
    expect(themeColors('dark')).toEqual({ dark: THEME_COLORS.dark, light: THEME_COLORS.dark });
  });
});

describe('styles.css', () => {
  it('safe areas på nav, sticky-knapp, ark och sidor', () => {
    for (const k of ['safe-area-inset-top', 'safe-area-inset-bottom', 'safe-area-inset-left', 'safe-area-inset-right']) expect(css).toContain(`env(${k}`);
    expect(css).toMatch(/\.nav \{[^}]*var\(--sab\)/);
    expect(css).toMatch(/\.sticky-next \{[^}]*var\(--sab\)/);
    expect(css).toMatch(/\.sheet \{[^}]*var\(--sab\)/);
    expect(css).toMatch(/\.page \{[^}]*var\(--sat\)/);
    expect(css).toMatch(/\.screen \{[^}]*var\(--sat\)[^}]*var\(--sab\)/);
  });
  it('ingen vh utan dvh-par (verktygsfältet i Safari ändrar höjden)', () => {
    for (const d of decls('(?:min-|max-)?height')) {
      if (/\d+vh\b/.test(d.value)) expect(d.line, d.line).toMatch(/d?vh;[^}]*d?vh/);
    }
    expect(decls('min-height').filter((d) => /100dvh/.test(d.value)).length).toBeGreaterThanOrEqual(2);
    expect(css).not.toMatch(/height:\s*100vh\s*;(?![^}]*dvh)/);
  });
  it('alla typsnittsstorlekar är rem/em/% (följer Dynamic Type), utom rem-basen på html och diagrammens SVG-text', () => {
    for (const d of decls('font-size')) {
      if (/^\.chart text/.test(d.line.trim()) || /^html \{/.test(d.line)) continue; // html: rem-basen (17 px)
      expect(d.value, d.line).not.toMatch(/^[\d.]+px$/);
    }
    expect(css).toContain('font: -apple-system-body');
  });
  it('fält har minst 16 px (annars zoomar iOS in)', () => {
    for (const sel of ['.text-input', '.field input, .field select', '.note-editor textarea']) {
      const line = css.split('\n').find((l) => l.startsWith(sel))!;
      expect(line, sel).toMatch(/font-size: max\(16px,/);
    }
  });
  it('inga fasta höjder under 44 px på tryckbara kontroller, och min-height används så att text kan växa', () => {
    for (const sel of ['.btn-primary', '.btn-ghost', '.btn-chip', '.seg button', '.tabs button', '.btn-danger', '.stepper button', '.accent-keys button', '.text-input {']) {
      const line = css.split('\n').find((l) => l.startsWith(sel))!;
      expect(line, sel).not.toMatch(/(?<![-\w])height: \d+px/);
      expect(Number(/min-height: (\d+)px/.exec(line)?.[1] ?? 44), sel).toBeGreaterThanOrEqual(44);
    }
  });
  it('touch: ingen dubbeltryckszoom, ingen tap-highlight, ingen gummiband, inga hover-beroenden', () => {
    expect(css).toMatch(/touch-action: manipulation/);
    expect(css).toMatch(/-webkit-tap-highlight-color: transparent/);
    expect(css).toMatch(/overscroll-behavior-y: none/);
    // :hover bara bakom (hover: hover)
    for (const l of css.split('\n')) if (l.includes(':hover')) expect(l, l).toMatch(/@media \(hover: hover\)/);
  });
  it('rundan markerar inte text vid långtryck, men fält och facit går att markera', () => {
    expect(css).toMatch(/\.screen \{[^}]*-webkit-user-select: none; user-select: none/);
    expect(css).toMatch(/input, textarea[^{]*\{[^}]*-webkit-user-select: text/);
  });
  it('reducerad rörelse stänger av animationer och övergångar', () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{[^}]*animation-duration: \.01ms/);
  });
  it('ingen egen horisontell swipe: inga touch-/pekarhanterare i källkoden', () => {
    const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : /\.(tsx?|css)$/.test(n) && !/\.test\./.test(n) ? [p] : []; });
    for (const f of walk(new URL('src/', root).pathname)) {
      // audioGate låser upp ljud vid första `touchend`/`click` (iOS räknar det som gest). Det är en passiv engångslyssnare utan rörelse, ingen swipe.
      if (/platform[\\/]audioGate\.ts$/.test(f)) continue;
      const t = readFileSync(f, 'utf8');
      expect(t, f).not.toMatch(/touchstart|touchmove|touchend|onTouch|onPointerMove|pointermove|addEventListener\('pointer(down|move)'/);
      expect(t, f).not.toMatch(/overflow-x:\s*(auto|scroll)|scroll-snap-type/);
    }
  });
});
