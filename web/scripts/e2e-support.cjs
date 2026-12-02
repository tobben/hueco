// Stötta Hueco (S2, riktig Chromium mot mocken): den frivilliga donationslänken.
//  - av som standard: ingenting syns på Om, Inställningar eller Hem (ingen text, ingen länk, inget testid)
//  - på (Support__Url): kortet på Om, listraden i Inställningar (Övrigt, Om) och den avfärdbara raden på Hem
//  - länken öppnas i ny flik med rel noopener noreferrer, utan att sidan som öppnade den kan nås (window.opener null)
//  - ingen inbäddning, inga tredjepartsskript; ingen begäran till någon annan värd än mocken och själva länkmålet (som stubbas)
//  - Inställningar: höjden i standardläge (2,3 skärmhöjder) är oförändrad, raden är en listrad på minst 56 px
//  - Hem-raden: bara efter 14 dagar och 10 övade dagar, aldrig i förstagångsläget, avfärdas permanent per enhet, flyttar inget (CLS)
//  - tryckytor, 320 px, kontrast (4,5:1) i mörkt och ljust tema, egna tillgänglighetsregler
// Startar själv två mock-/preview-par (portar 5910/4910 och 5911/4911). Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-support.cjs
// SHOTS=<katalog> sparar skärmdumpar.
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const { auditDom } = require('./a11y-rules.cjs');
const root = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MOCK = 5910, WEB = 4910;          // mock 1: styrs under körning via POST /__mock/support
const MOCK2 = 5911, WEB2 = 4911;        // mock 2: MOCK_FRESH=1 (förstagångsläge) och donationslänken påslagen via miljövariabel
const base = `http://127.0.0.1:${WEB}`;
const base2 = `http://127.0.0.1:${WEB2}`;
const PW = 'ett-langt-losenord';
const URL_ON = 'https://ko-fi.com/hueco';
const SHOTS = process.env.SHOTS;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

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
const ctl = (b, port = MOCK) => fetch(`http://127.0.0.1:${port}/__mock/support`, { method: 'POST', body: JSON.stringify(b) });

