// Ordslagning och ordförrådstäckning (E3) i riktig Chromium mot mocken (kontraktstestad mot docs/openapi.json):
//  - FRÅGEFASEN har inga tryckbara ord och gör ingen ordslagning (facit får inte kunna slås upp före svaret)
//  - efter svaret är orden riktiga knappar; tryck öppnar ett bottenark med grundform, ordklass, översättningar, frekvens, länk och källa
//  - tangentbord (Tab, Enter, Mellanslag, Escape), fokus in i arket och tillbaka till ordet, Enter går inte vidare bakom arket
//  - "Slå upp ord": tryckytor på minst 44 px, utan överlapp och utan sidscroll på 320 px; valet sparas
//  - fel: offline ("Kan inte slå upp just nu"), gränsen (429), okänt ord
//  - skärmläsare: aria-snapshot av meningen och arket
//  - Statistik: kortet "Hur mycket spanska förstår du?" (siffra, diagram med textalternativ, mål, ärlig förklaring); Hem oförändrad
// Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-lookup.cjs
const { chromium } = require('playwright');
const { openMore, closeMore } = require('./round-helper.cjs');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MOCK = 5420, WEB = 4420;
const base = `http://127.0.0.1:${WEB}`;
const SHOTS = process.env.E2E_SHOTS || '';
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
const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };

async function register(ctx, name, email) {
  const p = await ctx.newPage();
  const state = { cards: [], replies: [], lookups: [], statsUrls: [], errors: [] };
  p.on('pageerror', (e) => state.errors.push(e.message));
  p.on('request', (r) => {
    const u = r.url();
    if (/\/api\/v1\/lookup\?/.test(u)) state.lookups.push(decodeURIComponent(new URL(u).searchParams.get('word')));
    if (/\/api\/v1\/stats/.test(u)) state.statsUrls.push(u);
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

async function newContext(browser, width = 390, theme = 'dark') {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, serviceWorkers: 'block' });
  await ctx.addInitScript((t) => { if (!localStorage.getItem('hueco.settings')) localStorage.setItem('hueco.settings', JSON.stringify({ theme: t })); }, theme);
  ctx.setDefaultTimeout(8000);
  return ctx;
}

async function answerAs({ p, state }, text) {
  const n = state.replies.length + 1;
  await p.locator('#answer').fill(text);
  await p.getByRole('button', { name: 'Svara' }).click();
  await p.waitForSelector('.banner');
  for (let i = 0; i < 80 && state.replies.length < n; i++) await sleep(50);
  await sleep(150);
  return state.replies[n - 1];
}
const nextCard = async (p) => { await sleep(400); await p.keyboard.press('Enter'); };   // Enter-lyssnaren i feedbackvyn aktiveras först efter 300 ms
const words = (p) => p.locator('[data-testid=sentence-words] button.word-btn');
const wordNamed = (p, w) => p.locator('[data-testid=sentence-words] button.word-btn', { hasText: new RegExp(`^${w}$`) });
const rects = (p) => words(p).evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { t: e.textContent, x: r.x, y: r.y, w: r.width, h: r.height }; }));
const overlap = (a, b) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
const activeText = (p) => p.evaluate(() => document.activeElement && (document.activeElement.textContent || document.activeElement.tagName).trim().slice(0, 40));
const insideDialog = (p) => p.evaluate(() => !!document.activeElement && !!document.activeElement.closest('[role=dialog]'));
const cardLabel = (p) => p.getByRole('progressbar').first().getAttribute('aria-label');
const noScroll = (p) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

