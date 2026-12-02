// Helhetstest i riktig Chromium (mot mocken) för e-postflöden, kontohantering, rundinställningar, behärskning, poäng och aktiv samling.
// Startar själv två mock-/preview-par: A (vanlig) och B (MOCK_REQUIRE_VERIFIED=1, spärr för obekräftad e-post).
// Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-account.cjs [--shots]   (--shots sparar skärmdumpar i docs/screens/)
const { chromium } = require('playwright');
const { openMore, closeMore } = require('./round-helper.cjs');
const { openSections } = require('./settings-helper.cjs');
const { spawn } = require('child_process');
const path = require('path');
const out = path.resolve(__dirname, '../docs/screens');
const root = path.resolve(__dirname, '..');
const SHOTS = process.argv.includes('--shots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const A = { mock: 5290, web: 4290 };
const B = { mock: 5291, web: 4291 };
const baseA = `http://127.0.0.1:${A.web}`;
const baseB = `http://127.0.0.1:${B.web}`;
const PW = 'ett-langt-losenord';
const PW2 = 'ett-annat-langt-losenord';
const PW3 = 'ett-tredje-langt-losenord';

const children = [];
function start(cmd, args, env) {
  const c = spawn(cmd, args, { cwd: root, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(c);
  c.stdout.on('data', () => {});   // töm rören så att processen aldrig blockerar
  c.stderr.on('data', (d) => { if (process.env.E2E_DEBUG) process.stderr.write(`[${cmd.split('/').pop()} ${args.slice(0, 2).join(' ')}] ${d}`); });
  c.on('exit', (code) => { if (process.env.E2E_DEBUG) console.error(`[exit ${code}] ${args.join(' ')}`); });
  return c;
}
async function waitFor(url, ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { if ((await fetch(url)).status < 500) return; } catch { /* inte uppe än */ } await sleep(150); }
  throw new Error(`startade inte: ${url}`);
}
function stack({ mock, web }, mockEnv = {}) {
  start(process.execPath, ['dev-mock/server.mjs'], { PORT: String(mock), MOCK_PUBLIC_URL: `http://127.0.0.1:${web}`, ...mockEnv });
  start(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(web), '--strictPort', '--bypass-lock'], { API_TARGET: `http://127.0.0.1:${mock}` });
}

let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'OK  ' : 'FEL '} ${msg}`); if (!cond) failures++; };

(async () => {
  stack(A);
  stack(B, { MOCK_REQUIRE_VERIFIED: '1' });
  await Promise.all([waitFor(`http://127.0.0.1:${A.mock}/healthz`), waitFor(`http://127.0.0.1:${B.mock}/healthz`), waitFor(baseA), waitFor(baseB)]);

  const browser = await chromium.launch();
  const newCtx = () => browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block', colorScheme: 'dark' });
  const ctx = await newCtx();
  await ctx.addInitScript(() => { if (!localStorage.getItem('hueco.settings')) localStorage.setItem('hueco.settings', JSON.stringify({ theme: 'dark', sound: false })); });
  ctx.setDefaultTimeout(8000);
  const p = await ctx.newPage();
  globalThis.__p = p;
  const errors = [];
  p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  // 4xx är väntade i flödena (fel lösenord, ogiltiga länkar); 5xx och skriptfel är alltid fel.
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
  p.on('response', (r) => { if (r.status() >= 500) errors.push(`5xx: ${r.status()} ${r.url()}`); });

  const answers = new Map();
  p.on('response', async (r) => { if (r.url().includes('/api/v1/session')) { try { for (const c of (await r.json()).cards) answers.set(c.translation, c.answer); } catch { /* */ } } });
  const body = async (page = p) => (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  const pathname = (page = p) => new URL(page.url()).pathname;
  const shot = (name, page = p) => SHOTS ? page.screenshot({ path: `${out}/${name}.png` }) : Promise.resolve();
  /** Tar en skärmdump i ljust tema (växlar bara attributet, så tillståndet är kvar). */
  async function lightShot(name, page = p) {
    if (!SHOTS) return;
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
    await page.screenshot({ path: `${out}/${name}.png` });
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  }
  /** Väntar tills sidtexten matchar (React hinner rita om), annars false. */
  async function seen(re, page = p, ms = 4000) {
    const end = Date.now() + ms;
    while (Date.now() < end) { if (re.test(await body(page))) return true; await sleep(100); }
    return false;
  }
  const mails = async (to, mock = A.mock) => (await (await fetch(`http://127.0.0.1:${mock}/__mock/mails?to=${encodeURIComponent(to)}`)).json());
  const mailLink = async (to, purpose, mock = A.mock) => (await mails(to, mock)).filter((m) => m.purpose === purpose).at(-1)?.link;
  const advance = (ms, mock = A.mock) => fetch(`http://127.0.0.1:${mock}/__mock/advance`, { method: 'POST', body: JSON.stringify({ ms }) });

  async function login(page, base, email, pw) {
    await page.goto(base + '/logga-in');
    await page.getByLabel('E-postadress').fill(email);
    await page.getByLabel('Lösenord').fill(pw);
    await page.getByRole('button', { name: 'Logga in', exact: true }).click();
  }
  async function playTyped(page = p) {
    await page.waitForSelector('#answer');
    const text = await body(page);
    const t = [...answers.keys()].find((k) => text.includes(k));
    await page.fill('#answer', answers.get(t));
    await page.press('#answer', 'Enter');
    await page.waitForSelector('.banner[role=status]');   // resultatbanderollen (knappen heter Fortsätt, och Avsluta på sista kortet)
  }

  // ======================= A1: registrera och verifiera =======================
  await p.goto(baseA + '/logga-in');
  await p.getByRole('tab', { name: 'Skapa konto' }).click();
  await p.getByLabel('Visningsnamn').fill('Anna');
  await p.getByLabel('E-postadress').fill('anna@example.com');
  await p.getByLabel('Lösenord').fill(PW);
  await p.getByRole('button', { name: 'Skapa konto', exact: true }).last().click();
  await p.waitForSelector('text=Starta runda');
  ok(await seen(/Bekräfta din e-postadress/), 'Hem visar bannern "Bekräfta din e-postadress" för obekräftad adress');
  ok((await mails('anna@example.com')).filter((m) => m.purpose === 'verify-email').length === 1, 'verifieringsmejlet skickades vid registreringen');
  await shot('12-hem-verifieringsbanner');

  await p.getByRole('button', { name: 'Bekräfta din e-postadress' }).click();   // varv 4C: bannern är en kompakt rad som fälls ut
  await p.getByRole('button', { name: 'Skicka igen' }).click();
  await p.waitForSelector('text=Mejlet är skickat');
  ok((await mails('anna@example.com')).filter((m) => m.purpose === 'verify-email').length === 1, '"Skicka igen" inom en minut: servern är tyst (inget nytt mejl), men appen lovar inte mer än "skickat"');

  const verifyLink = await mailLink('anna@example.com', 'verify-email');
  await p.goto(verifyLink);
  await p.waitForSelector('text=Tack! Din e-postadress är bekräftad');
  ok(true, 'länken ur mejlet bekräftar adressen');
  await shot('14-verifiera-epost');
  await p.getByRole('link', { name: 'Till startsidan' }).click();
  await p.waitForSelector('text=Starta runda');
  await sleep(300);
  ok(!/Bekräfta din e-postadress/.test(await body()), 'bannern försvinner när adressen är bekräftad');

  await p.goto(verifyLink);
  await p.waitForSelector('text=Länken fungerar inte');
  ok(true, 'samma länk igen: "Länken fungerar inte" (engångs)');
  await p.goto(baseA + '/verifiera-epost');
  await p.waitForSelector('text=Länken fungerar inte');
  ok(true, 'länk utan token: "Länken fungerar inte"');

  await p.goto(baseA + '/installningar');
  await openSections(p, 'konto');
  await p.waitForSelector('text=E-postadressen är bekräftad');
  ok(true, 'Inställningar visar att e-postadressen är bekräftad');

  // ======================= A2: glömt lösenord =======================
  await p.getByRole('button', { name: 'Logga ut', exact: true }).click();
  await p.waitForURL('**/logga-in');
  await p.getByRole('link', { name: 'Glömt lösenord?' }).click();
  await p.waitForURL('**/glomt-losenord');
  await p.waitForSelector('text=Skicka länk');   // vänta tills nya sidan är ritad (URL:en ändras före själva renderingen)
  await p.getByLabel('E-postadress').fill('inte-en-adress');
  await p.getByRole('button', { name: 'Skicka länk' }).click();
  const okInvalid = await seen(/Ogiltig e-postadress/);
  if (!okInvalid) console.log('DEBUG sidtext:', (await body()).slice(0, 400), '| url', p.url());
  ok(okInvalid, 'glömt lösenord: ogiltig adress valideras i klienten');
  await p.getByLabel('E-postadress').fill('finns-inte@example.com');
  await p.getByRole('button', { name: 'Skicka länk' }).click();
  await p.waitForSelector('text=Om adressen finns har vi skickat en länk');
  const unknownText = await body();
  ok((await mails('finns-inte@example.com')).length === 0, 'okänd adress: samma svar men inget mejl skickas');
  await shot('12-glomt-losenord');
  await p.goto(baseA + '/glomt-losenord');
  await p.getByLabel('E-postadress').fill('anna@example.com');
  await p.getByRole('button', { name: 'Skicka länk' }).click();
  await p.waitForSelector('text=Om adressen finns har vi skickat en länk');
  ok((await body()).includes('Om adressen finns har vi skickat en länk') && unknownText.includes('Om adressen finns har vi skickat en länk'), 'känd och okänd adress ger exakt samma svar i appen');
  ok((await mails('anna@example.com')).filter((m) => m.purpose === 'reset-password').length === 1, 'känd adress: återställningsmejl skickat');

  const resetLink = await mailLink('anna@example.com', 'reset-password');
  await p.goto(resetLink);
  await p.waitForSelector('text=Välj nytt lösenord');
  await shot('13-aterstall-losenord');
  await p.getByLabel('Nytt lösenord').fill('kort');
  await p.getByLabel('Upprepa lösenordet').fill('kort');
  await p.getByRole('button', { name: 'Byt lösenord' }).click();
  ok(await seen(/minst 10 tecken/), 'återställning: för kort lösenord valideras i klienten');
  await p.getByLabel('Nytt lösenord').fill(PW2);
  await p.getByLabel('Upprepa lösenordet').fill(PW2 + 'x');
  await p.getByRole('button', { name: 'Byt lösenord' }).click();
  ok(await seen(/inte likadana/), 'återställning: olika upprepning avvisas');
  await p.getByLabel('Upprepa lösenordet').fill(PW2);
  await p.getByRole('button', { name: 'Byt lösenord' }).click();
  await p.waitForURL('**/logga-in');
  ok(await seen(/Lösenordet är bytt/), 'efter återställning: till inloggningen med bekräftelse');
  await login(p, baseA, 'anna@example.com', PW);
  await p.waitForSelector('[role=alert]');
  ok(await seen(/Fel e-postadress eller lösenord/), 'det gamla lösenordet fungerar inte längre');
  await p.getByLabel('Lösenord').fill(PW2);
  await p.getByRole('button', { name: 'Logga in', exact: true }).click();
  await p.waitForSelector('text=Starta runda');
  ok(true, 'inloggning med det nya lösenordet');

  await p.goto(resetLink);
  await p.getByLabel('Nytt lösenord').fill(PW3);
  await p.getByLabel('Upprepa lösenordet').fill(PW3);
  await p.getByRole('button', { name: 'Byt lösenord' }).click();
  await p.waitForSelector('text=Länken fungerar inte');
  ok(await p.getByRole('link', { name: 'Be om en ny länk' }).count() === 1, 'använd återställningslänk: tydligt fel med väg till en ny länk');

  // ======================= A3: byt lösenord och e-post =======================
  await p.goto(baseA + '/installningar');
  await openSections(p, 'konto');
  await p.getByRole('button', { name: 'Byt lösenord' }).click();
  await p.getByLabel('Nuvarande lösenord').fill('fel-fel-fel-fel');
  await p.getByLabel('Nytt lösenord', { exact: true }).fill(PW3);
  await p.getByLabel('Upprepa nya lösenordet').fill(PW3);
  await p.getByRole('button', { name: 'Byt lösenord' }).last().click();
  await p.waitForSelector('text=Fel nuvarande lösenord');
  ok(pathname() === '/installningar', 'byt lösenord: fel nuvarande lösenord ger tydligt fel och man är kvar inloggad');
  await p.getByLabel('Nuvarande lösenord').fill(PW2);
  await p.getByLabel('Upprepa nya lösenordet').fill('annat-annat-annat');
  await p.getByRole('button', { name: 'Byt lösenord' }).last().click();
  ok(await seen(/inte likadana/), 'byt lösenord: olika upprepning avvisas');
  await p.getByLabel('Upprepa nya lösenordet').fill(PW3);
  await p.getByRole('button', { name: 'Byt lösenord' }).last().click();
  await p.waitForSelector('text=Lösenordet är bytt. Dina andra enheter är utloggade');
  await p.reload();
  await p.waitForSelector('text=Inställningar');
  ok(pathname() === '/installningar', 'efter lösenordsbytet är den här enheten fortfarande inloggad (ny session), även efter omladdning');
  await shot('10-konto');

  await p.getByRole('button', { name: 'Byt e-postadress' }).click();
  await p.getByLabel('Ny e-postadress').fill('inte-en-adress');
  await p.getByLabel('Ditt lösenord').fill(PW3);
  await p.getByRole('button', { name: 'Skicka bekräftelselänk' }).click();
  ok(await seen(/Ogiltig e-postadress/), 'byt e-post: ogiltig adress valideras');
  await p.getByLabel('Ny e-postadress').fill('anna.ny@example.com');
  await p.getByLabel('Ditt lösenord').fill('fel-fel-fel-fel');
  await p.getByRole('button', { name: 'Skicka bekräftelselänk' }).click();
  await p.waitForSelector('text=Fel lösenord');
  await p.getByLabel('Ditt lösenord').fill(PW3);
  await p.getByRole('button', { name: 'Skicka bekräftelselänk' }).click();
  await p.waitForSelector('text=Adressen byts när du öppnar den');
  ok((await mails('anna.ny@example.com')).filter((m) => m.purpose === 'change-email').length === 1, 'byt e-post: länken skickas till den NYA adressen');
  ok(await seen(/anna@example\.com/), 'adressen är inte bytt förrän länken öppnats');
  await p.goto(await mailLink('anna.ny@example.com', 'change-email'));
  await p.waitForSelector('text=Din nya e-postadress är bekräftad');
  await p.getByRole('link', { name: 'Till inställningar' }).click();
  await p.waitForSelector('text=anna.ny@example.com');
  ok(true, 'efter bekräftelsen visar kontot den nya adressen');

  // ======================= A4: rundinställningar =======================
  await p.waitForSelector('#acc-email');
  const stepDown = p.getByRole('button', { name: 'Minska: Meningar per runda' });
  for (let i = 0; i < 3; i++) await stepDown.click();
  ok((await p.getByLabel('Meningar per runda', { exact: true }).inputValue()) === '7', 'stepper: 10 → 7 med minus-knappen');
  await p.getByText('Fler övningsval', { exact: true }).click();
  await p.getByLabel('Högst så många repetitioner per runda', { exact: true }).fill('0');
  await shot('17-ovning-installningar');
  await p.getByRole('button', { name: 'Spara', exact: true }).click();
  await p.waitForSelector('text=Sparat.');
  await p.goto(baseA + '/');
  await p.waitForSelector('text=Starta runda · 7 kort');
  ok(true, 'Hem-knappen visar rundstorleken: "Starta runda · 7 kort"');

  // ======================= A5: spela: behärskning, poäng, sammanfattning =======================
  await p.getByRole('button', { name: 'Skriv', exact: true }).click();
  await p.getByRole('button', { name: /Starta runda/ }).click();
  await p.waitForSelector('#answer');
  ok(/1\/7/.test(await body()), 'rundan har 7 kort (servern använder inställningen, appen skickar ingen size)');
  ok(await seen(/Ny mening/), '"Högst 0 repetitioner per runda": bara nya meningar');
  await playTyped();
  // Serverns svar kommer strax efter banderollen: vänta tills behärskningen uppdaterats.
  await p.waitForFunction(() => /→/.test(document.querySelector('[data-testid=reward-line]')?.textContent ?? ''));
  ok(/Behärskning 0 → 50 %/.test(await p.locator('[data-testid=reward-line]').innerText()), 'huvudvyn visar raden "Behärskning 0 → 50 %" när kortet stiger');
  await openMore(p);
  const meter = await p.locator('[data-testid=mastery-text]').innerText();
  ok(/0 % → 50 %/.test(meter), `efter första svaret visas behärskning före → efter (${meter.trim()})`);
  ok(/\+16 poäng/.test(await p.locator('[data-testid=points-earned]').innerText()), 'banderollen visar "+16 poäng" (8 × 50/25)');
  ok(await p.locator('.mastery .steps[role=img]').getAttribute('aria-label') === 'Behärskning 50 % (upp från 0 %)', 'behärskningen har ett textalternativ för skärmläsare');
  await shot('18-mastery-feedback');
  await lightShot('18-mastery-feedback-ljus');
  await closeMore(p);
  await p.getByRole('button', { name: /Fortsätt/ }).click();
  for (let i = 1; i < 7; i++) { await playTyped(); await p.getByRole('button', { name: /Fortsätt|Avsluta/ }).click(); }
  await p.waitForSelector('[data-testid=round-summary]');
  const summary = (await p.locator('[data-testid=round-summary]').innerText()).replace(/\s+/g, ' ');
  ok(/112 poäng i rundan/.test(summary) && /7 kort steg i nivå/.test(summary), `slutskärmen summerar poäng och nivåer (${summary})`);
  await shot('19-runda-klar');

  // ======================= A6: poäng i Statistik och Hem =======================
  await p.goto(baseA + '/statistik');
  await p.waitForSelector('[data-testid=points-tiles]');
  const tiles = (await p.locator('[data-testid=points-tiles]').innerText()).replace(/\s+/g, ' ');
  ok(/112 idag/.test(tiles) && /412 7 dagar/.test(tiles) && /5 112 totalt/.test(tiles), `Statistik visar poäng idag/7 dagar/totalt med mellanrum som tusentalsavgränsare (${tiles})`);
  await shot('20-statistik-poang');
  await p.goto(baseA + '/');
  await p.waitForSelector('[data-testid=points-today]');
  ok(/112 poäng idag/.test(await p.locator('[data-testid=points-today]').innerText()), 'Hem visar dagens poäng bredvid streak');

  // ======================= A7: samlingar =======================
  await p.getByTestId('own-more').click();   // Varv 5B: samlingarna ligger i arket "Fler val"
  await p.getByTestId('own-more-sheet').waitFor();
  ok(await seen(/Topp 1\s000\sord\s+21\s%/) && /inlärda 212 av 1\s?000/.test(await p.locator('.coll-row[aria-label]').first().getAttribute('aria-label')), 'Hem visar procent och förlopp per samling (detaljerna "inlärda X av Y" i etiketten, och på Samlingar)');
  ok(await p.locator('.cprog').count() >= 2, 'varje samling har en tvåfärgad förloppsstapel');
  await p.getByRole('button', { name: /Topp 1 000 ord: inlärda/ }).click();
  await p.waitForFunction(() => document.querySelector('[data-testid=active-collection]')?.textContent?.includes('Topp 1 000 ord'));
  ok(true, 'att trycka på en samling gör den aktiv: chip "Övar: Topp 1 000 ord"');
  await shot('21-hem-samling');
  await lightShot('21-hem-samling-ljus');
  await p.reload();
  await p.waitForSelector('[data-testid=active-collection]');
  ok(/Övar: Topp 1 000 ord/.test(await p.locator('[data-testid=active-collection]').innerText()), 'vald samling finns kvar efter omladdning');
  await p.getByRole('button', { name: /Starta runda/ }).click();
  await p.waitForSelector('#answer');
  ok(new URL(p.url()).searchParams.get('collection') === 'top-1000', 'Starta runda skickar ?collection=top-1000');
  ok(await seen(/Topp 1[  ]000/), 'rundans kort kommer ur vald samling');
  await p.goto(baseA + '/');
  await p.getByTestId('own-more').click();
  await p.getByTestId('coll-all').click();
  await p.waitForFunction(() => document.querySelector('[data-testid=active-collection]')?.textContent?.includes('Alla samlingar'));
  ok(true, '"Alla samlingar" nollställer valet');
  await p.goto(baseA + '/samlingar');
  await p.getByRole('button', { name: 'Träna bara den här' }).first().waitFor();
  ok(await seen(/inlärda 212 av 1 000 meningar/), 'Samlingar visar inlärda X av Y');
  await shot('22-samlingar');

  // ======================= A8: offline: inget gissas =======================
  await p.goto(baseA + '/');
  await p.waitForSelector('text=Starta runda');
  await p.getByRole('button', { name: /Starta runda/ }).click();
  await p.waitForSelector('#answer');
  await ctx.route('**/api/v1/reviews', (r) => r.abort());
  await playTyped();
  await openMore(p);
  await p.waitForSelector('text=Synkas när nätet är tillbaka');
  await closeMore(p);
  ok(await p.locator('[data-testid=points-earned]').count() === 0 && await p.locator('[data-testid=reward-line]').count() === 0, 'offline: inga poäng eller behärskningsrad visas (inget gissas)');
  await openMore(p);
  ok((await p.locator('[data-testid=mastery-text]').innerText()).trim() === '0 %', 'offline: behärskningen visar bara nivån före, ingen pil');
  await ctx.unroute('**/api/v1/reviews');

  // ======================= A10: utloggning rensar enhetens data men behåller osynkade svar (L3) =======================
  {
    const ctxD = await newCtx();
    await ctxD.addInitScript(() => { if (!localStorage.getItem('hueco.settings')) localStorage.setItem('hueco.settings', JSON.stringify({ theme: 'dark', sound: false })); });
    ctxD.setDefaultTimeout(8000);
    const d = await ctxD.newPage();
    const errD = [];
    d.on('pageerror', (e) => errD.push('pageerror: ' + e.message));
    d.on('response', async (r) => { if (r.url().includes('/api/v1/session')) { try { for (const c of (await r.json()).cards) answers.set(c.translation, c.answer); } catch { /* */ } } });
    const idbKeys = (page, db, store) => page.evaluate(([dbName, storeName]) => new Promise((res) => {
      const r = indexedDB.open(dbName);
      r.onerror = () => res([]);
      r.onsuccess = () => {
        const conn = r.result;
        try { const q = conn.transaction(storeName).objectStore(storeName).getAllKeys(); q.onsuccess = () => { conn.close(); res(q.result.map(String)); }; q.onerror = () => { conn.close(); res([]); }; }
        catch { conn.close(); res([]); }
      };
    }), [db, store]);
    const roundKeys = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('hueco.round.')));

    await d.goto(baseA + '/logga-in');
    await d.getByRole('tab', { name: 'Skapa konto' }).click();
    await d.getByLabel('Visningsnamn').fill('Dan');
    await d.getByLabel('E-postadress').fill('dan@example.com');
    await d.getByLabel('Lösenord').fill(PW);
    await d.getByRole('button', { name: 'Skapa konto', exact: true }).last().click();
    await d.waitForSelector('text=Starta runda');
    await d.goto(baseA + '/runda/type');
    await playTyped(d);                                           // ett svar som når servern
    await d.getByRole('button', { name: 'Fortsätt' }).click();
    await d.route('**/api/v1/reviews', (r) => r.abort());
    await playTyped(d);                                           // ett svar offline: hamnar i kön
    await d.waitForSelector('text=Synkas när nätet är tillbaka');
    ok((await idbKeys(d, 'hueco', 'queue')).length === 1, 'utloggning: ett osynkat svar ligger i offline-kön');
    ok((await roundKeys(d)).length === 1, 'utloggning: den halvfärdiga rundan är sparad lokalt');
    ok((await idbKeys(d, 'hueco-cache', 'kv')).length > 0, 'utloggning: förhämtade rundor ligger i cachen');

    await d.goto(baseA + '/installningar');
    await openSections(d, 'konto');
    await d.waitForSelector('text=Konto');
    await d.getByRole('button', { name: 'Logga ut', exact: true }).click();
    await d.waitForURL('**/logga-in');
    ok(await seen(/1 svar har inte hunnit synkas och ligger kvar/, d), 'utloggning: inloggningssidan berättar att 1 osynkat svar ligger kvar');
    ok((await roundKeys(d)).length === 0, 'utloggning: den sparade rundan är rensad');
    ok((await d.evaluate(() => localStorage.getItem('hueco.auth'))) === null, 'utloggning: tokens är borta');
    ok((await idbKeys(d, 'hueco-cache', 'kv')).length === 0, 'utloggning: cachade rundor är rensade');
    ok((await idbKeys(d, 'hueco', 'queue')).length === 1, 'utloggning: det osynkade svaret ligger kvar i kön (går inte förlorat)');

    await d.unroute('**/api/v1/reviews');
    await login(d, baseA, 'dan@example.com', PW);
    await d.waitForSelector('text=Starta runda');
    let left = 1;
    for (let i = 0; i < 40 && left > 0; i++) { await sleep(150); left = (await idbKeys(d, 'hueco', 'queue')).length; }
    ok(left === 0, 'utloggning: det kvarlämnade svaret skickas när samma konto loggar in igen');
    ok(errD.length === 0, `inga skriptfel i utloggningsflödet${errD.length ? ': ' + errD.join(' | ') : ''}`);
    await ctxD.close();
  }

  // ======================= A9: sessionen går ut vid utloggning överallt (konto kvar) =======================
  ok(errors.length === 0, `inga konsol- eller 5xx-fel i flöde A${errors.length ? ': ' + errors.join(' | ') : ''}`);
  errors.length = 0;

  // ======================= B: spärr för obekräftad e-post =======================
  const ctxB = await newCtx();
  await ctxB.addInitScript(() => localStorage.setItem('hueco.settings', JSON.stringify({ theme: 'dark', sound: false })));
  ctxB.setDefaultTimeout(8000);
  const q = await ctxB.newPage();
  const errB = [];
  q.on('pageerror', (e) => errB.push('pageerror: ' + e.message));
  q.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errB.push('console: ' + m.text()); });
  q.on('response', (r) => { if (r.status() >= 500) errB.push(`5xx: ${r.status()} ${r.url()}`); });

  await q.goto(baseB + '/logga-in');
  await q.getByRole('tab', { name: 'Skapa konto' }).click();
  await q.getByLabel('Visningsnamn').fill('Bo');
  await q.getByLabel('E-postadress').fill('bo@example.com');
  await q.getByLabel('Lösenord').fill(PW);
  await q.getByRole('button', { name: 'Skapa konto', exact: true }).last().click();
  await q.waitForURL('**/bekrafta-din-epost');
  ok(true, 'spärr: servern svarar 403 email_not_verified och appen går till spärrskärmen');
  await shot('15-bekrafta-din-epost', q);
  await lightShot('15-bekrafta-din-epost-ljus', q);
  ok(await seen(/bo@example\.com/, q), 'spärrskärmen visar vilken adress mejlet skickats till');
  await q.goto(baseB + '/statistik');
  await q.waitForURL('**/bekrafta-din-epost');
  ok(true, 'andra skyddade sidor skickar tillbaka till spärrskärmen');

  await q.getByRole('button', { name: 'Jag har bekräftat' }).click();
  await q.waitForSelector('text=Adressen är inte bekräftad ännu');
  ok(pathname(q) === '/bekrafta-din-epost', '"Jag har bekräftat" utan att ha bekräftat: man blir kvar, med förklaring');
  await q.getByRole('button', { name: 'Skicka igen' }).click();
  await q.waitForSelector('text=Mejlet är skickat');
  ok(true, '"Skicka igen" på spärrskärmen');

  // Bekräfta i en annan flik (som man gör från mejlet), kom tillbaka och tryck "Jag har bekräftat".
  const tab2 = await ctxB.newPage();
  await tab2.goto(await mailLink('bo@example.com', 'verify-email', B.mock));
  await tab2.waitForSelector('text=Tack! Din e-postadress är bekräftad');
  await tab2.close();
  await q.getByRole('button', { name: 'Jag har bekräftat' }).click();
  await q.waitForURL(baseB + '/');
  await q.waitForSelector('text=Starta runda');
  await sleep(300);
  ok(!(await seen(/Bekräfta din e-postadress/, q, 600)), 'efter bekräftelse lyfts spärren och Hem visas utan banner');

  // Utloggning från spärrskärmen: skapa en ny obekräftad användare och logga ut därifrån.
  await q.getByRole('link', { name: 'Inställningar' }).click();
  await openSections(q, 'konto');
  await q.getByRole('button', { name: 'Logga ut', exact: true }).click();
  await q.waitForURL('**/logga-in');
  await q.getByRole('tab', { name: 'Skapa konto' }).click();
  await q.getByLabel('Visningsnamn').fill('Cia');
  await q.getByLabel('E-postadress').fill('cia@example.com');
  await q.getByLabel('Lösenord').fill(PW);
  await q.getByRole('button', { name: 'Skapa konto', exact: true }).last().click();
  await q.waitForURL('**/bekrafta-din-epost');
  await q.getByRole('button', { name: 'Logga ut' }).click();
  await q.waitForURL('**/logga-in');
  await login(q, baseB, 'cia@example.com', PW);
  await q.waitForURL('**/bekrafta-din-epost');
  ok(true, 'logga ut från spärrskärmen, och spärren gäller även efter ny inloggning');
  ok(errB.length === 0, `inga konsol- eller 5xx-fel i flöde B${errB.length ? ': ' + errB.join(' | ') : ''}`);

  await browser.close();
  console.log(failures ? `\n${failures} kontroll(er) misslyckades` : '\nAlla kontroller OK');
  process.exitCode = failures ? 1 : 0;
})().catch(async (e) => {
  console.error('E2E AVBRÖTS:', e.message.split('\n')[0]);
  try { const pg = globalThis.__p; console.error('  url:', pg.url(), '\n  sida:', (await pg.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 500)); } catch { /* */ }
  process.exitCode = 1;
})
  .finally(() => { for (const c of children) c.kill(); });
