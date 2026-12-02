// Varv 2D: första intrycket i riktig Chromium (iPhone 15-emulering) mot mocken.
//  - Logga in: Visa/Dölj lösenord, rätt tangentbordsattribut, vänliga fel (ett enda alert), ingen sidscroll på 390 och 320 px
//  - Gap-demon: ordet är ifyllt vid reducerad rörelse och spelas annars
//  - Förstagång: "Börja" ovanför menyn på 390x659 och 320x568
//  - Hemskärmstips (iPhone) har tre numrerade steg; e-postbannern kan döljas
//  - 404 med väg tillbaka; Om-sidan; Placeringstestet: intro, en fråga i taget, resultat
// Startar eget mock-/preview-par (5490/4490, MOCK_FRESH). Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-onboarding.cjs
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const root = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const children = [];
function start(args, env) { children.push(spawn(process.execPath, args, { cwd: root, env: { ...process.env, ...env }, stdio: 'ignore' })); }
async function waitFor(url, ms = 60000) { const end = Date.now() + ms; while (Date.now() < end) { try { if ((await fetch(url)).status < 500) return; } catch { /* inte uppe än */ } await sleep(150); } throw new Error(`startade inte: ${url}`); }
let failures = 0;
const ok = (c, m) => { console.log(`${c ? 'OK  ' : 'FEL '} ${m}`); if (!c) failures++; };
let uid = 0;
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';

