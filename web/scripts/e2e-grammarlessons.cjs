// Lärarförklaringar och läroplan för grammatikspåren (ADR 0026) i riktig Chromium mot mocken:
//  - Samlingar har en progressionskarta (A2, B1, B2) med tolv steg i läroplansordning och tryckytor på minst 44 px, och varje spårkort säger nivå och steg
//  - varje spårkort har en "Förklaring"-knapp (minst 44 px) som öppnar ett ark: 3-6 rader, tre exempel med översättning och en rad om ett vanligt misstag
//  - subjuntivo förklaras med WEIRDO, ojalá, para que, cuando och en jämförelse med svenskans "att"
//  - arket stängs med knappen, Escape och ett tryck utanför, och fokus går tillbaka till knappen
//  - spårets första runda har förklaringen överst ("Börja öva"); i nästa runda visas den inte av sig själv, men info-knappen (minst 44 px) i rundan öppnar den
//  - ordförrådssamlingar och Dagens runda har varken ark eller info-knapp
//  - 320 px ryms (sidan och arket), spanska ord har lang="es", inga konsolfel eller sidfel
// Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-grammarlessons.cjs
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const root = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MOCK = 5560, WEB = 4560;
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
const TRACKS = ['Ser eller estar', 'Gerundio', 'Pretérito perfecto', 'Pretérito indefinido', 'Pretérito imperfecto', 'Imperativo', 'Futuro simple', 'Condicional', 'Por eller para', 'Pretérito o imperfecto', 'Presente de subjuntivo', 'Imperfecto de subjuntivo'];

async function register(ctx, name, email) {
  const p = await ctx.newPage();
  const state = { errors: [], console: [] };
  p.on('pageerror', (e) => state.errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') state.console.push(m.text()); });
  await p.goto(base + '/logga-in');
  await p.getByRole('tab', { name: 'Skapa konto' }).click();
  await p.getByLabel('Visningsnamn').fill(name);
  await p.getByLabel('E-postadress').fill(email);
  await p.getByLabel('Lösenord').fill(PW);
  await p.getByRole('button', { name: 'Skapa konto' }).click();
  await p.waitForSelector('text=Starta runda');
  return { p, state };
}
async function newContext(browser, width = 390) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, serviceWorkers: 'block' });
  ctx.setDefaultTimeout(8000);
  return ctx;
}
const noScroll = (p) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const box = async (loc) => loc.evaluate((el) => { const r = el.getBoundingClientRect(); return { w: r.width, h: r.height, l: r.left, r: r.right }; });
const sheetFits = (p) => p.evaluate(() => { const r = document.querySelector('[data-testid=lesson-sheet]').getBoundingClientRect(); return r.left >= 0 && r.right <= window.innerWidth + 0.5; });
const sheetCount = (p) => p.locator('[data-testid=lesson-sheet]').count();

