// Helhetstest av inloggning, förnyelse och kontohantering i riktig Chromium.
// Kräver: mock på :5080 med MOCK_ACCESS_TTL_MS=2000 (node dev-mock/server.mjs) och `npm run preview` på :4173.
// Kör:  node scripts/e2e-auth.cjs [--shots]   (--shots sparar skärmdumpar i docs/screens/)
const { chromium } = require('playwright');
const { openSections } = require('./settings-helper.cjs');
const path = require('path');
const fs = require('fs');
const BASE = 'http://127.0.0.1:4173';
const SHOTS = process.argv.includes('--shots');
const out = path.resolve(__dirname, '../docs/screens');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
let dbg = null;
const ok = (cond, msg) => { console.log(`${cond ? 'OK  ' : 'FEL '} ${msg}`); if (!cond) failures++; };

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block', colorScheme: 'dark', acceptDownloads: true });
  await ctx.addInitScript(() => { if (!localStorage.getItem('hueco.settings')) localStorage.setItem('hueco.settings', JSON.stringify({ theme: 'dark', sound: false })); });
  const p = await ctx.newPage();
  dbg = p;
  const errors = [];
  p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });

  let refreshes = 0;
  const reviewStatuses = [];
  const deleteStatuses = [];
  const answers = new Map();
  p.on('request', (r) => { if (r.url().includes('/auth/refresh')) refreshes++; });
  p.on('response', async (r) => {
    const u = r.url();
    if (u.includes('/reviews') && r.request().method() === 'POST') reviewStatuses.push(r.status());
    if (/\/api\/v1\/me$/.test(u) && r.request().method() === 'DELETE') deleteStatuses.push(r.status());
    if (u.includes('/session')) { try { for (const c of (await r.json()).cards) answers.set(c.translation, c.answer); } catch { /* */ } }
  });
  const shot = (name) => SHOTS ? p.screenshot({ path: `${out}/${name}.png` }) : Promise.resolve();
  const body = async () => (await p.locator('body').innerText()).replace(/\s+/g, ' ');
  const path_ = () => new URL(p.url()).pathname;

  async function playCard() {
    await p.waitForSelector('#answer');
    const text = await body();
    const t = [...answers.keys()].find((k) => text.includes(k));
    await p.fill('#answer', answers.get(t));
    await p.press('#answer', 'Enter');
    await p.waitForSelector('text=Fortsätt');
  }

  // 1) utloggad besökare ser landningssidan; "Logga in" där leder till inloggningen
  await p.goto(BASE + '/');
  await p.waitForSelector('[data-testid=landing]');
  await p.getByTestId('lp-login').click();
  await p.waitForURL('**/logga-in');
  ok(path_() === '/logga-in', 'utloggad användare skickas till /logga-in');
  await shot('09-logga-in');

  // 2) registrering: validering, sedan lyckad
  await p.getByRole('tab', { name: 'Skapa konto' }).click();
  await shot('09b-skapa-konto');
  await p.getByLabel('Visningsnamn').fill('Tobias');
  await p.getByLabel('E-postadress').fill('tobias@example.com');
  await p.getByLabel('Lösenord').fill('kort');
  await p.evaluate(() => document.querySelector('form').noValidate = true); // prova appens egen validering
  await p.getByRole('button', { name: 'Skapa konto' }).click();
  ok((await body()).includes('minst 10 tecken'), 'kort lösenord ger tydligt fel');
  await p.getByLabel('Lösenord').fill('ett-langt-losenord');
  await p.getByRole('button', { name: 'Skapa konto' }).click();
  await p.waitForSelector('text=Starta runda');
  ok((await body()).includes('Tobias'), 'efter registrering visas visningsnamnet i hälsningen');

  // 3) spela i Skriv
  await p.getByRole('group', { name: 'Spelläge' }).getByRole('button', { name: 'Skriv' }).click();
  await p.getByText('Starta runda').click();
  for (let i = 0; i < 3; i++) { await playCard(); await p.getByText('Fortsätt').click(); }
  ok(reviewStatuses.length === 3 && reviewStatuses.every((s) => s === 200), `3 svar skickade med 200 (${reviewStatuses.join(',')})`);

  // 4) förnyelse mitt i rundan: access-token gäller 2 s
  refreshes = 0; reviewStatuses.length = 0;
  await sleep(2600);
  await playCard();
  await p.waitForTimeout(400);
  ok(refreshes === 1, `utgången token förnyades exakt en gång (${refreshes})`);
  ok(reviewStatuses.join(',') === '401,200', `svaret fick 401 och gjordes om med 200 (${reviewStatuses.join(',')})`);
  ok(!(await body()).includes('väntar på synk'), 'svaret hamnade inte i offline-kön');
  await p.getByText('Fortsätt').click();

  // 5) samtidiga anrop efter omladdning med utgången token delar EN förnyelse
  await sleep(2600);
  refreshes = 0;
  await p.goto(BASE + '/');
  await p.waitForSelector('text=Starta runda');
  await p.waitForTimeout(800);
  ok(refreshes === 1, `omladdning med utgången token: stats, samlingar, profil och förhämtning delade en förnyelse (${refreshes})`);
  ok(path_() === '/', 'förblev inloggad efter omladdning (token sparad)');
  ok((await body()).includes('Tobias'), 'hälsningen visas efter omladdning');

  // 6) Inställningar > Konto
  await p.getByRole('link', { name: 'Inställningar' }).click();
  await openSections(p, 'konto', 'data');
  await p.waitForSelector('text=Inloggad som');
  ok((await body()).includes('tobias@example.com'), 'kontot visar e-postadressen');
  await shot('10-konto');

  // byt namn
  await p.getByLabel('Visningsnamn').fill('Tobias B');
  await p.getByRole('button', { name: 'Spara namn' }).click();
  await p.waitForSelector('text=Namnet är sparat');
  // export
  const [dl] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Hämta min data' }).click()]);
  const exp = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  ok(dl.suggestedFilename() === 'hueco-min-data.json' && exp.profile.email === 'tobias@example.com' && Array.isArray(exp.reviews), `export laddades ner (${exp.reviews.length} repetitioner)`);

  // 7) logga ut, och skyddad rutt tillbaka efter inloggning
  await p.getByRole('button', { name: 'Logga ut', exact: true }).click();
  await p.waitForURL('**/logga-in');
  ok(await p.evaluate(() => localStorage.getItem('hueco.auth') === null), 'tokens borttagna vid utloggning');
  await p.goto(BASE + '/statistik');
  await p.waitForURL('**/logga-in');
  await p.getByLabel('E-postadress').fill('tobias@example.com');
  await p.getByLabel('Lösenord').fill('fel-losenord-1');
  await p.getByRole('button', { name: 'Logga in' }).click();
  await p.waitForSelector('[role=alert]');
  ok((await body()).includes('Fel e-postadress eller lösenord'), 'fel lösenord vid inloggning ger tydligt fel');
  await p.getByLabel('Lösenord').fill('ett-langt-losenord');
  await p.getByRole('button', { name: 'Logga in' }).click();
  await p.waitForURL('**/statistik');
  ok(path_() === '/statistik', 'efter inloggning kommer man tillbaka till sidan man ville till');
  await p.waitForSelector('text=Repetitioner per dag');

  // 8) namnet behölls på servern
  await p.goto(BASE + '/');
  await p.waitForSelector('text=Starta runda');
  ok((await body()).includes('Tobias B'), 'bytt visningsnamn finns kvar efter ny inloggning');

  // 9) logga ut överallt
  await p.getByRole('link', { name: 'Inställningar' }).click();
  await openSections(p, 'konto');
  await p.getByRole('button', { name: 'Logga ut överallt' }).click();
  await p.waitForURL('**/logga-in');
  ok(true, 'logga ut överallt leder till inloggningen');
  await p.getByLabel('E-postadress').fill('tobias@example.com');
  await p.getByLabel('Lösenord').fill('ett-langt-losenord');
  await p.getByRole('button', { name: 'Logga in' }).click();
  await p.waitForSelector('text=Starta runda');

  // 10) radera konto: fel lösenord, sedan rätt
  await p.getByRole('link', { name: 'Inställningar' }).click();
  await openSections(p, 'data');
  await p.getByRole('button', { name: 'Radera mitt konto…' }).click();
  await p.getByLabel('Skriv ditt lösenord för att bekräfta').fill('fel-losenord-1');
  await shot('11-radera-konto');
  await p.getByRole('button', { name: 'Radera permanent' }).click();
  await p.waitForSelector('text=Fel lösenord');
  ok(deleteStatuses.join(',') === '403', `fel lösenord vid radering ger 403 och ingen förnyelse (${deleteStatuses.join(',')})`);
  ok((await body()).includes('Fel lösenord. Kontot är inte raderat.'), 'felmeddelandet för 403 visas');
  ok(path_() === '/installningar' && (await p.evaluate(() => localStorage.getItem('hueco.auth') !== null)), 'fel lösenord vid radering: kontot finns kvar och man är kvar inloggad');
  await p.getByLabel('Skriv ditt lösenord för att bekräfta').fill('ett-langt-losenord');
  await p.getByRole('button', { name: 'Radera permanent' }).click();
  await p.waitForURL('**/logga-in');
  ok(deleteStatuses.join(',') === '403,204', `rätt lösenord ger 204 (${deleteStatuses.join(',')})`);
  await p.getByLabel('E-postadress').fill('tobias@example.com');
  await p.getByLabel('Lösenord').fill('ett-langt-losenord');
  await p.getByRole('button', { name: 'Logga in' }).click();
  await p.waitForSelector('[role=alert]');
  ok((await body()).includes('Fel e-postadress eller lösenord'), 'raderat konto går inte att logga in på');

  ok(errors.length === 0, `inga fel i webbläsarkonsolen${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await b.close();
  console.log(failures ? `\n${failures} FEL` : '\nALLT OK');
  process.exit(failures ? 1 : 0);
})().catch(async (e) => {
  console.error('E2E KRASCH:', e.message.split('\n')[0]);
  if (dbg) {
    try { console.error('  url:', dbg.url()); console.error('  sida:', (await dbg.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 300)); } catch { /* */ }
  }
  process.exit(2);
});
