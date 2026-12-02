// Spelkänsla (E6) i riktig Chromium mot mocken: Hem visar streak, streakskydd, nivå och veckoprickar; en runda ger en sammanfattning med
// träffsäkerhet, poäng, nivåframsteg, streak och dagens mål; en ny prestation firas en gång och minns efter omladdning; streakskyddsnotisen;
// nivåbarens animation respekterar prefers-reduced-motion; veckomålet kan ändras; tillgänglighet (etiketter, tryckytor, ingen horisontell scroll).
// Startar själv ett mock-/preview-par (portar 5390/4390). Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-game.cjs
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const root = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MOCK = 5390, WEB = 4390;
const base = `http://127.0.0.1:${WEB}`;
const api = `http://127.0.0.1:${MOCK}/api/v1`;
const mockBase = `http://127.0.0.1:${MOCK}`;
const PW = 'ett-langt-losenord';

const children = [];
function start(args, env) { const c = spawn(process.execPath, args, { cwd: root, env: { ...process.env, ...env }, stdio: 'ignore' }); children.push(c); }
async function waitFor(url, ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { if ((await fetch(url)).status < 500) return; } catch { /* inte uppe än */ } await sleep(150); }
  throw new Error(`startade inte: ${url}`);
}
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'OK  ' : 'FEL '} ${msg}`); if (!cond) failures++; };
let uid = 0;
const isoDay = (daysAgo) => new Date(Date.now() - daysAgo * 864e5).toISOString().slice(0, 10);

(async () => {
  start(['dev-mock/server.mjs'], { PORT: String(MOCK), MOCK_PUBLIC_URL: base });
  start(['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(WEB), '--strictPort', '--bypass-lock'], { API_TARGET: mockBase });
  await Promise.all([waitFor(`${mockBase}/healthz`), waitFor(base)]);

  // Facit (översättning -> rätt ord) ur mocken med ett eget konto, så att testet kan svara rätt.
  const helper = await (await fetch(`${api}/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'game-facit@example.com', password: PW, displayName: 'Facit' }) })).json();
  const facit = new Map();
  const r0 = await (await fetch(`${api}/session?mode=type&size=50`, { headers: { Authorization: `Bearer ${helper.accessToken}` } })).json();
  for (const c of r0.cards) facit.set(c.translation, c.answer);

  const browser = await chromium.launch();
  const errors = [];

  async function newPage({ w = 375, h = 667, theme = 'dark', reducedMotion = 'no-preference' } = {}) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, serviceWorkers: 'block', colorScheme: theme, reducedMotion, hasTouch: true, isMobile: true });
    await ctx.addInitScript(([t]) => { if (!localStorage.getItem('hueco.settings')) localStorage.setItem('hueco.settings', JSON.stringify({ theme: t, sound: false })); }, [theme]);
    ctx.setDefaultTimeout(8000);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
    return { ctx, p };
  }
  /** `settle`: bekräfta e-posten och hoppa över placeringstestet, så att Hem ser ut som för en etablerad användare (annars är det trångt av förstagångsflödet). */
  async function register(p, game, settle = false) {
    const email = `game${++uid}-${Date.now()}@example.com`;
    await p.goto(base + '/logga-in');
    await p.getByRole('tab', { name: 'Skapa konto' }).click();
    await p.getByLabel('Visningsnamn').fill('Tobias');
    await p.getByLabel('E-postadress').fill(email);
    await p.getByLabel('Lösenord').fill(PW);
    await p.getByRole('button', { name: 'Skapa konto' }).click();
    await p.waitForSelector('text=Starta runda');
    if (game) {
      const r = await fetch(`${mockBase}/__mock/game`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, ...game }) });
      if (!r.ok) throw new Error('kunde inte sätta spelläge');
      await p.reload();
      await p.waitForSelector('text=Starta runda');
    }
    if (settle) {
      const mail = (await (await fetch(`${mockBase}/__mock/mails?to=${encodeURIComponent(email)}`)).json()).filter((m) => m.purpose === 'verify-email').at(-1);
      await fetch(`${api}/auth/verify-email`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: mail.token }) });
      await p.reload();
      await p.waitForSelector('text=Starta runda');
    }
    return email;
  }
  /** Spelar en runda i Skriv och svarar rätt (eller fel) på alla kort. Slutar på sammanfattningen. */
  async function playRound(p, correct = true) {
    await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('hueco.round.')).forEach((k) => localStorage.removeItem(k)));
    await p.goto(base + '/runda/type');
    for (let i = 0; i < 10; i++) {
      await p.waitForSelector('#answer');
      const tr = (await p.locator('.translation').first().innerText()).trim();
      await p.fill('#answer', correct ? (facit.get(tr) ?? 'xyzzy') : 'xyzzy');
      await p.press('#answer', 'Enter');
      await p.waitForSelector('.banner');
      await sleep(400);   // Enter-lyssnaren i feedbackvyn aktiveras först efter 300 ms
      await p.locator('.sticky-next button').click();
    }
    await p.waitForSelector('[data-testid=round-reward]');
  }
  /** GAME_SHOTS=<katalog> sparar skärmdumpar (för granskning, inte en del av kontrollerna). */
  const shot = (p, name, fullPage = false) => (process.env.GAME_SHOTS ? p.screenshot({ path: `${process.env.GAME_SHOTS}/${name}.png`, fullPage }) : undefined);
  const hScroll = (p) => p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
  const text = (p, id) => p.getByTestId(id).innerText().then((t) => t.replace(/\s+/g, ' ').trim());

  // ================================================================ 1) Hem: streak, streakskydd, nivå, vecka
  {
    const { ctx, p } = await newPage();
    await register(p, null, true);
    await p.waitForSelector('[data-testid=game-strip]');
    ok(/12 dagar/.test(await text(p, 'streak')), 'Hem visar streaken (12 dagar)');
    ok((await text(p, 'shields')) === 'Streakskydd: 1', 'Hem visar "Streakskydd: 1"');
    ok((await text(p, 'level-summary')) === 'Nivå 14 · Samtalspartner', `Hem visar nivå och namn (${await text(p, 'level-summary')})`);
    ok(/^\d+ av 4 dagar denna vecka$/.test(await text(p, 'week-summary')), `Hem visar veckomålet 4 som standard (${await text(p, 'week-summary')})`);
    const label = await p.getByTestId('game-strip').getAttribute('aria-label');
    ok(/Nivå 14 · Samtalspartner\. 240 poäng till nivå 15\. \d av 4 dagar denna vecka/.test(label ?? ''), `Nivå/vecka-raden har en sammanfattande etikett (${label})`);
    const box = await p.getByTestId('game-strip').boundingBox();
    ok(box.height >= 44, `Nivå/vecka-raden är en tryckyta på minst 44 px (${Math.round(box.height)})`);
    ok(await p.locator('[data-testid=game-strip] [aria-hidden=true][data-testid=week-dots]').count() === 1, 'Veckoprickarna i raden är dekoration (aria-hidden); etiketten bär informationen');
    ok(!(await hScroll(p)), 'Hem: ingen horisontell scroll vid 375 px');
    ok(!(await p.getByTestId('shield-notice').count()), 'Ingen streakskyddsnotis när inget skydd förbrukats');
    const start = await p.getByTestId('smart-start').boundingBox();
    const nav = await p.locator('.nav').boundingBox();
    ok(start.y + start.height <= nav.y, `"Dagens runda" (primärknappen) ligger ovanför navigeringen på 375×667 (knappens botten ${Math.round(start.y + start.height)}, navigering ${Math.round(nav.y)})`);
    ok(await p.evaluate(() => document.documentElement.lang) === 'sv', 'Sidan har lang="sv"');
    await ctx.close();
  }

  // ================================================================ 2) streakskyddsnotis och veckoprickar med räddad dag
  {
    const { ctx, p } = await newPage();
    const mondayIdx = (new Date().getUTCDay() + 6) % 7;   // dagar sedan måndag (mockens datum är UTC)
    // Spelade dagar bakåt, med i går räddad av ett skydd (inte spelad).
    await register(p, { streak: 9, shields: { count: 0, daysToNext: 5, savedDays: [isoDay(1)] }, playedDaysAgo: [2, 3, 4, 5, 6, 7, 8, 9, 10] });
    await p.waitForSelector('[data-testid=shield-notice]');
    ok((await text(p, 'shield-notice')) === 'Ett streakskydd räddade din streak i går.', 'Notisen: "Ett streakskydd räddade din streak i går."');
    ok((await text(p, 'shields')) === 'Streakskydd: 0', 'Skyddsantalet uppdateras (0 kvar)');
    // Statistik: samma uppgifter, med förklaring och veckoprickar med etiketter.
    await p.getByRole('link', { name: 'Statistik' }).first().click();
    await p.waitForSelector('[data-testid=st-tabs]');
    await p.locator('[data-testid=st-tab-framsteg]').click();   // varv 6A: streak och vecka ligger i fliken Framsteg
    await p.waitForSelector('[data-testid=streak-card]');
    ok(/Streakskydd: 0 av 2/.test(await text(p, 'stats-shields')), 'Statistik visar skydd (0 av 2)');
    ok(/Ett streakskydd räddade din streak i går/.test(await text(p, 'streak-card')), 'Statistik visar notisen');
    await p.locator('[data-testid=shield-how] summary').click();   // varv 2B: förklaringen ligger i ett hopfällbart avsnitt
    ok(/för var 7:e dag i rad/.test(await text(p, 'streak-card')), 'Statistik förklarar hur man tjänar skydd (fällbart avsnitt)');
    const dots = p.locator('[data-testid=streak-card] [data-testid=week-dots]');
    const aria = await dots.getAttribute('aria-label');
    ok(await dots.getAttribute('role') === 'img' && /Måndag: /.test(aria) && /Söndag: /.test(aria), `Veckoprickarna har ett textalternativ för alla sju dagar (${aria})`);
    if (mondayIdx >= 1) ok(/räddad av streakskydd/.test(aria), 'Textalternativet nämner dagen som ett skydd räddade');
    const expectedPlayed = [2, 3, 4, 5, 6, 7, 8, 9, 10].filter((d) => d <= mondayIdx).length;
    ok(new RegExp(`^${expectedPlayed} av 4 dagar denna vecka$`).test(await text(p, 'stats-week')), `Veckotexten räknar bara spelade dagar, inte den räddade (${await text(p, 'stats-week')}, väntade ${expectedPlayed})`);
    await shot(p, 'stats-375-dark', true);
    ok(!(await hScroll(p)), 'Statistik: ingen horisontell scroll vid 375 px');
    await ctx.close();
  }

  // ================================================================ 3) Statistik: nivå och prestationslistan
  {
    const { ctx, p } = await newPage({ w: 320, h: 568, theme: 'light' });
    await register(p);
    await p.goto(base + '/statistik?flik=oversikt');
    await p.waitForSelector('[data-testid=level-card]');
    ok((await text(p, 'level-card')).startsWith('Nivå 14 · Samtalspartner'), 'Statistik visar nivån');
    const pb = p.locator('[data-testid=level-card] [role=progressbar]');
    ok(await pb.getAttribute('aria-valuetext') === '240 poäng till nivå 15' && await pb.getAttribute('aria-labelledby') === 'level-label', 'Nivåbarens progressbar har namn och värdetext');
    ok(/Nivå 14/.test(await p.locator('#level-label').innerText()), 'Nivåbarens rubrik är rubriken i kortet');
    ok(await p.locator('[data-testid=level-card] h2').count() === 1, 'Nivåkortet har en h2');
    // Varv 2B: hjältevyn överst (täckning som ring mot nästa mål, en mening, nivå- och målringar med värdetext)
    ok(/^Du kan nu [\d\s]+ ord och förstår ca \d+\s%/.test(await text(p, 'stats-summary')), `Hjältevyn har en mening om läget (${(await text(p, 'stats-summary')).slice(0, 60)})`);
    const covRing = p.locator('[data-testid=coverage] [role=progressbar]').first();
    ok(/av orden i vanlig talad spanska/.test(await covRing.getAttribute('aria-valuetext')) && await covRing.getAttribute('aria-label') === 'Täckning mot nästa mål', 'Täckningsringen har namn och värdetext');
    ok(await p.locator('[data-testid=stats-goal] [role=progressbar]').getAttribute('aria-label') === 'Dagens mål', 'Dagens mål-ringen har ett namn');
    ok(await p.locator('[data-testid=coverage-goals] li').count() === 3 && await p.locator('[data-testid=coverage-goals] li[data-next=true]').count() === 1, 'Tre mål (80, 90, 95 %) och ett markerat som nästa');
    // Varv 2B: prestationerna är ett rutnät av knappar; förklaringen och datumet öppnas i ett Sheet.
    await p.locator('[data-testid=st-tab-prestationer]').click();   // varv 6A: egen flik; på smal skärm visas de fyra senaste och de fyra närmaste, resten i "Visa alla"
    await p.waitForSelector('[data-testid=achievements]');
    const items = p.locator('[data-testid=achievements] li.ach');
    ok(await items.count() === 15, 'Prestationsrutnätet har 15 prestationer');
    ok(/^6 av 15$/.test(await text(p, 'ach-count')), `Räknaren säger "6 av 15" (två streak och fyra ordtrösklar) (${await text(p, 'ach-count')})`);
    const textC = (id) => p.getByTestId(id).evaluate((e) => e.textContent.replace(/\s+/g, ' ').trim());   // även dolda förhandsvisningsrutor
    const streak7 = await textC('ach-streak-7');
    ok(/En hel vecka/.test(streak7) && /Uppnådd \d/.test(streak7), `Uppnådd prestation har namn och datum som text (${streak7})`);
    const streak30 = await textC('ach-streak-30');
    ok(/Låst · 12 av 30/.test(streak30), `Låst prestation visar hur långt man kommit som text (${streak30})`);
    ok(/Uppnådd$/.test(await textC('ach-words-10')), 'Uppnådd utan härledbart datum står bara som "Uppnådd"');
    const order = await items.evaluateAll((els) => els.map((e) => e.getAttribute('data-earned')));
    ok(order.join(',').replace(/true,/g, 'T').replace(/false,?/g, 'F').match(/^T+F+$/) !== null, 'Uppnådda prestationer kommer före låsta (senaste först)');
    await p.locator('[data-testid=ach-streak-30] button').click();
    await p.waitForSelector('[data-testid=ach-sheet]');
    ok(await p.locator('[data-testid=ach-sheet]').getAttribute('role') === 'dialog' && await p.locator('[data-testid=ach-sheet]').getAttribute('aria-modal') === 'true', 'Prestationsarket är en modal dialog');
    ok(/Spela 30 dagar i rad/.test(await text(p, 'ach-sheet-desc')) && /Låst · 12 av 30/.test(await text(p, 'ach-sheet-status')), 'Arket visar förklaringen och hur långt man kommit');
    ok(await p.locator('[data-testid=ach-sheet] [role=progressbar]').getAttribute('aria-valuetext') === '12 av 30', 'Arkets framstegsstapel har värdetext');
    await p.keyboard.press('Escape');
    await p.waitForSelector('[data-testid=ach-sheet]', { state: 'detached' });
    ok(true, 'Escape stänger prestationsarket');
    ok(await p.locator('[data-testid=achievements] .ach-tile').count() === 15 && await p.locator('[data-testid=achievements] .ach-tile svg:not([aria-hidden=true])').count() === 0, 'Prestationsikonerna är dekoration (aria-hidden); namn och status står som text');
    ok(await p.locator('[data-testid=achievements] h2').count() === 1 && await p.locator('[data-testid=achievements] li h3').count() === 0, 'Rubrikstruktur: en h2 för rutnätet (namnen är knapptext)');
    const smallTiles = await p.evaluate(() => [...document.querySelectorAll('[data-testid=achievements] .ach-tile')].filter((b) => { const r = b.getBoundingClientRect(); return b.offsetParent !== null && (r.height < 44 || r.width < 44); }).length);
    ok(smallTiles === 0, 'Alla prestationsrutor har tryckyta ≥ 44 px');
    // Varv 6A: förhandsvisning (4 + 4 av 15) och "Visa alla"-ark med alla 15 som rader.
    ok(await p.locator('[data-testid=achievements] li.ach').evaluateAll((els) => els.filter((e) => e.offsetParent !== null).length) === 8, 'Smal skärm: åtta prestationer i förhandsvisningen (fyra uppnådda, fyra närmaste)');
    await p.locator('[data-testid=ach-all]').click();
    await p.waitForSelector('[data-testid=ach-all-sheet]');
    ok(await p.locator('[data-testid=ach-all-sheet] .ach-row').count() === 15 && await p.locator('[data-testid=ach-all-sheet]').getAttribute('aria-modal') === 'true', '"Visa alla" öppnar ett modalt ark med alla 15 prestationer');
    ok(/Uppnådd|Låst/.test(await text(p, 'ach-all-streak-7')), 'Raderna i arket har status som text');
    await p.locator('[data-testid=ach-all-streak-30]').click();
    await p.waitForSelector('[data-testid=ach-sheet]');
    ok(/Låst · 12 av 30/.test(await text(p, 'ach-sheet-status')), 'En rad i arket öppnar förklaringen');
    await p.keyboard.press('Escape');
    await p.waitForSelector('[data-testid=ach-sheet]', { state: 'detached' });
    // Varv 6A: fliken minns per enhet, ?flik=… går före, och på bred skärm visas allt samtidigt utan flikrad.
    await p.goto(base + '/statistik'); await p.waitForSelector('[data-testid=st-tabs]');
    ok(await p.locator('[data-testid=st-tab-prestationer]').getAttribute('aria-pressed') === 'true' && await p.locator('[data-testid=achievements]').isVisible() && !(await p.locator('[data-testid=level-card]').isVisible()), 'Fliken minns: senast valda (Prestationer) öppnas utan ?flik');
    await p.goto(base + '/statistik?flik=svagheter'); await p.waitForSelector('[data-testid=st-tabs]');
    ok(await p.locator('[data-testid=st-tab-svagheter]').getAttribute('aria-pressed') === 'true' && await p.locator('[data-testid=weak-points]').isVisible() && !(await p.locator('[data-testid=achievements]').isVisible()), '?flik=svagheter går före den minnda fliken');
    await p.setViewportSize({ width: 1280, height: 800 }); await sleep(300);
    ok(!(await p.locator('[data-testid=st-tabs]').isVisible()) && await p.locator('[data-testid=level-card]').isVisible() && await p.locator('[data-testid=achievements]').isVisible() && await p.locator('[data-testid=progress]').isVisible() && await p.locator('[data-testid=weak-points]').isVisible(), 'Bred skärm: flikraden är dold och alla delar syns samtidigt');
    ok(await p.locator('[data-testid=achievements] li.ach').evaluateAll((els) => els.filter((e) => e.offsetParent !== null).length) === 15 && !(await p.locator('[data-testid=ach-all]').isVisible()), 'Bred skärm: alla 15 prestationer, ingen "Visa alla"');
    await p.setViewportSize({ width: 320, height: 568 });
    await shot(p, 'stats-320-light', true);
    ok(!(await hScroll(p)), 'Statistik: ingen horisontell scroll vid 320 px (ljust tema)');
    // Hem vid 320 px
    await p.goto(base + '/');
    await p.waitForSelector('[data-testid=game-strip]');
    ok(!(await hScroll(p)), 'Hem: ingen horisontell scroll vid 320 px (ljust tema)');
    await ctx.close();
  }

  // ================================================================ 4) en runda: sammanfattning, nivåframsteg, prestation firas en gång och minns
  {
    const { ctx, p } = await newPage();
    await register(p, { pointsBase: 3700 });
    await playRound(p, true);
    const reward = await text(p, 'round-reward');
    ok(/Träffsäkerhet: 10 av 10 utan miss \(100 %\)/.test(reward), `Sammanfattningen visar träffsäkerhet (${reward.slice(0, 80)})`);
    const roundPts = Number((await text(p, 'reward-points')).replace(/\D/g, ''));
    ok(roundPts > 0, `Sammanfattningen visar poäng i rundan (+${roundPts})`);
    const tilePts = Number((await text(p, 'round-summary')).match(/(\d[\d ]*) poäng i rundan/)?.[1].replace(/\D/g, ''));
    ok(tilePts === roundPts, `Poängen i belöningen (${roundPts}) är samma som i poängrutan (${tilePts})`);
    ok(/^\d[\d ]* poäng till nivå 13/.test(await text(p, 'reward-next')), `Nivåframsteget anger poäng till nästa nivå (${await text(p, 'reward-next')})`);
    const bar = p.locator('[data-testid=reward-level] [role=progressbar]');
    ok(Number(await bar.getAttribute('aria-valuenow')) > 0 && /poäng till nivå/.test(await bar.getAttribute('aria-valuetext')), 'Nivåbaren har värde och värdetext');
    ok(/Streak: 12 dagar i rad · Streakskydd: 1/.test(await text(p, 'reward-streak')), 'Sammanfattningen visar streakstatus och skydd');
    ok(/Dagens mål/.test(await text(p, 'reward-goal')), `Sammanfattningen visar dagens mål (${await text(p, 'reward-goal')})`);
    const ach = (await p.getByTestId('reward-achievement').allInnerTexts()).map((t) => t.replace(/\s+/g, ' '));
    ok(ach.length === 2 && ach.some((t) => /Första steget/.test(t)) && ach.some((t) => /Felfri tia/.test(t)), `Två nya prestationer firas: Första steget och Felfri tia (${ach.join(' | ')})`);
    ok(await p.locator('[data-testid=round-reward] h2').count() === 1, 'Sammanfattningen har en h2');
    await sleep(1400);
    await shot(p, 'summary-375-dark', true);
    await shot(p, 'summary-375-dark-viewport');
    ok(!(await hScroll(p)), 'Sammanfattningen: ingen horisontell scroll vid 375 px');
    const again = await p.getByRole('button', { name: 'En runda till' }).boundingBox();
    const home = await p.getByRole('link', { name: 'Till startsidan' }).boundingBox();
    ok(again.height >= 44 && home.height >= 44 && again.y + again.height <= 667 && home.y + home.height <= 667, 'Knapparna "En runda till" och "Till startsidan" syns utan scroll och är minst 44 px höga');
    const noGuilt = !/miss|missade dagar|förlor|tappa|bryt|hot/i.test((await text(p, 'round-reward')).replace('utan miss', ''));
    ok(noGuilt, 'Sammanfattningen har ingen skuldbeläggning eller hot');
    const seen = await p.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith('hueco.achievements.seen.')).map(([, v]) => JSON.parse(v)));
    ok(seen.length === 1 && seen[0].includes('first-correct') && seen[0].includes('perfect-run'), 'Klienten minns de firade prestationerna (kv, per användare och kurs)');

    // Omladdning och en runda till: samma prestationer firas inte igen.
    await p.reload();
    await p.waitForSelector('#answer');
    await playRound(p, true);
    ok(await p.getByTestId('reward-achievement').count() === 0, 'Efter omladdning firas inte samma prestationer igen');
    ok(await p.getByTestId('round-reward').isVisible(), 'Sammanfattningen visas ändå (poäng, nivå, streak)');
    // Sedda listan rensas vid utloggning (leaveAccount.ts) och nästa runda seedar om.
    await ctx.close();
  }

  // ================================================================ 5) ny nivå, och en misslyckad runda är lugn
  {
    const { ctx, p } = await newPage();
    await register(p, { pointsBase: 1100, streak: 0, shields: { count: 0, daysToNext: 7, savedDays: [] }, learned: 0 });
    ok((await text(p, 'level-summary')) === 'Nivå 5 · Resenär', `Före rundan: nivå 5 (${await text(p, 'level-summary')})`);
    await playRound(p, true);
    ok(await p.getByTestId('reward-levelup').count() === 1 && /Ny nivå: du är nu nivå 6 · resenär/.test(await text(p, 'reward-levelup')), `Ny nivå meddelas lugnt (${await p.getByTestId('reward-levelup').count() ? await text(p, 'reward-levelup') : 'saknas'})`);
    await p.getByRole('link', { name: 'Till startsidan' }).click();
    await p.waitForSelector('[data-testid=game-strip]');
    ok(/^Nivå 6/.test(await text(p, 'level-summary')), 'Hem visar den nya nivån efter rundan');
    await ctx.close();

    const b = await newPage();
    await register(b.p, { streak: 0, shields: { count: 0, daysToNext: 7, savedDays: [] }, pointsBase: 0, learned: 0, playedDaysAgo: [] });
    await playRound(b.p, false);
    const t = await text(b.p, 'round-reward');
    ok(/Träffsäkerhet: 0 av 10 utan miss \(0 %\)/.test(t), 'En runda med bara missar: träffsäkerheten visas sakligt');
    ok(!/!/.test(t) && !/dålig|usel|fel svar|misslyck|ge upp|förlorad/i.test(t), `Ingen skuldbeläggning efter en missad runda (${t.slice(0, 160)})`);
    ok(await b.p.getByTestId('reward-achievement').count() === 0, 'Inga prestationer firas utan att något uppnåtts');
    await b.ctx.close();
  }

  // ================================================================ 6) prefers-reduced-motion
  for (const [reducedMotion, expectZero] of [['reduce', true], ['no-preference', false]]) {
    const { ctx, p } = await newPage({ reducedMotion });
    await register(p);
    await playRound(p, false);
    const dur = await p.locator('[data-testid=reward-level] .bar > div').evaluate((e) => getComputedStyle(e).transitionDuration);
    ok(expectZero ? (parseFloat(dur) <= 0.001) : /0\.9s/.test(dur), `Nivåbarens animation ${expectZero ? 'är avstängd vid reducerad rörelse' : 'körs annars'} (${dur})`);
    await ctx.close();
  }

  // ================================================================ 7) veckomålet ändras i Inställningar
  {
    const { ctx, p } = await newPage();
    await register(p);
    await p.goto(base + '/installningar');
    const stepper = p.getByRole('spinbutton', { name: 'Veckomål (dagar per vecka)' });
    await stepper.waitFor();
    ok(await stepper.inputValue() === '4', 'Inställningar: veckomålet är 4 som standard');
    await p.getByRole('button', { name: 'Öka: Veckomål (dagar per vecka)' }).click();
    await p.getByRole('button', { name: 'Öka: Veckomål (dagar per vecka)' }).click();
    ok(await stepper.inputValue() === '6', 'Inställningar: stegaren ökar veckomålet till 6');
    await p.getByRole('button', { name: 'Spara', exact: true }).click();
    await p.waitForSelector('[role=status]:has-text("Sparat.")');
    await p.goto(base + '/');
    await p.waitForSelector('[data-testid=game-strip]');
    ok(/^\d+ av 6 dagar denna vecka$/.test(await text(p, 'week-summary')), `Hem visar det nya veckomålet (${await text(p, 'week-summary')})`);
    await ctx.close();
  }

  // ================================================================ 8) en ny användare ser ingen tom spelrad
  {
    const { ctx, p } = await newPage();
    await register(p, { streak: 0, shields: { count: 0, daysToNext: 7, savedDays: [] }, pointsBase: 0, learned: 0 });
    ok(await p.getByTestId('game-strip').count() === 0 && await p.getByTestId('shields').count() === 0, 'Ett helt nytt konto ser ingen tom nivå/vecka-rad (Hem hålls kort i förstagångsflödet)');
    await ctx.close();
  }


  // ================================================================ 9) layout: "Dagens runda" ovanför navigeringen (etablerat konto) och "Gör testet" (nytt konto)
  {
    for (const [w, h] of [[320, 568], [375, 667], [390, 844]]) {
      for (const theme of ['dark', 'light']) {
        const { ctx, p } = await newPage({ w, h, theme });
        await register(p, null, true);
        await p.waitForSelector('[data-testid=game-strip]');
        const start = await p.getByTestId('smart-start').boundingBox();
        const nav = await p.locator('.nav').boundingBox();
        ok(start.y + start.height <= nav.y, `Etablerat konto ${w}×${h} ${theme}: "Dagens runda" ovanför navigeringen (botten ${Math.round(start.y + start.height)}, navigering ${Math.round(nav.y)})`);
        const strip = await p.getByTestId('game-strip').boundingBox();
        ok(strip.height >= 44, `${w}×${h} ${theme}: spelraden är minst 44 px hög (${Math.round(strip.height)})`);
        const label = await p.getByTestId('game-strip').getAttribute('aria-label');
        ok(/Nivå 14/.test(label) && /Streakskydd: 1|dagar denna vecka/.test(label) && (w >= 360 && h > 600 ? true : /Streakskydd: 1/.test(label)), `${w}×${h} ${theme}: spelraden har samma uppgifter som text (${label})`);
        ok(!(await hScroll(p)), `${w}×${h} ${theme}: ingen horisontell scroll`);
        await shot(p, `home-${w}-${theme}-etablerad`);
        await shot(p, `home-${w}-${theme}-etablerad-full`, true);
        await ctx.close();

        const n = await newPage({ w, h, theme });
        await register(n.p);
        const btn = await n.p.getByTestId('smart-start').boundingBox();
        const nav2 = await n.p.locator('.nav').boundingBox();
        ok(btn.y + btn.height <= nav2.y, `Nytt konto ${w}×${h} ${theme}: "Dagens runda" syns utan scroll (botten ${Math.round(btn.y + btn.height)}, navigering ${Math.round(nav2.y)}); nivåtestet är bara ett tips längre ner`);
        await shot(n.p, `home-${w}-${theme}-nytt`);
        await n.ctx.close();
      }
    }
    // iPhone (InstallHint visas): knappen ska fortfarande vara ovanför navigeringen på 375×667 för ett etablerat konto
    const ctx = await browser.newContext({ viewport: { width: 375, height: 667 }, deviceScaleFactor: 2, serviceWorkers: 'block', colorScheme: 'dark', hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1' });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    await register(p, null, true);
    await p.waitForSelector('[data-testid=game-strip]');
    const start = await p.getByTestId('smart-start').boundingBox();
    const nav = await p.locator('.nav').boundingBox();
    ok(start.y + start.height <= nav.y, `iPhone-UA 375×667: "Dagens runda" ovanför navigeringen (${Math.round(start.y + start.height)} mot ${Math.round(nav.y)})`);
    await shot(p, 'home-375-dark-iphone-full', true);
    await ctx.close();
  }

  // ================================================================ 10) veckoprickar med fast datum (serverns "idag"), veckoskifte och tidszon
  {
    const dayName = ['sön', 'mån', 'tis', 'ons', 'tors', 'fre', 'lör'];
    const addDays = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
    const states = (p) => p.locator('[data-testid=week-dots] .wd').evaluateAll((els) => els.map((e) => e.getAttribute('data-state') + (e.hasAttribute('data-today') ? '*' : '')));
    /** Förväntade prickar för en vecka med idag = `today` och spelade dagar (dagar sedan idag). */
    const expected = (today, playedAgo) => {
      const idx = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
      return Array.from({ length: 7 }, (_, i) => {
        const ago = idx - i;
        const st = ago < 0 ? 'future' : ago === 0 ? 'missed' : playedAgo.includes(ago) ? 'played' : 'missed';
        return st + (ago === 0 ? '*' : '');
      });
    };
    const cases = [['2026-11-26', 'torsdag'], ['2026-11-29', 'söndag'], ['2026-11-30', 'måndag']];
    const { ctx, p } = await newPage({ timezoneId: 'Pacific/Auckland' });   // webbläsarens tidszon ska inte påverka: servern bestämmer "idag"
    const email = await register(p, null, true);
    for (const [today, name] of cases) {
      const playedAgo = [1, 2, 3, 5];
      await fetch(`${mockBase}/__mock/game`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, today, playedDaysAgo: playedAgo }) });
      await p.goto(base + '/');
      await p.waitForSelector('[data-testid=game-strip]');
      const got = await states(p);
      const want = expected(today, playedAgo);
      ok(JSON.stringify(got) === JSON.stringify(want), `${name} ${today}: prickarna följer serverns datum (${got.join(',')}; väntade ${want.join(',')}) trots annan webbläsartidszon`);
      const playedCount = want.filter((x) => x.startsWith('played')).length;
      ok(new RegExp(`^${playedCount} av 4 dagar denna vecka$`).test(await text(p, 'week-summary')), `${name}: veckotexten är ${playedCount} av 4`);
    }
    // Veckoskifte: söndag med spelade torsdag-lördag, dagen efter (måndag) är veckan tom.
    await fetch(`${mockBase}/__mock/game`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, today: '2026-11-29', playedDaysAgo: [1, 2, 3] }) });
    await p.goto(base + '/');
    await p.waitForSelector('[data-testid=game-strip]');
    ok(/^3 av 4 dagar/.test(await text(p, 'week-summary')), 'Söndag: tre spelade dagar i veckan (3 av 4)');
    await fetch(`${mockBase}/__mock/game`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, today: '2026-11-30', playedDaysAgo: [2, 3, 4] }) });
    await p.goto(base + '/');
    await p.waitForSelector('[data-testid=game-strip]');
    ok(/^0 av 4 dagar/.test(await text(p, 'week-summary')) && (await states(p))[0] === 'missed*', 'Veckoskiftet söndag → måndag: nya veckan börjar tom och måndagen är dagens prick');
    // Regression: dagens prick fylls efter en runda.
    await fetch(`${mockBase}/__mock/game`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, today: '2026-11-26', playedDaysAgo: [1] }) });
    await p.goto(base + '/');
    await p.waitForSelector('[data-testid=game-strip]');
    ok((await states(p))[3] === 'missed*' && /^1 av 4/.test(await text(p, 'week-summary')), 'Torsdag före rundan: dagens prick är tom, 1 av 4');
    await playRound(p, true);
    await p.getByRole('link', { name: 'Till startsidan' }).click();
    await p.waitForSelector('[data-testid=game-strip]');
    ok((await states(p))[3] === 'played*' && /^2 av 4/.test(await text(p, 'week-summary')), 'Efter en runda är dagens prick ifylld och veckan 2 av 4');
    await ctx.close();
  }

  // ================================================================ 11) en prestation som uppnås i en återupptagen runda firas, en gång
  {
    const { ctx, p } = await newPage();
    await register(p);
    await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('hueco.round.')).forEach((k) => localStorage.removeItem(k)));
    await p.goto(base + '/runda/type');
    const answerOne = async () => {
      await p.waitForSelector('#answer');
      const tr = (await p.locator('.translation').first().innerText()).trim();
      await p.fill('#answer', facit.get(tr) ?? 'xyzzy');
      await p.press('#answer', 'Enter');
      await p.waitForSelector('.banner');
      await sleep(400);
      await p.locator('.sticky-next button').click();
    };
    await answerOne();            // "Första steget" uppnås i den här rundan
    await sleep(800);             // baslinjen och rundan hinner sparas
    // Simulera att enheten inte hann seeda sett-listan (så att bara den sparade baslinjen kan rädda firandet).
    await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('hueco.achievements.seen.')).forEach((k) => localStorage.removeItem(k)));
    const saved = await p.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('hueco.round.')))).baseline);
    ok(Array.isArray(saved) && !saved.includes('first-correct'), `Den sparade rundan innehåller baslinjen (${JSON.stringify(saved)})`);
    await p.reload();
    for (let i = 0; i < 9; i++) await answerOne();
    await p.waitForSelector('[data-testid=round-reward]');
    const ach = (await p.getByTestId('reward-achievement').allInnerTexts()).map((t) => t.replace(/\s+/g, ' '));
    ok(ach.filter((t) => /Första steget/.test(t)).length === 1 && ach.some((t) => /Felfri tia/.test(t)), `Återupptagen runda: "Första steget" firas en gång (${ach.join(' | ')})`);
    await p.goto(base + '/');
    await playRound(p, true);
    ok(await p.getByTestId('reward-achievement').count() === 0, 'Inte firade en gång till i nästa runda');
    await ctx.close();
  }

  ok(errors.length === 0, `Inga konsolfel (${errors.join(' | ')})`);
  await browser.close();
  for (const c of children) c.kill();
  console.log(failures ? `\n${failures} misslyckade kontroller` : '\nAlla kontroller gick bra');
  process.exit(failures ? 1 : 0);
})().catch(async (e) => {
  console.error('KRASCH:', e.message);
  for (const c of children) c.kill();
  process.exit(1);
});
