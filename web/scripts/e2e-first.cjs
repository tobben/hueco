// "Första minuten" (ADR 0019) i riktig Chromium med iPhone 15-emulering, mot mocken med helt nya konton (MOCK_FRESH=1):
//  - ett nytt konto ser ett stort "Börja" (inte hela startsidan), nivåfrågan som valfritt kort, inga bannrar och inget hemskärmstips
//  - från registrerad till första rättade svar: högst 4 tryck (mål), och tiden mäts
//  - första rundan är 5 kort i Flerval, slutar med en glad sammanfattning och en tydlig "Dagens runda"-knapp
//  - efter första rundan: hemskärmstipset och e-postpåminnelsen kommer, nivåkortet ligger kvar som lugnt tips
//  - e-postspärr (servern kräver bekräftelse): vänlig skärm, går vidare av sig själv när man kommer tillbaka efter att ha bekräftat
//  - tryckytor >= 44 px, fält 16 px, ingen sidscroll på 320 px, tomma lägen förklarar nästa steg
//  - feedbacken i första rundan: lugn feedback i alla rundor: högst 4 knappar utöver orden, rätt/fel, rätt svar, meningen ifylld, stor Fortsätt, diskret "Mer" (ADR 0019)
// Startar eget mock-/preview-par (portar 5480/4480 och 5481/4481). Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-first.cjs
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const root = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
  const stack = async (mock, web, env) => {
    const base = `http://127.0.0.1:${web}`;
    start(['dev-mock/server.mjs'], { PORT: String(mock), MOCK_PUBLIC_URL: base, MOCK_FRESH: '1', ...env });
    start(['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(web), '--strictPort', '--bypass-lock'], { API_TARGET: `http://127.0.0.1:${mock}` });
    await Promise.all([waitFor(`http://127.0.0.1:${mock}/healthz`), waitFor(base)]);
    return { base, mock };
  };
  const open = await stack(5480, 4480, {});
  const gated = await stack(5481, 4481, { MOCK_REQUIRE_VERIFIED: '1' });

  const browser = await chromium.launch();
  const errors = [];
  async function newPage(opts = {}) {
    const ctx = await browser.newContext({ ...IPHONE, ...opts, serviceWorkers: 'block' });
    ctx.setDefaultTimeout(8000);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED/.test(m.text())) errors.push('console: ' + m.text()); });
    // Tryck räknas på riktiga pekhändelser (inte fill/goto): ett tryck = ett click eller tap från användaren.
    await p.addInitScript(() => { window.__taps = 0; addEventListener('click', (e) => { if (e.isTrusted) window.__taps++; }, true); });
    return { ctx, p };
  }
  const taps = (p) => p.evaluate(() => window.__taps);
  async function register(p, base, name = 'Tobias') {
    const email = `first${++uid}-${Date.now()}@example.com`;
    await p.goto(base + '/logga-in');
    await p.getByRole('tab', { name: 'Skapa konto' }).click();
    await p.getByLabel('Visningsnamn').fill(name);
    await p.getByLabel('E-postadress').fill(email);
    await p.getByLabel('Lösenord').fill(PW);
    await p.getByRole('button', { name: 'Skapa konto' }).click();
    return email;
  }
  const overflowX = (p) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const audit = (p) => p.evaluate(() => {
    const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
    const small = [...document.querySelectorAll('button, a[href], [role=tab], input')].filter(vis).filter((e) => e.getBoundingClientRect().height < 43.5 && !e.closest('p, li'))
      .map((e) => `${(e.getAttribute('aria-label') || e.textContent || e.id).trim().slice(0, 24)} ${Math.round(e.getBoundingClientRect().height)}px`);
    const fields = [...document.querySelectorAll('input, textarea')].filter(vis).filter((e) => parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => e.id);
    return { small, fields };
  });

  // ================================================================ 1) öppen server: registrerad -> första rättade svar
  {
    const { ctx, p } = await newPage();
    await register(p, open.base);
    await p.getByTestId('first-start').waitFor();
    const t0 = Date.now();   // klockan startar när startsidan visas
    const tapsAtHome = await taps(p);   // tryck som gjorts i registreringen (flik + knapp) ingår inte: räkningen börjar på Hem
    const home = await p.getByTestId('first-run').innerText();
    ok(/Börja/.test(home) && /Fem korta meningar/.test(home), 'nytt konto: Hem visar förstagångskortet med ett stort "Börja"');
    ok((await p.getByRole('button').filter({ hasText: /^Börja/ }).count()) === 1, 'det finns en enda "Börja"-knapp');
    const nb = await p.getByTestId('first-start').boundingBox();
    ok(nb.height >= 60 && nb.y + nb.height <= (await p.locator('.nav').boundingBox()).y, `"Börja" är stor (${Math.round(nb.height)} px) och syns utan scroll ovanför menyn`);
    const pc = await p.getByTestId('placement-card').innerText();
    ok(/Kan du redan lite spanska\?/.test(pc) && /under 5 minuter/.test(pc), 'nivåfrågan "Kan du redan lite spanska?" finns som valfritt kort');
    const body = await p.locator('body').innerText();
    ok(!/Bekräfta din e-postadress/.test(body) && !(await p.getByTestId('install-hint').count()), 'inga bannrar eller hemskärmstips i vägen första gången');
    ok(!/Behärskning|Spelläge|Flerval|Samlingar\n|Inlärda ord/.test(body.replace(/Hem\s+Samlingar\s+Statistik/, '')), 'inga lägen, samlingar eller statistik på första skärmen');
    ok(await overflowX(p) === 0, 'ingen sidscroll på Hem (390 px)');
    const a = await audit(p);
    ok(a.small.length === 0, `tryckytor >= 44 px på Hem (${a.small.join(', ') || 'alla'})`);
    await p.screenshot({ path: process.env.SHOTS ? `${process.env.SHOTS}/first-home.png` : undefined, fullPage: true }).catch(() => undefined);

    await p.getByTestId('first-start').click();                       // tryck 1
    await p.waitForSelector('.option');
    ok(new URL(p.url()).pathname === '/runda/choice' && (await p.locator('.option').count()) >= 2, 'Börja startar en runda i Flerval, utan val av läge');
    await p.locator('.option').first().click();                        // tryck 2
    await p.waitForSelector('.banner');
    const n = (await taps(p)) - tapsAtHome;
    const ms = Date.now() - t0;
    ok(n <= 4, `från Hem till första rättade svar: ${n} tryck (mål <= 4)`);
    console.log(`INFO ${n} tryck och ${ms} ms från Hem till första rättade svar (e2e, mock)`);
    ok(/1\/5/.test(await p.locator('body').innerText()), 'första rundan har 5 kort');

    for (let i = 1; i < 5; i++) {
      await p.getByRole('button', { name: /^(Fortsätt|Avsluta)/ }).click();
      await p.waitForSelector('.option');
      await p.locator('.option').first().click();
      await p.waitForSelector('.banner');
    }
    await p.getByRole('button', { name: /^(Fortsätt|Avsluta)/ }).click();
    await p.getByTestId('first-done').waitFor();
    const done = await p.locator('.screen').innerText();
    ok(/Snyggt/.test(done) && /av 5 rätt/.test(done), 'slutet är en glad sammanfattning ("x av 5 rätt")');
    const next = p.getByTestId('first-next');
    ok(/Dagens runda/.test(await next.innerText()) && (await next.boundingBox()).height >= 44, 'tydlig nästa-steg-knapp "Dagens runda" (>= 44 px)');
    ok(await overflowX(p) === 0, 'ingen sidscroll i sammanfattningen');
    await next.click();
    await p.waitForSelector('.option, #answer');
    ok(new URL(p.url()).searchParams.get('smart') === '1', '"Dagens runda" startar Dagens runda');

    // efter första rundan: normala Hem, hemskärmstips och e-postpåminnelse kommer nu
    await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('hueco.round.')).forEach((k) => localStorage.removeItem(k)));
    await p.goto(open.base + '/');
    await p.waitForSelector('text=Dagens runda');
    ok(!(await p.getByTestId('first-run').count()), 'efter första rundan visas den vanliga startsidan');
    ok(await p.getByText('Bekräfta din e-postadress').count() === 1, 'e-postpåminnelsen visas först nu');
    ok(await p.getByTestId('placement-card').count() === 1 && !/btn-primary/.test(await p.getByTestId('placement-card').innerHTML()), 'nivåkortet ligger kvar som lugnt tips');
    await p.getByTestId('own-help').click();
    await p.getByTestId('own-help-sheet').waitFor();
    ok(/Läge är hur du svarar/.test(await p.getByTestId('own-help-sheet').innerText()), 'läge och samling förklaras bakom frågetecknet (ark)');
    await p.keyboard.press('Escape');
    await ctx.close();
  }

  // ================================================================ 2) hemskärmstips: inte i vägen första gången, kommer efter första rundan (iPhone-Safari)
  {
    const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
    const { ctx, p } = await newPage({ userAgent: UA });
    await register(p, open.base);
    await p.getByTestId('first-start').waitFor();
    ok(!(await p.getByTestId('install-hint').count()), 'iPhone-Safari: inget hemskärmstips före första rundan');
    await p.getByTestId('first-start').click();
    for (let i = 0; i < 5; i++) {
      await p.waitForSelector('.option'); await p.locator('.option').first().click();
      await p.getByRole('button', { name: /^(Fortsätt|Avsluta)/ }).click();
    }
    await p.getByTestId('first-done').waitFor();
    await p.getByRole('link', { name: 'Till startsidan' }).click();
    await p.getByTestId('install-hint').waitFor();
    ok(true, 'iPhone-Safari: hemskärmstipset visas efter första rundan');
    await ctx.close();
  }

  // ================================================================ 3) 320 px
  {
    const { ctx, p } = await newPage({ viewport: { width: 320, height: 568 }, isMobile: true });
    await register(p, open.base, 'Maria José');
    await p.getByTestId('first-start').waitFor();
    ok(await overflowX(p) === 0, '320 px: ingen sidscroll på Hem');
    const b = await p.getByTestId('first-start').boundingBox();
    ok(b.y + b.height <= (await p.locator('.nav').boundingBox()).y, '320x568: "Börja" syns utan scroll');
    await p.getByTestId('first-start').click();
    await p.waitForSelector('.option');
    ok(await overflowX(p) === 0, '320 px: ingen sidscroll i rundan');
    await ctx.close();
  }

  // ================================================================ 3b) feedbacken är lugn i ALLA rundor (varv 2A): bara utfallet, resten bakom "Mer"
  {
    const controls = (p) => p.evaluate(() => {
      const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
      return [...document.querySelectorAll('main.screen button, main.screen a[href]')].filter(vis)
        .map((e) => ({ word: e.classList.contains('word-btn'), name: (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 40), h: Math.round(e.getBoundingClientRect().height), w: Math.round(e.getBoundingClientRect().width) }));
    });
    for (const [label, opts] of [['390 px', {}], ['320 px', { viewport: { width: 320, height: 568 }, isMobile: true }]]) {
      const { ctx, p } = await newPage(opts);
      await register(p, open.base);
      await p.getByTestId('first-start').waitFor();
      await p.getByTestId('first-start').click();
      await p.waitForSelector('.option');
      await p.locator('.option').first().click();
      await p.getByTestId('first-continue').waitFor();           // vänta in feedbacken innan något läses
      const all = await controls(p);
      const list = all.filter((c) => !c.word);
      ok(list.length <= 4, `${label}: högst 4 synliga knappar utöver orden i feedbacken (stäng, Ångra, Mer, Fortsätt): ${list.length}: ${list.map((c) => c.name).join(' | ')}`);
      ok(all.filter((c) => c.word).length >= 2, `${label}: meningens ord är knappar (${all.filter((c) => c.word).length})`);
      const txt = await p.locator('main.screen').innerText();
      ok(!/Förklara|Min anteckning|Kan redan|Slå upp ord|Spela igen|Räknas som|Behärskning|Frekvens/.test(txt), `${label}: ingen förklaring, anteckning, Kan redan, Slå upp ord eller statistik synlig`);
      ok(/Rätt|Inte riktigt/.test(await p.locator('.banner .t').innerText()) && /Rätt svar|Rätt ord|rätt är/i.test(await p.locator('.banner .d').innerText()), `${label}: rätt eller fel och rätt svar står i resultatet`);
      const sent = await p.getByTestId('sentence-words').innerText();
      ok(!/_{2,}|…|\.\.\./.test(sent) && (await p.locator('[data-testid=sentence-words] .word-btn.answer').innerText()).length > 0, `${label}: meningen visas med luckan ifylld ("${sent.slice(0, 40)}")`);
      const cont = await p.getByTestId('first-continue').boundingBox();
      const more = await p.getByTestId('more-open').boundingBox();
      ok(cont.height >= 44 && cont.width >= 200, `${label}: Fortsätt är stor (${Math.round(cont.width)}x${Math.round(cont.height)} px)`);
      ok(more.height >= 44 && more.width >= 44, `${label}: "Mer" är en tryckyta på minst 44 px (${Math.round(more.width)}x${Math.round(more.height)})`);
      ok(/^Mer/.test(await p.getByTestId('more-open').getAttribute('aria-label') ?? ''), `${label}: "Mer" har en VoiceOver-etikett`);
      ok(await overflowX(p) === 0, `${label}: ingen sidscroll i feedbacken`);
      const a = await audit(p);
      ok(a.small.length === 0, `${label}: tryckytor >= 44 px i feedbacken (${a.small.join(', ') || 'alla'})`);

      // "Mer" öppnar ett ark med allt som annars fanns i feedbacken, grupperat.
      await p.getByTestId('more-open').click();
      await p.getByTestId('more-sheet').waitFor();
      await p.getByRole('button', { name: 'Kan redan' }).waitFor();
      await p.getByRole('button', { name: 'Slå upp ord' }).waitFor();
      ok(await p.getByRole('dialog', { name: 'Mer om meningen' }).count() === 1, `${label}: Mer är en modal dialog med rubriken "Mer om meningen"`);
      ok(await p.locator('.mer-group').count() >= 4, `${label}: innehållet i Mer är grupperat (${await p.locator('.mer-group').count()} grupper)`);
      ok(await overflowX(p) === 0, `${label}: ingen sidscroll med Mer öppet`);
      await p.keyboard.press('Escape');
      await p.getByTestId('more-sheet').waitFor({ state: 'detached' });
      await p.waitForFunction(() => document.activeElement?.getAttribute('data-testid') === 'more-open').catch(() => undefined);
      ok(await p.evaluate(() => document.activeElement?.getAttribute('data-testid')) === 'more-open', `${label}: fokus går tillbaka till Mer när arket stängs`);
      await p.getByRole('button', { name: /^Fortsätt/ }).click();
      await p.waitForSelector('.option');
      await p.locator('.option').first().click();
      await p.getByTestId('first-continue').waitFor();
      ok(await p.getByRole('button', { name: 'Kan redan' }).count() === 0, `${label}: nästa kort börjar lugnt igen`);
      await ctx.close();
    }

    // En vanlig runda (inte första) använder samma lugna vy med "Mer".
    const { ctx, p } = await newPage();
    await register(p, open.base);
    await p.getByTestId('first-start').waitFor();   // registreringen är klar (och sessionen sparad) innan vi går vidare
    await p.goto(open.base + '/runda/choice');
    await p.waitForSelector('.option');
    await p.locator('.option').first().click();
    await p.getByTestId('more-open').waitFor();
    const list = (await controls(p)).filter((c) => !c.word);
    ok(list.length <= 4 && (await p.getByRole('button', { name: 'Slå upp ord' }).count()) === 0,
      `vanlig runda: samma lugna feedback (${list.length} knappar utöver orden, Slå upp ord bara i Mer)`);
    await ctx.close();
  }

  // ================================================================ 4) nivåfrågan är inget hinder: testet kan göras, och man kan ändå börja
  {
    const { ctx, p } = await newPage();
    await register(p, open.base);
    await p.getByTestId('placement-card').click();
    await p.getByRole('button', { name: 'Starta testet' }).waitFor();
    ok(new URL(p.url()).pathname === '/placering', '"Kan du redan lite spanska?" öppnar placeringstestet');
    await p.getByRole('link', { name: 'Tillbaka' }).click();
    await p.getByTestId('first-start').waitFor();
    ok(true, 'tillbaka från testet utan att göra det: "Börja" finns kvar');
    await ctx.close();
  }

  // ================================================================ 5) tomma lägen förklarar nästa steg
  {
    const { ctx, p } = await newPage();
    await register(p, open.base);
    await p.getByTestId('first-start').waitFor();
    await p.goto(open.base + '/samlingar');
    await p.getByTestId('coll-mina-ord-empty').waitFor();
    ok(/Spara ord från ordboken/.test(await p.getByTestId('coll-mina-ord-empty').innerText()), 'Samlingar: Mina ord (tomt) förklarar hur man sparar ord');
    await p.goto(open.base + '/mina-ord');
    await p.getByTestId('mywords-empty').waitFor();
    ok(/Svara på en mening/.test(await p.getByTestId('mywords-empty').innerText()), 'Mina ord (tomt) förklarar stegen');
    await ctx.close();
  }

  // ================================================================ 6) servern kräver bekräftad e-post: vänlig skärm som går vidare själv
  {
    const { ctx, p } = await newPage();
    const email = await register(p, gated.base);
    await p.getByRole('heading', { name: 'Ett steg kvar' }).waitFor();
    const t = await p.locator('main').innerText();
    ok(/Tryck på länken i mejlet/.test(t) && t.includes(email), 'spärrskärmen: kort, vänlig text med adressen');
    ok((await overflowX(p)) === 0 && (await audit(p)).small.length === 0, 'spärrskärmen: ingen sidscroll, tryckytor >= 44 px');
    // Bekräfta via mejlet i en annan flik, kom tillbaka: appen går vidare utan att man trycker på något.
    const mail = (await (await fetch(`http://127.0.0.1:${gated.mock}/__mock/mails?to=${encodeURIComponent(email)}`)).json()).filter((m) => m.purpose === 'verify-email').at(-1);
    await fetch(`http://127.0.0.1:${gated.mock}/api/v1/auth/verify-email`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: mail.token }) });
    const before = await taps(p);
    await p.evaluate(() => { window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); });
    await p.getByTestId('first-start').waitFor({ timeout: 10000 });
    ok((await taps(p)) === before, 'efter bekräftelsen går appen vidare till "Börja" utan ett enda tryck');
    await p.getByTestId('first-start').click();
    await p.waitForSelector('.option');
    ok(true, 'första rundan fungerar efter bekräftelsen');
    await ctx.close();
  }

  await browser.close();
  children.forEach((c) => c.kill());
  ok(errors.length === 0, `inga sidfel i konsolen${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  console.log(failures === 0 ? '\nALLT OK' : `\n${failures} FEL`);
  process.exit(failures === 0 ? 0 : 1);
})().catch((e) => { console.error(e); children.forEach((c) => c.kill()); process.exit(1); });
