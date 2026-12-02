import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Statisk WebKit-vakt (docs/IOS.md, "WebKit-granskning (G3)"): fångar mönster som fungerar i Chromium men går sönder eller saknas i
 * iOS Safari. Miljön har ingen WebKit; det som ändå måste provas på riktig iPhone står i docs/IOS.md.
 */
const srcDir = new URL('../', import.meta.url).pathname;
const webRoot = new URL('../../', import.meta.url).pathname;
const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
const all = walk(srcDir);
const cssFiles = all.filter((f) => f.endsWith('.css'));
const srcFiles = all.filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f));
const read = (f: string) => readFileSync(f, 'utf8');
const rel = (f: string) => f.slice(srcDir.length);

/** CSS-kommentarer bort, så att text om en egenskap inte räknas som användning. */
const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '');
/** Deklarationer `prop: värde` med ett löpande stycke före (för att se -webkit-prefix i samma regel). */
function ruleBlocks(css: string): string[] { return stripComments(css).split('}').map((b) => b.slice(b.lastIndexOf('{') + 1)); }

describe('CSS: prefix och reserver', () => {
  it('backdrop-filter har alltid -webkit-backdrop-filter i samma regel (Safari kräver prefix t.o.m. 17)', () => {
    const bad: string[] = [];
    for (const f of cssFiles) for (const b of ruleBlocks(read(f))) {
      if (/(^|[;\s])backdrop-filter:/.test(b) && !/-webkit-backdrop-filter:/.test(b)) bad.push(`${rel(f)}: ${b.trim().slice(0, 80)}`);
    }
    expect(bad).toEqual([]);
  });

  it('mask/mask-image har -webkit-mask i samma regel', () => {
    const bad: string[] = [];
    for (const f of cssFiles) for (const b of ruleBlocks(read(f))) {
      if (/(^|[;\s])mask(-image)?:/.test(b) && !/-webkit-mask(-image)?:/.test(b)) bad.push(`${rel(f)}: ${b.trim().slice(0, 80)}`);
    }
    expect(bad).toEqual([]);
  });

  it('user-select har -webkit-user-select i samma regel (utom i webkit.css, som just kompletterar)', () => {
    const bad: string[] = [];
    for (const f of cssFiles.filter((x) => !x.endsWith('webkit.css'))) for (const b of ruleBlocks(read(f))) {
      if (/(^|[;\s])user-select:/.test(b) && !/-webkit-user-select:/.test(b)) bad.push(b.includes('.gap') || b.includes('color: transparent') ? 'gap-undantag' : `${rel(f)}: ${b.trim().slice(0, 80)}`);
    }
    // .gap saknade prefixet i styles.css; webkit.css lägger det.
    expect(read(join(srcDir, 'webkit.css'))).toMatch(/\.gap\s*\{\s*-webkit-user-select:\s*none/);
    expect(bad.filter((b) => b !== 'gap-undantag')).toEqual([]);
  });

  it('dvh står alltid efter en vh-reserv i samma regel, utom i vida layouter (surfplatta/dator, iOS 15.4+ ändå)', () => {
    const bad: string[] = [];
    for (const f of cssFiles.filter((x) => !/(wide|shell)\.css$/.test(x))) for (const b of ruleBlocks(read(f))) {
      for (const m of b.matchAll(/([\w-]+):\s*([^;]*\d+dvh[^;]*)/g)) {
        const vhFirst = new RegExp(`${m[1]}:\\s*[^;]*\\d+vh`).test(b);
        if (!vhFirst) bad.push(`${rel(f)}: ${m[0]}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('env(safe-area-inset-*) har reservvärde, och -apple-system-body ligger bakom @supports', () => {
    for (const f of cssFiles) {
      const c = stripComments(read(f));
      for (const m of c.matchAll(/env\(safe-area-inset-[a-z]+[^)]*\)/g)) expect(m[0], `${rel(f)} ${m[0]}`).toMatch(/,\s*0px\)/);
      for (const l of c.split('\n').filter((x) => /font:\s*-apple-system-body/.test(x))) expect(l, rel(f)).toMatch(/@supports/);
    }
  });

  it('inga funktioner som Safari 15 saknar helt utan reserv: @container, @property, field-sizing, view-transition, subgrid, @scope, anchor', () => {
    const forbidden = /@container|@property|field-sizing|view-transition|subgrid|@scope|anchor-name|@starting-style|interpolate-size|light-dark\(|oklch\(|oklab\(/;
    const bad = cssFiles.filter((f) => forbidden.test(stripComments(read(f)))).map(rel);
    expect(bad).toEqual([]);
  });

  it('color-mix() har fasta reserver i webkit.css för de teman som styr bakgrund (Safari < 16.2)', () => {
    const w = read(join(srcDir, 'webkit.css'));
    expect(w).toMatch(/@supports not \(color: color-mix\(/);
    for (const v of ['--accent-soft', '--accent-press', '--hero']) expect(w).toContain(v);
    // Varje anpassad egenskap vars värde använder color-mix ska ha en reserv i webkit.css.
    const used = new Set<string>();
    for (const f of cssFiles.filter((x) => !x.endsWith('webkit.css'))) for (const m of stripComments(read(f)).matchAll(/(--[\w-]+):\s*[^;]*color-mix\(/g)) used.add(m[1]);
    for (const v of used) expect(w, `reserv för ${v}`).toContain(v);
  });

  it('overflow: clip har en reserv för Safari 15', () => {
    const usesClip = cssFiles.some((f) => /overflow(-x|-y)?:\s*clip/.test(stripComments(read(f))));
    if (usesClip) expect(read(join(srcDir, 'webkit.css'))).toMatch(/@supports not \(overflow: clip\)/);
  });

  it('webkit.css importeras sist i main.tsx', () => {
    const imports = [...read(join(srcDir, 'main.tsx')).matchAll(/import '(\.\/[\w-]+\.css)';/g)].map((m) => m[1]);
    expect(imports.at(-1)).toBe('./webkit.css');
  });
});

describe('källkod: API:er som Safari saknar eller har sent', () => {
  const noTests = srcFiles;
  const hits = (re: RegExp) => noTests.flatMap((f) => read(f).split('\n').map((l, i) => ({ f, l, i })).filter(({ l }) => re.test(l) && !/^\s*(\/\/|\*|\/\*)/.test(l)));

  it('requestIdleCallback bara bakom en kontroll (finns inte i Safari)', () => {
    for (const { f, l, i } of hits(/requestIdleCallback\(/)) expect(l, `${rel(f)}:${i + 1}`).toMatch(/'requestIdleCallback' in window|typeof requestIdleCallback|window\.requestIdleCallback\s*\?/);
  });

  it('crypto.randomUUID bara bakom en kontroll (iOS 15.4+, bara säkra sammanhang)', () => {
    for (const { f, l, i } of hits(/crypto\.randomUUID\(/)) expect(l, `${rel(f)}:${i + 1}`).toMatch(/'randomUUID' in crypto|typeof crypto\.randomUUID|\?/);
  });

  it('inga ES2022+-biblioteksanrop som Safari 15.0-15.3 saknar: Object.hasOwn, .at(), findLast, toSorted, structuredClone, groupBy, AbortSignal.timeout', () => {
    const re = /Object\.hasOwn\(|\.at\(-?\d|\.findLast(Index)?\(|\.toSorted\(|\.toReversed\(|\.toSpliced\(|structuredClone\(|Object\.groupBy\(|Map\.groupBy\(|AbortSignal\.(timeout|any)\(|Array\.fromAsync\(|Promise\.withResolvers\(|\.replaceAll\(/;
    const bad = hits(re).map(({ f, i, l }) => `${rel(f)}:${i + 1}: ${l.trim().slice(0, 90)}`);
    expect(bad).toEqual([]);
  });

  it('inga regex med lookbehind (Safari < 16.4 kastar SyntaxError vid körning) och inga named lookbehind i litteraler', () => {
    const bad = hits(/\(\?<[=!]/).map(({ f, i }) => `${rel(f)}:${i + 1}`);
    expect(bad).toEqual([]);
  });

  it('Notification/PushManager och AudioContext används bara via plattformslagret med kontroller', () => {
    const outside = (re: RegExp) => hits(re).filter(({ f }) => !rel(f).startsWith('platform/')).map(({ f, i }) => `${rel(f)}:${i + 1}`);
    expect(outside(/\bnew (webkit)?AudioContext\(|\bPushManager\b|\bNotification\.(requestPermission|permission)\b|speechSynthesis\./)).toEqual([]);
    // I plattformslagret: webkitAudioContext som reserv, och Notification bakom typeof.
    const gate = read(join(srcDir, 'platform/audioGate.ts'));
    expect(gate).toMatch(/webkitAudioContext/);
    expect(read(join(srcDir, 'platform/notifications.ts'))).toMatch(/typeof Notification === 'undefined'/);
  });

  it('visualViewport används bara med null-kontroll', () => {
    for (const { f, l, i } of hits(/\bvisualViewport\b/)) expect(l, `${rel(f)}:${i + 1}`).toMatch(/\? window\.visualViewport : null|window\.visualViewport \?\?|\bin window\b|\?\./);
  });

  it('datum tolkas bara från ISO med T (Safari ger Invalid Date för "ÅÅÅÅ-MM-DD HH:mm")', () => {
    const bad = hits(/new Date\(\s*[`'"][^`'"]*\d{4}-\d{2}-\d{2} \d/).map(({ f, i }) => `${rel(f)}:${i + 1}`);
    expect(bad).toEqual([]);
  });
});

describe('bygge och PWA-konfiguration', () => {
  const cfg = read(join(webRoot, 'vite.config.ts'));
  const html = read(join(webRoot, 'index.html'));

  it('uttryckligt byggmål för Safari/iOS 15 (Viten standard är Safari 16.4)', () => {
    expect(cfg).toMatch(/target:\s*\[[^\]]*'safari15'[^\]]*'ios15'/);
  });

  it('registerType prompt och push-sw importeras (iOS: ingen omladdning mitt i en runda)', () => {
    expect(cfg).toMatch(/registerType:\s*'prompt'/);
    expect(cfg).toMatch(/importScripts:\s*\['push-sw\.js'\]/);
  });

  it('index.html: viewport-fit=cover, apple-meta, minst en startbild per iPhone-storlek och två för 17 Air', () => {
    expect(html).toMatch(/viewport-fit=cover/);
    expect(html).toMatch(/apple-mobile-web-app-capable/);
    expect(html).toMatch(/device-width: 420px\) and \(device-height: 912px/);
  });

  it('index.html har ingen extern resurs (inga externa script, stilar eller typsnitt)', () => {
    const external = [...html.matchAll(/(?:src|href)="(https?:)?\/\/(?!hueco\.tillim\.xyz)[^"]+"/g)].map((m) => m[0]);
    expect(external).toEqual([]);
  });
});
