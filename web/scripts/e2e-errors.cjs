// Dina vanligaste fel (ADR 0015) i riktig Chromium mot mocken:
//  - tomt läge i Statistik förklarar kravet på 10 fel och att gamla svar inte räknas; riktiga svar klassificeras och räknas
//  - med fel loggade: högst fem klasser med text och tal (inte bara stapel), exempel i fällbart läge (högst tre), 30/90 dagar
//  - "Träna det här" startar en runda via /session?errorKind=… med just de luckorna (Skriv för accent/stavfel, annars användarens läge)
//  - tom felträning, andra användares data syns inte
//  - iOS-krav: tryckytor ≥ 44 px, ingen sidscroll på 390 och 320 px, VoiceOver-etiketter, landmärke och rubriknivåer, inga sidfel
// Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-errors.cjs
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const root = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MOCK = 5470, WEB = 4470;
const base = `http://127.0.0.1:${WEB}`;
const mock = `http://127.0.0.1:${MOCK}`;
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

async function newContext(browser, width = 390) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, serviceWorkers: 'block' });
  await ctx.addInitScript(() => { if (!localStorage.getItem('hueco.settings')) localStorage.setItem('hueco.settings', JSON.stringify({ theme: 'dark' })); });
  ctx.setDefaultTimeout(8000);
  return ctx;
}

async function register(ctx, name, email) {
  const p = await ctx.newPage();
  const state = { cards: [], sessions: [], replies: [], errors: [] };
  p.on('pageerror', (e) => state.errors.push(e.message));
  p.on('response', async (r) => {
    const u = r.url();
    if (/\/api\/v1\/reviews$/.test(u) && r.request().method() === 'POST') state.replies.push(await r.json().catch(() => null));
    if (/\/api\/v1\/session\?/.test(u) && r.status() === 200) {
      state.sessions.push(u);
      try { const j = JSON.parse(await r.text()); state.cards = j.cards; } catch { /* ignorera */ }
    }
  });
  await p.goto(base + '/logga-in');
  await p.getByRole('tab', { name: 'Skapa konto' }).click();
  await p.getByLabel('Visningsnamn').fill(name);
  await p.getByLabel('E-postadress').fill(email);
  await p.getByLabel('Lösenord').fill(PW);
  await p.getByRole('button', { name: 'Skapa konto' }).click();
  await p.waitForSelector('text=Starta runda');
  return { p, state, email };
}

async function seed(email, errors) {
  const r = await fetch(`${mock}/__mock/errors`, { method: 'POST', body: JSON.stringify({ email, errors }) });
  return (await r.json()).logged;
}

const noScroll = (p) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const textOf = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ').trim();
async function tooSmall(p, selector) {
  return p.evaluate((sel) => [...document.querySelectorAll(sel)].filter((b) => { const r = b.getBoundingClientRect(); return b.offsetParent !== null && (r.height < 43.5 || r.width < 43.5); }).map((b) => b.textContent.trim().slice(0, 30)), selector);
}
async function answerTyped({ p, state }, text) {
  const n = state.replies.length + 1;
  await p.locator('#answer').fill(text);
  await p.getByRole('button', { name: 'Svara' }).click();
  await p.waitForSelector('.banner');
  for (let i = 0; i < 80 && state.replies.length < n; i++) await sleep(50);
  return state.replies[n - 1];
}

