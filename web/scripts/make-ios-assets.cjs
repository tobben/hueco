// Varumärkets bilder (varv 4A). Renderar med Chromium ur de ritade delarna i scripts/brand-art.cjs (banor i src/ui/brandGlyphs.json):
//   - public/icon.svg, favicon.svg, brand/icon-dark.svg, brand/icon-light.svg  (vektorer)
//   - public/icon-192.png, icon-512.png (rundade, "any"), icon-maskable-192/512.png (heltäckande, säkert område), icon-mono-512.png (Android 13 tema),
//     favicon-32.png, brand/icon-dark-512.png, brand/icon-light-512.png
//   - public/apple-touch-icon.png och -120/-152/-167/-180 (heltäckande: iOS maskar själv)
//   - public/splash/*.png: startskärmar (apple-touch-startup-image) för 11 iPhone-storlekar, mörkt och ljust, ordmärket med ofyllt spår
//   - public/og-hueco.png (1200 × 630, delningsbild; får användas av startsidan, se docs/DESIGN.md "Varv 4A")
//   - src/lib/splashLinks.json och <link>-raderna + laddningsbilden (boot) i index.html mellan markörerna
// Körs för hand (`node scripts/make-ios-assets.cjs` i web/) när identiteten ändras; resultatet committas. Ordmärkets banor görs om med
// `python3 tools/extract-brand-glyphs.py` (se filen).
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const B = require('./brand-art.cjs');

const root = path.resolve(__dirname, '..');
const pub = path.join(root, 'public');
const fontDir = path.join(root, 'node_modules/@fontsource-variable');
const fontCss = `@font-face{font-family:'Source Serif 4';src:url('file://${fontDir}/source-serif-4/files/source-serif-4-latin-opsz-normal.woff2');font-weight:200 900}@font-face{font-family:'Inter Variable';src:url('file://${fontDir}/inter/files/inter-latin-wght-normal.woff2');font-weight:100 900}`;

// Portrait. [CSS-bredd, CSS-höjd, DPR, enheter]
const PHONES = [
  [440, 956, 3, 'iPhone 16 Pro Max'],
  [430, 932, 3, 'iPhone 15/14 Pro Max, 15/16 Plus'],
  [428, 926, 3, 'iPhone 14 Plus, 13/12 Pro Max'],
  [420, 912, 3, 'iPhone 17 Air'],
  [402, 874, 3, 'iPhone 16 Pro, 17, 17 Pro'],
  [393, 852, 3, 'iPhone 16, 15, 15 Pro, 14 Pro'],
  [390, 844, 3, 'iPhone 14, 13, 13 Pro, 12, 12 Pro'],
  [414, 896, 3, 'iPhone 11 Pro Max, XS Max'],
  [414, 896, 2, 'iPhone 11, XR'],
  [375, 812, 3, 'iPhone 13 mini, 12 mini, 11 Pro, XS, X'],
  [414, 736, 3, 'iPhone 8 Plus'],
  [375, 667, 2, 'iPhone SE (2:a, 3:e), 8']
];

const write = (rel, data) => { const f = path.join(pub, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); };

(async () => {
  const b = await chromium.launch();

  /** Rasterisera en SVG till `size` × `size` px (transparent bakgrund utanför formen). */
  async function svgToPng(svg, size, rel, { transparent = true } = {}) {
    const p = await b.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    await p.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
    const f = path.join(pub, rel); fs.mkdirSync(path.dirname(f), { recursive: true });
    await p.screenshot({ path: f, omitBackground: transparent });
    await p.close();
  }

  // --- vektorer
  write('icon.svg', B.iconSvg('saffron') + '\n');
  write('favicon.svg', B.faviconSvg() + '\n');
  write('brand/icon-dark.svg', B.iconSvg('dark') + '\n');
  write('brand/icon-light.svg', B.iconSvg('light') + '\n');

  // --- manifest- och webbikoner
  for (const n of [192, 512]) await svgToPng(B.iconSvg('saffron'), n, `icon-${n}.png`);
  for (const n of [192, 512]) await svgToPng(B.iconSvg('saffron', { radius: 0, scale: 0.74 }), n, `icon-maskable-${n}.png`, { transparent: false });
  await svgToPng(B.iconSvg('mono', { radius: 0, scale: 0.74 }), 512, 'icon-mono-512.png');
  await svgToPng(B.faviconSvg(), 32, 'favicon-32.png');
  await svgToPng(B.iconSvg('dark'), 512, 'brand/icon-dark-512.png');
  await svgToPng(B.iconSvg('light'), 512, 'brand/icon-light-512.png');

  // --- apple-touch-icon: heltäckande (iOS fyller transparens med svart och lägger själv på rundade hörn)
  for (const n of [120, 152, 167, 180]) await svgToPng(B.iconSvg('saffron', { radius: 0 }), n, `apple-touch-icon-${n}.png`, { transparent: false });
  fs.copyFileSync(path.join(pub, 'apple-touch-icon-180.png'), path.join(pub, 'apple-touch-icon.png'));

  // --- startskärmar
  fs.rmSync(path.join(pub, 'splash'), { recursive: true, force: true });
  fs.mkdirSync(path.join(pub, 'splash'), { recursive: true });
  const links = [];
  for (const [w, h, dpr, who] of PHONES) {
    for (const theme of ['dark', 'light']) {
      const name = `splash-${w * dpr}x${h * dpr}-${theme}.png`;
      const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: dpr });
      await p.setContent(B.splashHtml(w, h, theme));
      await p.screenshot({ path: path.join(pub, 'splash', name) });
      await p.close();
      links.push({ file: `splash/${name}`, width: w, height: h, dpr, theme, devices: who });
    }
  }
  fs.writeFileSync(path.join(root, 'src/lib/splashLinks.json'), JSON.stringify(links, null, 2) + '\n');

  // --- OG-bilden
  {
    const p = await b.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
    await p.setContent(B.ogHtml(fontCss));
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: path.join(pub, 'og-hueco.png') });
    await p.close();
  }
  await b.close();

  // --- index.html: startskärmslänkar och laddningsbilden (båda mellan markörer)
  const tags = links.map((l) => `<link rel="apple-touch-startup-image" media="(device-width: ${l.width}px) and (device-height: ${l.height}px) and (-webkit-device-pixel-ratio: ${l.dpr}) and (orientation: portrait) and (prefers-color-scheme: ${l.theme})" href="/${l.file}">`);
  const boot = B.bootBlock();
  const htmlPath = path.join(root, 'index.html');
  let html = fs.readFileSync(htmlPath, 'utf8');
  const swap = (name, body) => {
    const re = new RegExp(`<!-- ${name}:start[\\s\\S]*?<!-- ${name}:end -->`);
    if (!re.test(html)) throw new Error(`markören ${name}:start/end saknas i index.html`);
    html = html.replace(re, () => `<!-- ${name}:start (genereras av scripts/make-ios-assets.cjs) -->${body}<!-- ${name}:end -->`);
  };
  swap('splash', `\n${tags.join('\n')}\n`);
  swap('boot-css', `<style>${boot.css}</style>`);
  swap('boot', `<div class="boot" role="status" aria-label="Laddar Hueco">${boot.svg}</div>`);
  fs.writeFileSync(htmlPath, html);

  const sizes = fs.readdirSync(path.join(pub, 'splash')).map((f) => fs.statSync(path.join(pub, 'splash', f)).size);
  console.log(`${links.length} startskärmsbilder (störst ${Math.max(...sizes)} B), ikoner, favicon, OG-bild och laddningsbild`);
})();
