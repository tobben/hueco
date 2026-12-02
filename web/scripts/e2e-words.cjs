// Mina ord (ADR 0014) i riktig Chromium mot mocken (kontraktstestad mot docs/openapi.json):
//  - tom lista förklarar hur man sparar; Samlingar visar ett tomt Mina ord-kort
//  - efter ett svar: tryck på ett ord, "Spara ord" i ordbladet (tryckyta >= 44 px), bekräftelse i en statusregion
//  - listan i Mina ord: grundform, översättning, antal meningar; ord utan meningar säger det tydligt
//  - "Träna dessa ord": rundan väljer en mening där det sparade ordet är luckan; ordbladet visar "Sparat"
//  - ta bort ord med en knapp (>= 44 px, VoiceOver-etikett), tomt-läget kommer tillbaka
//  - 320 px: ingen horisontell scroll, inga för små tryckytor
// Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-words.cjs
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const root = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MOCK = 5440, WEB = 4440;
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

async function register(ctx, name, email) {
  const p = await ctx.newPage();
  const state = { cards: [], replies: [], puts: [], deletes: [], errors: [], wordGets: 0, reads: 0 };
  p.on('pageerror', (e) => state.errors.push(e.message));
  p.on('request', (r) => {
    if (/\/api\/v1\/me\/words\//.test(r.url()) && r.method() === 'PUT') state.puts.push(r.url());
    if (r.method() === 'GET' && /\/api\/v1\/me\/words(\?|$)/.test(r.url())) state.wordGets++;
    if (r.method() === 'GET' && /\/api\/v1\/(session|stats|stats\/grammar|stats\/errors|me\/words|me\/achievements|collections)(\?|$)/.test(r.url())) state.reads++;
    if (/\/api\/v1\/me\/words\//.test(r.url()) && r.method() === 'DELETE') state.deletes.push(r.url());
  });
  p.on('response', async (r) => {
    const u = r.url();
    if (/\/api\/v1\/reviews$/.test(u) && r.request().method() === 'POST') state.replies.push(await r.json().catch(() => null));
    if (/\/api\/v1\/session\?/.test(u) && r.status() === 200) {
      try { const j = JSON.parse(await r.text()); if (j.cards.length) state.cards = j.cards; } catch { /* ignorera */ }
    }
  });
  await p.goto(base + '/logga-in');
  await p.getByRole('tab', { name: 'Skapa konto' }).click();
  await p.getByLabel('Visningsnamn').fill(name);
  await p.getByLabel('E-postadress').fill(email);
  await p.getByLabel('Lösenord').fill(PW);
  await p.getByRole('button', { name: 'Skapa konto' }).click();
  await p.waitForSelector('text=Starta runda');
  return { p, state };
}

async function answerAs({ p, state }, text) {
  const n = state.replies.length + 1;
  await p.locator('#answer').fill(text);
  await p.getByRole('button', { name: 'Svara' }).click();
  await p.waitForSelector('.banner');
  for (let i = 0; i < 80 && state.replies.length < n; i++) await sleep(50);
  await sleep(150);
}
const wordNamed = (p, w) => p.locator('[data-testid=sentence-words] button.word-btn', { hasText: new RegExp(`^${w}$`) });
const noScroll = (p) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const layoutH = (loc) => loc.evaluate((e) => e.offsetHeight);
const text = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ').trim();

(async () => {
  start(process.execPath, ['dev-mock/server.mjs'], { PORT: String(MOCK), MOCK_PUBLIC_URL: base });
  start(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(WEB), '--strictPort', '--bypass-lock'], { API_TARGET: `http://127.0.0.1:${MOCK}` });
  await Promise.all([waitFor(`http://127.0.0.1:${MOCK}/healthz`), waitFor(base)]);
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    await ctx.addInitScript(() => { if (!localStorage.getItem('hueco.settings')) localStorage.setItem('hueco.settings', JSON.stringify({ theme: 'dark', mode: 'type' })); });
    ctx.setDefaultTimeout(8000);
    const user = await register(ctx, 'Mina ord', 'words@example.com');
    const { p, state } = user;

    // ================================================================ 1) Tomt läge
    await p.goto(base + '/mina-ord');
    await p.getByTestId('mywords-empty').waitFor();
    const empty = await text(p.getByTestId('mywords-empty'));
    ok(empty.includes('Inga sparade ord än') && empty.includes('Tryck på ett ord') && empty.includes('Spara ord'), `tomt-läget förklarar hur man sparar: "${empty.slice(0, 90)}…"`);
    ok(await p.getByTestId('mywords-train').count() === 0, 'tomt-läget har ingen "Träna dessa"-knapp');
    await p.goto(base + '/samlingar');
    await p.getByTestId('coll-mina-ord-empty').waitFor();
    ok(await p.getByTestId('coll-mina-ord').count() === 0, 'Samlingar: ett tomt Mina ord-kort, ingen samling än');

    // ================================================================ 2) Slå upp, spara
    await p.goto(base + '/runda/type');
    await p.waitForSelector('#answer');
    const getsBeforeSheets = state.wordGets;
    ok(state.cards[0].clozeId === 6 && state.cards[0].answer === 'vives', 'första kortet är "¿Dónde vives ahora?"');
    ok(await p.getByTestId('save-word').count() === 0, 'frågefasen: ingen ordbok och ingen sparaknapp');
    await answerAs(user, 'vives');
    await wordNamed(p, 'vives').click();
    await p.getByTestId('sheet-entry').waitFor();
    const save = p.getByTestId('save-word-btn');
    await p.waitForSelector('[data-testid=save-word-btn]:not([disabled])');
    ok((await text(save)) === 'Spara ord', 'ordbladet har knappen "Spara ord"');
    ok((await layoutH(save)) >= 44, `"Spara ord" har tryckyta på minst 44 px (${await layoutH(save)})`);
    await save.click();
    await p.waitForSelector('[data-testid=save-word-btn][data-saved=true]');
    ok((await text(p.getByTestId('save-word-msg'))) === 'vivir är sparat i Mina ord.', `bekräftelse i statusregionen: "${await text(p.getByTestId('save-word-msg'))}"`);
    ok(await p.getByTestId('save-word-msg').getAttribute('role') === 'status', 'bekräftelsen är en status för skärmläsare');
    ok(state.puts.length === 1 && /\/me\/words\/vives\?/.test(state.puts[0]) && /clozeId=6/.test(state.puts[0]), `ordet sparades med meningen det slogs upp i (${state.puts[0]})`);
    ok((await text(save)).startsWith('Sparat.'), 'knappen visar nu "Sparat. Tryck för att ta bort"');
    await p.keyboard.press('Escape');
    await p.getByRole('dialog').waitFor({ state: 'detached' });

    // Ett ord utan meningar: "Dónde" finns i ordboken men är aldrig en lucka.
    await wordNamed(p, 'Dónde').click();
    await p.waitForSelector('[data-testid=save-word-btn]:not([disabled])');
    await p.getByTestId('save-word-btn').click();
    await p.waitForSelector('[data-testid=save-word-btn][data-saved=true]');
    await p.keyboard.press('Escape');
    await p.getByRole('dialog').waitFor({ state: 'detached' });
    // Sparade-listan hämtas en gång och cachas: två ordblad, spara och ta bort ger inte fler hämtningar av hela listan.
    ok(state.wordGets - getsBeforeSheets === 1, `två ordblad hämtade Mina ord-listan en gång (${state.wordGets - getsBeforeSheets})`);

    // ================================================================ 3) Samlingar och listan
    await p.goto(base + '/samlingar');
    await p.getByTestId('coll-mina-ord').waitFor();
    const card = await text(p.getByTestId('coll-mina-ord'));
    ok(card.includes('Mina ord') && card.includes('2 sparade ord') && card.includes('av 2 meningar'), `Samlingar har samlingen Mina ord: "${card.slice(0, 120)}"`);
    await p.goto(base + '/mina-ord');
    await p.getByTestId('mywords-list').waitFor();
    ok((await text(p.getByTestId('mywords-count'))) === '2 av 500 ord sparade', `antal: "${await text(p.getByTestId('mywords-count'))}"`);
    const vivir = await text(p.getByTestId('myword-vivir'));
    ok(vivir.includes('vivir') && vivir.includes('verb') && vivir.includes('to live') && vivir.includes('2 meningar'), `vivir: grundform, ordklass, översättning och 2 meningar: "${vivir}"`);
    const donde = await text(p.getByTestId('myword-dónde'));
    ok(donde.includes('Inga meningar än') && donde.includes('öppna ordboken'), `dónde har inga meningar och säger det tydligt: "${donde}"`);
    ok(await p.getByTestId('mywords-train').count() === 1, '"Träna dessa ord" finns när något ord har meningar');
    const names = await p.locator('[data-testid=mywords-list] button').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    ok(names.includes('Ta bort vivir') && names.includes('vivir, öppna ordboken'), `VoiceOver-etiketter: ${names.join(' | ')}`);

    // 320 px: ingen sidscroll och tryckytor >= 44 px
    await p.setViewportSize({ width: 320, height: 568 });
    await sleep(200);
    ok(await noScroll(p), 'Mina ord har ingen horisontell scroll på 320 px');
    const small = await p.locator('[data-testid=mywords-list] button, [data-testid=mywords-train]').evaluateAll((els) => els.map((e) => [e.getAttribute('aria-label') || e.textContent, e.offsetHeight, e.offsetWidth]).filter(([, h, w]) => h < 44 || w < 44));
    ok(small.length === 0, `alla knappar i listan är minst 44 × 44 px på 320 px (${JSON.stringify(small)})`);
    const fits = await p.locator('[data-testid=mywords-list] li').evaluateAll((els) => els.every((e) => e.getBoundingClientRect().right <= 320));
    ok(fits, 'varje ord ryms i 320 px');
    await p.setViewportSize({ width: 390, height: 844 });

    // ordboken öppnas från listan
    await p.getByRole('button', { name: 'vivir, öppna ordboken' }).click();
    await p.getByTestId('sheet-entry').waitFor();
    await p.waitForSelector('[data-testid=save-word-btn][data-saved=true]');
    ok(true, 'ordbladet öppnat från listan visar "Sparat"');
    await p.keyboard.press('Escape');
    await p.getByRole('dialog').waitFor({ state: 'detached' });

    // ================================================================ 4) Träna
    await p.getByTestId('mywords-train').click();
    await p.waitForSelector('#answer');
    ok(/collection=mina-ord/.test(p.url()), `rundan startas med samlingen mina-ord (${p.url()})`);
    const c0 = state.cards[0];
    ok(c0.lemma === 'vivir' && c0.answer === 'vive' && c0.isNew === true, `rundan har en ny mening med det sparade ordet som lucka: "${c0.before}[${c0.answer}]${c0.after}"`);
    ok(state.cards.every((c) => c.lemma === 'vivir'), 'inga andra ord i rundan');
    await answerAs(user, 'vive');
    const getsBeforeRoundSheet = state.wordGets;
    await wordNamed(p, 'vive').click();
    await p.waitForSelector('[data-testid=save-word-btn]:not([disabled])');
    ok((await text(p.getByTestId('save-word-btn'))).startsWith('Sparat.'), 'ordbladet vet att ordet redan är sparat');
    ok(state.wordGets === getsBeforeRoundSheet, 'Mina ord-listan hämtades inte igen när ordbladet öppnades i rundan (cache fylld av Mina ord-skärmen)');
    await p.keyboard.press('Escape');
    await p.getByRole('dialog').waitFor({ state: 'detached' });

    // ================================================================ 5) Ta bort
    await p.goto(base + '/mina-ord');
    await p.getByTestId('mywords-list').waitFor();
    await p.getByRole('button', { name: 'Ta bort dónde' }).click();
    // Att ta bort kräver en bekräftelse i ett ark (varv 2C): först efter den skickas DELETE.
    await p.getByTestId('mywords-confirm').waitFor();
    ok(state.deletes.length === 0, 'ingenting raderas innan bekräftelsen');
    await p.getByRole('button', { name: 'Behåll' }).click();
    await p.getByTestId('mywords-confirm').waitFor({ state: 'detached' });
    ok(state.deletes.length === 0 && await p.getByTestId('myword-dónde').count() === 1, 'Behåll lämnar ordet kvar');
    await p.getByRole('button', { name: 'Ta bort dónde' }).click();
    await p.getByTestId('mywords-confirm-remove').click();
    await p.getByTestId('myword-dónde').waitFor({ state: 'detached' });
    ok(state.deletes.length === 1 && /\/me\/words\/d%C3%B3nde/.test(state.deletes[0]), `DELETE skickades för dónde (${state.deletes[0]})`);
    ok((await text(p.getByTestId('mywords-count'))) === '1 av 500 ord sparade', 'antalet minskar');
    await p.getByRole('button', { name: 'Ta bort vivir' }).click();
    await p.getByTestId('mywords-confirm-remove').click();
    await p.getByTestId('mywords-empty').waitFor();
    ok(true, 'när sista ordet tagits bort kommer tomt-läget tillbaka');
    await p.goto(base + '/samlingar');
    await p.getByTestId('coll-mina-ord-empty').waitFor();
    ok(await p.getByTestId('coll-mina-ord').count() === 0, 'samlingen försvinner med sista ordet');
    ok(state.errors.length === 0, `inga sidfel (${state.errors.join(' | ')})`);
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
