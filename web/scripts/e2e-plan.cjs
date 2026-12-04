// "Mål och plan" (ADR 0024) i riktig Chromium med iPhone 15-emulering, mot mocken med helt nya konton (MOCK_FRESH=1):
//  - efter första rundan (inte före) visas "Vad vill du med spanskan?" med fyra val, sedan "Hur mycket tid har du per dag?" med tre
//  - båda går att hoppa över med ett tryck ("Senare") och blockerar aldrig: "Dagens runda" ligger kvar och fungerar
//  - svaren sparas (poängmål, rundstorlek, veckodagar, mål-tema) och Hem visar planen med en länk till Inställningar
//  - 2 tryck till första rättade svar består (kortet ligger inte före första rundan)
//  - 320 px ryms, tryckytor >= 44 px, etiketter för skärmläsare, Hem-höjden ökar inte märkbart
// Startar eget mock-/preview-par (portar 5495/4495). Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-plan.cjs
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const root = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MOCK = 5495, WEB = 4495;
const PW = 'ett-langt-losenord';
const IPHONE = devices['iPhone 15'];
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

(async () => {
  const base = `http://127.0.0.1:${WEB}`;
  start(['dev-mock/server.mjs'], { PORT: String(MOCK), MOCK_PUBLIC_URL: base, MOCK_FRESH: '1' });
  start(['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(WEB), '--strictPort', '--bypass-lock'], { API_TARGET: `http://127.0.0.1:${MOCK}` });
  await Promise.all([waitFor(`http://127.0.0.1:${MOCK}/healthz`), waitFor(base)]);

  const browser = await chromium.launch();
  const errors = [];
  async function newPage(opts = {}) {
    const ctx = await browser.newContext({ ...IPHONE, ...opts, serviceWorkers: 'block' });
    ctx.setDefaultTimeout(8000);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED/.test(m.text())) errors.push('console: ' + m.text()); });
    await p.addInitScript(() => { window.__taps = 0; addEventListener('click', (e) => { if (e.isTrusted) window.__taps++; }, true); });
    return { ctx, p };
  }
  const taps = (p) => p.evaluate(() => window.__taps);
  async function register(p) {
    const email = `plan${++uid}-${Date.now()}@example.com`;
    await p.goto(base + '/logga-in');
    await p.getByRole('tab', { name: 'Skapa konto' }).click();
    await p.getByLabel('Visningsnamn').fill('Tobias');
    await p.getByLabel('E-postadress').fill(email);
    await p.getByLabel('Lösenord').fill(PW);
    await p.getByRole('button', { name: 'Skapa konto' }).click();
    return email;
  }
  const overflowX = (p) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  /** Spelar de fem korten i första rundan och väntar på slutskärmen. Returnerar antal tryck från Hem till första rättade svar. */
  async function firstRound(p) {
    await p.getByTestId('first-start').waitFor();
    const t0 = await taps(p);
    await p.getByTestId('first-start').click();
    await p.waitForSelector('.option');
    await p.locator('.option').first().click();
    await p.waitForSelector('.banner');
    const n = (await taps(p)) - t0;
    for (let i = 1; i < 5; i++) {
      await p.getByRole('button', { name: /^(Fortsätt|Avsluta)/ }).click();
      await p.waitForSelector('.option');
      await p.locator('.option').first().click();
      await p.waitForSelector('.banner');
    }
    await p.getByRole('button', { name: /^(Fortsätt|Avsluta)/ }).click();
    await p.getByTestId('first-done').waitFor();
    return n;
  }
  const small = (p, sel) => p.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.height < 43.5; }).map((e) => (e.textContent || '').trim().slice(0, 20)), sel);
  const settingsOf = (p) => p.evaluate(async () => {
    const raw = Object.keys(localStorage).map((k) => localStorage.getItem(k)).find((v) => v && v.includes('accessToken')) || '';
    const tok = /"accessToken":"([^"]+)"/.exec(raw)?.[1];
    return (await fetch('/api/v1/settings', { headers: { Authorization: `Bearer ${tok}` } })).json();
  });

  // ================================================================ 1) frågorna kommer efter första rundan, inte före
  {
    const { ctx, p } = await newPage();
    await register(p);
    await p.getByTestId('first-start').waitFor();
    ok((await p.getByTestId('goal-ask').count()) === 0, 'frågorna visas inte på förstagångs-Hem');
    const n = await firstRound(p);
    ok(n === 2, `2 tryck till första rättade svar (${n}); målfrågorna ligger inte före första rundan`);
    ok((await p.getByTestId('goal-ask').count()) === 1, 'efter första rundans slutskärm visas målkortet');
    ok((await p.getByTestId('goal-ask').getByRole('heading', { name: 'Vad vill du med spanskan?' }).count()) === 1, 'första frågan: "Vad vill du med spanskan?"');
    const themes = await p.getByTestId('goal-ask').locator('.btn-chip').allInnerTexts();
    ok(themes.length === 4 && /Resa/.test(themes[0]) && /Jobb/.test(themes[1]) && /familj/i.test(themes[2]) && /skojs/.test(themes[3]), `fyra val som chips (${themes.join(' | ')})`);
    ok((await small(p, '[data-testid=goal-ask] button')).length === 0, 'tryckytor >= 44 px i målkortet (chips och "Senare")');
    ok(await overflowX(p) === 0, 'ingen sidscroll i slutskärmen med målkortet (390 px)');
    const next = p.getByTestId('first-next');
    ok(/Dagens runda/.test(await next.innerText()) && (await next.boundingBox()).height >= 44, '"Dagens runda" ligger kvar som primär knapp och blockeras inte');
    ok((await p.getByTestId('goal-ask').getByRole('group').count()) === 1 && (await p.getByRole('group', { name: 'Vad vill du med spanskan?' }).count()) === 1, 'skärmläsare: chipsen är en grupp med frågan som namn');
    await p.getByTestId('goal-theme-resa').click();
    ok((await p.getByTestId('goal-ask').getByRole('heading', { name: 'Hur mycket tid har du per dag?' }).count()) === 1, 'andra frågan: "Hur mycket tid har du per dag?"');
    const times = await p.getByTestId('goal-ask').locator('.btn-chip').allInnerTexts();
    ok(times.length === 3 && /^5 min/.test(times[0]) && /^10 min/.test(times[1]) && /^20 min/.test(times[2]), `tre val (${times.join(' | ')})`);
    ok((await small(p, '[data-testid=goal-ask] button')).length === 0, 'tryckytor >= 44 px i andra frågan');
    await p.getByTestId('goal-time-20').click();
    // Tredje steget (ADR 0025): vilken spanska. Planen är redan sparad; steget går att hoppa över.
    ok((await p.getByTestId('goal-ask').getByRole('heading', { name: 'Vilken spanska?' }).count()) === 1, 'tredje frågan: "Vilken spanska?"');
    const dials = await p.getByTestId('goal-ask').locator('.btn-chip').allInnerTexts();
    ok(dials.length === 3 && /Spanien/.test(dials[0]) && /Latinamerika/.test(dials[1]) && /Argentina/.test(dials[2]), `tre dialekter (${dials.join(' | ')})`);
    ok((await small(p, '[data-testid=goal-ask] button')).length === 0, 'tryckytor >= 44 px i dialektfrågan');
    await sleep(300);
    const sPlan = await settingsOf(p);
    ok(sPlan.goalTheme === 'resa' && sPlan.dailyMinutes === 20 && sPlan.dialect === null, 'planen sparas redan innan dialekten valts; dialekten är null (standard es-ES)');
    await p.getByTestId('goal-dialect-es-AR').click();
    const done = await p.getByTestId('goal-ask-plan').innerText();
    ok(/spanska: Argentina/.test(done), `dialekten visas i den färdiga raden (${done.split('.').slice(0, 2).join('.')})`);
    ok(/20 min\/dag/.test(done) && /3 dagar\/vecka/.test(done) && /mål: Resa/.test(done), `planen visas när man är klar (${done.split('.')[0]})`);
    await sleep(300);
    const s = await settingsOf(p);
    ok(s.dialect === 'es-AR' && s.goalTheme === 'resa' && s.dailyMinutes === 20 && s.dailyGoalPoints === 200 && s.roundSize === 20 && s.weeklyDays === 3, `sparat på servern (dialekt ${s.dialect}): tema ${s.goalTheme}, ${s.dailyMinutes} min, mål ${s.dailyGoalPoints} p, runda ${s.roundSize}, ${s.weeklyDays} dagar`);
    await next.click();
    await p.waitForSelector('.option, #answer');
    ok(new URL(p.url()).searchParams.get('smart') === '1', '"Dagens runda" fungerar efter svaren');

    // Hem: planen
    await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('hueco.round.')).forEach((k) => localStorage.removeItem(k)));
    await p.goto(base + '/');
    await p.getByTestId('plan-line').waitFor();
    const line = await p.getByTestId('plan-line').innerText();
    ok(/Plan: 20 min\/dag · 3 dagar\/vecka · mål: Resa/.test(line), `Hem visar planen (${line.replace(/\n/g, ' ')})`);
    ok((await p.getByTestId('plan-pick').count()) === 0, 'med valt mål finns ingen "Välj mål"');
    const lbl = await p.locator('.plan-text').getAttribute('aria-label');
    ok(/minuter per dag/.test(lbl) && /per vecka/.test(lbl), `uppläsningen skriver ut orden ("${lbl}")`);
    const edit = p.getByTestId('plan-edit');
    ok(/Ändra/.test(await edit.innerText()) && (await edit.getAttribute('aria-label')) !== null, '"Ändra" har VoiceOver-etikett');
    // tryckyta >= 44 px (pseudo-elementets utvidgning räknas via elementFromPoint 20 px under texten)
    const hit = await edit.evaluate((e) => { e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); const x = r.x + r.width / 2; const miss = [r.y + r.height + 12, r.y - 12].filter((y) => document.elementFromPoint(x, y) === e).length; return { h: r.height, miss }; });
    ok(hit.miss >= 1, `"Ändra" har utvidgad tryckyta (träffas 12 px utanför texten)`);
    await p.waitForTimeout(900);
    const m = await p.evaluate(() => ({ sh: document.documentElement.scrollHeight, vh: innerHeight, ox: document.documentElement.scrollWidth - document.documentElement.clientWidth }));
    console.log(`INFO Hem 390x844 med plan: ${m.sh} px = ${(m.sh / m.vh).toFixed(2)} skärmhöjder`);
    ok(m.sh / m.vh <= 2.5 && m.ox <= 0, `Hem är högst 2,5 skärmhöjder med planen (${(m.sh / m.vh).toFixed(2)}) och har ingen sidscroll`);
    await edit.click();
    await p.waitForSelector('#goal');
    ok(new URL(p.url()).pathname === '/installningar' && new URL(p.url()).hash === '#ovning', '"Ändra" går till Inställningar, avsnittet Övning (befintliga fält för dagligt mål och veckodagar)');
    ok((await p.locator('#goal').inputValue()) === '200', 'Inställningar visar poängmålet från planen (200)');
    // Dialektraden i Inställningar (Övning, Fler övningsval): visar valet, ändras med ett tryck och sparas direkt.
    await p.locator('.sg-more > summary').click();   // ligger under "Fler övningsval" (e2e-settings-budgeten på 2,3 skärmhöjder rymmer ingen extra rad)
    await p.getByTestId('dialect-seg').waitFor();
    ok((await p.getByTestId('dialect-es-AR').getAttribute('aria-pressed')) === 'true' && (await p.getByTestId('dialect-es-ES').getAttribute('aria-pressed')) === 'false', 'Inställningar visar vald dialekt (Argentina)');
    ok((await small(p, '[data-testid=dialect-seg] button')).length === 0, 'tryckytor >= 44 px på dialektraden');
    await p.getByTestId('dialect-es-MX').click();
    await sleep(400);
    ok((await settingsOf(p)).dialect === 'es-MX' && (await p.getByTestId('dialect-es-MX').getAttribute('aria-pressed')) === 'true', 'ett tryck på Latinamerika sparar es-MX direkt');
    ok((await settingsOf(p)).goalTheme === 'resa', 'dialektbytet rör inte målet');
    ok(await overflowX(p) === 0, 'Inställningar utan sidscroll med dialektraden');
    await ctx.close();
  }

  // ================================================================ 2) hoppa över med ett tryck, välj senare från Hem
  {
    const { ctx, p } = await newPage();
    await register(p);
    await firstRound(p);
    const before = await taps(p);
    await p.getByTestId('goal-later').click();
    ok((await taps(p)) - before === 1 && (await p.getByTestId('goal-ask').count()) === 0, '"Senare" hoppar över med ett tryck och kortet försvinner');
    ok(/Dagens runda/.test(await p.getByTestId('first-next').innerText()), 'slutskärmen fungerar som vanligt efter överhoppning');
    const s0 = await settingsOf(p);
    ok(s0.goalTheme === null && s0.dailyMinutes === null && s0.dailyGoalPoints === 100 && s0.roundSize === 10 && s0.weeklyDays === 4, 'överhoppat ändrar ingenting på servern (standardvärden kvar)');
    await p.getByRole('link', { name: 'Till startsidan' }).click();
    await p.getByTestId('plan-line').waitFor();
    ok(/Plan: 100 poäng\/dag · 4 dagar\/vecka$/.test((await p.locator('.plan-text').innerText()).trim()), 'Hem visar standardplanen (utan mål) efter överhoppning');
    await p.reload();
    await p.getByTestId('plan-pick').waitFor();
    await p.getByTestId('plan-pick').click();
    await p.getByTestId('goal-sheet').waitFor();
    await p.getByTestId('goal-theme-vanner').click();
    await p.getByTestId('goal-time-5').click();
    await p.getByTestId('goal-dialect-es-ES').waitFor();
    await p.getByTestId('goal-later').click();   // hoppa över dialekten: blockerar aldrig, planen finns kvar
    await p.getByTestId('goal-ask-plan').waitFor();
    ok((await p.getByTestId('goal-ask-plan').innerText()).indexOf('spanska:') === -1, 'dialekten överhoppad: ingen dialekt i raden');
    ok(/5 min\/dag · 5 dagar\/vecka · mål: Familj och vänner/.test(await p.getByTestId('goal-ask-plan').innerText()), 'från Hem går det att välja mål i efterhand ("Välj mål")');
    await p.keyboard.press('Escape');
    await p.getByTestId('goal-sheet').waitFor({ state: 'detached' });
    await sleep(300);
    const line = await p.getByTestId('plan-line').innerText();
    ok(/5 min\/dag/.test(line) && /Familj och vänner/.test(line) && (await p.getByTestId('plan-pick').count()) === 0, `Hem uppdateras direkt (${line.replace(/\n/g, ' ')})`);
    const s1 = await settingsOf(p);
    ok(s1.dialect === null && s1.goalTheme === 'vanner' && s1.dailyMinutes === 5 && s1.dailyGoalPoints === 60 && s1.roundSize === 8 && s1.weeklyDays === 5, 'sparat: Familj och vänner, 5 min (mål 60 p, runda 8, 5 dagar)');
    await ctx.close();
  }

  // ================================================================ 3) bara mål, hoppa över tiden: temat sparas, inställningarna rörs inte; frågas inte igen
  {
    const { ctx, p } = await newPage();
    await register(p);
    await firstRound(p);
    await p.getByTestId('goal-theme-jobb').click();
    await p.getByTestId('goal-later').click();
    await sleep(400);
    const s = await settingsOf(p);
    ok(s.goalTheme === 'jobb' && s.dailyMinutes === null && s.dailyGoalPoints === 100 && s.roundSize === 10, 'bara målet valt: temat sparas, tid och inställningar oförändrade');
    await p.getByRole('link', { name: 'Till startsidan' }).click();
    await p.getByTestId('plan-line').waitFor();
    ok(/mål: Jobb\/studier/.test(await p.getByTestId('plan-line').innerText()), 'Hem visar målet utan vald tid');
    await ctx.close();
  }

  // ================================================================ 4) 320 px: ryms, tryckytor, ingen sidscroll
  {
    const { ctx, p } = await newPage({ viewport: { width: 320, height: 568 } });
    await register(p);
    await firstRound(p);
    for (const step of ['goal-theme-skoj', 'goal-time-10', 'goal-dialect-es-MX']) {
      ok(await overflowX(p) === 0, `320 px: ingen sidscroll (${step})`);
      const box = await p.getByTestId('goal-ask').boundingBox();
      ok(box.x >= 0 && box.x + box.width <= 320, `320 px: kortet ryms i bredd (${Math.round(box.x)}–${Math.round(box.x + box.width)})`);
      ok((await small(p, '[data-testid=goal-ask] button')).length === 0, `320 px: tryckytor >= 44 px (${step})`);
      await p.getByTestId(step).click();
    }
    ok(/10 min\/dag/.test(await p.getByTestId('goal-ask-plan').innerText()) && (await overflowX(p)) === 0, '320 px: planen visas utan sidscroll');
    await p.getByRole('link', { name: 'Till startsidan' }).click();
    await p.getByTestId('plan-line').waitFor();
    ok(await overflowX(p) === 0, '320 px: Hem med planen utan sidscroll');
    await ctx.close();
  }

  await browser.close();
  children.forEach((c) => c.kill());
  ok(errors.length === 0, `inga sidfel i konsolen${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  console.log(failures === 0 ? '\nALLT OK' : `\n${failures} FEL`);
  process.exit(failures === 0 ? 0 : 1);
})().catch((e) => { console.error(e); children.forEach((c) => c.kill()); process.exit(1); });
