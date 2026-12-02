import { createRequire } from 'node:module';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { THEME_COLORS } from '../lib/settings';
import glyphs from './brandGlyphs.json';

/** Varumärkets vakter (docs/DESIGN.md, "Varv 4A"). Bilderna prövas i en riktig webbläsare i scripts/e2e-brand.cjs; här det statiska. */
const require = createRequire(import.meta.url);
const web = new URL('../../', import.meta.url).pathname;
const brand = require(join(web, 'scripts/brand-art.cjs'));
const html = readFileSync(join(web, 'index.html'), 'utf8');
const vite = readFileSync(join(web, 'vite.config.ts'), 'utf8');
const png = (rel: string) => { const b = readFileSync(join(web, 'public', rel)); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };

describe('färger', () => {
  it('startskärmens och laddningsbildens bakgrund är sidans bakgrund (theme-color)', () => {
    expect(brand.THEMES.dark.bg).toBe(THEME_COLORS.dark);
    expect(brand.THEMES.light.bg).toBe(THEME_COLORS.light);
    expect(html).toContain(`html,body{margin:0;background:${THEME_COLORS.dark}}`);
    expect(html).toContain(`background:${THEME_COLORS.light}`);
    expect(vite).toContain(`background_color: '${THEME_COLORS.dark}'`);
  });
});

describe('ordmärket', () => {
  it('har bokstavsbanor och en lucka (understreck) till höger om dem', () => {
    expect(glyphs.mark.d.length).toBeGreaterThan(1000);
    expect(glyphs.mark.bar.x).toBeGreaterThan(2000);
    expect(glyphs.mark.view[0] + glyphs.mark.view[2]).toBeGreaterThanOrEqual(glyphs.mark.bar.x + glyphs.mark.bar.w - 1);
  });
});

describe('laddningsbilden i index.html', () => {
  it('är ren HTML/CSS i #root: ingen inline-skript (CSP), ordmärket finns, rörelse bara när den är tillåten', () => {
    const root = html.slice(html.indexOf('<div id="root">'), html.indexOf('</div>', html.indexOf('<!-- boot:end')) + 6);
    expect(root).toContain('class="boot"');
    expect(root).toContain('role="status"');
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/);
    expect(html).not.toMatch(/\son[a-z]+=/i);
    const css = html.slice(html.indexOf('<!-- boot-css:start'), html.indexOf('<!-- boot-css:end'));
    expect(css).toContain('@media (prefers-reduced-motion:no-preference)');
    expect(css.split('animation:').length).toBe(2); // en deklaration (fill + breathe i samma)
    expect(css).not.toMatch(/url\(/); // inga externa resurser
    expect(css).toMatch(/position:fixed/); // utanför flödet: ingen layoutförskjutning när appen tar över
  });
});

describe('ikoner och manifest', () => {
  const expected: Record<string, number> = {
    'icon-192.png': 192, 'icon-512.png': 512, 'icon-maskable-192.png': 192, 'icon-maskable-512.png': 512, 'icon-mono-512.png': 512,
    'favicon-32.png': 32, 'apple-touch-icon-120.png': 120, 'apple-touch-icon-152.png': 152, 'apple-touch-icon-167.png': 167, 'apple-touch-icon-180.png': 180, 'apple-touch-icon.png': 180,
    'brand/icon-dark-512.png': 512, 'brand/icon-light-512.png': 512
  };
  it('alla ikonfiler finns med rätt mått', () => {
    for (const [f, n] of Object.entries(expected)) expect(png(f), f).toEqual([n, n]);
    for (const f of ['icon.svg', 'favicon.svg', 'brand/icon-dark.svg', 'brand/icon-light.svg']) expect(existsSync(join(web, 'public', f)), f).toBe(true);
  });
  it('OG-bilden är 1200 × 630', () => {
    expect(png('og-hueco.png')).toEqual([1200, 630]);
  });
  it('favicon och svg-ikoner har inga typsnittsberoenden (banor, ingen <text>)', () => {
    for (const f of ['icon.svg', 'favicon.svg', 'brand/icon-dark.svg', 'brand/icon-light.svg']) expect(readFileSync(join(web, 'public', f), 'utf8'), f).not.toContain('<text');
  });
  it('manifestet: ikoner (any, maskable, monochrome), genvägar och oförändrade id/scope/start_url', () => {
    expect(vite).toContain("id: '/'");
    expect(vite).toContain("scope: '/'");
    expect(vite).toContain("start_url: '/'");
    expect(vite).toContain("purpose: 'maskable'");
    expect(vite).toContain("purpose: 'monochrome'");
    expect(vite).toContain("url: '/runda/choice?smart=1'");
    expect(vite).toContain("url: '/statistik'");
    expect(vite).toContain("categories: ['education']");
  });
  it('icke-maskable ikoner är små nog och startbilderna under 60 kB', () => {
    for (const f of Object.keys(expected)) expect(statSync(join(web, 'public', f)).size, f).toBeLessThan(40_000);
  });
});