(async () => {
  start(['dev-mock/server.mjs'], { PORT: '5490', MOCK_PUBLIC_URL: 'http://127.0.0.1:4490', MOCK_FRESH: '1' });
  start(['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4490', '--strictPort', '--bypass-lock'], { API_TARGET: 'http://127.0.0.1:5490' });
  await Promise.all([waitFor('http://127.0.0.1:5490/healthz'), waitFor('http://127.0.0.1:4490')]);
  const base = 'http://127.0.0.1:4490';
  const browser = await chromium.launch();
  const errors = [];
  const page = async (opts = {}) => {
    const ctx = await browser.newContext({ ...devices['iPhone 15'], serviceWorkers: 'block', ...opts });
    ctx.setDefaultTimeout(8000);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    return { ctx, p };
  };
  const overflowX = (p) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  async function register(p) {
    await p.goto(base + '/logga-in');
    await p.getByRole('tab', { name: 'Skapa konto' }).click();
    await p.getByLabel('Visningsnamn').fill('Maria');
    await p.getByLabel('E-postadress').fill(`ob${++uid}-${Date.now()}@example.com`);
    await p.getByLabel('Lösenord').fill('ett-langt-losenord');
    await p.getByRole('button', { name: 'Skapa konto' }).click();
  }

  // ---- Logga in
  for (const [label, vp] of [['390', { width: 390, height: 844 }], ['320', { width: 320, height: 568 }]]) {
    const { ctx, p } = await page({ viewport: vp });
    await p.goto(base + '/logga-in');
    await p.locator('#password').waitFor();
    ok(await overflowX(p) === 0, `${label} px: ingen sidscroll på Logga in`);
    const attrs = await p.evaluate(() => ({ email: document.getElementById('email').getAttribute('inputmode'), ek: document.getElementById('email').getAttribute('enterkeyhint'), ac: document.getElementById('password').getAttribute('autocomplete'), fs: parseFloat(getComputedStyle(document.getElementById('email')).fontSize), h: document.getElementById('email').getBoundingClientRect().height }));
    ok(attrs.email === 'email' && attrs.ek === 'next' && attrs.ac === 'current-password' && attrs.fs >= 16 && attrs.h >= 44, `${label} px: rätt tangentbord, enterkeyhint, autocomplete, 16 px-fält (${attrs.fs} px, ${Math.round(attrs.h)} px högt)`);
    const toggle = p.getByRole('button', { name: 'Visa', exact: true });
    // Layoutmått: boundingBox skalas av pågående övergångar (sidans uppfade) och kan ge 43,x mitt i rörelsen.
    ok(await toggle.evaluate((e) => e.offsetHeight) >= 44, `${label} px: Visa-knappen är minst 44 px`);
    await p.locator('#password').fill('hemligt-ord');
    await toggle.click();
    ok(await p.locator('#password').getAttribute('type') === 'text' && await p.getByRole('button', { name: 'Dölj', exact: true }).getAttribute('aria-pressed') === 'true', `${label} px: Visa visar lösenordet (aria-pressed)`);
    await p.getByRole('button', { name: 'Dölj', exact: true }).click();
    ok(await p.locator('#password').getAttribute('type') === 'password', `${label} px: Dölj döljer igen`);
    await p.locator('#password').fill('');
    await p.getByRole('button', { name: 'Logga in', exact: true }).click();
    await p.getByRole('alert').waitFor();
    ok((await p.getByRole('alert').count()) === 1 && /e-postadress/i.test(await p.getByRole('alert').innerText()), `${label} px: tom e-post ger ett vänligt fel, bara ett alert`);
    await p.getByRole('tab', { name: 'Skapa konto' }).click();
    ok(await p.locator('#password').getAttribute('autocomplete') === 'new-password' && await p.locator('#password').getAttribute('passwordrules') !== null, `${label} px: Skapa konto: new-password och passwordrules för lösenordshanteraren`);
    ok(await overflowX(p) === 0, `${label} px: ingen sidscroll på Skapa konto`);
    await ctx.close();
  }

  // ---- Gap-demon och reducerad rörelse
  {
    const { ctx, p } = await page({ reducedMotion: 'reduce' });
    await p.goto(base + '/logga-in');
    await p.locator('.gs-word').waitFor();
    ok(await p.locator('.gs-word').evaluate((e) => getComputedStyle(e).opacity) === '1', 'reducerad rörelse: ordet i gap-demon är ifyllt direkt');
    await ctx.close();
    const m = await page({ reducedMotion: 'no-preference' });
    await m.p.goto(base + '/logga-in');
    await m.p.locator('.gs-word').waitFor();
    ok(await m.p.locator('.gs-word').evaluate((e) => getComputedStyle(e).animationName) === 'gs-word', 'annars spelas gap-demon (en gång)');
    await m.ctx.close();
  }

  // ---- Förstagång: "Börja" ovanför menyn
  for (const [label, vp] of [['390x659', { width: 390, height: 659 }], ['320x568', { width: 320, height: 568 }]]) {
    const { ctx, p } = await page({ viewport: vp });
    await register(p);
    await p.getByTestId('first-start').waitFor();
    await sleep(500);
    const r = await p.evaluate(() => ({ b: document.querySelector('[data-testid=first-start]').getBoundingClientRect(), n: document.querySelector('.nav').getBoundingClientRect().top }));
    ok(r.b.bottom <= r.n && r.b.height >= 60, `${label}: "Börja" syns ovanför menyn (${Math.round(r.b.bottom)} <= ${Math.round(r.n)}, ${Math.round(r.b.height)} px högt)`);
    ok(await overflowX(p) === 0, `${label}: ingen sidscroll i förstagångsläget`);
    await ctx.close();
  }

  // ---- Hemskärmstips och e-postbanner (efter första rundan)
  {
    const { ctx, p } = await page({ userAgent: UA });
    await register(p);
    await p.getByTestId('first-start').click();
    for (let i = 0; i < 5; i++) { await p.waitForSelector('.option'); await p.locator('.option').first().click(); await p.getByRole('button', { name: /^(Fortsätt|Avsluta)/ }).click(); }
    await p.getByTestId('first-done').waitFor();
    await p.getByRole('link', { name: 'Till startsidan' }).click();
    const hint = p.getByTestId('install-hint');
    await hint.waitFor();
    ok(await hint.locator('ol.steps li').count() === 3 && await hint.locator('.step-ico svg').count() === 3, 'hemskärmstips (iPhone): tre numrerade steg med ikon');
    const mail = p.getByRole('region', { name: 'Bekräfta din e-postadress' });
    await mail.waitFor();
    await mail.getByRole('button', { name: 'Dölj påminnelsen' }).click();
    ok(await mail.count() === 0, 'e-postbannern kan döljas');
    await ctx.close();
  }

  // ---- 404, Om, Nivåtest
  {
    const { ctx, p } = await page();
    await p.goto(base + '/finns-inte-alls');
    await p.getByTestId('not-found').waitFor();
    ok(/finns inte/.test(await p.locator('h1').innerText()), '404: vänlig rubrik');
    await p.getByRole('link', { name: 'Till inloggningen' }).click();
    await p.waitForURL('**/logga-in');
    ok(true, '404: väg tillbaka');
    await p.goto(base + '/om');
    await p.locator('.about-hero').waitFor();   // Om-sidan är en egen chunk
    ok(await p.locator('.about-hero .il').count() === 1 && await p.getByTestId('version').isVisible(), 'Om-sidan: illustration och version');
    await ctx.close();
  }
  {
    const { ctx, p } = await page();
    await register(p);
    await p.getByTestId('placement-card').click();
    await p.getByRole('button', { name: /Starta testet/ }).click();
    await p.waitForSelector('.option');
    ok(await p.locator('.pl-card').count() === 1 && await p.locator('.sentence').count() === 1, 'nivåtestet visar en fråga i taget');
    ok(await p.getByRole('progressbar').count() === 1, 'nivåtestet har ett framsteg (progressbar)');
    // Varje fråga animeras ut (ca 190 ms) och tar emot nya klick först efteråt: vänta in att nästa fråga eller resultatet visas, i stället för att klicka på en timer.
    for (let i = 0; i < 60 && await p.locator('.option').count(); i++) {
      const prog = (await p.getByTestId('placement-progress').innerText().catch(() => '')).trim();
      await p.locator('.option').first().click();
      await p.waitForFunction((prev) => document.querySelector('[data-testid=placement-estimate]') || document.querySelector('[data-testid=placement-progress]')?.textContent?.trim() !== prev, prog, { timeout: 8000 });
    }
    await p.getByTestId('placement-estimate').waitFor({ timeout: 15000 });
    ok(await p.getByRole('button', { name: /Börja på min nivå/ }).isVisible(), 'resultatet har "Börja på min nivå"');
    await ctx.close();
  }

  await browser.close();
  children.forEach((c) => c.kill());
  ok(errors.length === 0, `inga sidfel i konsolen${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  console.log(failures === 0 ? '\nALLT OK' : `\n${failures} FEL`);
  process.exit(failures === 0 ? 0 : 1);
})().catch((e) => { console.error(e); children.forEach((c) => c.kill()); process.exit(1); });
