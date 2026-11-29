// Renderar public/icon-192.png och icon-512.png ur icon.svg med Chromium.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
(async () => {
  const font = path.resolve(__dirname, '../node_modules/@fontsource-variable/source-serif-4/files/source-serif-4-latin-opsz-normal.woff2');
  const svg = fs.readFileSync(path.resolve(__dirname, '../public/icon.svg'), 'utf8');
  const b = await chromium.launch();
  for (const size of [192, 512]) {
    const p = await b.newPage({ viewport: { width: size, height: size } });
    await p.setContent(`<style>@font-face{font-family:'Source Serif 4';src:url('file://${font}');font-weight:200 900}body{margin:0}svg{width:${size}px;height:${size}px;display:block}</style>${svg}`);
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: path.resolve(__dirname, `../public/icon-${size}.png`), omitBackground: true });
  }
  await b.close();
})();
