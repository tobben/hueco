// Kort helhetskontroll i riktig Chromium mot den RIKTIGA backenden i Production-läge: logga in med demokontot och se Hem med streak och framsteg,
// och kontrollera att inloggningssidan inte avslöjar att ett demokonto finns.
//
// Uppgifterna läses ur miljön och står aldrig i filen:  DEMO_E2E_EMAIL, DEMO_E2E_PASSWORD (samma som API:ts Demo__Email och Demo__Password).
// Förutsättningar: API:t kör (ASPNETCORE_ENVIRONMENT=Production, Demo__Enabled=true) och serverar den byggda PWA:n (Web__Directory=<web/dist>),
// och demo-innehåll är inläst i databasen (importern, `load --work seed/demo`) INNAN API:t startas, så att demodatan sås.
// Körning:  DEMO_E2E_EMAIL=... DEMO_E2E_PASSWORD=... node web/scripts/e2e-demo.cjs        (BASE_URL, standard http://127.0.0.1:5340)
const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:5340';
const EMAIL = process.env.DEMO_E2E_EMAIL;
const PW = process.env.DEMO_E2E_PASSWORD;
if (!EMAIL || !PW) { console.error('Sätt DEMO_E2E_EMAIL och DEMO_E2E_PASSWORD i miljön.'); process.exit(2); }
const { chromium } = require('playwright');
const { openSections } = require('./settings-helper.cjs');

let failed = 0;
const ok = (n, c) => { console.log((c ? 'OK   ' : 'FEL  ') + n); if (!c) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const p = await ctx.newPage();
  const errs = [];
  await ctx.addInitScript(() => document.addEventListener('securitypolicyviolation', (e) => console.error('CSP-ÖVERTRÄDELSE ' + e.violatedDirective + ' ' + e.blockedURI)));
  p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/status of (400|401|403|409)/.test(m.text())) errs.push('console: ' + m.text()); });
  p.on('response', (r) => { if (r.status() >= 500) errs.push(`5xx: ${r.status()} ${r.url()}`); });
  const body = async () => (await p.locator('body').innerText()).replace(/\s+/g, ' ');
  /** Väntar tills sidtexten matchar (React hinner rita om), annars false. isVisible() läser omedelbart, så vi pollar. */
  const seen = async (re, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (re.test(await body())) return true; await sleep(100); } return false; };

  // --- inloggningssidan avslöjar inget ---
  await p.goto(BASE + '/');
  await p.waitForSelector('[data-testid=landing]');
  await p.getByTestId('lp-login').click();   // landningssidan (utloggad) leder till inloggningen
  await p.waitForURL(/logga-in/);
  await p.getByLabel('E-postadress').waitFor();
  const loginText = await body();
  ok('inloggningssidan nämner inget demokonto', !/demo/i.test(loginText));
  const html = await p.content();
  ok('inloggningssidans källa nämner inget demokonto', !/demo/i.test(html.replace(/<script[\s\S]*?<\/script>/g, '')));

  // --- fel lösenord ger det vanliga felet ---
  await p.getByLabel('E-postadress').fill(EMAIL);
  await p.getByLabel('Lösenord').fill('fel-losenord-1234567');
  await p.getByRole('button', { name: 'Logga in', exact: true }).last().click();
  ok('fel lösenord ger det vanliga felmeddelandet', await seen(/Fel e-postadress eller lösenord/));

  // --- inloggning med demokontot ---
  await p.getByLabel('Lösenord').fill(PW);
  await p.getByRole('button', { name: 'Logga in', exact: true }).last().click();
  await p.waitForSelector('text=Starta runda', { timeout: 15000 });
  ok('Hem visas efter inloggning', true);
  ok('hälsning med namnet Demo', await seen(/Demo/));
  ok('streak på 12 dagar syns', await seen(/12 dagar/));
  const learned = await p.getByRole('progressbar', { name: 'Framsteg mot nästa milstolpe' }).getAttribute('aria-valuetext');
  ok(`framsteg mot milstolpen syns (${learned})`, /^\d[\d\s]* av [\d\s]+ ord$/.test(learned ?? '') && parseInt((learned ?? '0').replace(/\s/g, ''), 10) > 0);
  ok('ingen bekräfta-e-post-banner (kontot är verifierat)', !/Bekräfta din e-post/i.test(await body()));
  ok('placeringstestet visas inte som obligatoriskt första steg (kontot har redan ett)', !(await p.locator('[data-testid=placement-skip]').count()));

  // --- statistik med framsteg ---
  await p.goto(BASE + '/statistik');
  await p.waitForSelector('text=Statistik');
  ok('statistik visar poäng', await seen(/Poäng/));
  ok('statistik visar streaken', await seen(/12/));

  // --- spärrad åtgärd: radera konto ger ett begripligt fel och kontot finns kvar ---
  await p.goto(BASE + '/installningar');
  await openSections(p, 'data');
  await p.waitForSelector('text=Konto');
  await p.getByRole('button', { name: /Radera mitt konto/ }).click();
  await p.locator('#delpw').fill(PW);
  const resp = p.waitForResponse((r) => r.request().method() === 'DELETE' && /\/api\/v1\/me$/.test(r.url()), { timeout: 8000 });
  await p.getByRole('button', { name: 'Radera permanent' }).click();
  const r = await resp;
  ok('radera konto nekas med 403 för demokontot', r.status() === 403);
  ok('felet är begripligt och på svenska', await seen(/Det här är ett demokonto/));
  await p.goto(BASE + '/');
  ok('kontot finns kvar efter raderingsförsöket', await seen(/Starta runda/));

  ok('inga konsol- eller serverfel', errs.length === 0);
  if (errs.length) console.log(errs.join('\n'));
  await b.close();
  console.log(failed ? `\n${failed} kontroller föll.` : '\nAlla kontroller gick igenom.');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
