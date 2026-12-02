// Så gick din vecka (E15-07, ADR 0018) i riktig Chromium mot mocken:
//  - länk från Statistik (Framsteg-kortet), tomt läge, veckoväljaren (den här, förra, veckan före) och adressen ?vecka=
//  - med data: dagar, svar och träffsäkerhet jämfört med veckan före (riktningen står i ord, pilen är dekoration), nya ord, täckning, streak, rekord,
//    prestationer, svagaste punkter och ett förslag som leder till en runda
//  - äldre veckor: ingen svagaste-punkter-sektion och inget förslag (de gäller nuläget); en vecka utan data är ett vänligt tomt läge
//  - fel vid hämtning ger ett felmeddelande med "Försök igen"; andra användare ser ingenting av mina data
//  - iOS-krav: tryckytor ≥ 44 px, ingen sidscroll på 390 och 320 px, VoiceOver-etiketter, rubriknivåer, ingen :hover, inga sidfel
// Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-week.cjs
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const root = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MOCK = 5486, WEB = 4486;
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
  const state = { errors: [] };
  p.on('pageerror', (e) => state.errors.push(e.message));
  await p.goto(base + '/logga-in');
  await p.getByRole('tab', { name: 'Skapa konto' }).click();
  await p.getByLabel('Visningsnamn').fill(name);
  await p.getByLabel('E-postadress').fill(email);
  await p.getByLabel('Lösenord').fill(PW);
  await p.getByRole('button', { name: 'Skapa konto' }).click();
  await p.waitForSelector('text=Starta runda');
  return { p, state, email };
}

const post = async (p, body) => (await (await fetch(`${mock}${p}`, { method: 'POST', body: JSON.stringify(body) })).json());
const noScroll = (p) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const textOf = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ').trim();
async function tooSmall(p, selector) {
  return p.evaluate((sel) => [...document.querySelectorAll(sel)].filter((b) => { const r = b.getBoundingClientRect(); return b.offsetParent !== null && (r.height < 43.5 || r.width < 43.5); }).map((b) => b.textContent.trim().slice(0, 30)), selector);
}

