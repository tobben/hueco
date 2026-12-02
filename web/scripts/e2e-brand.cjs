// Varumärket (varv 4A) i riktig Chromium, mot mocken och det byggda bundlet:
//   - manifestet är giltigt: alla ikoner finns, har rätt typ och rätt pixelmått; genvägarna pekar på sidor som finns
//   - alla startskärmslänkar pekar på filer som finns, har mått = CSS-mått × DPR och är under 60 kB
//   - apple-meta och favicon-länkar finns och går att hämta
//   - theme-color = sidans bakgrund (--bg) i både ljust och mörkt läge, och laddningsbilden har samma bakgrund
//   - laddningsbilden (före React) visas, ger ingen layoutförskjutning (CLS 0) när appen tar över, och står still vid reducerad rörelse
//   - inga externa anrop under laddning och inloggningssida
// (Offline-start från cachen provas av e2e-ios-pwa.cjs.) Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-brand.cjs
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const root = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MOCK = 5550, WEB = 4550;
const base = `http://127.0.0.1:${WEB}`;
const children = [];
function start(args, env) { const c = spawn(process.execPath, args, { cwd: root, env: { ...process.env, ...env }, stdio: 'ignore' }); children.push(c); }
async function waitFor(url, ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { if ((await fetch(url)).status < 500) return; } catch { /* inte uppe än */ } await sleep(150); }
  throw new Error(`startade inte: ${url}`);
}
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'OK  ' : 'FEL '} ${msg}`); if (!cond) failures++; };
const pngSize = (buf) => (buf.length > 24 && buf.toString('ascii', 1, 4) === 'PNG' ? [buf.readUInt32BE(16), buf.readUInt32BE(20)] : null);
const BG = { dark: '#111315', light: '#FAF8F4' };
const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`; };

