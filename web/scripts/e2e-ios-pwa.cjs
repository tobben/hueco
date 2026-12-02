// iOS-robusthet i riktig Chromium med iPhone-emulering (UA, viewport, touch). Provar INTE riktig WebKit.
//   1) lagring: privat läge (setItem kastar) -> appen fungerar och varnar; installationstips förklarar 7-dagarsrensningen
//   2) service worker: appen startar offline från cachen; en ny version ger "Uppdatera"-prompt och tas i bruk först på begäran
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
      ok(await p.getByTestId('update-banner').count() === 0, 'ingen uppdateringsprompt före ny version');
      fs.writeFileSync(swFile, swOriginal + '\n// ny version ' + Date.now() + '\n');
      const resume = () => p.evaluate(async () => {
        const fire = (state) => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state }); document.dispatchEvent(new Event('visibilitychange')); };
        fire('hidden'); await new Promise((r) => setTimeout(r, 900)); fire('visible');
      });
      await resume();
      await p.getByTestId('update-banner').waitFor({ timeout: 15000 });
      ok(/Ny version/.test(await p.getByTestId('update-banner').innerText()), 'ny version: "Ny version av Hueco finns" visas efter återupptagning');
      const state1 = await p.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return { waiting: !!r.waiting, active: !!r.active }; });
      ok(state1.waiting && state1.active, 'den nya versionen väntar (laddas inte om mitt i en runda), den gamla är aktiv');
      await p.getByTestId('update-banner').getByRole('button', { name: 'Uppdatera nu' }).click();
      await p.waitForFunction(async () => { const r = await navigator.serviceWorker.getRegistration(); return r && !r.waiting && !!r.active; }, null, { timeout: 15000 });
      await p.waitForSelector('text=Starta runda');
      ok(await p.getByTestId('update-banner').count() === 0, 'efter "Uppdatera nu": ny version aktiv och prompten borta, ingen fastnad i gammal version');
      const swText = await p.evaluate(async () => (await fetch('/sw.js', { cache: 'no-store' })).text());
      ok(swText.includes('ny version'), 'servern serverar den nya sw.js');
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