(async () => {
  start(process.execPath, ['dev-mock/server.mjs'], { PORT: String(MOCK), MOCK_PUBLIC_URL: base });
  start(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(WEB), '--strictPort', '--bypass-lock'], { API_TARGET: mock });
  await Promise.all([waitFor(`${mock}/healthz`), waitFor(base)]);
  const browser = await chromium.launch();
  try {
    const ctx = await newContext(browser);
    const user = await register(ctx, 'Felen', 'felen@example.com');
    const { p, state } = user;

    // ================================================================ 1) Tomt läge
    await p.goto(base + '/statistik?flik=svagheter');
    await p.waitForSelector('[data-testid=errors-card]');
    ok(await p.getByRole('heading', { level: 2, name: 'Dina vanligaste fel' }).isVisible(), 'Statistik har en h2 "Dina vanligaste fel"');
    const empty = await textOf(p.locator('[data-testid=errors-empty]'));
    ok(empty.includes('minst 10 fel') && empty.includes('30 dagarna'), `tomt läge förklarar gränsen (${empty.slice(0, 70)}…)`);
    ok(empty.includes('Inga fel har räknats än') && empty.includes('före den här funktionen'), 'tomt läge säger att inget räknats och att gamla svar inte räknas');
    ok(await p.locator('[data-testid=errors-empty]').getAttribute('role') === 'status', 'tomt läge är en status för skärmläsare');
    ok(await p.locator('[data-testid=errors-card] li').count() === 0 && await p.locator('[data-testid^=train-err-]').count() === 0, 'inga klasser och ingen träningsknapp före 10 fel');
    ok(await p.locator('[data-testid=err-days-30]').getAttribute('aria-pressed') === 'true' && await p.locator('[data-testid=err-days-90]').getAttribute('aria-pressed') === 'false', '30 dagar är valt, 90 dagar inte (aria-pressed)');
    await p.locator('[data-testid=err-days-90]').click();
    await p.waitForFunction(() => document.querySelector('[data-testid=errors-empty]')?.textContent?.includes('90 dagarna'));
    ok(true, 'tomt läge följer vald period (90 dagar)');
    await p.locator('[data-testid=err-days-30]').click();

    // ================================================================ 2) Riktiga svar klassificeras och räknas
    await p.goto(base + '/runda/type');
    await p.waitForSelector('#answer');
    const r1 = await answerTyped(user, 'xyzzyqq');
    ok(r1.verdict === 'wrong', `ett helt fel svar är wrong (${r1.verdict})`);
    await sleep(400); await p.keyboard.press('Enter');
    await p.waitForSelector('#answer');
    const card2 = state.cards[1];
    const plain = card2.answer.normalize('NFD').replace(/\p{M}/gu, '');
    const r2 = await answerTyped(user, plain === card2.answer ? card2.answer + card2.answer.at(-1) : plain);
    ok(['accent', 'almost'].includes(r2.verdict), `saknad accent eller extra bokstav är accent/almost (${r2.verdict})`);
    await p.goto(base + '/statistik?flik=svagheter');
    await p.waitForSelector('[data-testid=errors-empty]');
    ok((await textOf(p.locator('[data-testid=errors-empty]'))).includes('Hittills 2 fel'), 'två riktiga fel räknas ("Hittills 2 fel")');

    // ================================================================ 3) Tio fel: klasser, text och tal, exempel (ett eget konto så att räkningen är exakt)
    const seeded = await register(await newContext(browser), 'Seedad', 'seedad-fel@example.com');
    const p2 = seeded.p, state2 = seeded.state;
    const logged = await seed(seeded.email, [
      { kind: 'accent', clozeId: 1, given: 'esta', count: 4 }, { kind: 'accent', clozeId: 7, given: 'frio', count: 1 }, { kind: 'accent', clozeId: 16, given: 'compre', count: 1 }, { kind: 'accent', clozeId: 19, given: 'manana', count: 1 },
      { kind: 'typo', clozeId: 5, given: 'trabajaa', count: 2 }, { kind: 'wrong', clozeId: 11, given: 'xyzzy', count: 1 },
      { kind: 'other-word', clozeId: 8, given: 'libro', count: 1 }, { kind: 'tense', clozeId: 9, given: 'iban', count: 1 }, { kind: 'inflection', clozeId: 10, given: 'suelen', count: 1 },
      { kind: 'person', clozeId: 6, given: 'vivo', count: 1, daysAgo: 60 }
    ]);
    ok(logged === 14, `felen loggades (${logged})`);
    await p2.goto(base + '/statistik?flik=svagheter');
    await p2.waitForSelector('[data-testid=err-accent]');
    ok(await p2.locator('[data-testid=errors-empty]').count() === 0, 'tomt läge borta när gränsen nåtts');
    const kinds = await p2.locator('[data-testid=errors-card] > ul > li').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
    ok(kinds.length === 3, `tre klasser visas direkt (${kinds.join(', ')})`);
    await p2.locator('[data-testid=errors-toggle]').click();   // varv 2B: resten fälls ut med "Visa fler typer"
    const kinds5 = await p2.locator('[data-testid=errors-card] > ul > li').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
    ok(kinds5.length === 5, `högst fem klasser visas efter "Visa fler typer" (${kinds5.join(', ')})`);
    await p2.locator('[data-testid=errors-toggle]').click();
    ok(kinds[0] === 'err-accent' && kinds[1] === 'err-typo', 'flest fel först: accent, sedan stavfel');
    ok(await p2.locator('[data-testid=err-person]').count() === 0, 'felet från 60 dagar sedan syns inte i 30 dagar');
    const total = await textOf(p2.locator('[data-testid=errors-total]'));
    ok(total.startsWith('13 fel de senaste 30 dagarna'), `totalen står i text (${total})`);
    const acc = await textOf(p2.locator('[data-testid=err-accent] [data-testid=err-summary]'));
    ok(/^\d+ fel · \d+ % av dina fel$/.test(acc), `antal och andel som text, inte bara stapel (${acc})`);
    ok(await p2.locator('[data-testid=err-accent] .bar').getAttribute('aria-hidden') === 'true', 'stapeln är dekor (aria-hidden): siffrorna bärs av texten');
    ok(await p2.locator('[data-testid=err-accent] h3').innerText() === 'Accent', 'klassens namn är en h3');

    // exempel: fällbart, stängt från början, högst tre, en per lucka
    const det = p2.locator('[data-testid=err-examples-accent]');
    ok(await det.evaluate((d) => !d.open), 'exemplen är hopfällda från början');
    await det.locator('summary').click();
    ok(await det.evaluate((d) => d.open), 'exemplen fälls ut med ett tryck');
    ok((await textOf(p2.locator('[data-testid=err-accent]'))).includes('saknas eller är fel'), 'klassen har en förklaring (i det fällbara avsnittet)');
    const ex = await det.locator('ul > li').allInnerTexts();
    ok(ex.length === 3, `högst tre exempel per klass (${ex.length})`);
    ok(ex.some((t) => /Du skrev\s+(esta|frio|compre|manana),\s+rätt är\s+(está|frío|compré|mañana)/.test(t)) && ex.every((t) => t.includes('___')), `exemplen visar meningen med lucka, svar och facit (${ex[0].replace(/\s+/g, ' ')})`);
    ok(await det.locator('[lang=es]').count() >= 3, 'spanska delar är märkta lang="es"');
    await det.locator('summary').click();

    // 90 dagar tar med det gamla felet
    await p2.locator('[data-testid=err-days-90]').click();
    await p2.waitForSelector('[data-testid=errors-total]:has-text("90 dagarna")');
    ok((await textOf(p2.locator('[data-testid=errors-total]'))).startsWith('14 fel'), '90 dagar räknar även felet från 60 dagar sedan (14)');
    ok(await p2.locator('[data-testid=err-days-90]').getAttribute('aria-pressed') === 'true', '90 dagar markeras som valt');
    await p2.locator('[data-testid=err-days-30]').click();
    await p2.waitForSelector('[data-testid=errors-total]:has-text("30 dagarna")');

    // ================================================================ 4) Träna det här
    // Accent startar i Skriv (Flerval visar rätt stavning) och hämtar just accentluckorna.
    state2.sessions.length = 0;
    await p2.locator('[data-testid=train-err-accent]').click();
    await p2.waitForSelector('#answer');
    ok(/\/runda\/type\?errorKind=accent$/.test(p2.url()), `accent startar i Skriv med ?errorKind=accent (${p2.url().replace(base, '')})`);
    ok(state2.sessions.some((u) => u.includes('errorKind=accent') && !u.includes('collection=') && !u.includes('focus=')), 'rundan hämtas med errorKind=accent och inga andra filter');
    const ids = state2.cards.map((c) => c.clozeId);
    ok(ids.length === 4 && ids.every((i) => [1, 7, 16, 19].includes(i)), `bara luckorna där accentfelet gjorts (${ids.join(', ')})`);
    ok(ids[0] === 1, 'luckan med flest accentfel först');
    // Hemskärmen/Round: svara rätt på första kortet tills klart, och se "Mer träning på det här"
    for (let i = 0; i < ids.length; i++) {
      await answerTyped(seeded, state2.cards[i].answer);
      await sleep(400); await p2.keyboard.press('Enter');
      if (i < ids.length - 1) await p2.waitForSelector('#answer');
    }
    await p2.waitForSelector('text=Bra jobbat!');
    ok((await textOf(p2.locator('.done-actions'))).includes('Mer träning på det här'), 'slutet av rundan erbjuder "Mer träning på det här"');
    ok((await textOf(p2.locator('p:has-text("Träna dina vanligaste fel")').first())).includes('kort i rundan'), 'sammanfattningen säger att det var felträning');

    // Böjning/ord följer användarens läge (Flerval): klassen tense
    await p2.goto(base + '/statistik?flik=svagheter');
    await p2.waitForSelector('[data-testid=err-accent]');
    ok(await p2.locator('[data-testid=train-err-wrong]').count() === 0, 'klassen utanför topp fem (helt fel) har ingen knapp');
    const typoTrain = p2.locator('[data-testid=train-err-typo]');
    await typoTrain.click();
    await p2.waitForSelector('#answer');
    ok(/\/runda\/type\?errorKind=typo$/.test(p2.url()), 'stavfel startar också i Skriv');
    await p2.goto(base + '/statistik?flik=svagheter');
    await p2.waitForSelector('[data-testid=err-accent]');
    await p2.locator('[data-testid=errors-toggle]').click();
    await p2.waitForSelector('[data-testid=err-other-word]');
    await p2.locator('[data-testid=train-err-other-word]').click();
    await p2.waitForSelector('.option');
    ok(/\/runda\/choice\?errorKind=other-word$/.test(p2.url()), `annat ord följer användarens läge, Flerval (${p2.url().replace(base, '')})`);

    // En runda utan luckor: tomt läge med förklaring, ingen krasch
    await p2.goto(base + '/runda/type?errorKind=ser-estar');
    await p2.waitForSelector('text=Inget att träna just nu');
    ok((await textOf(p2.locator('.center'))).includes('de senaste 90 dagarna'), 'felträning utan luckor förklarar varför rundan är tom');
    await p2.goto(base + '/runda/type?errorKind=%3Cscript%3E');
    await p2.waitForSelector('.option, #answer, .center');
    await sleep(300);
    ok(!state2.sessions.at(-1)?.includes('errorKind'), 'ett ogiltigt errorKind i adressen skickas aldrig till servern');

    // ================================================================ 5) iOS-krav och tillgänglighet (390 px)
    await p2.goto(base + '/statistik?flik=svagheter');
    await p2.waitForSelector('[data-testid=err-accent]');
    const small = await tooSmall(p2, '[data-testid=errors-card] button, [data-testid=errors-card] summary');
    ok(small.length === 0, `alla knappar och sammanfattningar har tryckyta ≥ 44 px (${small.join(', ')})`);
    ok(await noScroll(p2), 'ingen sidscroll på 390 px');
    ok(await p2.locator('[data-testid=errors-card]').getAttribute('aria-labelledby') === 'err-h', 'sektionen är namngiven av sin rubrik');
    ok(await p2.locator('[data-testid=train-err-accent]').getAttribute('aria-label') === 'Träna det här: Accent', 'träningsknappen har VoiceOver-etikett med klassens namn');
    ok(await p2.locator('[data-testid=errors-card] [role=group]').getAttribute('aria-label') === 'Period', 'periodvalet är en namngiven grupp');
    ok(await p2.evaluate(() => !document.querySelector('[data-testid=errors-card]').querySelector('[title], [onmouseover]')), 'inga hover-beroende element (title/onmouseover)');
    const hover = await p2.evaluate(() => [...document.styleSheets].flatMap((s) => { try { return [...s.cssRules]; } catch { return []; } }).filter((r) => /err-/.test(r.cssText) && /:hover/.test(r.cssText)).length);
    ok(hover === 0, 'ingen :hover i felavsnittets CSS');

    // ================================================================ 6) Andra användare ser inget
    const other = await register(await newContext(browser), 'Annan', 'annan-fel@example.com');
    await other.p.goto(base + '/statistik?flik=svagheter');
    await other.p.waitForSelector('[data-testid=errors-empty]');
    ok((await textOf(other.p.locator('[data-testid=errors-empty]'))).includes('Inga fel har räknats än'), 'en annan användare ser inga fel');
    ok(await other.p.locator('[data-testid=errors-card] li').count() === 0, 'och inga klasser eller exempel');
    await other.p.goto(base + '/runda/type?errorKind=accent');
    await other.p.waitForSelector('text=Inget att träna just nu');
    ok(true, 'en annan användare kan inte träna på mina fel (tom runda)');

    // ================================================================ 7) Smal skärm (320 px)
    const narrow = await newContext(browser, 320);
    const nu = await register(narrow, 'Smal', 'smal-fel@example.com');
    await seed(nu.email, [{ kind: 'accent', clozeId: 1, given: 'esta', count: 5 }, { kind: 'typo', clozeId: 5, given: 'trabajaa', count: 3 }, { kind: 'tense', clozeId: 9, given: 'iban', count: 2 }]);
    await nu.p.goto(base + '/statistik?flik=svagheter');
    await nu.p.waitForSelector('[data-testid=err-accent]');
    await nu.p.locator('[data-testid=err-examples-accent] summary').click();
    ok(await noScroll(nu.p), 'felavsnittet med utfällda exempel ryms på 320 px');
    const small320 = await tooSmall(nu.p, '[data-testid=errors-card] button, [data-testid=errors-card] summary');
    ok(small320.length === 0, `tryckytor ≥ 44 px även på 320 px (${small320.join(', ')})`);
    await nu.p.locator('[data-testid=err-days-90]').click();
    ok(await noScroll(nu.p), 'ingen sidscroll efter periodbyte på 320 px');
    const pageErrors = [...state.errors, ...state2.errors, ...other.state.errors, ...nu.state.errors];
    ok(pageErrors.length === 0, `inga sidfel (${pageErrors.join('; ')})`);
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
