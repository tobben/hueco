// Tangentbordsgenvägar i riktig Chromium (mot mocken, desktop-storlek): 1–4 väljer, 0 visar svaret, Enter går vidare,
// siffror i skrivläget hamnar i textfältet i stället för att välja något. Ångra (E1-07): svar, ångra, samma kort igen. Dölj översättning (E1-08). Byt till Skriv på ett kort (E1-04). Återuppta avbruten runda (E1-09).
// Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-keys.cjs
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const root = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MOCK = 5293, WEB = 4293;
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

(async () => {
  start(process.execPath, ['dev-mock/server.mjs'], { PORT: String(MOCK), MOCK_PUBLIC_URL: base });
  start(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(WEB), '--strictPort', '--bypass-lock'], { API_TARGET: `http://127.0.0.1:${MOCK}` });
  await Promise.all([waitFor(`http://127.0.0.1:${MOCK}/healthz`), waitFor(base)]);
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 }, serviceWorkers: 'block' });
  await ctx.addInitScript(() => { if (!localStorage.getItem('hueco.settings')) localStorage.setItem('hueco.settings', JSON.stringify({ theme: 'dark', sound: false })); });
  ctx.setDefaultTimeout(8000);
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  const reviews = [];
  const undos = [];
  let reviewsDelivered = 0;   // bara anrop som faktiskt nådde servern (försök offline räknas inte)
  p.on('response', (r) => { if (/\/api\/v1\/reviews$/.test(r.url()) && r.request().method() === 'POST') reviewsDelivered++; });
  p.on('response', (r) => { if (/\/undo$/.test(r.url())) undos.push(r.status()); });
  p.on('request', (r) => { if (/\/api\/v1\/reviews/.test(r.url()) && r.method() === 'POST') reviews.push(r.postData()); });
  try {
    await p.goto(base + '/logga-in');
    await p.getByRole('tab', { name: 'Skapa konto' }).click();
    await p.getByLabel('Visningsnamn').fill('Tangent');
    await p.getByLabel('E-postadress').fill('tangent@example.com');
    await p.getByLabel('Lösenord').fill('ett-langt-losenord');
    await p.getByRole('button', { name: 'Skapa konto' }).click();
    await p.waitForSelector('text=Starta runda');

    // ---- Återuppta en avbruten runda: tre svar, ladda om, fortsätt på kort 4 med samma kort
    await p.goto(base + '/runda/choice');
    await p.waitForSelector('.option');
    // en ny runda: se till att det inte är en tidigare sparad som återupptas
    await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('hueco.round.')).forEach((k) => localStorage.removeItem(k)));
    await p.reload();
    await p.waitForSelector('.option');
    for (let i = 0; i < 3; i++) {
      await p.keyboard.press('1');
      await p.getByRole('button', { name: /Fortsätt|Avsluta/ }).waitFor();
      await sleep(400);   // Enter-lyssnaren aktiveras efter 300 ms, med flit
      await p.keyboard.press('Enter');
      await p.waitForSelector('.option');
    }
    const fourth = (await p.locator('.translation').first().innerText()).trim();
    const nResume = reviewsDelivered;
    await p.reload();
    await p.waitForSelector('.option');
    ok(/4\/\d+/.test(await p.locator('body').innerText()), 'efter omladdning fortsätter rundan på kort 4');
    ok((await p.locator('.translation').first().innerText()).trim() === fourth, 'och det är samma kort som före omladdningen');
    ok((await p.locator('body').innerText()).includes('fortsätter där du slutade'), 'med ett meddelande om att rundan återupptas');
    ok(reviewsDelivered === nResume, 'inga nya svar skickas av att återuppta');
    // Ett medvetet avslut (kryssknappen) ska ge en ny runda nästa gång, inte återuppta
    await p.reload();
    await p.waitForSelector('.option');
    await p.getByRole('link', { name: 'Avsluta rundan' }).click();
    await p.waitForURL((u) => new URL(u).pathname === '/');
    await p.goto(base + '/runda/choice');
    await p.waitForSelector('.option');
    ok(!(await p.locator('body').innerText()).includes('fortsätter där du slutade'), 'efter kryssknappen börjar nästa runda om från början');
    await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('hueco.round.')).forEach((k) => localStorage.removeItem(k)));
    reviews.length = 0;   // de följande kontrollerna räknar från noll

    await p.goto(base + '/runda/choice');
    await p.waitForSelector('.option');
    ok(await p.locator('.option').first().evaluate((el) => getComputedStyle(el, '::before').content) === '"1"', 'sifferhintar syns på dator (mus finns), utan att ändra knappens text');
    ok((await p.locator('.option').first().innerText()).trim() === (await p.locator('.option').first().textContent()).trim() && !/^\d/.test((await p.locator('.option').first().textContent()).trim()), 'knappens text är bara ordet, utan siffra');
    await p.keyboard.press('2');
    await p.waitForSelector('text=/Nästa|Fortsätt/');
    await sleep(500);
    ok(reviews.length === 1, 'bara ett svar skickades (inga dubbletter)');
    await p.keyboard.press('Enter');
    await p.waitForSelector('.option');
    await p.keyboard.press('0');
    await p.waitForSelector('text=/Nästa|Fortsätt/');
    await sleep(300);
    ok(reviews.length === 2 && JSON.parse(reviews[1]).answer === null, '0 visar svaret (svar null) och räknas som Again');
    await p.keyboard.press('Enter');
    await p.waitForSelector('.option');
    await p.keyboard.press('9');
    await sleep(300);
    ok(reviews.length === 2, 'en siffra utan motsvarande alternativ gör ingenting');

    await p.goto(base + '/runda/type');
    await p.waitForSelector('input');
    await p.keyboard.type('12 ');
    ok((await p.locator('input').first().inputValue()) === '12 ', 'i skrivläget hamnar siffror och mellanslag i textfältet');
    ok(reviews.length === 2, 'och inget svar skickas av att man skriver siffror');

    // ---- Ångra
    await p.goto(base + '/runda/choice');
    await p.waitForSelector('.option');
    const before = (await p.locator('.translation').first().innerText()).trim();
    const nBefore = reviews.length;
    await p.keyboard.press('1');
    await p.getByRole('button', { name: 'Ångra' }).waitFor();
    ok(reviews.length === nBefore + 1, 'svaret skickades till servern innan det ångras');
    await p.getByRole('button', { name: 'Ångra' }).click();
    await p.waitForSelector('text=Svaret ångrades.');
    await p.waitForSelector('.option');
    ok(undos.length === 1 && undos[0] === 204, 'ångra anropade servern och fick 204');
    ok((await p.locator('.translation').first().innerText()).trim() === before, 'samma kort visas igen efter ångra');
    ok((await p.locator('body').innerText()).includes('1 av') || (await p.locator('body').innerText()).includes('1/'), 'rundans räknare står kvar på samma kort');
    await p.keyboard.press('1');
    await p.getByRole('button', { name: 'Ångra' }).waitFor();
    await sleep(10500);
    ok(await p.getByRole('button', { name: 'Ångra' }).count() === 0, 'knappen Ångra försvinner efter 10 sekunder');

    // ---- Ångra ett svar som ligger i offline-kön: det ska aldrig nå servern
    await p.goto(base + '/runda/choice');
    await p.waitForSelector('.option');
    const nOff = reviewsDelivered;
    await ctx.setOffline(true);
    await p.keyboard.press('2');
    await p.waitForSelector('text=Synkas när nätet är tillbaka');
    await p.getByRole('button', { name: 'Ångra' }).click();
    await p.waitForSelector('text=Svaret ångrades.');
    await ctx.setOffline(false);
    await sleep(2500);
    ok(reviewsDelivered === nOff, 'ett ångrat offline-svar skickas aldrig till servern när nätet kommer tillbaka');

    // ---- Byt från Flerval till Skriv på ett enskilt kort
    await p.goto(base + '/runda/choice');
    await p.waitForSelector('.option');
    const nSw = reviews.length;
    await p.getByRole('button', { name: 'Skriv i stället' }).click();
    await p.waitForSelector('input');
    ok(await p.locator('.option').count() === 0, 'efter bytet finns inga svarsalternativ, bara skrivfältet');
    await p.locator('input').first().fill('felsvar');
    await p.keyboard.press('Enter');
    await p.waitForSelector('text=/Du skrev/');
    await sleep(300);
    ok(reviews.length === nSw + 1 && JSON.parse(reviews[nSw]).mode === 'type', 'svaret skickades med läget "type"');
    await p.keyboard.press('Enter');
    await p.waitForSelector('.option');
    ok(await p.getByRole('button', { name: 'Skriv i stället' }).count() === 1, 'nästa kort är Flerval igen');

    // ---- Dölj översättning
    await p.goto(base + '/installningar');
    const trSwitch = p.getByRole('switch', { name: 'Översättning på frågan' });
    await trSwitch.waitFor();
    ok(await trSwitch.getAttribute('aria-checked') === 'true', 'översättning på frågan är en brytare och är på som standard');
    await trSwitch.click();
    await p.waitForFunction(() => document.querySelector('[role=switch][aria-checked=false]'));
    for (const mode of ['choice', 'type']) {
      await p.goto(base + '/runda/' + mode);
      await p.waitForSelector('.sentence, [class*=sentence], .options, input');
      ok(await p.locator('.translation').count() === 0, `${mode}: översättningen är dold på frågan`);
      await p.getByRole('button', { name: 'Visa översättning' }).click();
      ok(await p.locator('.translation').count() === 1, `${mode}: "Visa översättning" visar den`);
    }
    await p.goto(base + '/runda/choice');
    await p.waitForSelector('.option');
    await p.keyboard.press('1');
    await p.getByRole('button', { name: /Fortsätt|Avsluta/ }).waitFor();
    ok(await p.locator('.translation').count() === 1, 'efter svaret visas översättningen alltid');
    await p.goto(base + '/installningar');
    await p.getByRole('switch', { name: 'Översättning på frågan' }).click();
    await p.waitForFunction(() => document.querySelector('[role=switch][aria-checked=true]'));
    await p.goto(base + '/runda/choice');
    await p.waitForSelector('.option');
    ok(await p.locator('.translation').count() === 1, 'på igen: översättningen visas som vanligt');
  } finally {
    ok(errors.length === 0, 'inga skriptfel i webbläsaren' + (errors.length ? ': ' + errors.join(' | ') : ''));
    await browser.close();
    children.forEach((c) => c.kill());
  }
  console.log(failures ? `\n${failures} fel` : '\nAlla kontroller gick bra');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); children.forEach((c) => c.kill()); process.exit(1); });
