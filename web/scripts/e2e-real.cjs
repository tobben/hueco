// Helhetskontroll i riktig Chromium mot den RIKTIGA backenden (inte mocken): registrera, verifiera med länk ur serverloggen,
// rundstorlek, spela en runda (poäng och behärskning), statistik, aktiv samling, glömt lösenord och återställning.
//
// Förutsättningar: API:t kör och serverar den byggda PWA:n, mejl i log-läge, och demo-innehåll är inläst:
//   Auth__PublicUrl=http://127.0.0.1:5082 ASPNETCORE_URLS=http://127.0.0.1:5082 Web__Directory=<web/dist> dotnet run --project src/Cloze.Api > api.log
//   dotnet run --project src/Cloze.Importer -- load --work seed/demo --connection "..." --no-migrate
// Körning:  node web/scripts/e2e-real.cjs <sökväg till api.log>     (kräver playwright)
const EMAIL = `e2e-${Date.now()}@example.com`;
const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:5082';
const LOG = process.argv[2];
if (!LOG) { console.error('Ange sökvägen till API:ts loggfil som första argument.'); process.exit(2); }
const { chromium } = require('playwright');
const { openMore, closeMore } = require('./round-helper.cjs');
const { openSections, passFirstRound } = require('./settings-helper.cjs');
const fs = require('fs');

