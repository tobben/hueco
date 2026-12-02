// Tips om att lägga appen på hemskärmen (E11-04), i riktig Chromium med enhetsemulering: iPhone, Android, dator.
// Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-install.cjs
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const root = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MOCK = 5296, WEB = 4296;
const base = `http://127.0.0.1:${WEB}`;
const children = [];
function start(args, env) {
  const c = spawn(process.execPath, args, { cwd: root, env: { ...process.env, ...env }, stdio: 'ignore' });
  children.push(c); return c;
}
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

  async function homeFor(contextOptions, init) {
    const ctx = await browser.newContext({ serviceWorkers: 'block', ...contextOptions });
    if (init) await ctx.addInitScript(init);
    ctx.setDefaultTimeout(8000);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(base + '/logga-in');
    await p.getByRole('tab', { name: 'Skapa konto' }).click();
    await p.getByLabel('Visningsnamn').fill('Hem');
    await p.getByLabel('E-postadress').fill(`install${++n}@example.com`);
    await p.getByLabel('Lösenord').fill('ett-langt-losenord');
    await p.getByRole('button', { name: 'Skapa konto' }).click();
    await p.waitForSelector('text=Starta runda');
    return { ctx, p, hint: p.getByTestId('install-hint') };
  }

  try {
    // iPhone (Safari): stegen via Dela-menyn
    let h = await homeFor(devices['iPhone 13']);
    ok(await h.hint.isVisible(), 'iPhone: tipset syns');
    await h.hint.getByRole('button', { name: 'Lägg Hueco på hemskärmen' }).click();   // varv 4C: tipset är en kompakt rad som fälls ut
    ok(/Dela/.test(await h.hint.innerText()) && /Lägg till på hemskärmen/.test(await h.hint.innerText()), 'iPhone: förklarar Dela → Lägg till på hemskärmen');
    ok(await h.hint.getByRole('button', { name: 'Installera' }).count() === 0, 'iPhone: ingen Installera-knapp (finns inte på iOS)');
    await h.hint.getByRole('button', { name: 'Inte nu' }).click();
    ok(await h.hint.count() === 0, 'iPhone: tipset försvinner när man trycker Inte nu');
    await h.p.reload(); await h.p.waitForSelector('text=Starta runda');
    ok(await h.hint.count() === 0, 'iPhone: och kommer inte tillbaka efter omladdning');
    await h.ctx.close();

    // Android utan prompt: menystegen
    h = await homeFor(devices['Pixel 7']);
    await h.hint.getByRole('button', { name: 'Lägg Hueco på hemskärmen' }).click();
    ok(await h.hint.isVisible() && /Installera app|Lägg till på startskärmen/.test(await h.hint.innerText()), 'Android: menystegen visas när webbläsaren inte erbjudit en prompt');
    await h.ctx.close();

    // Android med riktig installationsprompt: egen Installera-knapp
    h = await homeFor(devices['Pixel 7'], () => {
      window.__prompted = 0;
      setTimeout(() => {
        const e = new Event('beforeinstallprompt', { cancelable: true });
        e.prompt = async () => { window.__prompted++; };
        e.userChoice = Promise.resolve({ outcome: 'accepted' });
        window.dispatchEvent(e);
      }, 300);
    });
    await h.hint.getByRole('button', { name: 'Lägg Hueco på hemskärmen' }).click();
    await h.hint.getByRole('button', { name: 'Installera' }).waitFor();
    ok(true, 'Android: Installera-knappen syns när webbläsaren skickat beforeinstallprompt');
    await h.hint.getByRole('button', { name: 'Installera' }).click();
    await sleep(300);
    ok(await h.p.evaluate(() => window.__prompted) === 1, 'Android: knappen visar webbläsarens installationsdialog (exakt en gång)');
    ok(await h.hint.count() === 0, 'Android: tipset försvinner när installationen accepterats');
    await h.ctx.close();

    // Installerad (standalone) och dator: inget tips
    h = await homeFor({ ...devices['iPhone 13'] }, () => { Object.defineProperty(navigator, 'standalone', { value: true }); });
    ok(await h.hint.count() === 0, 'Installerad på iPhone (standalone): inget tips');
    await h.ctx.close();
    h = await homeFor({ viewport: { width: 1100, height: 800 } });
    ok(await h.hint.count() === 0, 'Dator utan installationsprompt: inget tips');
    await h.ctx.close();
  } finally {
    ok(errors.length === 0, 'inga skriptfel i webbläsaren' + (errors.length ? ': ' + errors.join(' | ') : ''));
    await browser.close();
    children.forEach((c) => c.kill());
  }
  console.log(failures ? `\n${failures} fel` : '\nAlla kontroller gick bra');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); children.forEach((c) => c.kill()); process.exit(1); });