(async () => {
  start(['dev-mock/server.mjs'], { PORT: String(MOCK), MOCK_PUBLIC_URL: base });
  start(['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(WEB), '--strictPort', '--bypass-lock'], { API_TARGET: `http://127.0.0.1:${MOCK}` });
  await Promise.all([waitFor(`http://127.0.0.1:${MOCK}/healthz`), waitFor(base)]);
  const browser = await chromium.launch();
  try {
    // ============================================================ 1) manifest
    const manRes = await fetch(base + '/manifest.webmanifest');
    const man = await manRes.json();
    ok(manRes.status === 200 && /manifest|json/.test(manRes.headers.get('content-type') ?? ''), 'manifestet serveras');
    ok(man.name === 'Hueco' && man.short_name === 'Hueco' && man.id === '/' && man.scope === '/' && man.start_url === '/' && man.display === 'standalone', 'manifest: namn, id, scope, start_url, display');
    ok(man.lang === 'sv' && /luck/i.test(man.description) && Array.isArray(man.categories) && man.categories.includes('education'), `manifest: svensk beskrivning och kategori (${man.description})`);
    ok(man.theme_color === BG.dark && man.background_color === BG.dark, 'manifest: theme_color och background_color = mörk --bg');
    for (const ic of man.icons) {
      const r = await fetch(new URL(ic.src, base + '/'));
      const buf = Buffer.from(await r.arrayBuffer());
      const type = r.headers.get('content-type') ?? '';
      if (ic.type === 'image/png') {
        const [w, h] = pngSize(buf) ?? [0, 0];
        ok(r.status === 200 && type.includes('image/png') && `${w}x${h}` === ic.sizes, `ikon ${ic.src} (${ic.purpose}): PNG ${w}x${h} = ${ic.sizes}`);
      } else {
        ok(r.status === 200 && type.includes('svg') && buf.toString().includes('<svg') && !buf.toString().includes('<text'), `ikon ${ic.src}: SVG utan typsnittsberoende`);
      }
    }
    const purposes = new Set(man.icons.map((i) => i.purpose));
    ok(['any', 'maskable', 'monochrome'].every((p) => purposes.has(p)), 'manifest: ikoner för any, maskable och monochrome');
    ok(man.icons.some((i) => i.sizes === '192x192' && i.purpose === 'any') && man.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable'), 'manifest: 192 any och 512 maskable finns');
    ok(Array.isArray(man.shortcuts) && man.shortcuts.length >= 2, 'manifest: genvägar');
    for (const s of man.shortcuts ?? []) {
      const r = await fetch(new URL(s.url, base + '/'));
      ok(r.status === 200 && s.url.startsWith('/') && !!s.name, `genväg "${s.name}" -> ${s.url} (${r.status})`);
    }

    // ============================================================ 2) index.html: meta, favicon, startskärmar
    const html = await (await fetch(base + '/')).text();
    ok(/apple-mobile-web-app-capable" content="yes"/.test(html) && /apple-mobile-web-app-title" content="Hueco"/.test(html), 'apple-meta finns');
    for (const m of html.matchAll(/<link rel="(?:icon|apple-touch-icon)"[^>]*href="([^"]+)"/g)) {
      const r = await fetch(base + m[1]);
      ok(r.status === 200 && /image\//.test(r.headers.get('content-type') ?? ''), `länkad ikon ${m[1]} hämtas (${r.status})`);
    }
    const splash = [...html.matchAll(/<link rel="apple-touch-startup-image" media="\(device-width: (\d+)px\) and \(device-height: (\d+)px\) and \(-webkit-device-pixel-ratio: (\d)\)[^"]*prefers-color-scheme: (dark|light)\)" href="([^"]+)"/g)];
    // Antalet följer listan över iPhone-modeller i make-ios-assets.cjs (två länkar per modell: mörkt och ljust); hårdkodat tal föll när en ny modell lades till.
    const expected = require('../src/lib/splashLinks.json').length;
    ok(splash.length === expected && splash.length % 2 === 0 && splash.length >= 22, `${expected} startskärmslänkar, två per modell (${splash.length})`);
    let splashOk = true, splashBad = '';
    for (const [, w, h, dpr, theme, href] of splash) {
      const r = await fetch(base + href);
      const buf = Buffer.from(await r.arrayBuffer());
      const sz = pngSize(buf);
      const good = r.status === 200 && sz && sz[0] === +w * +dpr && sz[1] === +h * +dpr && buf.length < 60000;
      if (!good) { splashOk = false; splashBad += ` ${href}(${r.status},${sz},${buf.length})`; }
      void theme;
    }
    ok(splashOk, `alla startskärmar finns, har rätt mått och är under 60 kB${splashBad}`);
    const og = await fetch(base + '/og-hueco.png');
    ok(og.status === 200 && JSON.stringify(pngSize(Buffer.from(await og.arrayBuffer()))) === '[1200,630]', 'og-hueco.png är 1200 x 630');

    // ============================================================ 3) theme-color = --bg, laddningsbild, CLS, externa anrop
    for (const theme of ['dark', 'light']) {
      const ctx = await browser.newContext({ ...devices['iPhone 15'], serviceWorkers: 'block', colorScheme: theme });
      await ctx.addInitScript(() => {
        window.__cls = 0;
        new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
      });
      const hosts = new Set();
      // Typsnitten värms först (andra besöket, som med service workerns förhandscache): en kall första laddning kan byta typsnitt i ett befintligt kort (fonts.css, font-display: swap), vilket inte hör till laddningsbilden.
      { const warm = await ctx.newPage(); await warm.goto(base + '/logga-in'); await warm.waitForSelector('text=Välkommen tillbaka'); await warm.evaluate(() => document.fonts.ready); await warm.close(); }
      const page = await ctx.newPage();
      page.on('request', (r) => { const u = new URL(r.url()); if (/^https?:$/.test(u.protocol)) hosts.add(u.host); });
      // Appens skript hålls tillbaka så att tillståndet före React går att läsa av.
      await page.route(/\/assets\/index-.*\.js/, async (r) => { await sleep(1500); await r.continue(); });
      page.goto(base + '/logga-in', { waitUntil: 'commit' }).catch(() => {});
      await page.waitForSelector('.boot', { state: 'attached' });
      await sleep(400);
      const boot = await page.evaluate(() => {
        const b = document.querySelector('.boot'), r = b.getBoundingClientRect(), s = b.querySelector('svg').getBoundingClientRect();
        const fill = b.querySelector('.fill');
        return { bg: getComputedStyle(b).backgroundColor, pos: getComputedStyle(b).position, role: b.getAttribute('role'), rect: [r.width, r.height], svgW: s.width, svgCx: s.left + s.width / 2, vw: innerWidth, anim: getComputedStyle(fill).animationName, hasInline: !!document.querySelector('script:not([src])') };
      });
      ok(boot.bg === rgb(BG[theme]), `${theme}: laddningsbildens bakgrund = --bg (${boot.bg})`);
      ok(boot.pos === 'fixed' && boot.role === 'status' && !boot.hasInline, `${theme}: laddningsbilden ligger utanför flödet, har role=status och inget inline-skript`);
      ok(Math.abs(boot.svgCx - boot.vw / 2) < 2 && Math.abs(boot.svgW - Math.min(boot.vw * 0.52, 232)) < 1, `${theme}: ordmärket centrerat och ${Math.round(boot.svgW)} px brett (samma regel som startskärmen)`);
      ok(boot.anim.includes('boot-fill'), `${theme}: luckan fylls (animation ${boot.anim})`);
      await page.waitForSelector('text=Välkommen tillbaka');
      await sleep(1500);
      const after = await page.evaluate(() => ({
        boot: !!document.querySelector('.boot'),
        cls: window.__cls,
        meta: [...document.querySelectorAll('meta[name=theme-color]')].map((m) => [m.media, m.content]),
        bg: getComputedStyle(document.body).backgroundColor,
        wm: !!document.querySelector('.wordmark svg')
      }));
      ok(!after.boot && after.wm, `${theme}: laddningsbilden ersatt av appen, ordmärket (SVG) syns på inloggningen`);
      // Laddningsbilden själv ger 0 (den ligger utanför flödet). Kvar är ett känt byte av serif-typsnitt i inloggningens exempelmening (0,0009, samma före varv 4A; fonts.css, font-display: swap).
      ok(after.cls < 0.002, `${theme}: CLS ${after.cls.toFixed(4)} från laddningsbild till inloggning (laddningsbilden bidrar med 0)`);
      ok(after.bg === rgb(BG[theme]), `${theme}: appens bakgrund = laddningsbildens (${after.bg})`);
      const want = after.meta.find(([m]) => m.includes(theme))?.[1];
      ok(want === BG[theme], `${theme}: theme-color ${want} = --bg ${BG[theme]}`);
      ok([...hosts].every((h) => h === `127.0.0.1:${WEB}`), `${theme}: inga externa anrop (${[...hosts].join(', ')})`);
      await ctx.close();
    }

    // ============================================================ 4) reducerad rörelse: laddningsbilden står still
    {
      const ctx = await browser.newContext({ ...devices['iPhone 15'], serviceWorkers: 'block', reducedMotion: 'reduce' });
      const page = await ctx.newPage();
      await page.route(/\/assets\/index-.*\.js/, async (r) => { await sleep(1200); await r.continue(); });
      page.goto(base + '/logga-in', { waitUntil: 'commit' }).catch(() => {});
      await page.waitForSelector('.boot', { state: 'attached' });
      const anim = await page.evaluate(() => getComputedStyle(document.querySelector('.boot .fill')).animationName);
      ok(anim === 'none', `reducerad rörelse: ingen animation i laddningsbilden (${anim})`);
      await ctx.close();
    }
    // Rutterna: laddningsindikatorn står still vid reducerad rörelse och animerar annars (CSS-regel i brand.css).
    {
      const css = require('fs').readFileSync(path.join(root, 'src/brand.css'), 'utf8');
      const anims = css.split('\n').filter((l) => /animation:/.test(l));
      ok(anims.length >= 2 && css.indexOf('animation:') > css.indexOf('prefers-reduced-motion: no-preference'), 'brand.css: animationer bara i no-preference');
    }
  } finally {
    await browser.close();
    for (const c of children) c.kill();
  }
  console.log(failures ? `\n${failures} fel` : '\nAlla varumärkeskontroller OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); for (const c of children) c.kill(); process.exit(1); });