(async () => {
  start(['dev-mock/server.mjs'], { PORT: String(MOCK), MOCK_PUBLIC_URL: base });
  start(['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(WEB), '--strictPort', '--bypass-lock'], { API_TARGET: `http://127.0.0.1:${MOCK}` });
  start(['dev-mock/server.mjs'], { PORT: String(MOCK2), MOCK_PUBLIC_URL: base2, MOCK_FRESH: '1', MOCK_SUPPORT_URL: URL_ON, MOCK_ACCOUNT_AGE_DAYS: '20' });
  start(['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(WEB2), '--strictPort', '--bypass-lock'], { API_TARGET: `http://127.0.0.1:${MOCK2}` });
  await Promise.all([waitFor(`http://127.0.0.1:${MOCK}/healthz`), waitFor(base), waitFor(`http://127.0.0.1:${MOCK2}/healthz`), waitFor(base2)]);
  const browser = await chromium.launch();
  const errors = [];
  const foreign = [];   // begäranden till andra värdar än mocken/previewen och länkmålet

  async function newCtx({ w = 390, h = 844, theme = 'dark' } = {}) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, serviceWorkers: 'block', colorScheme: theme, hasTouch: true, isMobile: true });
    await ctx.addInitScript((t) => { if (!localStorage.getItem('hueco.settings')) localStorage.setItem('hueco.settings', JSON.stringify({ theme: t })); }, theme);
    ctx.setDefaultTimeout(8000);
    // Länkmålet finns inte på nätet här: stubba det, så att vi kan se att fliken öppnas utan att lämna testet.
    await ctx.route('https://ko-fi.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>stub</title><p>Stub</p>' }));
    return ctx;
  }
  async function newPage(opts = {}) {
    const ctx = await newCtx(opts);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
    p.on('request', (r) => { const u = new URL(r.url()); if (!/^(127\.0\.0\.1|localhost)$/.test(u.hostname) && u.protocol.startsWith('http')) foreign.push(r.url()); });
    return { ctx, p };
  }
  async function register(p, b = base) {
    const email = `sup${++uid}-${Date.now()}@example.com`;
    await p.goto(b + '/logga-in');
    await p.getByRole('tab', { name: 'Skapa konto' }).click();
    await p.getByLabel('Visningsnamn').fill('Tobias');
    await p.getByLabel('E-postadress').fill(email);
    await p.getByLabel('Lösenord').fill(PW);
    await p.getByRole('button', { name: 'Skapa konto' }).click();
    await p.waitForSelector('[data-testid=smart-start], [data-testid=first-start]');
    // Bekräfta e-posten (en obekräftad adress tvingar Konto öppet i Inställningar och ger en banner på Hem): som ett vanligt konto.
    const port = b === base2 ? MOCK2 : MOCK;
    const mail = (await (await fetch(`http://127.0.0.1:${port}/__mock/mails?to=${encodeURIComponent(email)}`)).json()).filter((m) => m.purpose === 'verify-email').at(-1);
    await fetch(`http://127.0.0.1:${port}/api/v1/auth/verify-email`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: mail.token }) });
    await Promise.all([p.waitForResponse((r) => /\/api\/v1\/me$/.test(r.url()) && r.status() === 200), p.goto(b + '/')]);
    await p.waitForSelector('[data-testid=smart-start], [data-testid=first-start]');
    await sleep(400);
    return email;
  }
  /** Går till en sida och väntar in att /about hunnit svara (annars kan "ingenting syns" bara betyda "inte laddat än"). */
  async function visit(p, url, ready, b = base) {
    await Promise.all([p.waitForResponse((r) => /\/api\/v1\/about$/.test(r.url())), p.goto(b + url)]);
    await p.waitForSelector(ready);
    await sleep(900);   // entréanimationer och senare hämtningar klara före geometrimätning
  }
  const anySupport = (p) => p.evaluate(() => ({
    testids: document.querySelectorAll('[data-testid^=support]').length,
    text: /Stötta Hueco|bjuda på en kaffe|Gillar du Hueco/.test(document.body.innerText),
    ext: [...document.querySelectorAll('a[target=_blank]')].filter((a) => /ko-fi|buymeacoffee|swish/.test(a.href)).length
  }));
  const openOvrigt = async (p) => {
    const b = p.locator('#ovrigt > h2 > button');
    await b.waitFor();
    if ((await b.getAttribute('aria-expanded')) === 'false') await b.click();
    await p.locator('#ovrigt > [role=region]').waitFor({ state: 'visible' });
    await sleep(500);
  };
  const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: true }); };
  const overflowX = (p) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  /** Kontrast mellan elementets textfärg och första ärvda bakgrund som inte är genomskinlig. */
  const contrast = (p, sel) => p.evaluate((s) => {
    const el = document.querySelector(s); if (!el) return 0;
    const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); const v = m[1].split(',').map(Number); return { r: v[0], g: v[1], b: v[2], a: v[3] ?? 1 }; };
    const lum = ({ r, g, b }) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    let bg = { r: 255, g: 255, b: 255, a: 1 };
    for (let n = el; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c.a > 0.99) { bg = c; break; } }
    const fg = parse(getComputedStyle(el).color);
    const a = lum(fg), b = lum(bg);
    return Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100;
  }, sel);

  try {
    // ============================================================ 1) Av som standard: ingenting syns
    {
      await ctl({ url: '', accountAgeDays: 20 });
      const { ctx, p } = await newPage();
      await register(p);
      await visit(p, '/', '[data-testid=smart-start]');
      let s = await anySupport(p);
      ok(s.testids === 0 && !s.text && s.ext === 0, `av: Hem visar ingenting (testid ${s.testids}, text ${s.text}, länkar ${s.ext}), trots ett 20 dagar gammalt övat konto`);
      await visit(p, '/om', 'text=Källor och licenser');
      s = await anySupport(p);
      ok(s.testids === 0 && !s.text && s.ext === 0, `av: Om-sidan visar ingenting (${JSON.stringify(s)})`);
      await visit(p, '/installningar', '#ovrigt');
      const offDefault = await p.evaluate(() => document.documentElement.scrollHeight);
      await openOvrigt(p);
      s = await anySupport(p);
      ok(s.testids === 0 && !s.text && s.ext === 0, `av: Inställningar (Övrigt öppet) visar ingenting (${JSON.stringify(s)})`);
      const offH = await p.evaluate(() => document.querySelector('#ovrigt').offsetHeight);
      const omRows = await p.locator('#ovrigt .sg').last().locator('.sr').count();

      // ============================================================ 2) På: Om-sidan, kortet
      await ctl({ url: URL_ON });
      await visit(p, '/om', '[data-testid=support-card]');
      const card = p.getByTestId('support-card');
      ok(await card.isVisible(), 'på: Om-sidan visar kortet');
      ok((await card.innerText()).includes('Hueco är gratis och utan reklam'), 'på: texten är varm och ärlig (gratis och utan reklam)');
      ok(!/\d+\s*(kr|%|av \d+)|mål|saknas|behöver/i.test(await card.innerText()), 'på: ingen räknare, inget mål, inget skuldbeläggande i kortet');
      ok(await card.getByRole('heading', { level: 2, name: 'Stötta Hueco' }).count() === 1, 'på: kortet har en h2 "Stötta Hueco"');
      const link = card.getByTestId('support-link');
      const attrs = await link.evaluate((a) => ({ href: a.href, target: a.target, rel: a.rel, label: a.getAttribute('aria-label'), h: a.getBoundingClientRect().height, tag: a.tagName }));
      ok(attrs.tag === 'A' && attrs.href === URL_ON, `på: länken är en vanlig <a> mot ${attrs.href}`);
      ok(attrs.target === '_blank' && /\bnoopener\b/.test(attrs.rel) && /\bnoreferrer\b/.test(attrs.rel), `på: target=_blank, rel="${attrs.rel}"`);
      ok(/öppnas i ny flik/.test(attrs.label) && attrs.label.startsWith('Stötta Hueco'), `på: namnet säger att den öppnas i ny flik ("${attrs.label}")`);
      ok(attrs.h >= 44, `på: länkens tryckyta är minst 44 px (${Math.round(attrs.h)} px)`);
      ok(await link.locator('svg[aria-hidden=true]').count() === 1, 'på: ikon för extern länk (dekorativ)');
      ok(await p.evaluate(() => document.querySelectorAll('iframe, script[src*="ko-fi"], script[src*="buymeacoffee"], link[href*="ko-fi"]').length) === 0, 'på: ingen iframe och inget tredjepartsskript');
      const [popup] = await Promise.all([ctx.waitForEvent('page'), link.click()]);
      await popup.waitForLoadState();
      ok(popup.url().startsWith(URL_ON), `på: klicket öppnar en ny flik (${popup.url()})`);
      ok(await popup.evaluate(() => window.opener === null), 'på: den nya fliken når inte appen (window.opener är null)');
      ok(p.url().includes('/om'), 'på: appens egen flik ligger kvar på Om-sidan');
      await popup.close();
      await p.bringToFront();
      for (const w of [390, 320]) {
        await p.setViewportSize({ width: w, height: 844 });
        await sleep(300);
        ok(await overflowX(p) <= 0, `på: Om-sidan har ingen sidscroll på ${w} px`);
      }
      await p.setViewportSize({ width: 390, height: 844 });
      await shot(p, 'om-dark-390');
      ok((await contrast(p, '.support-text-p')) >= 4.5, `på: brödtextens kontrast i kortet ≥ 4,5 (${await contrast(p, '.support-text-p')}, mörkt)`);
      ok((await contrast(p, '.support-fine')) >= 4.5, `på: bitexten ≥ 4,5 (${await contrast(p, '.support-fine')}, mörkt)`);
      ok((await contrast(p, '.support-btn')) >= 4.5, `på: knappens text ≥ 4,5 (${await contrast(p, '.support-btn')}, mörkt)`);
      let audit = await p.evaluate(auditDom);
      ok(audit.length === 0, `på: Om-sidan klarar de egna tillgänglighetsreglerna${audit.length ? ' ' + JSON.stringify(audit.slice(0, 3)) : ''}`);

      // ============================================================ 3) På: Inställningar, listraden
      await visit(p, '/installningar', '#ovrigt');
      const ob = p.locator('#ovrigt > h2 > button');
      if ((await ob.getAttribute('aria-expanded')) === 'true') { await ob.click(); await sleep(600); }   // avsnittets läge minns från förra besöket
      const h = await p.evaluate(() => ({ sh: document.documentElement.scrollHeight, vh: innerHeight }));
      ok(Math.abs(h.sh - offDefault) <= 2, `på: standardhöjden är oförändrad mot när funktionen är av (${h.sh} px mot ${offDefault} px)`);
      const rowsHidden = await p.locator('#ovrigt [data-testid=support-settings-link]').count();
      ok(h.sh / h.vh <= 2.3, `på: Inställningar i standardläge är högst 2,3 skärmhöjder (${(h.sh / h.vh).toFixed(2)}; raden ligger i det hopfällda avsnittet Övrigt)`);
      ok(rowsHidden === 1, 'på: raden finns i DOM i Övrigt (hopfällt tills avsnittet öppnas)');
      await openOvrigt(p);
      const row = p.getByTestId('support-settings-link');
      ok(await row.isVisible(), 'på: Inställningar, Övrigt, Om visar raden "Stötta Hueco"');
      const ra = await row.evaluate((a) => ({ href: a.href, target: a.target, rel: a.rel, label: a.getAttribute('aria-label'), h: a.offsetHeight, cls: a.className, inList: !!a.closest('.sg-list'), tag: a.tagName }));
      ok(ra.tag === 'A' && ra.href === URL_ON && ra.target === '_blank' && /noopener/.test(ra.rel) && /noreferrer/.test(ra.rel), `på: raden är en <a> med target=_blank rel="${ra.rel}"`);
      ok(ra.inList && /\bsr\b/.test(ra.cls), 'på: raden är en listrad i samma grupp som "Om Hueco och källor"');
      ok(ra.h >= 56, `på: radens höjd är minst 56 px (${ra.h} px, offsetHeight)`);
      ok(/öppnas i ny flik/.test(ra.label), `på: radens namn säger ny flik ("${ra.label}")`);
      const onH = await p.evaluate(() => document.querySelector('#ovrigt').offsetHeight);
      console.log(`INFO Inställningar, Övrigt öppet: avsnittets höjd ${offH} px utan och ${onH} px med raden (${onH - offH} px extra, ${omRows} rader i Om-gruppen utan)`);
      ok(onH - offH <= 90, `på: raden ökar avsnittet Övrigt med högst 90 px (${onH - offH} px)`);
      for (const w of [390, 320]) { await p.setViewportSize({ width: w, height: 844 }); await sleep(300); ok(await overflowX(p) <= 0, `på: Inställningar har ingen sidscroll på ${w} px`); }
      await p.setViewportSize({ width: 390, height: 844 });
      await row.scrollIntoViewIfNeeded();
      await sleep(300);
      await shot(p, 'installningar-ovrigt-dark-390');
      ok((await contrast(p, '.support-row .sr-label')) >= 4.5, `på: radens text ≥ 4,5 (${await contrast(p, '.support-row .sr-label')}, mörkt)`);
      ok((await contrast(p, '.support-row-hint')) >= 4.5, `på: radens hjälptext ≥ 4,5 (${await contrast(p, '.support-row-hint')}, mörkt)`);
      audit = await p.evaluate(auditDom);
      ok(audit.length === 0, `på: Inställningar klarar de egna tillgänglighetsreglerna${audit.length ? ' ' + JSON.stringify(audit.slice(0, 3)) : ''}`);
      const [popup2] = await Promise.all([ctx.waitForEvent('page'), row.click()]);
      await popup2.waitForLoadState();
      ok(popup2.url().startsWith(URL_ON), 'på: raden i Inställningar öppnar länken i en ny flik');
      await popup2.close();
      await ctx.close();
    }

    // ============================================================ 4) Hem-raden: villkor, avfärdande, CLS
    {
      const hem = (p) => visit(p, '/', '[data-testid=smart-start]');
      const nudge = (p) => p.getByTestId('support-nudge');
      const tops = (p) => p.evaluate(() => ({ smart: Math.round(document.querySelector('[data-testid=smart-start]').getBoundingClientRect().top), own: Math.round(document.querySelector('.own-card').getBoundingClientRect().top), words: Math.round(document.querySelector('.words-card').getBoundingClientRect().top), coll: Math.round(document.querySelector('[data-testid=placement-row], [data-testid=placement-card]').getBoundingClientRect().top) }));
      const homeMetrics = (p) => p.evaluate(() => ({ sh: document.documentElement.scrollHeight, vh: innerHeight, cls: Math.round(window.__cls * 1000) / 1000 }));
      const addCls = (ctx) => ctx.addInitScript(() => { window.__cls = 0; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch { /* inget stöd */ } });

      // a) för ungt konto (0 dagar) och ett gammalt men utan påslagen adress
      await ctl({ url: URL_ON, accountAgeDays: 0 });
      const young = await newPage();
      await register(young.p);
      await hem(young.p);
      ok(await nudge(young.p).count() === 0, 'Hem: inget nytt konto (0 dagar) ser raden, även om adressen är satt och historiken är lång');
      await young.ctx.close();

      // b) 13 dagar gammalt: fortfarande inte
      await ctl({ accountAgeDays: 13 });
      const t13 = await newPage();
      await register(t13.p);
      await hem(t13.p);
      ok(await nudge(t13.p).count() === 0, 'Hem: 13 dagar gammalt konto ser inte raden');
      await t13.ctx.close();

      // c) 14 dagar: raden syns (efter att /about svarat), sist på sidan
      await ctl({ accountAgeDays: 14 });
      const { ctx, p } = await newPage();
      await addCls(ctx);
      await register(p);
      // Baslinje: samma sida med funktionen av
      await ctl({ url: '' });
      await hem(p);
      const baseTops = await tops(p);
      const baseM = await homeMetrics(p);
      await ctl({ url: URL_ON });
      await hem(p);
      const n = nudge(p);
      await n.waitFor({ state: 'visible' });
      ok(true, 'Hem: 14 dagar gammalt övat konto ser raden');
      const onTops = await tops(p);
      const onM = await homeMetrics(p);
      ok(JSON.stringify(baseTops) === JSON.stringify(onTops), `Hem: raden flyttar inget ovanför (${JSON.stringify(baseTops)} mot ${JSON.stringify(onTops)})`);
      const geo = await p.evaluate(() => { const r = document.querySelector('[data-testid=support-nudge]').getBoundingClientRect(); const c = document.querySelector('[data-testid=placement-row], [data-testid=placement-card]').getBoundingClientRect(); const nav = document.querySelector('nav.nav').getBoundingClientRect(); return { top: Math.round(r.top + scrollY), collBottom: Math.round(c.bottom + scrollY), h: document.querySelector('[data-testid=support-nudge]').offsetHeight, navTop: Math.round(nav.top) }; });
      ok(geo.top >= geo.collBottom, `Hem: raden ligger under allt befintligt innehåll (rad ${geo.top} px, nivåraden slutar ${geo.collBottom} px)`);
      console.log(`INFO Hem 390x844: ${baseM.sh} px (${(baseM.sh / baseM.vh).toFixed(2)} skärmhöjder) utan raden, ${onM.sh} px (${(onM.sh / onM.vh).toFixed(2)}) med raden; radens höjd ${geo.h} px; CLS ${baseM.cls} utan, ${onM.cls} med (laddad om, två sidladdningar)`);
      ok(onM.sh / onM.vh <= 2.5, `Hem med raden är högst 2,5 skärmhöjder (${(onM.sh / onM.vh).toFixed(2)})`);
      ok(onM.cls <= 0.1 && onM.cls <= baseM.cls + 0.001, `Hem: raden ger inget layoutsprång (CLS ${onM.cls}, utan raden ${baseM.cls})`);
      const na = await p.evaluate(() => { const a = document.querySelector('[data-testid=support-nudge-link]'); const x = document.querySelector('[data-testid=support-nudge-dismiss]'); const rr = x.getBoundingClientRect(); return { href: a.href, target: a.target, rel: a.rel, label: a.getAttribute('aria-label'), h: a.offsetHeight, xw: Math.round(rr.width), xh: Math.round(rr.height), xlabel: x.getAttribute('aria-label') }; });
      ok(na.href === URL_ON && na.target === '_blank' && /noopener/.test(na.rel) && /noreferrer/.test(na.rel) && /öppnas i ny flik/.test(na.label), `Hem: raden är en extern länk (target=_blank, rel="${na.rel}", namn "${na.label}")`);
      ok(na.h >= 56 && na.xw >= 44 && na.xh >= 44, `Hem: radens tryckyta ${na.h} px och stängknappen ${na.xw}x${na.xh} px (minst 56 respektive 44)`);
      ok(/för alltid/.test(na.xlabel), `Hem: stängknappen säger att den döljer raden för alltid ("${na.xlabel}")`);
      ok(await p.locator('[data-testid=support-nudge] [role=dialog], [role=dialog]').count() === 0, 'Hem: ingen dialog, ingen blockering');
      ok((await contrast(p, '.support-nudge .lrow-title')) >= 4.5 && (await contrast(p, '.support-nudge .lrow-sub')) >= 4.5, `Hem: radens texter ≥ 4,5 (${await contrast(p, '.support-nudge .lrow-title')} / ${await contrast(p, '.support-nudge .lrow-sub')}, mörkt)`);
      const audit = await p.evaluate(auditDom);
      ok(audit.length === 0, `Hem: egna tillgänglighetsregler${audit.length ? ' ' + JSON.stringify(audit.slice(0, 3)) : ''}`);
      await p.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
      await sleep(400);
      await shot(p, 'hem-nudge-dark-390');
      for (const w of [375, 320]) { await p.setViewportSize({ width: w, height: 700 }); await sleep(300); ok(await overflowX(p) <= 0, `Hem: ingen sidscroll på ${w} px med raden`); }
      await p.setViewportSize({ width: 320, height: 568 });
      await sleep(300);
      await p.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
      await sleep(300);
      await shot(p, 'hem-nudge-dark-320');
      await p.setViewportSize({ width: 390, height: 844 });

      // d) färre än 10 övade dagar (stats stubbas): ingen rad
      await p.route(/\/api\/v1\/stats(\?|$)/, async (route) => {
        const r = await route.fetch(); const j = await r.json();
        j.perDay = j.perDay.map((d, i) => ({ ...d, count: i < 9 ? 3 : 0 }));
        await route.fulfill({ response: r, json: j });
      });
      await hem(p);
      ok(await nudge(p).count() === 0, 'Hem: 9 övade dagar av 30 räcker inte, ingen rad');
      await p.unroute(/\/api\/v1\/stats(\?|$)/);
      await p.route(/\/api\/v1\/stats(\?|$)/, async (route) => {
        const r = await route.fetch(); const j = await r.json();
        j.perDay = j.perDay.map((d, i) => ({ ...d, count: i < 10 ? 3 : 0 }));
        await route.fulfill({ response: r, json: j });
      });
      await hem(p);
      ok(await nudge(p).count() === 1, 'Hem: exakt 10 övade dagar ger raden');
      await p.unroute(/\/api\/v1\/stats(\?|$)/);

      // e) avfärda: försvinner, fokus flyttas, kvar efter omladdning och i en ny flik, men en annan enhet (ny kontext) ser den igen
      await hem(p);
      await n.waitFor({ state: 'visible' });
      await p.getByTestId('support-nudge-dismiss').click();
      await p.waitForSelector('[data-testid=support-nudge]', { state: 'detached' });
      ok(true, 'Hem: Dölj tar bort raden direkt');
      ok(await p.evaluate(() => document.activeElement && document.activeElement.tagName === 'H1'), 'Hem: fokus flyttas till rubriken när raden försvinner');
      ok(await p.evaluate(() => localStorage.getItem('hueco.support.dismissed')) === '1', 'Hem: avfärdandet sparas på enheten (kv hueco.support.dismissed)');
      await hem(p);
      ok(await nudge(p).count() === 0, 'Hem: raden är kvar borta efter omladdning (permanent per enhet)');
      await visit(p, '/om', '[data-testid=support-card]');
      ok(await p.getByTestId('support-card').isVisible(), 'Om-sidan visar fortfarande kortet efter att Hem-raden avfärdats (bara raden är avfärdad)');
      const state = await ctx.storageState();
      await ctx.close();
      // ny enhet = ny kontext utan lagring: inloggning krävs, så använd en ny registrering på samma slags konto
      const other = await newPage();
      await register(other.p);
      await hem(other.p);
      ok(await nudge(other.p).count() === 1, 'Hem: en annan enhet (utan avfärdandet) ser raden');
      await other.ctx.close();
      void state;

      // f) flaggan av: raden syns inte
      const flagged = await newPage();
      await flagged.ctx.addInitScript(() => localStorage.setItem('hueco.flag.supportNudge', '0'));
      await register(flagged.p);
      await hem(flagged.p);
      ok(await nudge(flagged.p).count() === 0, 'Hem: flaggan hueco.flag.supportNudge=0 stänger av raden');
      await flagged.ctx.close();

      // g) ljust tema
      await ctl({ accountAgeDays: 20 });
      const lt = await newPage({ theme: 'light' });
      await register(lt.p);
      await hem(lt.p);
      await nudge(lt.p).waitFor({ state: 'visible' });
      ok((await contrast(lt.p, '.support-nudge .lrow-title')) >= 4.5 && (await contrast(lt.p, '.support-nudge .lrow-sub')) >= 4.5, `Hem: radens texter ≥ 4,5 i ljust tema (${await contrast(lt.p, '.support-nudge .lrow-title')} / ${await contrast(lt.p, '.support-nudge .lrow-sub')})`);
      await lt.p.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
      await sleep(400);
      await shot(lt.p, 'hem-nudge-light-390');
      await visit(lt.p, '/om', '[data-testid=support-card]');
      ok((await contrast(lt.p, '.support-text-p')) >= 4.5 && (await contrast(lt.p, '.support-fine')) >= 4.5 && (await contrast(lt.p, '.support-btn')) >= 4.5, `Om: kortets texter och knapp ≥ 4,5 i ljust tema (${await contrast(lt.p, '.support-text-p')} / ${await contrast(lt.p, '.support-fine')} / ${await contrast(lt.p, '.support-btn')})`);
      await shot(lt.p, 'om-light-390');
      const a2 = await lt.p.evaluate(auditDom);
      ok(a2.length === 0, `Om (ljust): egna tillgänglighetsregler${a2.length ? ' ' + JSON.stringify(a2.slice(0, 3)) : ''}`);
      await visit(lt.p, '/installningar', '#ovrigt');
      await openOvrigt(lt.p);
      await lt.p.getByTestId('support-settings-link').scrollIntoViewIfNeeded();
      await sleep(300);
      ok((await contrast(lt.p, '.support-row .sr-label')) >= 4.5 && (await contrast(lt.p, '.support-row-hint')) >= 4.5, `Inställningar: radens text och hjälptext ≥ 4,5 i ljust tema (${await contrast(lt.p, '.support-row .sr-label')} / ${await contrast(lt.p, '.support-row-hint')})`);
      await shot(lt.p, 'installningar-ovrigt-light-390');
      await lt.ctx.close();
    }

    // ============================================================ 5) Aldrig i förstagångsläget (mock 2: nya konton är helt nya, adressen påslagen, kontot räknas som 20 dagar gammalt)
    {
      const { ctx, p } = await newPage();
      await register(p, base2);
      await p.waitForSelector('[data-testid=first-start]');
      await Promise.all([p.waitForResponse((r) => /\/api\/v1\/about$/.test(r.url())).catch(() => null), p.goto(base2 + '/')]);
      await p.waitForSelector('[data-testid=first-start]');
      await sleep(900);
      const s = await anySupport(p);
      ok(s.testids === 0 && !s.text && s.ext === 0, `förstagångsläget: Hem visar aldrig donationsraden, trots adress och 20 dagar gammalt konto (${JSON.stringify(s)})`);
      await shot(p, 'hem-forstagang-dark-390');
      // Om-sidan visar kortet även här (en lugn sida man söker upp själv): det är bara Hem-raden som väntar
      await Promise.all([p.waitForResponse((r) => /\/api\/v1\/about$/.test(r.url())), p.goto(base2 + '/om')]);
      await p.waitForSelector('[data-testid=support-card]');
      ok(true, 'förstagångsläget: Om-sidan visar kortet (adressen kommer från MOCK_SUPPORT_URL)');
      await ctx.close();
    }

    // ============================================================ 6) Ingen annan värd än länkmålet
    ok(foreign.every((u) => u.startsWith(URL_ON)), `inga begäranden till främmande värdar förutom länkmålet vid klick (${[...new Set(foreign.map((u) => new URL(u).host))].join(', ') || 'inga'})`);
  } catch (e) {
    console.log('FEL ' + (e && e.stack || e));
    failures++;
  }
  ok(errors.length === 0, `inga konsol- eller sidfel${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  await browser.close();
  children.forEach((c) => c.kill());
  console.log(failures ? `\n${failures} FEL` : '\nAlla kontroller OK');
  process.exit(failures ? 1 : 0);
})();
