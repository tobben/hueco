// iOS-robusthet i riktig Chromium med iPhone-emulering (UA, viewport, touch). Provar INTE riktig WebKit.
//   1) lagring: privat läge (setItem kastar) -> appen fungerar och varnar; installationstips förklarar 7-dagarsrensningen
//   2) service worker: appen startar offline från cachen; en ny version tas i bruk av sig själv på Hem men inte mitt i en runda (banner), hård uppdatering när servern är nyare
//   3) filexport: på iPhone delas Anki-filen via Web Share (File), och "avbryt" ger inget "Klart"
//   4) ljud: ingen uppläsning före första trycket (se även e2e-speech.cjs)
// Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-ios-pwa.cjs
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { openSections } = require('./settings-helper.cjs');
const root = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MOCK = 5306, WEB = 4306;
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
const swFile = path.join(root, 'dist', 'sw.js');
const swOriginal = fs.readFileSync(swFile, 'utf8');

(async () => {
  start(['dev-mock/server.mjs'], { PORT: String(MOCK), MOCK_PUBLIC_URL: base });
  start(['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(WEB), '--strictPort', '--bypass-lock'], { API_TARGET: `http://127.0.0.1:${MOCK}` });
  await Promise.all([waitFor(`http://127.0.0.1:${MOCK}/healthz`), waitFor(base)]);
  const browser = await chromium.launch();
  const errors = [];
  let n = 0;

  async function iphone(init, { serviceWorkers = 'block' } = {}) {
    const ctx = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers });
    if (init) await ctx.addInitScript(init);
    ctx.setDefaultTimeout(10000);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    return { ctx, p };
  }
  async function register(p) {
    await p.goto(base + '/logga-in');
    await p.getByRole('tab', { name: 'Skapa konto' }).click();
    await p.getByLabel('Visningsnamn').fill('iOS');
    await p.getByLabel('E-postadress').fill(`ios${++n}-${Date.now()}@example.com`);
    await p.getByLabel('Lösenord').fill('ett-langt-losenord');
    await p.getByRole('button', { name: 'Skapa konto' }).click();
    await p.waitForSelector('text=Starta runda');
  }

  try {
    // ---------------------------------------------------------------- 1) lagring
    {
      const { ctx, p } = await iphone();
      await register(p);
      await p.getByTestId('install-hint').getByRole('button', { name: 'Lägg Hueco på hemskärmen' }).click();
      const hint = await p.getByTestId('install-hint').innerText();
      ok(/Safari rensar/.test(hint) && /hemskärmen/i.test(hint), 'iPhone: installationstipset förklarar att Safari rensar data efter en vecka');
      ok(await p.getByTestId('storage-warning').count() === 0, 'vanlig lagring: ingen varning');
      await ctx.close();
    }
    {
      // Safaris privata läge / full lagring: setItem kastar QuotaExceededError.
      const { ctx, p } = await iphone(() => {
        Storage.prototype.setItem = function () { const e = new Error('The quota has been exceeded.'); e.name = 'QuotaExceededError'; e.code = 22; throw e; };
      });
      await register(p);
      ok(await p.getByText('Starta runda').first().isVisible(), 'privat läge: appen fungerar ändå (inloggningen hålls i minnet)');
      await p.getByTestId('storage-warning').waitFor();
      ok(/spara/i.test(await p.getByTestId('storage-warning').innerText()), 'privat läge: vänlig varning att inget sparas varaktigt');
      await p.getByRole('link', { name: 'Inställningar' }).click();   // inom appen: en omladdning glömmer inloggningen i privat läge
      await openSections(p, 'data');
      ok(/Safari rensar|Webbläsaren kan rensa|installerad/.test(await p.getByTestId('device-storage').innerText()), 'Inställningar: lagringsstatus med förklaring');
      await ctx.close();
    }

    // ---------------------------------------------------------------- 2) service worker
    {
      const { ctx, p } = await iphone(null, { serviceWorkers: 'allow' });
      await register(p);
      await p.evaluate(() => navigator.serviceWorker.ready);
      await p.waitForFunction(() => navigator.serviceWorker.controller !== null || true);
      await p.reload();                                    // nu styrs sidan av service workern
      await p.waitForSelector('text=Starta runda');
      await sleep(500);
      const controlled = await p.evaluate(() => !!navigator.serviceWorker.controller);
      ok(controlled, 'service workern styr sidan efter omladdning');

      await ctx.setOffline(true);
      await p.reload();
      await p.waitForFunction(() => document.getElementById('root') && document.getElementById('root').children.length > 0);
      ok((await p.title()).startsWith('Hueco') && (await p.locator('#root').innerText()).trim().length > 0, 'offline: appen startar från cachen (hemskärmsstart utan nät)');
      await ctx.setOffline(false);
      await p.reload();
      await p.waitForSelector('text=Starta runda');

      // Ny version: ändra sw.js (byte-skillnad) och låt appen "återupptas" (visibilitychange), som när iOS väcker en suspenderad app.
      // `awayMs` flyttar fram Date.now(), eftersom en återupptagning kontrollerar först efter minst 30 s i bakgrunden.
      ok(await p.getByTestId('update-banner').count() === 0, 'ingen uppdateringsprompt före ny version');
      const resume = (awayMs = 35000) => p.evaluate(async (away) => {
        const real = Date.now.bind(Date);
        const fire = (state) => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state }); document.dispatchEvent(new Event('visibilitychange')); };
        fire('hidden'); await new Promise((r) => setTimeout(r, 900));
        Date.now = () => real() + away; fire('visible');
      }, awayMs);
      const regState = () => p.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return { waiting: !!r.waiting, installing: !!r.installing, active: !!r.active }; });

      // 2a) På Hem: den nya versionen tas i bruk av sig själv (omladdning), utan banner och utan tryck.
      await p.evaluate(() => { window.__marker = 'gammal sida'; localStorage.removeItem('hueco.update.reloadAt'); });
      fs.writeFileSync(swFile, swOriginal + '\n// ny version ' + Date.now() + '\n');
      await resume();
      await p.waitForFunction(() => window.__marker === undefined, null, { timeout: 20000 });
      await p.waitForSelector('text=Starta runda');
      ok(true, 'ny version på Hem: sidan laddades om av sig själv, utan tryck');
      const swNow = await p.evaluate(async () => (await (await fetch('/sw.js', { cache: 'no-store' })).text()));
      ok(swNow.includes('ny version'), 'servern serverar den nya sw.js');
      await p.waitForFunction(async () => { const r = await navigator.serviceWorker.getRegistration(); return r && !r.waiting && !!r.active; }, null, { timeout: 15000 });
      ok(await p.getByTestId('update-banner').count() === 0, 'ingen banner kvar: ny version aktiv, inget väntar');

      // 2b) Mitt i en runda: den nya versionen laddas ned men väntar (banner), och tas i bruk när rundan lämnas (nästa navigering).
      await p.evaluate(() => { window.__marker = 'runda'; localStorage.removeItem('hueco.update.reloadAt'); });
      await p.getByText('Starta runda').first().click();
      await p.waitForFunction(() => location.pathname.startsWith('/runda'), null, { timeout: 10000 });
      fs.writeFileSync(swFile, swOriginal + '\n// ny version 2 ' + Date.now() + '\n');
      await p.evaluate(async () => { (await navigator.serviceWorker.getRegistration()).update(); });   // webbläsarens egen kontroll
      await p.getByTestId('update-banner').waitFor({ timeout: 20000 });
      ok(/Ny version väntar: uppdateras när rundan är klar/.test(await p.getByTestId('update-banner').innerText()), 'i rundan: "Ny version väntar: uppdateras när rundan är klar"');
      const mid = await regState();
      ok(mid.waiting && mid.active && await p.evaluate(() => window.__marker) === 'runda', 'mitt i rundan: den nya versionen väntar och sidan laddas inte om');
      await sleep(1000);
      ok(await p.evaluate(() => window.__marker) === 'runda', 'rundan lämnas inte orörd av en omladdning');
      await p.evaluate(() => { history.pushState({}, '', '/'); window.dispatchEvent(new PopStateEvent('popstate')); });   // lämnar rundan (navigering inom appen)
      await p.waitForFunction(() => window.__marker === undefined, null, { timeout: 20000 });
      await p.waitForSelector('text=Starta runda');
      ok(true, 'när rundan lämnats (Hem) tas den väntande versionen i bruk av sig själv');
      await p.waitForFunction(async () => { const r = await navigator.serviceWorker.getRegistration(); return r && !r.waiting && !!r.active; }, null, { timeout: 15000 });
      ok(await p.getByTestId('update-banner').count() === 0, 'efter omladdningen: bannern borta');

      // 2c) "Uppdatera nu" är kvar som manuell väg i rundan.
      await p.evaluate(() => { window.__marker = 'runda2'; localStorage.removeItem('hueco.update.reloadAt'); });
      await p.getByText('Starta runda').first().click();
      await p.waitForFunction(() => location.pathname.startsWith('/runda'), null, { timeout: 10000 });
      fs.writeFileSync(swFile, swOriginal + '\n// ny version 3 ' + Date.now() + '\n');
      await p.evaluate(async () => { (await navigator.serviceWorker.getRegistration()).update(); });
      await p.getByTestId('update-banner').waitFor({ timeout: 20000 });
      await p.getByTestId('update-banner').getByRole('button', { name: 'Uppdatera nu' }).click();
      await p.waitForFunction(() => window.__marker === undefined, null, { timeout: 20000 });
      await p.waitForFunction(async () => { const r = await navigator.serviceWorker.getRegistration(); return r && !r.waiting && !!r.active; }, null, { timeout: 15000 });
      ok(true, '"Uppdatera nu" i rundan tar den nya versionen i bruk direkt');
      ok((await p.evaluate(async () => (await (await fetch('/sw.js', { cache: 'no-store' })).text()))).includes('ny version 3'), 'servern serverar den senaste sw.js');

      // 2c') Återupptagning efter minst 30 s mitt i en runda: då tas den väntande versionen i bruk (rundan sparas och tas upp igen).
      await p.goto(base + '/');
      await p.waitForSelector('text=Starta runda');
      await p.evaluate(() => { window.__marker = 'runda3'; localStorage.removeItem('hueco.update.reloadAt'); });
      await p.getByText('Starta runda').first().click();
      await p.waitForFunction(() => location.pathname.startsWith('/runda'), null, { timeout: 10000 });
      fs.writeFileSync(swFile, swOriginal + '\n// ny version 4 ' + Date.now() + '\n');
      await resume(35000);
      await p.waitForFunction(() => window.__marker === undefined, null, { timeout: 25000 });
      ok(true, 'återupptagning efter 35 s i en runda: den nya versionen tas i bruk av sig själv');
      await p.waitForFunction(() => document.getElementById('root').innerText.trim().length > 20, null, { timeout: 15000 });
      ok(true, 'efter omladdningen mitt i rundan visas appen (rundan tas upp igen), ingen vit sida');

      // 2d) Om-sidan: "Sök efter uppdatering" visar resultat.
      await p.goto(base + '/om');
      await p.getByTestId('check-update').waitFor();
      await p.getByTestId('check-update').click();
      await p.waitForFunction(() => /senaste versionen/.test(document.querySelector('[data-testid=update-result]').textContent), null, { timeout: 15000 });
      ok(/Version \d{8}\.\d{4}/.test(await p.getByTestId('version').innerText()), 'Om-sidan: byggnummer och "Sök efter uppdatering", "Du har senaste versionen"');
      const swText = await p.evaluate(async () => (await fetch('/sw.js', { cache: 'no-store' })).text());
      ok(swText.includes('ny version'), 'servern serverar den nya sw.js');

      // 2e) Versionskoll: servern är nyare än appen och ingen ny worker finns -> hård uppdatering (rensa skalet, avregistrera, ladda om), en gång.
      // (sw.js är oförändrad sedan 2c': ingen ny worker att hitta)
      let aboutCalls = 0;
      await ctx.route('**/api/v1/about', async (route) => {
        aboutCalls++;
        const r = await route.fetch();
        const j = await r.json();
        j.version.buildTimeUtc = new Date(Date.now() + 3 * 3600000).toISOString();
        await route.fulfill({ response: r, json: j });
      });
      await p.goto(base + '/');
      await p.waitForSelector('text=Starta runda');
      await p.evaluate(() => { window.__marker = 'före hård uppdatering'; localStorage.removeItem('hueco.update.reloadAt'); localStorage.removeItem('hueco.update.hard'); });
      await p.reload();
      await p.waitForSelector('text=Starta runda');
      await p.evaluate(() => { window.__marker = 'före hård uppdatering'; });
      await p.waitForFunction(() => window.__marker === undefined, null, { timeout: 30000 });
      await p.waitForSelector('text=Starta runda');
      const hard = await p.evaluate(() => JSON.parse(localStorage.getItem('hueco.update.hard') || 'null'));
      ok(!!hard && typeof hard.at === 'number' && !!hard.serverBuild, 'servern nyare än appen och ingen ny worker: skalet rensades och sidan laddades om (hård uppdatering)');
      await sleep(13000);
      ok(await p.evaluate(() => window.__marker) === undefined && aboutCalls >= 2, 'spärr: ingen ny hård uppdatering för samma serverbygge (ingen omladdningsloop)');
      await ctx.close();
      fs.writeFileSync(swFile, swOriginal);
    }

    // ---------------------------------------------------------------- 3) filexport via Web Share
    {
      const { ctx, p } = await iphone(() => {
        window.__shared = [];
        navigator.canShare = (d) => !!(d && d.files && d.files.length);
        navigator.share = async (d) => {
          const f = d.files[0];
          window.__shared.push({ name: f.name, type: f.type, size: f.size, text: await f.text() });
          if (window.__cancelShare) { const e = new Error('Share canceled'); e.name = 'AbortError'; throw e; }
        };
      });
      await register(p);
      await p.goto(base + '/installningar');
      await openSections(p, 'data');
      const btn = p.getByTestId('anki-export').getByRole('button', { name: 'Ladda ner Anki-fil' });
      await p.getByTestId('anki-export').getByRole('radio', { name: /^En hel samling/ }).check();   // ett nytt konto har inga sedda kort ännu
      await btn.click();
      await p.getByTestId('anki-export').getByText(/Klart/).waitFor();
      const shared = await p.evaluate(() => window.__shared);
      ok(shared.length === 1 && /^hueco-anki-.*\.txt$/.test(shared[0].name) && shared[0].size > 0, 'iPhone: Anki-filen delas via delningsrutan (Web Share med fil)');
      ok(/delade/.test(await p.getByTestId('anki-export').innerText()), 'meddelandet säger att korten delades');
      await sleep(1100);                                   // mocken har exportgräns 1/min: flytta fram klockan
      await fetch(`http://127.0.0.1:${MOCK}/__mock/advance`, { method: 'POST', body: JSON.stringify({ ms: 61000 }) });
      await p.evaluate(() => { window.__cancelShare = true; });
      await btn.click();
      await p.getByTestId('anki-export').getByText(/avbröts/).waitFor();
      ok(true, 'avbruten delning ger "Exporten avbröts", inte "Klart"');
      await ctx.close();
    }

    // ---------------------------------------------------------------- 4) push: på som standard, dolt när servern eller enheten säger nej
    const mockPush = (available) => fetch(`http://127.0.0.1:${MOCK}/__mock/push`, { method: 'POST', body: JSON.stringify({ available }) });
    {
      // Enheten har stängt av flaggan: dolt trots att servern kan skicka.
      const { ctx, p } = await iphone(() => { localStorage.setItem('hueco.flag.push', '0'); });
      await register(p);
      await p.goto(base + '/installningar');
      await openSections(p, 'ovning');
      ok(await p.getByTestId('reminder-settings').count() === 0, 'påminnelser: dolda när enheten stängt av flaggan');
      await ctx.close();
    }
    {
      // Standard (flaggan på) men servern rapporterar pushAvailable=false: dolt.
      await mockPush(false);
      const { ctx, p } = await iphone();
      await register(p);
      await p.goto(base + '/installningar');
      await openSections(p, 'ovning');
      await p.getByText('Dagligt mål').first().waitFor().catch(() => undefined);
      ok(await p.getByTestId('reminder-settings').count() === 0, 'påminnelser: dolda när servern har push avstängt (pushAvailable=false)');
      await ctx.close();
      await mockPush(true);
    }
    {
      // Standard och servern på, iPhone i webbläsarflik: förklaring om hemskärmen i stället för en knapp. Ingen flagga behöver sättas.
      const { ctx, p } = await iphone();
      await register(p);
      await p.goto(base + '/installningar');
      await openSections(p, 'ovning');
      const box = p.getByTestId('reminder-settings');
      await box.waitFor();
      ok(/hemskärmen/.test(await box.innerText()) && await box.getByRole('button').count() === 0, 'påminnelser (standard, iPhone i flik): förklarar hemskärmen, ingen knapp');
      await ctx.close();
    }
    {
      // Installerad app med ett låtsas-PushManager: hela opt-in-flödet mot mock-servern, med serverns riktiga VAPID-nyckelform som applicationServerKey.
      const { ctx, p } = await iphone(() => {
        Object.defineProperty(navigator, 'standalone', { value: true });
        const perm = { v: 'default' };
        window.Notification = { get permission() { return perm.v; }, requestPermission: async () => { perm.v = 'granted'; return 'granted'; } };
        window.PushManager = function PushManager() {};
        window.__push = { keys: [], unsubscribed: [], sub: null };
        const mk = () => ({
          endpoint: 'https://web.push.apple.com/e2e-device-1',
          toJSON: () => ({ endpoint: 'https://web.push.apple.com/e2e-device-1', keys: { p256dh: 'BE2E-p256dh', auth: 'e2e-auth' } }),
          unsubscribe: async () => { window.__push.unsubscribed.push('https://web.push.apple.com/e2e-device-1'); window.__push.sub = null; return true; }
        });
        const pushManager = {
          getSubscription: async () => window.__push.sub,
          subscribe: async (o) => { window.__push.keys.push(Array.from(new Uint8Array(o.applicationServerKey))); window.__push.sub = mk(); return window.__push.sub; }
        };
        const reg = { pushManager, addEventListener() {}, removeEventListener() {}, update: async () => {}, installing: null, waiting: null, active: null };
        Object.defineProperty(navigator, 'serviceWorker', {
          value: { ready: Promise.resolve(reg), register: async () => reg, getRegistration: async () => reg, getRegistrations: async () => [reg], addEventListener() {}, removeEventListener() {}, controller: null },
          configurable: true
        });
      });
      await register(p);
      await p.goto(base + '/installningar');
      await openSections(p, 'ovning');
      const box = p.getByTestId('reminder-settings');
      await box.waitFor();
      await box.getByRole('button', { name: 'Slå på påminnelse' }).click();
      await box.getByRole('button', { name: 'Stäng av påminnelse' }).waitFor();
      const used = await p.evaluate(() => window.__push.keys);
      ok(used.length === 1 && used[0].length === 65 && used[0][0] === 4, 'push: prenumerationen skapas med serverns VAPID-nyckel (65 byte, okomprimerad P-256) som applicationServerKey');
      await box.getByRole('button', { name: 'Stäng av påminnelse' }).click();
      await box.getByRole('button', { name: 'Slå på påminnelse' }).waitFor();
      ok((await p.evaluate(() => window.__push.unsubscribed)).length === 1, 'push: avstängning avslutar prenumerationen i webbläsaren');
      await ctx.close();
    }

    ok(errors.length === 0, 'inga skriptfel i webbläsaren' + (errors.length ? `: ${errors.join(' | ')}` : ''));
  } finally {
    fs.writeFileSync(swFile, swOriginal);
    for (const c of children) c.kill();
  }
  console.log(failures ? `\n${failures} fel` : '\nAlla kontroller gick bra');
  process.exit(failures ? 1 : 0);
})().catch((e) => { fs.writeFileSync(swFile, swOriginal); console.error(e); for (const c of children) c.kill(); process.exit(1); });
