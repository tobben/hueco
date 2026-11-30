// Renderar iOS-resurserna ur public/icon.svg med Chromium: apple-touch-icon i alla storlekar (heltäckande, utan transparens:
// iOS fyller transparens med svart och lägger själv på rundade hörn) och startskärmsbilder (apple-touch-startup-image) för
// vanliga iPhone-storlekar i mörkt och ljust läge. Utdata: public/apple-touch-icon*.png, public/splash/*.png och
// src/lib/splashLinks.json (listan som index.html-genereringen och testerna utgår från).
// Körs för hand (`node scripts/make-ios-assets.cjs`) när ikonen ändras; resultatet committas.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');

const pub = path.resolve(__dirname, '../public');
const font = path.resolve(__dirname, '../node_modules/@fontsource-variable/source-serif-4/files/source-serif-4-latin-opsz-normal.woff2');
const svg0 = fs.readFileSync(path.join(pub, 'icon.svg'), 'utf8');

// Portrait. [CSS-bredd, CSS-höjd, DPR, enheter]
const PHONES = [
  [440, 956, 3, 'iPhone 16 Pro Max'],
  [430, 932, 3, 'iPhone 15/14 Pro Max, 15/16 Plus'],
  [428, 926, 3, 'iPhone 14 Plus, 13/12 Pro Max'],
  [402, 874, 3, 'iPhone 16 Pro'],
  [393, 852, 3, 'iPhone 16, 15, 15 Pro, 14 Pro'],
  [390, 844, 3, 'iPhone 14, 13, 13 Pro, 12, 12 Pro'],
  [414, 896, 3, 'iPhone 11 Pro Max, XS Max'],
  [414, 896, 2, 'iPhone 11, XR'],
  [375, 812, 3, 'iPhone 13 mini, 12 mini, 11 Pro, XS, X'],
  [414, 736, 3, 'iPhone 8 Plus'],
  [375, 667, 2, 'iPhone SE (2:a, 3:e), 8']
];
const THEMES = { dark: { bg: '#111315', fg: '#EDEAE4' }, light: { bg: '#FAF8F4', fg: '#1A1C1F' } };

(async () => {
  const b = await chromium.launch();
  const fontCss = `@font-face{font-family:'Source Serif 4';src:url('file://${font}');font-weight:200 900}html,body{margin:0}`;
  async function render(w, h, body, file, bg) {
    const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    await p.setContent(`<style>${fontCss}body{width:${w}px;height:${h}px;background:${bg};display:flex;align-items:center;justify-content:center;overflow:hidden}svg{display:block}</style>${body}`);
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: file });
    await p.close();
  }
  const sized = (svg, px) => svg.replace('<svg ', `<svg width="${px}" height="${px}" `);

  // apple-touch-icon: ingen rundning (iOS maskar själv), mörk bakgrund hela vägen ut.
  const flat = svg0.replace(/ rx="\d+"/, '');
  for (const size of [120, 152, 167, 180]) await render(size, size, sized(flat, size), path.join(pub, `apple-touch-icon-${size}.png`), THEMES.dark.bg);
  fs.copyFileSync(path.join(pub, 'apple-touch-icon-180.png'), path.join(pub, 'apple-touch-icon.png'));

  fs.mkdirSync(path.join(pub, 'splash'), { recursive: true });
  const links = [];
  for (const [w, h, dpr, who] of PHONES) {
    for (const [theme, c] of Object.entries(THEMES)) {
      const px = Math.round(w * dpr), py = Math.round(h * dpr);
      const icon = Math.round(px * 0.22);
      const name = `splash-${px}x${py}-${theme}.png`;
      // Ljust läge: ikonen är mörk med ljus text; den behålls (varumärket) och får en tunn kant mot den ljusa bakgrunden.
      const svg = sized(svg0, icon).replace('<svg ', `<svg style="border-radius:${Math.round(icon * 0.22)}px;${theme === 'light' ? 'box-shadow:0 0 0 2px #E4E0D8;' : ''}" `);
      await render(px, py, svg, path.join(pub, 'splash', name), c.bg);
      links.push({ file: `splash/${name}`, width: w, height: h, dpr, theme, devices: who });
    }
  }
  fs.writeFileSync(path.resolve(__dirname, '../src/lib/splashLinks.json'), JSON.stringify(links, null, 2) + '\n');
  await b.close();

  // <link>-raderna till index.html (klistras in mellan markörerna; körs av detta skript).
  const tags = links.map((l) => `<link rel="apple-touch-startup-image" media="(device-width: ${l.width}px) and (device-height: ${l.height}px) and (-webkit-device-pixel-ratio: ${l.dpr}) and (orientation: portrait) and (prefers-color-scheme: ${l.theme})" href="/${l.file}">`);
  const htmlPath = path.resolve(__dirname, '../index.html');
  let html = fs.readFileSync(htmlPath, 'utf8');
  const block = `<!-- splash:start (genereras av scripts/make-ios-assets.cjs) -->\n${tags.join('\n')}\n<!-- splash:end -->`;
  html = /<!-- splash:start[\s\S]*<!-- splash:end -->/.test(html) ? html.replace(/<!-- splash:start[\s\S]*<!-- splash:end -->/, block) : html.replace('</head>', `${block}\n</head>`);
  fs.writeFileSync(htmlPath, html);
  console.log(`${links.length} startskärmsbilder, 4 ikoner`);
})();
