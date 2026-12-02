// Robusthet vid chunkfel (varv 3C): en skärms JS-chunk går inte att hämta (offline, eller en ny deploy har tagit bort den gamla filen).
//   1) blockerad chunk -> vänlig "Sidan kunde inte hämtas" med "Ladda om", aldrig en vit skärm; Hem och menyn fungerar fortfarande efter byte av sida
//   2) servern svarar index.html (SPA-fallback) i stället för chunken (typiskt efter deploy): samma vänliga vy
//   3) "Ladda om" hämtar chunken när nätet är tillbaka
//   4) skelett visas medan chunken hämtas (långsam), med skärmläsartext
//   5) service worker: alla chunkar ligger i förhandscachen och en djuplänk till en lazy skärm startar offline
// Startar eget mock-/preview-par (portar 5540/4540). Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-chunks.cjs
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MOCK = 5540, WEB = 4540;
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

(async () => {
  start(['dev-mock/server.mjs'], { PORT: String(MOCK), MOCK_PUBLIC_URL: base });
  start(['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(WEB), '--strictPort', '--bypass-lock'], { API_TARGET: `http://127.0.0.1:${MOCK}` });
  await Promise.all([waitFor(`http://127.0.0.1:${MOCK}/healthz`), waitFor(base)]);
  const browser = await chromium.launch();
  const errors = [];
  let n = 0;
  async function page(serviceWorkers = 'block') {
    const ctx = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers });
    ctx.setDefaultTimeout(10000);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    return { ctx, p };
  }
  async function register(p) {
    await p.goto(base + '/logga-in');
    await p.getByRole('tab', { name: 'Skapa konto' }).click();
    await p.getByLabel('Visningsnamn').fill('Chunk');
    await p.getByLabel('E-postadress').fill(`chunk${++n}-${Date.now()}@example.com`);
    await p.getByLabel('Lösenord').fill('ett-langt-losenord');
    await p.getByRole('button', { name: 'Skapa konto' }).click();
    await p.waitForSelector('text=Starta runda');
  }
  const isStats = (u) => /\/assets\/Stats-[\w-]+\.js/.test(u);

  // ---------------------------------------------------------------- 1) blockerad chunk
  {
    const { ctx, p } = await page();
    await register(p);
    let blocked = 0;
    await p.route('**/assets/Stats-*.js', (r) => { blocked++; return r.abort('failed'); });
    // Ny sidladdning av Hem (utan förhämtad Statistik-chunk), därefter navigering till Statistik
    await p.goto(base + '/'); await p.waitForSelector('text=Starta runda');
    await p.getByRole('navigation', { name: 'Huvudmeny' }).getByRole('link', { name: 'Statistik' }).click();
    const crash = p.getByTestId('crash');
    await crash.waitFor({ timeout: 15000 });
    ok(await crash.getAttribute('data-kind') === 'chunk', 'blockerad chunk: vyn är chunk-varianten (inte generiskt fel)');
    ok(/Sidan kunde inte hämtas/.test(await crash.innerText()) && await crash.getByRole('button', { name: 'Ladda om' }).isVisible(), 'blockerad chunk: vänlig text och "Ladda om"-knapp (ingen vit skärm)');
    ok((await p.locator('#root').innerText()).trim().length > 40, 'blockerad chunk: sidan har innehåll');
    ok(blocked >= 1, `chunken efterfrågades (${blocked} försök, inklusive ett omförsök)`);
    // Byte av sida släpper felet: Hem fungerar igen utan omladdning
    await crash.getByRole('link', { name: 'Till startsidan' }).click();
    await p.waitForSelector('text=Starta runda');
    ok(await p.getByTestId('crash').count() === 0, 'efter "Till startsidan" är felet borta och Hem visas');
    // 3) nätet tillbaka: Ladda om hämtar chunken
    await p.unroute('**/assets/Stats-*.js');
    await p.goto(base + '/statistik');
    await p.waitForSelector('main h1');
    ok(/Statistik/.test(await p.locator('main h1').innerText()), 'efter att blockeringen släppts laddas Statistik normalt');
    await ctx.close();
  }
  {
    const { ctx, p } = await page();
    await register(p);
    await p.route('**/assets/Stats-*.js', (r) => r.abort('failed'));
    await p.goto(base + '/statistik');
    await p.getByTestId('crash').waitFor({ timeout: 15000 });
    await p.unroute('**/assets/Stats-*.js');
    await p.getByRole('button', { name: 'Ladda om' }).click();   // chunkfel: hård uppdatering (rensa skalet, avregistrera workern, ladda om) när servern svarar
    await p.waitForFunction(() => !document.querySelector('[data-testid=crash]') && document.querySelector('main h1'), null, { timeout: 15000 });
    ok(/Statistik/.test(await p.locator('main h1').innerText()) && await p.getByTestId('crash').count() === 0, '"Ladda om" hämtar chunken när nätet är tillbaka (djuplänk till Statistik)');
    await ctx.close();
  }

  // ---------------------------------------------------------------- 2) deploy: gammal chunk borta, servern svarar index.html
  {
    const { ctx, p } = await page();
    await register(p);
    await p.route('**/assets/Settings-*.js', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Hueco</title>' }));
    await p.goto(base + '/'); await p.waitForSelector('text=Starta runda');
    await p.getByRole('link', { name: /Inställningar/ }).first().click().catch(() => {});
    if (await p.getByTestId('crash').count() === 0) await p.evaluate(() => { history.pushState({}, '', '/installningar'); dispatchEvent(new PopStateEvent('popstate')); });
    await p.getByTestId('crash').waitFor({ timeout: 15000 });
    ok(await p.getByTestId('crash').getAttribute('data-kind') === 'chunk', 'deploy med borttagen chunk (HTML i stället för JS): chunk-vyn med "Ladda om"');
    await ctx.close();
  }

  // ---------------------------------------------------------------- 4) skelett medan chunken hämtas
  {
    const { ctx, p } = await page();
    await register(p);
    await p.route('**/assets/Week-*.js', async (r) => { await sleep(1200); await r.continue(); });
    await p.goto(base + '/vecka');
    const fb = p.getByTestId('route-fallback');
    await fb.waitFor({ timeout: 5000 });
    ok(/Laddar/.test(await fb.locator('[role=status]').innerText()), 'skelett med skärmläsartext "Laddar…" medan chunken hämtas');
    ok(await fb.getByRole('navigation', { name: 'Huvudmeny' }).count() === 1, 'skelettet har menyn på plats (ingen hoppande layout)');
    await p.waitForSelector('main h1');
    ok(await p.getByTestId('route-fallback').count() === 0, 'skelettet ersätts av skärmen');
    await ctx.close();
  }

  // ---------------------------------------------------------------- 5) service worker förhämtar alla chunkar; djuplänk offline
  {
    const { ctx, p } = await page('allow');
    await register(p);
    await p.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
    await p.reload(); await p.waitForSelector('text=Starta runda');
    await sleep(800);
    const info = await p.evaluate(async () => {
      const keys = await caches.keys();
      const pre = keys.find((k) => /precache/.test(k));
      const urls = pre ? (await (await caches.open(pre)).keys()).map((r) => new URL(r.url).pathname) : [];
      return { urls };
    });
    const dist = fs.readdirSync(path.join(root, 'dist', 'assets')).filter((f) => f.endsWith('.js'));
    const missing = dist.filter((f) => !info.urls.includes('/assets/' + f));
    ok(missing.length === 0, `alla ${dist.length} JS-chunkar ligger i förhandscachen${missing.length ? ' (saknas: ' + missing.join(', ') + ')' : ''}`);
    const cssDist = fs.readdirSync(path.join(root, 'dist', 'assets')).filter((f) => f.endsWith('.css'));
    ok(cssDist.every((f) => info.urls.includes('/assets/' + f)), `alla ${cssDist.length} CSS-filer ligger i förhandscachen`);
    await ctx.setOffline(true);
    await p.goto(base + '/statistik');
    await p.waitForSelector('main h1', { timeout: 15000 });
    ok(/Statistik/.test(await p.locator('main h1').innerText()) && await p.getByTestId('crash').count() === 0, 'offline: djuplänk till en lazy skärm (Statistik) startar från förhandscachen');
    await p.getByRole('navigation', { name: 'Huvudmeny' }).getByRole('link', { name: 'Samlingar' }).click();
    await p.getByRole('heading', { level: 1, name: 'Samlingar' }).waitFor();   // den gamla skärmen ligger kvar tills chunken är inne (övergång)
    ok(await p.getByTestId('crash').count() === 0, 'offline: navigering till en annan lazy skärm (Samlingar) fungerar');
    await ctx.close();
  }

  ok(errors.length === 0, `inga ofångade sidfel (${errors.slice(0, 3).join(' | ')})`);
  await browser.close();
  children.forEach((c) => c.kill());
  console.log(failures === 0 ? '\nAlla kontroller klarade.' : `\n${failures} kontroller föll.`);
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error('FEL ', e); children.forEach((c) => c.kill()); process.exit(1); });