(async () => {
  start(process.execPath, ['dev-mock/server.mjs'], { PORT: String(MOCK), MOCK_PUBLIC_URL: base });
  start(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(WEB), '--strictPort', '--bypass-lock'], { API_TARGET: `http://127.0.0.1:${MOCK}` });
  await Promise.all([waitFor(`http://127.0.0.1:${MOCK}/healthz`), waitFor(base)]);
  const browser = await chromium.launch();
  try {
    // ================================================================ 1) Frågefasen: inga tryckbara ord, ingen ordslagning
    const ctx = await newContext(browser);
    const user = await register(ctx, 'Slå upp', 'lookup@example.com');
    const { p, state } = user;
    await p.goto(base + '/runda/type');
    await p.waitForSelector('#answer');
    const first = state.cards[0];
    ok(first.clozeId === 6 && first.answer === 'vives', `första kortet är "¿Dónde vives ahora?" (${first.clozeId}/${first.answer})`);

    ok(await words(p).count() === 0, 'frågefasen: inga ord är knappar');
    ok(await p.locator('[data-testid=sentence-words]').count() === 0 && await p.locator('[data-testid=lookup-toggle]').count() === 0, 'frågefasen: varken tryckbar mening eller "Slå upp ord"');
    ok(await p.locator('.sentence button, .sentence a, .sentence [role=button], .sentence [tabindex="0"]').count() === 0, 'frågefasen: inget i meningen går att trycka på eller tabba till');
    const questionSnapshot = await p.locator('.screen').ariaSnapshot();
    ok(!/button "(Dónde|ahora|vives)"/.test(questionSnapshot), 'frågefasen: aria-snapshot har inga ordknappar');
    ok(!questionSnapshot.includes('vives'), 'frågefasen: svaret "vives" finns inte i tillgänglighetsträdet');
    ok(!(await p.locator('.screen').innerHTML()).includes('vives'), 'frågefasen: svaret finns inte i DOM:en');
    // Tryck på meningen och på platsen där luckan är: ingenting händer.
    await p.locator('.sentence').click({ position: { x: 5, y: 5 } }).catch(() => {});
    await p.locator('.sentence .gap').click({ force: true }).catch(() => {});
    await sleep(300);
    ok(state.lookups.length === 0, `frågefasen: inga ordslagningar skickades (${state.lookups.join(',') || 'inga'})`);
    ok(await p.getByRole('dialog').count() === 0, 'frågefasen: ingen ordbok öppnades');

    // ================================================================ 2) Efter svaret: orden är riktiga knappar
    await answerAs(user, 'vives');
    await p.waitForSelector('[data-testid=sentence-words]');
    ok(await words(p).count() === 3, `efter svaret: tre ord är knappar (${await words(p).allInnerTexts()})`);
    ok((await words(p).allInnerTexts()).join('|') === 'Dónde|vives|ahora', 'orden är Dónde, vives, ahora, utan ¿ och ?');
    const sentenceText = (await p.locator('[data-testid=sentence-words]').innerText()).replace(/\s+/g, ' ').trim();
    ok(sentenceText === '¿Dónde vives ahora?', `meningen är hel och oförändrad med ¿ och ? kvar: "${sentenceText}"`);
    ok(await p.locator('[data-testid=sentence-words]').getAttribute('lang') === 'es' && (await words(p).first().evaluate((e) => e.closest('[lang]').getAttribute('lang'))) === 'es', 'meningen och orden har lang="es"');
    ok(await wordNamed(p, 'vives').evaluate((e) => e.classList.contains('answer')), 'luckans ord är markerat');
    ok(state.lookups.length === 0, 'inget uppslag görs av sig självt');
    ok(!(await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), 'inga sidscroll i feedbacken på 390 px');
    const snap = await p.locator('[data-testid=sentence-words]').ariaSnapshot();
    console.log('--- aria-snapshot av den besvarade meningen ---\n' + snap + '\n---');
    ok(/button "Dónde"/.test(snap) && /button "vives"/.test(snap) && /button "ahora"/.test(snap), 'aria-snapshot: tre knappar med ordets text som namn');
    ok(/¿/.test(snap) && /\?/.test(snap), 'aria-snapshot: ¿ och ? finns kvar som text, så meningen läses som en mening med knappar i');

    // ---- tangentbord: Tab till ett ord, synlig fokusmarkering
    await p.keyboard.press('Tab');
    for (let i = 0; i < 12 && !(await p.evaluate(() => document.activeElement?.classList.contains('word-btn'))); i++) await p.keyboard.press('Tab');
    ok(await p.evaluate(() => document.activeElement?.classList.contains('word-btn')), `Tab når ett ord (${await activeText(p)})`);
    const ring = await p.evaluate(() => { const s = getComputedStyle(document.activeElement); return { style: s.outlineStyle, width: parseFloat(s.outlineWidth) }; });
    ok(ring.style !== 'none' && ring.width >= 2, `fokuserat ord har synlig markering (${ring.style} ${ring.width}px)`);

    // ---- öppna med Enter (och Enter går inte vidare till nästa kort)
    const activeName = await activeText(p);   // ordet som har fokus
    const label0 = await cardLabel(p);
    await sleep(400);
    await p.keyboard.press('Enter');
    await p.getByRole('dialog').waitFor();
    const dlg = p.getByRole('dialog');
    ok(await cardLabel(p) === label0, 'Enter på ett ord går inte vidare till nästa kort');
    ok(await insideDialog(p) || (await p.evaluate(() => document.activeElement === document.querySelector('[role=dialog]'))), `fokus flyttas in i arket (${await activeText(p)})`);
    await p.getByTestId('sheet-entry').waitFor();
    await sleep(350);   // arket glider in (0,18 s)
    const sheetWord = (await dlg.locator('#sheet-title').innerText()).trim();
    ok(await dlg.getAttribute('aria-modal') === 'true' && sheetWord === activeName.toLowerCase(), `arket är en modal dialog med ordet som rubrik ("${sheetWord}" för "${activeName}")`);
    ok(state.lookups.length === 1 && state.lookups[0].toLowerCase() === sheetWord, `ett uppslag skickades för "${sheetWord}" (${state.lookups.join(',')})`);
    await shot(p, 'sheet-390-dark');

    // ---- Enter med arket öppet går inte heller vidare
    await sleep(400);
    await p.keyboard.press('Enter');
    await sleep(200);
    ok(await cardLabel(p) === label0 && await p.getByRole('dialog').count() === 1, 'Enter med arket öppet går inte vidare bakom det');

    // ---- Tab stannar i arket
    let stayed = true;
    for (let i = 0; i < 10; i++) { await p.keyboard.press('Tab'); if (!(await insideDialog(p))) stayed = false; }
    for (let i = 0; i < 4; i++) { await p.keyboard.press('Shift+Tab'); if (!(await insideDialog(p))) stayed = false; }
    ok(stayed, 'Tab och Shift+Tab stannar i arket');
    ok(await p.locator('#root').getAttribute('inert') !== null, 'resten av sidan är inert medan arket är öppet');

    // ---- Escape stänger och fokus går tillbaka till ordet
    await p.keyboard.press('Escape');
    await p.getByRole('dialog').waitFor({ state: 'detached' });
    await sleep(100);
    ok(await p.locator('#root').getAttribute('inert') === null, 'sidan är inte längre inert efter stängning');
    ok((await activeText(p)) === activeName, `Escape stänger arket och fokus går tillbaka till ordet (${await activeText(p)} == ${activeName})`);

    // ---- Mellanslag öppnar också; tryck utanför stänger
    await p.keyboard.press('Space');
    await p.getByRole('dialog').waitFor();
    await p.mouse.click(195, 60);
    await p.getByRole('dialog').waitFor({ state: 'detached' });
    ok(true, 'tryck utanför arket stänger det');

    // ================================================================ 3) Innehållet i arket: böjd form, grundform, ordklass, översättningar, frekvens, länk, källa
    await wordNamed(p, 'vives').click();
    await p.getByTestId('sheet-entry').waitFor();
    const txt = async (id) => (await p.getByTestId(id).innerText()).replace(/\s+/g, ' ').trim();
    ok((await p.locator('#sheet-title').innerText()).trim() === 'vives', 'arkets rubrik är ordet');
    ok((await txt('sheet-inflected')) === 'böjd form av vivir', `visar att ordet är en böjd form: "${await txt('sheet-inflected')}"`);
    ok((await p.locator('.sheet-lemma').innerText()).replace(/\s+/g, ' ').includes('Grundform: vivir'), 'visar grundformen vivir');
    ok((await txt('sheet-pos')) === 'verb', `ordklassen på svenska: "${await txt('sheet-pos')}"`);
    ok((await txt('sheet-glosses')).includes('to live; to be alive'), 'översättningarna visas');
    ok((await txt('sheet-other')).includes('substantiv · maskulinum') && (await txt('sheet-other')).includes('life; lifestyle'), `övriga ordklasser visas: "${await txt('sheet-other')}"`);
    ok((await txt('sheet-rank')) === 'Vanligaste ord nr 190', `frekvens: "${await txt('sheet-rank')}"`);
    const link = p.getByTestId('sheet-wiktionary');
    ok((await link.getAttribute('href')) === 'https://en.wiktionary.org/wiki/vives#Spanish', 'länken går till Wiktionary (spanska avsnittet)');
    ok((await link.getAttribute('target')) === '_blank', 'länken öppnas i ny flik');
    const relAttr = (await link.getAttribute('rel')) || '';
    ok(relAttr.includes('noopener') && relAttr.includes('noreferrer'), `rel="${relAttr}" innehåller noopener noreferrer`);
    ok((await txt('sheet-source')) === 'Wiktionary via doozan/spanish_data, CC BY-SA 3.0', `källan står i arket: "${await txt('sheet-source')}"`);
    ok(await p.locator('[data-testid=sheet-source] a[target=_blank]').evaluateAll((as) => as.length === 2 && as.every((a) => /noopener/.test(a.rel) && /noreferrer/.test(a.rel))), 'källans länkar har också noopener noreferrer');
    const sheetSnap = await dlg.ariaSnapshot();
    console.log('--- aria-snapshot av arket ---\n' + sheetSnap + '\n---');
    ok(/dialog "vives"/.test(sheetSnap) && /heading "vives"/.test(sheetSnap) && /button "Stäng ordboken"/.test(sheetSnap), 'aria-snapshot: dialog med namnet vives, rubrik och Stäng-knapp');
    const close = p.getByRole('button', { name: 'Stäng ordboken' });
    // Layoutmått (påverkas inte av arkets in-animation); boundingBox skalas av transformen och kan ge 43,x mitt i rörelsen.
    const [closeW, closeH] = await close.evaluate((e) => [e.offsetWidth, e.offsetHeight]);
    ok(closeW >= 44 && closeH >= 44, `stängknappen är minst 44 × 44 px (${closeW} × ${closeH})`);
    const lb = await link.boundingBox();
    ok(lb.height >= 44, `"Visa på Wiktionary" har tryckyta på minst 44 px i höjd (${Math.round(lb.height)})`);
    await sleep(350);
    const sheetBox = await dlg.boundingBox();
    ok(sheetBox.x >= 0 && sheetBox.x + sheetBox.width <= 390 && sheetBox.y + sheetBox.height <= 844 + 1, 'arket ryms på skärmen');
    await close.click();
    await p.getByRole('dialog').waitFor({ state: 'detached' });

    // ---- grundform (inte böjd): ingen "böjd form"-rad
    await wordNamed(p, 'ahora').click();
    await p.getByTestId('sheet-entry').waitFor();
    ok(await p.getByTestId('sheet-inflected').count() === 0, 'en grundform visar ingen "böjd form av"');
    ok((await txt('sheet-glosses')).includes('now'), 'ahora = now');
    ok(state.lookups.every((w, i) => w === w.toLowerCase() || i === 0) && state.lookups.at(-1) === 'ahora', `uppslagen skickas som gemener (en versal behålls bara för ordet som börjar meningen) (${state.lookups.join(',')})`);
    await p.keyboard.press('Escape');
    await p.getByRole('dialog').waitFor({ state: 'detached' });

    // ---- samma ord igen: nytt tryck men ingen ny förfrågan (kom ihåg i sessionen)
    const before = state.lookups.length;
    await wordNamed(p, 'vives').click();
    await p.getByTestId('sheet-entry').waitFor();
    ok(state.lookups.length === before, 'ett ord som redan slagits upp slås inte upp igen');
    await p.keyboard.press('Escape');

    // ================================================================ 4) "Slå upp ord": tryckytor på 44 px
    // Varv 2A: "Slå upp ord" ligger i Mer-arket. Orden är alltid tryckbara; även utan läget har de minst 44 px tryckyta i höjd.
    const toggle = p.getByTestId('lookup-toggle');
    const plain = await rects(p);
    ok(plain.every((r) => r.h >= 44), `utan läget är orden löptext med minst 44 px tryckyta i höjd (${plain.map((r) => `${r.t} ${Math.round(r.h)}`).join(', ')})`);
    await openMore(p);
    ok((await toggle.getAttribute('aria-pressed')) === 'false', '"Slå upp ord" är av som standard');
    ok((await toggle.boundingBox()).height >= 44, `"Slå upp ord" har tryckyta på minst 44 px (${Math.round((await toggle.boundingBox()).height)})`);
    await toggle.click();
    ok((await toggle.getAttribute('aria-pressed')) === 'true', '"Slå upp ord" slås på');
    await closeMore(p);
    const big = await rects(p);
    ok(big.every((r) => r.w >= 44 && r.h >= 44), `med läget på är varje ord minst 44 × 44 px på 390 px (${big.map((r) => `${r.t} ${Math.round(r.w)}×${Math.round(r.h)}`).join(', ')})`);
    ok(!big.some((a, i) => big.some((b, j) => i < j && overlap(a, b))), 'orden överlappar inte varandra');
    await shot(p, 'mode-390-dark');
    await p.close();

    // ---- valet sparas: en ny sida i samma kontext ser det
    const again = await ctx.newPage();
    await again.goto(base + '/runda/type');
    await again.waitForSelector('#answer');
    await again.locator('#answer').fill('vives');
    await again.getByRole('button', { name: 'Svara' }).click();
    await again.waitForSelector('[data-testid=sentence-words]');
    await openMore(again);
    ok((await again.getByTestId('lookup-toggle').getAttribute('aria-pressed')) === 'true', '"Slå upp ord" är kvar påslaget (sparat per enhet)');
    await again.getByTestId('lookup-toggle').click();
    ok((await again.getByTestId('lookup-toggle').getAttribute('aria-pressed')) === 'false', 'läget kan slås av igen');
    await again.close();

    // ================================================================ 5) 320 px: långa meningen, stora ord, ingen överlappning, ingen sidscroll
    const narrow = await newContext(browser, 320);
    const nu = await register(narrow, 'Smal', 'smal@example.com');
    const np = nu.p;
    await np.goto(base + '/runda/type');
    await np.waitForSelector('#answer');
    let guard = 0;
    while (nu.state.cards[(await np.getByRole('progressbar').first().getAttribute('aria-valuenow')) - 1]?.clozeId !== 2 && guard++ < 8) {
      const idx = (await np.getByRole('progressbar').first().getAttribute('aria-valuenow')) - 1;
      await answerAs(nu, nu.state.cards[idx].answer);
      await nextCard(np);
      await np.waitForSelector('#answer');
    }
    const longCard = nu.state.cards.find((c) => c.clozeId === 2);
    await answerAs(nu, longCard.answer);
    await np.waitForSelector('[data-testid=sentence-words]');
    ok(await words(np).count() === 8, `långa meningen har åtta ord (${await words(np).count()})`);
    await openMore(np);
    await np.getByTestId('lookup-toggle').click();
    await closeMore(np);
    const r320 = await rects(np);
    ok(r320.every((r) => r.w >= 44 && r.h >= 44), `320 px: alla åtta orden minst 44 × 44 px (minst ${Math.round(Math.min(...r320.map((r) => r.w)))} × ${Math.round(Math.min(...r320.map((r) => r.h)))})`);
    ok(!r320.some((a, i) => r320.some((b, j) => i < j && overlap(a, b))), '320 px: inga överlappande tryckytor');
    ok(r320.every((r) => r.x >= 0 && r.x + r.w <= 320), '320 px: alla ord ryms i bredd');
    ok(await noScroll(np), '320 px: ingen horisontell scroll i feedbacken med läget på');
    await shot(np, 'mode-320-dark');
    // Tryck på ett ord i läget på 320 px och se att arket ryms.
    await wordNamed(np, 'levantarme').click();
    await np.getByTestId('sheet-entry').waitFor();
    await sleep(350);
    const sb = await np.getByRole('dialog').boundingBox();
    ok(sb.x >= 0 && sb.x + sb.width <= 320 && await noScroll(np), '320 px: arket ryms utan sidscroll');
    ok((await np.getByTestId('sheet-inflected').innerText()).includes('levantar'), 'levantarme slås upp som en form av levantar');
    await shot(np, 'sheet-320-dark');
    await np.keyboard.press('Escape');

    // ---- ett okänt ord är aldrig en återvändsgränd (ADR 0023): vänlig rubrik, tips, förslag, rapport och länk till Wiktionary
    await wordNamed(np, 'temprano').click();
    await np.getByTestId('sheet-unknown').waitFor();
    const unk = (await np.getByTestId('sheet-unknown').innerText()).replace(/\s+/g, ' ');
    ok(unk.includes('Hittar inte ”temprano”'), `okänt ord: vänlig rubrik: "${unk}"`);
    ok(!unk.includes('finns inte i ordboken'), 'okänt ord: aldrig bara "finns inte i ordboken"');
    ok(await np.getByTestId('sheet-hint').isVisible(), 'okänt ord: ett tips visas');
    ok(await np.getByTestId('sheet-wiktionary').isVisible(), 'okänt ord: länken till Wiktionary finns kvar');
    ok((await np.getByTestId('sheet-wiktionary').getAttribute('rel')).includes('noopener') && (await np.getByTestId('sheet-wiktionary').getAttribute('target')) === '_blank', 'okänt ord: Wiktionary öppnas i ny flik med rel=noopener');
    const rep = np.getByTestId('sheet-report');
    ok(await rep.isVisible(), 'okänt ord: knappen "Rapportera ordet" finns (uppslaget hör till en mening)');
    const rb = await rep.boundingBox();
    ok(rb.height >= 44, `okänt ord: rapportknappen är minst 44 px hög (${Math.round(rb.height)})`);
    await shot(np, 'sheet-unknown-320-dark');
    await rep.click();
    await np.getByTestId('sheet-report-done').waitFor();
    ok((await np.getByTestId('sheet-report-done').innerText()).includes('Tack'), 'okänt ord: rapporten bekräftas');
    await np.keyboard.press('Escape');

    // ================================================================ 6) Fel: offline och gränsen
    await narrow.setOffline(true);
    await wordNamed(np, 'tren').click();
    await np.getByTestId('sheet-error').waitFor();
    await sleep(350);
    const offText = (await np.getByTestId('sheet-error').innerText()).replace(/\s+/g, ' ');
    ok(offText.includes('Kan inte slå upp just nu. Ordslagning kräver nät.'), `offline: begripligt fel: "${offText}"`);
    ok(!/\b(0|502|500|TypeError|fetch)\b/.test(offText), 'offline: ingen teknisk text eller statuskod');
    ok(await np.getByRole('button', { name: 'Försök igen' }).isVisible(), 'offline: "Försök igen" finns');
    ok(await np.getByRole('alert').count() >= 1, 'felet annonseras för skärmläsare (role=alert)');
    await shot(np, 'sheet-error-320-dark');
    // Redan slagna ord fungerar även offline (de ligger i minnet), men bara under sessionen.
    await np.keyboard.press('Escape');
    await wordNamed(np, 'levantarme').click();
    await np.getByTestId('sheet-entry').waitFor();
    ok(true, 'offline: ett ord som redan slagits upp visas ur minnet');
    await np.keyboard.press('Escape');
    // Tillbaka på nätet: Försök igen.
    await wordNamed(np, 'tren').click();
    await np.getByTestId('sheet-error').waitFor();
    await narrow.setOffline(false);
    await np.getByRole('button', { name: 'Försök igen' }).click();
    await np.getByTestId('sheet-entry').waitFor();
    ok((await np.getByTestId('sheet-glosses').innerText()).includes('train'), 'online igen: "Försök igen" ger uppslaget');
    await np.keyboard.press('Escape');

    // 429 från servern.
    await np.route('**/api/v1/lookup?*', (route) => route.fulfill({ status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': '30' }, body: JSON.stringify({ error: 'För många anrop. Försök igen om 30 sekunder.', code: 'rate_limited' }) }));
    await wordNamed(np, 'para').click();
    await np.getByTestId('sheet-error').waitFor();
    const limText = (await np.getByTestId('sheet-error').innerText()).replace(/\s+/g, ' ');
    ok(limText.includes('Du slår upp för snabbt'), `gränsen: begripligt besked: "${limText}"`);
    await np.unroute('**/api/v1/lookup?*');
    await np.keyboard.press('Escape');
    ok(nu.state.errors.length === 0, `inga sidfel i konsolen (${nu.state.errors.join(' | ')})`);
    await narrow.close();

    // ================================================================ 7) Ljust tema och fokus på 390 px
    const lightCtx = await newContext(browser, 390, 'light');
    const lu = await register(lightCtx, 'Ljus', 'ljus@example.com');
    await lu.p.goto(base + '/runda/type');
    await lu.p.waitForSelector('#answer');
    await answerAs(lu, 'vives');
    await openMore(lu.p);
    await lu.p.getByTestId('lookup-toggle').click();
    await closeMore(lu.p);
    await lu.p.locator('[data-testid=sentence-words] button.word-btn').first().click();
    await lu.p.getByTestId('sheet-entry').waitFor();
    await sleep(350);
    await shot(lu.p, 'sheet-390-light');
    await lu.p.keyboard.press('Escape');
    await shot(lu.p, 'mode-390-light');
    await lightCtx.close();

    // ================================================================ 8) Statistik: ordförrådstäckning
    const sctx = await newContext(browser, 390);
    const su = await register(sctx, 'Täckning', 'tackning@example.com');
    const sp = su.p;
    // Hem frågar utan progress=true och visar ingen täckning.
    await sp.goto(base + '/');
    await sp.waitForSelector('text=Starta runda');
    await sleep(300);
    ok(su.state.statsUrls.length > 0 && su.state.statsUrls.every((u) => !u.includes('progress=true')), `Hem hämtar /stats utan progress=true (${su.state.statsUrls.join(' ')})`);
    ok(await sp.getByTestId('coverage').count() === 0 && !(await sp.locator('body').innerText()).includes('Hur mycket spanska förstår du'), 'Hem visar ingen täckning (ingen extra last, ingen trängre skärm)');
    await sp.goto(base + '/statistik');
    await sp.getByTestId('coverage').waitFor();
    const covText = async (id) => (await sp.getByTestId(id).innerText()).replace(/\s+/g, ' ').trim();
    ok((await sp.getByTestId('coverage').locator('h2').innerText()) === 'Hur mycket spanska förstår du?', 'kortet heter "Hur mycket spanska förstår du?"');
    const big2 = await covText('coverage-pct');
    ok(/^ca \d{2} %$/.test(big2), `stor siffra i procent: "${big2}"`);
    ok((await covText('coverage-lead')).includes('uppskattning, inte ett test'), `ärlig ton i ingressen: "${await covText('coverage-lead')}"`);
    const aria = await sp.getByTestId('coverage-chart').getAttribute('aria-label');
    ok(aria.startsWith('Diagram:') && aria.includes('Du kan') && aria.includes('täcker ca'), `diagrammet har textalternativ: "${aria.slice(0, 90)}…"`);
    ok(await sp.getByTestId('coverage-chart').getAttribute('role') === 'img', 'diagrammet är role=img');
    ok(await sp.getByTestId('coverage-goals').locator('li').count() === 3, 'avståndet till 80, 90 och 95 % visas');
    ok((await covText('coverage-goals')).includes('80 %') && (await covText('coverage-goals')).includes('95 %') && /Du saknar/.test(await covText('coverage-goals')), `målen: "${(await covText('coverage-goals')).slice(0, 120)}"`);
    ok(await sp.locator('[data-testid=coverage-goals] li[data-next=true]').count() === 1 && (await sp.locator('[data-testid=coverage-goals] li[data-next=true]').innerText()).startsWith('80 %'), 'nästa mål (80 %) är markerat');
    await sp.locator('[data-testid=coverage-more] > summary').click();   // varv 2B: kurvan och förklaringen ligger bakom ett fällbart avsnitt
    await sp.getByTestId('coverage-how').locator('summary').click();
    const how = await covText('coverage-how');
    ok(how.includes('Så här räknar vi') && how.includes('undertexter') && how.includes('uppskattning ur frekvenser, inte ett test') && how.includes('grundformer') , 'förklaringen "Så här räknar vi" nämner korpusen, att det är en uppskattning och lemmatiseringens fel');
    await sp.locator('.coverage-how summary').evaluate((e) => e.scrollIntoView());
    await sp.getByTestId('coverage').locator('details.coverage-tab summary').click();
    ok(await sp.getByTestId('coverage-table').locator('tbody tr').count() >= 5, 'tabellen med samma data finns som alternativ till diagrammet');
    ok(await noScroll(sp), 'Statistik har ingen horisontell scroll på 390 px');
    await shot(sp, 'stats-390-dark');
    const sumry = await sp.getByTestId('coverage').locator('summary').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
    ok(sumry.every((h) => h >= 44), `summary-raderna har tryckyta på minst 44 px (${sumry.map(Math.round).join(', ')})`);
    await sctx.close();

    const s320 = await newContext(browser, 320);
    const su2 = await register(s320, 'Smal stat', 'smalstat@example.com');
    await su2.p.goto(base + '/statistik');
    await su2.p.getByTestId('coverage').waitFor();
    ok(await noScroll(su2.p), 'Statistik har ingen horisontell scroll på 320 px');
    const cw = await su2.p.getByTestId('coverage').boundingBox();
    ok(cw.x >= 0 && cw.x + cw.width <= 320, 'täckningskortet ryms i 320 px');
    await shot(su2.p, 'stats-320-dark');
    await s320.close();

    // ================================================================ 9) Om-sidan listar källan
    const octx = await newContext(browser, 390);
    const op = await octx.newPage();
    await op.goto(base + '/om');
    await op.waitForSelector('text=Tatoeba');
    const about = (await op.locator('body').innerText()).replace(/\s+/g, ' ');
    ok(about.includes('Wiktionary via doozan/spanish_data') && about.includes('CC BY-SA 3.0'), 'Om-sidan har Wiktionary via doozan/spanish_data med CC BY-SA 3.0');
    await octx.close();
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
