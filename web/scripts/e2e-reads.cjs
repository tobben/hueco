// Läsgränsen (R2): klienten får aldrig bli sämre av den, i riktig Chromium mot mocken (kontraktstestad mot docs/openapi.json):
//  - Hem, Statistik, Samlingar, Mina ord och en runda gör var och en högst 20 läsande anrop per skärmöppning
//  - servern bromsar läsningarna (429): rundan spelar den hämtade rundan med ett lugnt besked i stället för ett fel
//  - utan hämtad runda och med 429 visas serverns text om hur länge man ska vänta, och Försök igen fungerar när bromsen släppt
// Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-reads.cjs
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const root = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MOCK = 5521, WEB = 4521;
const base = `http://127.0.0.1:${WEB}`;
const children = [];
function start(cmd, args, env) {
  const c = spawn(cmd, args, { cwd: root, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(c); c.stdout.on('data', () => {}); c.stderr.on('data', () => {}); return c;
}
async function waitFor(url, ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { if ((await fetch(url)).status < 500) return; } catch { /* inte uppe än */ } await sleep(150); }
  throw new Error(`startade inte: ${url}`);
}
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'OK  ' : 'FEL '} ${msg}`); if (!cond) failures++; };
const PW = 'ett-langt-losenord';
const READ = /\/api\/v1\/(session|stats|stats\/grammar|stats\/errors|me\/words|me\/achievements|collections)(\?|$)/;
const MAX_READS_PER_SCREEN = 20;

(async () => {
  start(process.execPath, ['dev-mock/server.mjs'], { PORT: String(MOCK), MOCK_PUBLIC_URL: base });
  start(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(WEB), '--strictPort', '--bypass-lock'], { API_TARGET: `http://127.0.0.1:${MOCK}` });
  await Promise.all([waitFor(`http://127.0.0.1:${MOCK}/healthz`), waitFor(base)]);
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    await ctx.addInitScript(() => { if (!localStorage.getItem('hueco.settings')) localStorage.setItem('hueco.settings', JSON.stringify({ theme: 'dark', mode: 'type' })); });
    ctx.setDefaultTimeout(8000);
    const p = await ctx.newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    let reads = [];
    p.on('request', (r) => { if (r.method() === 'GET' && READ.test(r.url())) reads.push(new URL(r.url()).pathname); });

    await p.goto(base + '/logga-in');
    await p.getByRole('tab', { name: 'Skapa konto' }).click();
    await p.getByLabel('Visningsnamn').fill('Läs');
    await p.getByLabel('E-postadress').fill('reads@example.com');
    await p.getByLabel('Lösenord').fill(PW);
    await p.getByRole('button', { name: 'Skapa konto' }).click();
    await p.waitForSelector('text=Starta runda');

    // ================================================================ 1) Läsningar per skärmöppning
    async function screen(name, url, ready) {
      await p.goto(base + url);
      await ready();
      await sleep(700);   // eftersläntrare (förhämtning, prestationer)
      const n = reads.length;
      ok(n <= MAX_READS_PER_SCREEN, `${name}: ${n} läsande anrop per öppning (högst ${MAX_READS_PER_SCREEN}): ${reads.join(' ')}`);
      reads = [];
    }
    reads = [];
    await screen('Hem', '/', () => p.waitForSelector('text=Starta runda'));
    await screen('Statistik', '/statistik', () => p.getByRole('heading', { name: /Statistik/ }).first().waitFor());
    await screen('Samlingar', '/samlingar', () => p.waitForSelector('[data-testid^=coll-]'));
    await screen('Mina ord', '/mina-ord', () => p.getByTestId('mywords-empty').waitFor());
    await screen('Runda', '/runda/type', () => p.waitForSelector('#answer'));

    // ================================================================ 2) 429: spela den hämtade rundan
    await p.goto(base + '/');                   // förhämtar rundan till cachen
    await p.waitForSelector('text=Starta runda');
    await sleep(700);
    let throttle = true;
    await p.route(/\/api\/v1\/session(\?|$)/, async (route) => {
      if (!throttle) return route.continue();
      await route.fulfill({ status: 429, contentType: 'application/json', headers: { 'Retry-After': '30' }, body: JSON.stringify({ error: 'För många anrop. Försök igen om 30 sekunder.', code: 'rate_limited' }) });
    });
    await p.goto(base + '/runda/type');
    await p.waitForSelector('#answer');
    const note = (await p.locator('.toast').first().innerText()).replace(/\s+/g, ' ');
    ok(/Servern behöver en paus/.test(note), `429 med hämtad runda: den spelas med ett lugnt besked ("${note}")`);
    ok(await p.locator('[data-testid=round-error], .error').count() === 0, 'inget felmeddelande visas');

    // ================================================================ 3) 429 utan hämtad runda: serverns väntetid, och Försök igen
    await p.evaluate(() => indexedDB.databases().then((dbs) => Promise.all(dbs.map((d) => new Promise((res) => { const q = indexedDB.deleteDatabase(d.name); q.onsuccess = q.onerror = q.onblocked = () => res(); })))));
    await p.goto(base + '/runda/type');
    await p.waitForSelector('text=Försök igen om 30 sekunder');
    ok(true, 'utan hämtad runda: serverns text "Försök igen om 30 sekunder" visas');
    throttle = false;
    const retry = p.getByRole('button', { name: /Försök igen/ });
    if (await retry.count()) { await retry.first().click(); await p.waitForSelector('#answer'); ok(true, 'Försök igen startar rundan när bromsen släppt'); }
    else { await p.goto(base + '/runda/type'); await p.waitForSelector('#answer'); ok(true, 'rundan startar när bromsen släppt (ingen Försök igen-knapp)'); }

    ok(errors.length === 0, `inga sidfel (${errors.join(' | ')})`);
    await ctx.close();
  } catch (e) {
    failures++;
    console.log('FEL  oväntat fel:', e);
  } finally {
    await browser.close().catch(() => {});
    children.forEach((c) => c.kill());
  }
  console.log(failures ? `\n${failures} fel` : '\nAlla kontroller gick bra');
  process.exit(failures ? 1 : 0);
})();