(async () => {
  start(process.execPath, ['dev-mock/server.mjs'], { PORT: String(MOCK), MOCK_PUBLIC_URL: base });
  start(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(WEB), '--strictPort', '--bypass-lock'], { API_TARGET: mock });
  await Promise.all([waitFor(`${mock}/healthz`), waitFor(base)]);
  const browser = await chromium.launch();
  try {
    // dagens plats i veckan (0 = måndag) avgör hur långt bak i veckan svar kan läggas
    const dayIndex = (new Date().getDay() + 6) % 7;

    // ================================================================ 1) Länk från Statistik och tomt läge
    const ctx = await newContext(browser);
    const user = await register(ctx, 'Veckan', 'veckan@example.com');
    const { p, state } = user;
    await p.goto(base + '/statistik?flik=framsteg');   // varv 6A: länken ligger i fliken Framsteg
    await p.waitForSelector('[data-testid=week-link]');
    const link = p.locator('[data-testid=week-link]');
    ok((await textOf(link)) === 'Så gick din vecka', 'Statistik har en länk "Så gick din vecka" (i Framsteg-kortet)');
    ok(await link.evaluate((a) => a.tagName === 'A' && a.getAttribute('href') === '/vecka'), 'länken är en riktig länk till /vecka');
    ok((await tooSmall(p, '[data-testid=week-link]')).length === 0, 'länken har tryckyta ≥ 44 px');
    await link.click();
    await p.waitForSelector('[data-testid=week-range]');
    ok(p.url().endsWith('/vecka'), 'länken öppnar /vecka');
    ok(await p.getByRole('heading', { level: 1, name: 'Så gick din vecka' }).isVisible(), 'sidan har en h1 "Så gick din vecka"');
    const range = await textOf(p.locator('[data-testid=week-range]'));
    ok(/^Den här veckan · \d+(–\d+)? \S+( – \d+ \S+)? \(pågår\)$/.test(range), `veckan står som datumintervall och att den pågår (${range})`);
    ok(await p.locator('[data-testid=week-empty]').isVisible(), 'utan svar visas ett tomt läge');
    ok((await textOf(p.locator('[data-testid=week-empty]'))).includes('inte övat den här veckan än'), 'tomt läge är vänligt och säger vad som händer');
    ok(await p.locator('[data-testid=week-empty] [role=status]').count() === 1, 'tomt läge är en status för skärmläsare');
    ok(await p.locator('[data-testid=week-suggestion]').isVisible(), 'förslaget finns även i tomt läge (pågående vecka)');
    ok((await textOf(p.locator('[data-testid=week-headline]'))) === 'Dags att börja, Veckan', 'varv 2B: rubriken hälsar vid förnamn ("Dags att börja, Veckan") i tomt läge');
    ok(await p.locator('[data-testid=week-answers]').count() === 0, 'inga siffror visas i tomt läge');
    ok(await p.locator('[data-testid=week-offset-0]').getAttribute('aria-pressed') === 'true', 'den här veckan är vald (aria-pressed)');

    // ================================================================ 2) Data: den här veckan och veckan före
    // Den här veckan: 12 grammatiksvar (3 rätt) + 12 fel av klassen accent, alla idag. Veckan före: 8 rätta svar.
    await post('/__mock/grammar', { email: user.email, tag: 'preteritum', answers: 12, correct: 3, daysAgo: 0 });
    await post('/__mock/errors', { email: user.email, errors: [{ kind: 'accent', clozeId: 1, given: 'esta', count: 12 }] });
    await post('/__mock/grammar', { email: user.email, tag: 'imperfekt', answers: 8, correct: 8, daysAgo: dayIndex + 2 });
    await post('/__mock/game', { email: user.email, weekNewWords: 3, weekNewWordSamples: ['comer', 'hablar', 'vivir'], weekCoverageChange: 0.43, weekRecord: true });
    await p.goto(base + '/vecka');
    await p.waitForSelector('[data-testid=week-answers]');
    ok(await p.locator('[data-testid=week-empty]').count() === 0, 'tomt läge borta när det finns svar');
    ok((await textOf(p.locator('[data-testid=week-headline]'))) === 'Ett steg i taget, Veckan', 'varv 2B: rubriken säger hur veckan gick (1 av 4 dagar)');
    ok((await textOf(p.locator('[data-testid=week-played]'))) === '1 av 4 dagar', 'dagar du övat står som text: "1 av 4 dagar"');
    const dots = await p.locator('[data-testid=week-days] [role=img]').getAttribute('aria-label');
    ok(/^Måndag: .*Söndag: /.test(dots) && dots.includes('spelad'), 'veckans prickar är en bild med hela veckan som text (VoiceOver)');
    ok((await textOf(p.locator('[data-testid=week-goal]'))).includes('kvar till veckomålet') || (await textOf(p.locator('[data-testid=week-goal]'))).includes('nåddes inte'), 'text om veckomålet (inte bara prickar)');

    ok((await textOf(p.locator('[data-testid=week-answers] .wk-val'))) === '24', 'antal svar: 24');
    const ad = await textOf(p.locator('[data-testid=week-answers-delta]'));
    ok(ad === '↑ 16 fler än förra veckan', `svarsjämförelsen står i ord med pil som dekoration (${ad})`);
    ok(await p.locator('[data-testid=week-answers-delta] [aria-hidden=true]').innerText() === '↑', 'pilen är aria-hidden: orden bär betydelsen');
    ok((await textOf(p.locator('[data-testid=week-accuracy] .wk-val'))) === '13 %', 'träffsäkerhet: 3 av 24 = 13 %');
    const acd = await textOf(p.locator('[data-testid=week-accuracy-delta]'));
    ok(acd === '↓ 87 procentenheter ner från förra veckan (100 %)', `träffsäkerhetens jämförelse går ner och står i procentenheter (${acd})`);
    ok(await p.locator('[data-testid=week-accuracy-delta]').getAttribute('data-dir') === 'down', 'riktningen finns också som data-attribut (ner)');

    ok((await textOf(p.locator('[data-testid=week-words] .wk-val'))) === '3 nya ord', 'nya ord: 3');
    const chips = await p.locator('[data-testid=week-word-samples] .chip').allInnerTexts();
    ok(chips.join(',') === 'comer,hablar,vivir', `exempel på nya ord visas (${chips.join(',')})`);
    ok(await p.locator('[data-testid=week-word-samples] .chip').first().getAttribute('lang') === 'es', 'orden är märkta lang="es"');
    ok((await textOf(p.locator('[data-testid=week-coverage] .wk-val'))) === '+0,4 procentenheter av vanlig text', 'täckningsändring i procentenheter av vanlig text (decimalkomma)');

    ok((await textOf(p.locator('[data-testid=week-streak]'))) === 'Streak nu: 12 dagar', 'streak nu');
    ok((await textOf(p.locator('[data-testid=week-best]'))).includes('Din längsta streak: 12 dagar.'), 'längsta streak står i text');
    ok(await p.locator('[data-testid=week-record]').isVisible(), 'rekord markeras med text ("Nytt rekord")');
    ok(await p.locator('[data-testid=week-ach-first-correct]').isVisible(), 'prestationen som tjänades i veckan listas (Första steget)');
    ok((await textOf(p.locator('[data-testid=week-achievements]'))).includes('Uppnådd'), 'prestationen har datum som text');

    ok((await textOf(p.locator('[data-testid=week-weak-grammar]'))).includes('Pretérito indefinido: 25 % rätt de senaste 30 dagarna'), 'svagaste grammatikpunkten just nu');
    ok((await textOf(p.locator('[data-testid=week-weak-error]'))).includes('Accent: 12 av 12 fel (100 %)'), 'vanligaste felet just nu');
    const sug = await textOf(p.locator('[data-testid=week-suggestion-text]'));
    ok(/dag/.test(sug), `förslaget är en mening om dagar (${sug})`);
    ok(await p.locator('[data-testid=week-suggestion] h2').innerText() === 'Förslag', 'förslaget har en h2');
    ok(await p.locator('[data-testid=week-how]').evaluate((d) => !d.open), '"Så räknar vi" är hopfälld från början');
    await p.locator('[data-testid=week-how] summary').click();
    ok((await textOf(p.locator('[data-testid=week-how]'))).includes('måndag till söndag i den tidszon du valt'), '"Så räknar vi" förklarar veckogränsen och tidszonen');

    // förslaget leder till en runda
    await p.locator('[data-testid=week-suggestion-go]').click();
    await p.waitForSelector('#answer, .option');
    ok(/\/runda\//.test(p.url()), `förslagets knapp startar en runda (${p.url().replace(base, '')})`);

    // ================================================================ 3) Äldre veckor och adressen
    await p.goto(base + '/vecka');
    await p.waitForSelector('[data-testid=week-answers]');
    await p.locator('[data-testid=week-offset-0]').click();
    await p.locator('[data-testid=week-offset--1]').click();
    await p.waitForFunction(() => /Förra veckan/.test(document.querySelector('[data-testid=week-range]')?.textContent ?? ''));
    ok(p.url().endsWith('/vecka?vecka=-1'), `valet ligger i adressen (${p.url().replace(base, '')})`);
    ok(await p.locator('[data-testid=week-offset--1]').getAttribute('aria-pressed') === 'true' && await p.locator('[data-testid=week-offset-0]').getAttribute('aria-pressed') === 'false', 'förra veckan är vald, den här inte');
    ok(!(await textOf(p.locator('[data-testid=week-range]'))).includes('(pågår)'), 'en avslutad vecka säger inte "pågår"');
    ok((await textOf(p.locator('[data-testid=week-answers] .wk-val'))) === '8', 'förra veckan: 8 svar');
    ok((await textOf(p.locator('[data-testid=week-answers-delta]'))) === '↑ 8 fler än veckan före', 'jämförelsen heter "veckan före" för en äldre vecka');
    ok((await textOf(p.locator('[data-testid=week-accuracy] .wk-val'))) === '100 %', 'förra veckans träffsäkerhet: 100 %');
    ok((await textOf(p.locator('[data-testid=week-accuracy-delta]'))).startsWith('Inget att jämföra med'), 'ingen jämförelse när veckan före saknar siffra (ärligt, inget påhittat)');
    ok(await p.locator('[data-testid=week-suggestion]').count() === 0, 'ingen förslagssektion för en äldre vecka');
    ok(await p.locator('[data-testid=week-weak]').count() === 0, 'inga svagaste punkter för en äldre vecka (de gäller nuläget)');
    ok(await p.locator('[data-testid=week-coverage]').count() === 1 && (await textOf(p.locator('[data-testid=week-coverage] .wk-val'))) === 'ingen förändring', 'täckning visas som "ingen förändring" när inget nytt lärts');
    await p.reload();
    await p.waitForSelector('[data-testid=week-answers]');
    ok(await p.locator('[data-testid=week-offset--1]').getAttribute('aria-pressed') === 'true', 'valet överlever en omladdning (adressen)');

    await p.locator('[data-testid=week-offset--2]').click();
    await p.waitForSelector('[data-testid=week-empty]');
    ok((await textOf(p.locator('[data-testid=week-empty]'))).includes('Du övade inte den veckan'), 'en vecka utan svar får ett vänligt tomt läge');
    ok(await p.locator('[data-testid=week-suggestion]').count() === 0, 'och inget förslag');
    await p.goto(base + '/vecka?vecka=9');
    await p.waitForSelector('[data-testid=week-answers]');
    ok(await p.locator('[data-testid=week-offset-0]').getAttribute('aria-pressed') === 'true', 'ett ogiltigt ?vecka= faller tillbaka på den här veckan');

    // ================================================================ 4) Fel vid hämtning
    await p.route('**/api/v1/stats/week**', (r) => r.abort());
    await p.goto(base + '/vecka');
    await p.waitForSelector('text=Kunde inte hämta veckan');
    ok(await p.getByRole('button', { name: /försök igen/i }).isVisible(), 'misslyckad hämtning ger ett felmeddelande med "Försök igen"');
    await p.unroute('**/api/v1/stats/week**');
    await p.getByRole('button', { name: /försök igen/i }).click();
    await p.waitForSelector('[data-testid=week-answers]');
    ok(true, '"Försök igen" hämtar veckan');

    // ================================================================ 5) iOS-krav och tillgänglighet (390 px)
    await p.goto(base + '/vecka');
    await p.waitForSelector('[data-testid=week-answers]');
    await p.locator('[data-testid=week-how] summary').click();
    ok((await tooSmall(p, 'main button, main summary, main a')).length === 0, `alla knappar, länkar och sammanfattningar har tryckyta ≥ 44 px (${(await tooSmall(p, 'main button, main summary, main a')).join(', ')})`);
    ok(await noScroll(p), 'ingen sidscroll på 390 px');
    ok(await p.locator('[data-testid=week-offsets]').getAttribute('aria-label') === 'Välj vecka', 'veckoväljaren är en namngiven grupp');
    ok(await p.evaluate(() => document.querySelectorAll('main h1').length === 1 && [...document.querySelectorAll('main section')].every((s) => s.querySelector(':scope > h2'))), 'en h1 och en h2 i varje sektion');
    ok(await p.evaluate(() => [...document.querySelectorAll('main section[aria-labelledby]')].every((s) => document.getElementById(s.getAttribute('aria-labelledby')))), 'sektionerna är namngivna av sina rubriker');
    ok(await p.evaluate(() => !document.querySelector('main [title], main [onmouseover]')), 'inga hover-beroende element (title/onmouseover)');
    ok(await p.evaluate(() => [...document.querySelectorAll('main svg')].every((s) => s.getAttribute('aria-hidden') === 'true' || s.closest('[aria-hidden=true]'))), 'ikoner är dekor (aria-hidden)');
    const hover = await p.evaluate(() => [...document.styleSheets].flatMap((s) => { try { return [...s.cssRules]; } catch { return []; } }).filter((r) => /wk-/.test(r.cssText) && /:hover/.test(r.cssText)).length);
    ok(hover === 0, 'ingen :hover i veckorapportens CSS');
    ok(await p.evaluate(() => getComputedStyle(document.querySelector('.page')).paddingTop !== '0px'), 'safe area ärvs från sidan (padding överst)');

    // ================================================================ 6) Andra användare ser inget
    const other = await register(await newContext(browser), 'Annan', 'annan-vecka@example.com');
    await other.p.goto(base + '/vecka');
    await other.p.waitForSelector('[data-testid=week-empty]');
    ok(await other.p.locator('[data-testid=week-answers]').count() === 0 && await other.p.locator('[data-testid=week-ach-first-correct]').count() === 0, 'en annan användare ser inget av mina svar eller prestationer');
    await other.p.goto(base + '/vecka?vecka=-1');
    await other.p.waitForSelector('[data-testid=week-empty]');
    ok(await other.p.locator('[data-testid=week-answers]').count() === 0, 'och inte heller förra veckan');

    // ================================================================ 7) Smal skärm (320 px)
    const narrow = await register(await newContext(browser, 320), 'Smal', 'smal-vecka@example.com');
    await post('/__mock/grammar', { email: narrow.email, tag: 'preteritum', answers: 12, correct: 3, daysAgo: 0 });
    await post('/__mock/errors', { email: narrow.email, errors: [{ kind: 'accent', clozeId: 1, given: 'esta', count: 12 }] });
    await post('/__mock/game', { email: narrow.email, weekNewWords: 12, weekNewWordSamples: ['comer', 'hablar', 'vivir', 'caminar', 'levantarme', 'trabajar', 'aprender', 'necesitar'], weekCoverageChange: -0.2, weekRecord: true });
    await narrow.p.goto(base + '/vecka');
    await narrow.p.waitForSelector('[data-testid=week-answers]');
    await narrow.p.locator('[data-testid=week-how] summary').click();
    ok(await noScroll(narrow.p), 'hela rapporten ryms på 320 px utan sidscroll');
    ok((await tooSmall(narrow.p, 'main button, main summary, main a')).length === 0, 'tryckytor ≥ 44 px även på 320 px');
    ok((await textOf(narrow.p.locator('[data-testid=week-coverage] .wk-val'))) === '−0,2 procentenheter av vanlig text', 'negativ täckningsändring skrivs med riktigt minustecken och ord');
    const w = await narrow.p.locator('[data-testid=week-offsets] button').evaluateAll((bs) => bs.map((b) => b.scrollWidth <= b.clientWidth + 1));
    ok(w.every(Boolean), 'veckoväljarens knappar rymmer sin text på 320 px');
    await narrow.p.locator('[data-testid=week-offset--1]').click();
    ok(await noScroll(narrow.p), 'ingen sidscroll efter byte av vecka på 320 px');

    const pageErrors = [...state.errors, ...other.state.errors, ...narrow.state.errors];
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