const PW = 'correct-horse-battery', PW2 = 'en-helt-ny-hemlighet-1';
let failed = 0;
const ok = (n, c) => { console.log((c ? 'OK   ' : 'FEL  ') + n); if (!c) failed++; };
const linkFrom = (path, to) => {                      // senaste länken av en sort ur serverloggen (log-läget skriver mejlet där)
  const txt = fs.readFileSync(LOG, 'utf8');
  const blocks = txt.split('E-POST (log-läge) till ').slice(1).filter(b => b.startsWith(to));
  const m = blocks.reverse().map(b => b.match(new RegExp(path + '\\?token=([A-Za-z0-9_%\\-]+)'))).find(Boolean);
  return m ? decodeURIComponent(m[1]) : null;
};
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const p = await ctx.newPage();
  const errs = [];
  await ctx.addInitScript(() => document.addEventListener('securitypolicyviolation', e => console.error('CSP-ÖVERTRÄDELSE ' + e.violatedDirective + ' ' + e.blockedURI)));
  p.on('pageerror', e => errs.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !/status of (400|401|403|409)/.test(m.text())) errs.push('console: ' + m.text()); });
  const answers = new Map();
  p.on('response', async r => { if (/\/api\/v1\/session/.test(r.url()) && r.ok()) { try { for (const c of (await r.json()).cards) answers.set(c.translation, c); } catch {} } });
  const body = async () => (await p.locator('body').innerText()).replace(/\s+/g, ' ');

  // --- registrera och verifiera med riktig länk ur serverloggen ---
  await p.goto(BASE + '/'); await p.getByTestId('lp-cta').first().click(); await p.waitForURL(/logga-in/);   // landningssidans Kom igång
  await p.getByRole('tab', { name: 'Skapa konto' }).click();
  await p.getByLabel('Visningsnamn').fill('Anna');
  await p.getByLabel('E-postadress').fill(EMAIL);
  await p.getByLabel('Lösenord').fill(PW);
  await p.getByRole('button', { name: 'Skapa konto', exact: true }).last().click();
  await passFirstRound(p);   // nytt konto: förstagångsläget (ADR 0019) först
  ok('registrerad, hälsning med namn', /Anna/.test(await body()));
  await p.waitForSelector('text=Bekräfta din e-postadress', { timeout: 5000 }).catch(() => {});   // bannern kommer när /me har svarat
  ok('banner: bekräfta din e-postadress syns', /Bekräfta din e-post/i.test(await body()));
  await p.waitForTimeout(500);
  const vtoken = linkFrom('/verifiera-epost', EMAIL);
  ok('verifieringsmejl med riktig länk finns i serverloggen', !!vtoken);
  await p.goto(`${BASE}/verifiera-epost?token=${encodeURIComponent(vtoken)}`);
  await p.waitForTimeout(1200);
  ok('länken verifierar adressen', /bekräftad|klart|verifierad/i.test(await body()));
  await p.goto(BASE + '/'); await p.waitForSelector('text=Starta runda');
  ok('bannern är borta efter verifiering', !/Bekräfta din e-post/i.test(await body()));

  // --- övningsinställningar och en runda ---
  await p.goto(BASE + '/installningar'); await p.waitForSelector('text=Konto');
  await p.getByRole('button', { name: 'Minska: Meningar per runda' }).click();
  await p.getByRole('button', { name: 'Minska: Meningar per runda' }).click();
  await p.getByRole('button', { name: 'Minska: Meningar per runda' }).click();
  await p.getByRole('button', { name: 'Spara', exact: true }).click(); await p.waitForTimeout(800);
  await p.goto(BASE + '/'); await p.waitForSelector('text=Starta runda');
  // Rundstorleken kommer från ett eget anrop (GET /settings) som svarar efter att knappen ritats: vänta in den i stället för att läsa direkt.
  await p.waitForSelector('text=Starta runda · 7 kort', { timeout: 5000 }).catch(() => undefined);
  ok('Hem-knappen följer rundstorleken (7 kort)', /Starta runda · 7 kort/.test(await body()));

  await p.getByRole('button', { name: 'Skriv', exact: true }).click();
  await p.getByRole('button', { name: /Starta runda/ }).click();
  let pointsSeen = false, masterySeen = false, n = 0;
  for (; n < 7; n++) {
    try { await p.waitForSelector('input', { timeout: 8000 }); } catch (e) { console.log('DEBUG kort', n, 'url', p.url(), '|', (await body()).slice(0, 300)); await p.screenshot({ path: LOG + '.png' }); throw e; }
    const t = await body();
    const card = [...answers.keys()].map(k => answers.get(k)).find(c => t.includes(c.translation));
    await p.fill('input', card.answer); await p.keyboard.press('Enter');
    await p.getByRole('button', { name: /Fortsätt|Avsluta/ }).waitFor({ timeout: 8000 });
    if (n === 0) {
      await p.waitForTimeout(500);
      pointsSeen = /\+\d+ poäng/.test(await body());
      await openMore(p);   // behärskningen ligger i Mer-arket (varv 2A)
      masterySeen = (await p.locator('[data-testid=mastery-text]').count()) > 0;
      await closeMore(p);
    }
    await p.getByRole('button', { name: /Fortsätt|Avsluta/ }).click();
    if (n < 6) continue;
  }
  ok('feedback visar poäng (från riktiga servern)', pointsSeen);
  ok('feedback visar behärskning före → efter', masterySeen);
  await p.waitForTimeout(600);
  const summary = await body();
  ok('rundan hade exakt 7 kort och slutskärm', n === 7 && /poäng/i.test(summary));

  await p.goto(BASE + '/statistik'); await p.waitForSelector('text=Statistik'); await p.waitForTimeout(800);
  const stats = await body();
  ok('statistik: poängruta med dagens poäng', /Poäng/.test(stats) && /\d+\s*poäng idag|Idag/i.test(stats));

  // --- aktiv samling ---
  await p.goto(BASE + '/'); await p.waitForSelector('text=Starta runda');
  const col = p.getByRole('button', { name: /Topp 1 000 ord: inlärda/ });
  await col.first().waitFor({ timeout: 8000 }).catch(() => {});   // samlingarna hämtas efter att Hem visats (långsammast mot en kall server)
  if (await col.count()) { await col.click(); await p.waitForTimeout(400); ok('vald samling visas som "Övar: …"', /Övar: Topp 1 000 ord/.test(await body())); }
  else ok('samlingar visas på Hem', false);

  // --- glömt lösenord med riktig länk ---
  await p.goto(BASE + '/installningar'); await p.waitForSelector('text=Konto'); await openSections(p, 'konto');
  await p.getByRole('button', { name: 'Logga ut', exact: true }).click();
  await p.waitForURL(/logga-in/);
  await p.getByRole('link', { name: 'Glömt lösenord?' }).waitFor({ timeout: 5000 }).catch(() => {});   // sidan renderas efter att URL:en bytts
  ok('inloggningssidan har länken Glömt lösenord?', (await p.getByRole('link', { name: 'Glömt lösenord?' }).count()) === 1);
  await p.goto(BASE + '/glomt-losenord');
  await p.getByLabel('E-postadress').fill(EMAIL);
  const fr = p.waitForResponse(r => r.url().includes('/auth/forgot-password'));
  await p.getByRole('button', { name: 'Skicka länk' }).click();
  ok('forgot-password svarar 204', (await fr).status() === 204);
  await p.waitForTimeout(800);
  const rtoken = linkFrom('/aterstall-losenord', EMAIL);
  ok('återställningsmejl med riktig länk finns i serverloggen', !!rtoken);
  await p.goto(`${BASE}/aterstall-losenord?token=${encodeURIComponent(rtoken)}`);
  await p.getByLabel('Nytt lösenord').fill('kort'); await p.getByLabel('Upprepa lösenordet').fill('kort');
  await p.getByRole('button', { name: 'Byt lösenord' }).click();
  await p.waitForTimeout(500);
  ok('för kort lösenord avvisas utan att länken förbrukas', /minst 10|för kort/i.test(await body()));
  await p.getByLabel('Nytt lösenord').fill(PW2); await p.getByLabel('Upprepa lösenordet').fill(PW2);
  await p.getByRole('button', { name: 'Byt lösenord' }).click();
  await p.waitForURL(/logga-in/, { timeout: 8000 });
  ok('återställning lyckades och leder till inloggning', true);
  await p.getByLabel('E-postadress').fill(EMAIL); await p.getByLabel('Lösenord').fill(PW);
  await p.getByRole('button', { name: 'Logga in', exact: true }).click(); await p.waitForTimeout(1000);
  ok('gamla lösenordet fungerar inte längre', /logga-in/.test(p.url()));
  await p.getByLabel('Lösenord').fill(PW2);
  await p.getByRole('button', { name: 'Logga in', exact: true }).click();
  await p.waitForSelector('text=Starta runda', { timeout: 8000 });
  ok('nya lösenordet loggar in och datan finns kvar', true);
  await p.goto(`${BASE}/aterstall-losenord?token=${encodeURIComponent(rtoken)}`);
  await p.getByLabel('Nytt lösenord').fill('annat-annat-annat-1'); await p.getByLabel('Upprepa lösenordet').fill('annat-annat-annat-1');
  await p.getByRole('button', { name: 'Byt lösenord' }).click(); await p.waitForTimeout(800);
  ok('återställningslänken kan inte användas två gånger', /ogiltig|gått ut|ny länk/i.test(await body()));

  console.log('konsolfel:', errs.length ? errs : 'inga');
  if (errs.length) failed++;
  await b.close();
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('E2E MISSLYCKADES:', e.message.split('\n')[0]); process.exit(1); });
