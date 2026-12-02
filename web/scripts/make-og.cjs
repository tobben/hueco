// Genererar delningsbilden public/og-image.png (1200 × 630) ur en egen HTML-komposition, med Playwright.
// Typsnitten läses från node_modules (@fontsource-variable), inget hämtas utifrån. Kör: node scripts/make-og.cjs
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const root = path.resolve(__dirname, '..');
const { wordmarkSvg, C } = require('./brand-art.cjs');   // ordmärket ritas ur samma banor som appens ikon och Wordmark (varv 4A)
const font = (pkg, f) => 'file://' + path.join(root, 'node_modules', '@fontsource-variable', pkg, 'files', f);

const html = `<!doctype html><html lang="sv"><head><meta charset="utf-8"><style>
@font-face { font-family: 'Serif'; font-weight: 200 900; font-style: normal; src: url('${font('source-serif-4', 'source-serif-4-latin-opsz-normal.woff2')}') format('woff2'); }
@font-face { font-family: 'Serif'; font-weight: 200 900; font-style: italic; src: url('${font('source-serif-4', 'source-serif-4-latin-opsz-italic.woff2')}') format('woff2'); }
@font-face { font-family: 'Sans'; font-weight: 100 900; src: url('${font('inter', 'inter-latin-wght-normal.woff2')}') format('woff2'); }
* { box-sizing: border-box; margin: 0; }
html, body { width: 1200px; height: 630px; overflow: hidden; background: #111315; }
body { position: relative; color: #EDEAE4; font-family: 'Sans', system-ui, sans-serif; }
.glow1 { position: absolute; width: 900px; height: 900px; right: -260px; top: -380px; border-radius: 50%; background: radial-gradient(closest-side, rgba(242,181,68,.42), rgba(242,181,68,0)); }
.glow2 { position: absolute; width: 700px; height: 700px; left: -300px; bottom: -420px; border-radius: 50%; background: radial-gradient(closest-side, rgba(242,181,68,.16), rgba(242,181,68,0)); }
.logo { position: absolute; left: 72px; top: 52px; }
.tag { position: absolute; left: 72px; top: 132px; display: inline-flex; align-items: center; gap: 10px; padding: 8px 18px; border-radius: 999px; border: 1.5px solid rgba(242,181,68,.4); background: rgba(242,181,68,.12); color: #F2B544; font: 650 22px 'Sans'; }
h1 { position: absolute; left: 72px; top: 196px; width: 600px; font: 420 92px/1.02 'Serif'; letter-spacing: -.034em; }
h1 em { font-style: italic; font-weight: 440; color: #F2B544; padding: 0 .1em; margin: 0 -.02em; border-radius: 16px 16px 4px 4px; background: linear-gradient(180deg, rgba(242,181,68,.3), rgba(242,181,68,.14)); border-bottom: 6px solid #F2B544; }
.sub { position: absolute; left: 72px; bottom: 60px; width: 560px; font: 500 27px/1.4 'Sans'; color: #9A9DA3; }
.card { position: absolute; left: 720px; top: 112px; width: 408px; padding: 34px 32px 30px; border-radius: 34px; background: #1B1E22; border: 1.5px solid #2A2E34; box-shadow: 0 40px 80px -30px rgba(0,0,0,.8), 0 0 0 1px rgba(255,255,255,.04) inset; transform: rotate(2.2deg); }
.meta { font: 560 19px 'Sans'; color: #9A9DA3; margin-bottom: 20px; }
.sent { font: 430 47px/1.3 'Serif'; letter-spacing: -.012em; }
.gap { display: inline-block; min-width: 150px; padding: 0 10px; text-align: center; color: #F2B544; font-weight: 620; border-bottom: 5px solid #F2B544; border-radius: 16px 16px 4px 4px; background: linear-gradient(180deg, rgba(242,181,68,.28), rgba(242,181,68,.14)); }
.tr { margin-top: 18px; font: 400 21px/1.4 'Sans'; color: #9A9DA3; }
.ok { position: absolute; left: 700px; top: 470px; display: flex; align-items: center; gap: 18px; padding: 20px 28px; border-radius: 28px; background: #13261F; border: 1.5px solid #1F5A45; box-shadow: 0 30px 60px -24px rgba(0,0,0,.8); transform: rotate(-2deg); }
.ok .ico { width: 56px; height: 56px; border-radius: 50%; background: #1B1E22; border: 2px solid #1F5A45; display: grid; place-items: center; color: #5CC8A8; }
.ok b { display: block; font: 520 34px/1 'Serif'; color: #5CC8A8; }
.ok i { font: 650 20px 'Sans'; font-style: normal; color: #EDEAE4; }
.steps { display: flex; gap: 8px; margin-left: 20px; }
.steps u { width: 34px; height: 18px; border-radius: 6px; background: #9A9DA3; }
.steps u.g { background: #F2B544; border: 2.5px solid #F2B544; }
.steps u.t { background: none; border: 2px dashed #9A9DA3; }
</style></head><body>
<div class="glow1"></div><div class="glow2"></div>
<div class="logo">${wordmarkSvg({ fg: C.text, gap: C.saffron }, 'width="190" style="display:block"')}</div>
<h1>Lär dig spanska <em>en lucka</em> i taget.</h1>
<p class="sub">Riktiga meningar med ett ord som saknas, och repetition precis innan du glömmer.</p>
<div class="card"><div class="meta">Flerval · Pretérito indefinido</div><p class="sent" lang="es">Ayer <span class="gap">vimos</span> una película muy buena.</p><p class="tr">Yesterday we watched a really good movie.</p></div>
<div class="ok"><span class="ico"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span><div><b>Rätt!</b><i>+12 poäng</i></div><div class="steps"><u></u><u class="g"></u><u class="t"></u><u class="t"></u></div></div>
</body></html>`;

(async () => {
  const file = path.join(os.tmpdir(), `hueco-og-${process.pid}.html`);
  fs.writeFileSync(file, html);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await page.goto('file://' + file);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  const out = path.join(root, 'public', 'og-image.png');
  await page.screenshot({ path: out, type: 'png' });
  await browser.close();
  fs.unlinkSync(file);
  // Gradienter gör råa PNG:er stora (ca 225 kB). Palettreducering med Pillow (om det finns) ger < 100 kB utan synliga band tack vare dither.
  try {
    require('child_process').execFileSync('python3', ['-I', '-c', "import sys\nfrom PIL import Image\nim = Image.open(sys.argv[1]).convert('RGB')\nim.quantize(colors=112, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG).save(sys.argv[1], optimize=True)", out]);
  } catch { console.log('(Pillow saknas: bilden är inte palettreducerad)'); }
  console.log(out, (fs.statSync(out).size / 1024).toFixed(1), 'kB');
})();