(async () => {
  start(process.execPath, ['dev-mock/server.mjs'], { PORT: String(MOCK), MOCK_PUBLIC_URL: base });
  start(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(WEB), '--strictPort', '--bypass-lock'], { API_TARGET: `http://127.0.0.1:${MOCK}` });
  await Promise.all([waitFor(`http://127.0.0.1:${MOCK}/healthz`), waitFor(base)]);
  const browser = await chromium.launch();
  try {
    const user = await register(await newContext(browser), 'Lektion', 'lektion@example.com');
    const { p, state } = user;

    // ================================================================ 1) Progressionskartan i Samlingar
    await p.goto(base + '/samlingar');
    await p.waitForSelector('[data-testid=gram-map]');
    const levels = await p.locator('[data-testid=gram-map] .gmap-lv').allInnerTexts();
    ok(levels.join(',') === 'A2,B1,B2', `kartan har nivåerna A2, B1 och B2 i ordning (${levels.join(',')})`);
    const steps = await p.locator('[data-testid=gram-map] .gmap-step .gmap-name').allInnerTexts();
    ok(steps.join('|') === TRACKS.join('|'), `tolv steg i läroplansordning (${steps.join(' | ')})`);
    const nums = await p.locator('[data-testid=gram-map] .gmap-n').allInnerTexts();
    ok(nums.join(',') === '1,2,3,4,5,6,7,8,9,10,11,12', 'stegen är numrerade 1 till 12');
    const perLevel = await p.evaluate(() => [...document.querySelectorAll('[data-testid=gram-map] .gmap-level')].map((li) => li.querySelectorAll('.gmap-step').length));
    ok(perLevel.join(',') === '6,5,1', `A2 har sex spår, B1 fem och B2 ett (${perLevel.join(',')})`);
    const smallSteps = await p.evaluate(() => [...document.querySelectorAll('[data-testid=gram-map] .gmap-step')].map((b) => b.getBoundingClientRect().height).filter((h) => h < 43.9));
    ok(smallSteps.length === 0, `alla steg i kartan har tryckytor på minst 44 px ${smallSteps.join(',')}`);
    ok(await p.getByTestId('gram-map').getAttribute('aria-label') !== null, 'kartan är en navigering med en etikett');
    ok(await p.locator('[data-testid=gram-map] .gmap-name [lang=es]').count() >= 12, 'spårnamnen i kartan är märkta lang="es"');
    ok(await noScroll(p), 'ingen sidscroll i Samlingar på 390 px');

    // Ett steg hoppar till spårets kort och fäller ut listan.
    await p.getByTestId('gmap-step-gram-imperfekt-konjunktiv').click();
    await p.waitForSelector('[data-testid=coll-gram-imperfekt-konjunktiv]');
    ok(await p.locator('[data-testid=grammar-section] h3').count() === 12, 'ett tryck på ett steg fäller ut alla tolv spår');
    const step = await p.locator('[data-testid=coll-gram-presens-konjunktiv] [data-testid=coll-step]').innerText();
    ok(step === 'B1 · steg 11 av 12', `spårkortet säger nivå och steg: ${step}`);
    const step2 = await p.locator('[data-testid=coll-gram-imperfekt-konjunktiv] [data-testid=coll-step]').innerText();
    ok(step2 === 'B2 · steg 12 av 12', `sista spåret är B2, steg 12: ${step2}`);

    // ================================================================ 2) Förklaring-knapp på varje spårkort
    const links = p.locator('[data-testid=grammar-section] [data-testid=lesson-link]');
    ok(await links.count() === 12, 'alla tolv spårkort har en Förklaring-knapp');
    const smallLinks = await p.evaluate(() => [...document.querySelectorAll('[data-testid=lesson-link]')].filter((b) => { const r = b.getBoundingClientRect(); return r.height < 44 || r.width < 44; }).length);
    ok(smallLinks === 0, 'Förklaring-knapparna har tryckytor på minst 44 px');
    ok(await p.locator('[data-testid=coll-top-1000] [data-testid=lesson-link]').count() === 0, 'ordförrådssamlingar har ingen Förklaring-knapp');

    // ================================================================ 3) Subjuntivo-arket
    const opener = p.locator('[data-testid=coll-gram-presens-konjunktiv] [data-testid=lesson-link]');
    await opener.click();
    await p.waitForSelector('[data-testid=lesson-sheet]');
    ok(await p.getByRole('dialog', { name: /Förklaring/ }).isVisible(), 'arket är en dialog med en rubrik');
    ok((await p.locator('#lesson-title').innerText()) === 'Presente de subjuntivo', 'rubriken är spårets namn');
    ok(await p.locator('#lesson-title span').first().getAttribute('lang') === 'es', 'spårnamnet i rubriken är märkt lang="es"');
    const lines = await p.locator('[data-testid=lesson-body] .lesson-line').count();
    ok(lines >= 3 && lines <= 6, `3-6 rader förklaring (${lines})`);
    ok(await p.locator('[data-testid=lesson-examples] li').count() === 3, 'tre exempel');
    const ex = await p.locator('[data-testid=lesson-examples] li').first();
    ok(await ex.locator('[lang=es]').count() === 1 && await ex.locator('[lang=sv]').count() === 1, 'varje exempel har spansk text (lang="es") och svensk översättning (lang="sv")');
    const mistake = await p.locator('[data-testid=lesson-mistake]').innerText();
    ok(mistake.startsWith('VANLIGT MISSTAG') || mistake.toLowerCase().startsWith('vanligt misstag'), `raden "Vanligt misstag" finns: ${mistake.slice(0, 40).replace(/\n/g, ' ')}…`);
    const body = await p.locator('[data-testid=lesson-body]').innerText();
    for (const needle of ['WEIRDO', 'ojalá', 'para que', 'cuando', '”att”', 'tvivel', 'känslor', 'önskan']) ok(body.includes(needle), `subjuntivo-förklaringen nämner ${needle}`);
    ok(await p.locator('[data-testid=lesson-body] i[lang=es]').count() >= 5, 'spanska ord i förklaringen är märkta lang="es"');
    ok(await sheetFits(p), 'arket ryms i bredd på 390 px');
    ok(await noScroll(p), 'ingen sidscroll medan arket är öppet');
    const closeBox = await box(p.getByTestId('lesson-close'));
    ok(closeBox.w >= 44 && closeBox.h >= 44, `stängknappen är minst 44 px (${closeBox.w}x${closeBox.h})`);
    const ctaBox = await box(p.getByTestId('lesson-cta'));
    ok(ctaBox.h >= 44, 'knappen i arkets fot är minst 44 px hög');
    // Stäng med knappen, Escape och tryck utanför. Fokus går tillbaka till knappen.
    await p.getByTestId('lesson-close').click();
    await p.waitForFunction(() => !document.querySelector('[data-testid=lesson-sheet]'));
    await sleep(100);
    ok(await opener.evaluate((el) => el === document.activeElement), 'efter stängning går fokus tillbaka till Förklaring-knappen');
    await opener.click();
    await p.waitForSelector('[data-testid=lesson-sheet]');
    await p.keyboard.press('Escape');
    await p.waitForFunction(() => !document.querySelector('[data-testid=lesson-sheet]'));
    ok(true, 'Escape stänger arket');
    await opener.click();
    await p.waitForSelector('[data-testid=lesson-sheet]');
    await p.mouse.click(8, 8);
    await p.waitForFunction(() => !document.querySelector('[data-testid=lesson-sheet]'));
    ok(true, 'ett tryck utanför stänger arket');

    // Alla tolv förklaringar går att öppna och rymmer 3-6 rader, tre exempel och ett vanligt misstag.
    const slugs = ['ser-estar', 'gerundio', 'participio', 'preteritum', 'imperfekt', 'imperativ', 'futurum', 'konditionalis', 'por-para', 'preteritum-imperfekt', 'presens-konjunktiv', 'imperfekt-konjunktiv'];
    let allOk = true;
    for (const s of slugs) {
      await p.locator(`[data-testid=coll-gram-${s}] [data-testid=lesson-link]`).click();
      await p.waitForSelector('[data-testid=lesson-sheet]');
      const n = await p.locator('[data-testid=lesson-body] .lesson-line').count();
      const e = await p.locator('[data-testid=lesson-examples] li').count();
      const m = await p.locator('[data-testid=lesson-mistake] .lesson-line').count();
      if (!(n >= 3 && n <= 6 && e === 3 && m === 1)) { allOk = false; console.log(`     ${s}: ${n} rader, ${e} exempel, ${m} misstag`); }
      await p.keyboard.press('Escape');
      await p.waitForFunction(() => !document.querySelector('[data-testid=lesson-sheet]'));
    }
    ok(allOk, 'alla tolv spår har en förklaring med 3-6 rader, tre exempel och ett vanligt misstag');

    // ================================================================ 4) Spårets första runda: förklaringen överst
    await p.goto(base + '/runda/choice?collection=gram-presens-konjunktiv');
    await p.waitForSelector('[data-testid=lesson-sheet]');
    ok(await p.locator('#lesson-title').innerText() === 'Presente de subjuntivo', 'första rundan i spåret öppnar förklaringen av sig själv, före första kortet');
    ok((await p.getByTestId('lesson-cta').innerText()) === 'Börja öva', 'knappen överst i en runda säger "Börja öva"');
    await p.getByTestId('lesson-cta').click();
    await p.waitForFunction(() => !document.querySelector('[data-testid=lesson-sheet]'));
    await p.waitForSelector('.option');
    ok(true, 'efter "Börja öva" syns första kortet');
    const info = p.getByTestId('lesson-info');
    ok(await info.count() === 1, 'rundan har en info-knapp för förklaringen');
    const ib = await box(info);
    ok(ib.w >= 44 && ib.h >= 44, `info-knappen är minst 44 px (${ib.w}x${ib.h})`);
    ok((await info.getAttribute('aria-label')) === 'Förklaring: Presente de subjuntivo', 'info-knappen har en etikett med spårets namn');
    await info.click();
    await p.waitForSelector('[data-testid=lesson-sheet]');
    ok((await p.getByTestId('lesson-cta').innerText()) === 'Stäng', 'när man öppnar förklaringen med info-knappen säger knappen "Stäng"');
    await p.keyboard.press('Escape');
    await p.waitForFunction(() => !document.querySelector('[data-testid=lesson-sheet]'));
    await sleep(150);
    ok(await info.evaluate((el) => el === document.activeElement), 'fokus går tillbaka till info-knappen');
    // Nästa runda i samma spår: ingen förklaring av sig själv.
    await p.goto(base + '/runda/choice?collection=gram-presens-konjunktiv');
    await p.waitForSelector('.option');
    await sleep(500);
    ok(await sheetCount(p) === 0, 'andra rundan i spåret öppnar inte förklaringen igen');
    ok(await p.getByTestId('lesson-info').count() === 1, 'men info-knappen finns kvar');
    // Efter svar finns knappen också i feedbackvyn.
    await p.locator('.option').first().click();
    await p.waitForSelector('.banner');
    ok(await p.getByTestId('lesson-info').count() === 1, 'info-knappen finns också på feedbackkortet');
    // Ett annat spår har sin egen första runda.
    await p.goto(base + '/runda/choice?collection=gram-imperfekt-konjunktiv');
    await p.waitForSelector('[data-testid=lesson-sheet]');
    ok(await p.locator('#lesson-title').innerText() === 'Imperfecto de subjuntivo', 'ett annat spår visar sin egen förklaring första gången');
    await p.getByTestId('lesson-cta').click();
    await p.waitForSelector('.option');

    // ================================================================ 5) Ordförråd och Dagens runda: inget ark, ingen knapp
    await p.goto(base + '/runda/choice?collection=top-1000');
    await p.waitForSelector('.option');
    await sleep(400);
    ok(await sheetCount(p) === 0 && await p.getByTestId('lesson-info').count() === 0, 'en ordförrådssamling har varken förklaringsark eller info-knapp');
    await p.goto(base + '/runda/choice?smart=1');
    await p.waitForSelector('.option');
    await sleep(400);
    ok(await sheetCount(p) === 0 && await p.getByTestId('lesson-info').count() === 0, 'Dagens runda har varken förklaringsark eller info-knapp');

    // ================================================================ 6) Smal skärm: 320 px
    const narrow = await register(await newContext(browser, 320), 'Smal', 'smal-lektion@example.com');
    await narrow.p.goto(base + '/samlingar');
    await narrow.p.waitForSelector('[data-testid=gram-map]');
    ok(await noScroll(narrow.p), 'Samlingar med progressionskartan ryms på 320 px');
    await narrow.p.getByTestId('gram-toggle').click();
    await narrow.p.waitForSelector('[data-testid=coll-gram-imperfekt-konjunktiv]');
    ok(await noScroll(narrow.p), 'alla tolv spårkort ryms på 320 px');
    const smallNarrow = await narrow.p.evaluate(() => [...document.querySelectorAll('[data-testid=gram-map] .gmap-step, [data-testid=lesson-link]')].filter((b) => b.getBoundingClientRect().height < 44).length);
    ok(smallNarrow === 0, 'steg och Förklaring-knappar är minst 44 px höga på 320 px');
    for (const s of ['presens-konjunktiv', 'imperfekt-konjunktiv', 'ser-estar']) {
      await narrow.p.locator(`[data-testid=coll-gram-${s}] [data-testid=lesson-link]`).click();
      await narrow.p.waitForSelector('[data-testid=lesson-sheet]');
      ok(await sheetFits(narrow.p) && await noScroll(narrow.p), `förklaringen för ${s} ryms på 320 px`);
      const cut = await narrow.p.evaluate(() => [...document.querySelectorAll('[data-testid=lesson-sheet] *')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible').length);
      ok(cut === 0, `inget klipps i förklaringen för ${s} på 320 px`);
      await narrow.p.keyboard.press('Escape');
      await narrow.p.waitForFunction(() => !document.querySelector('[data-testid=lesson-sheet]'));
    }
    await narrow.p.goto(base + '/runda/choice?collection=gram-por-para');
    await narrow.p.waitForSelector('[data-testid=lesson-sheet]');
    ok(await sheetFits(narrow.p) && await noScroll(narrow.p), 'första rundan med förklaring ryms på 320 px');
    await narrow.p.getByTestId('lesson-cta').click();
    await narrow.p.waitForSelector('.option');
    const topbar = await narrow.p.evaluate(() => { const t = document.querySelector('.topbar'); return t.scrollWidth <= t.clientWidth + 1; });
    ok(topbar && await noScroll(narrow.p), 'rundans överkant med info-knappen ryms på 320 px');

    const errs = [...state.errors, ...narrow.state.errors];
    const cons = [...state.console, ...narrow.state.console];
    ok(errs.length === 0, `inga sidfel (${errs.join('; ')})`);
    ok(cons.length === 0, `inga konsolfel (${cons.join('; ')})`);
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
