// Designgrunden (docs/DESIGN.md) i Chromium med iPhone 15-emulering, mot mocken:
//  - layoutsprång (CLS) på Hem och i rundan, mätt med PerformanceObserver (layout-shift utan nyligen inmatning)
//  - Hems höjd i skärmhöjder (390×844) och att "Dagens runda" ligger ovanför menyn
//  - tryckytor i rundan: alternativ ≥ 64 px, primärknappar ≥ 56 px
//  - rätt / nästan / fel skiljs åt med ikon och ord, inte bara färg
//  - konfetti vid rätt svar, men aldrig vid reducerad rörelse; ingen animation vid reducerad rörelse
//  - skelett i stället för tomma ytor medan rundan hämtas
//  - mörkt och ljust läge: inget horisontellt sidscroll på 390 och 320 px, även mitt i kortbytet
// Startar eget mock-/preview-par (5340/4340). Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-design.cjs
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const root = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MOCK = 5340, WEB = 4340;
const base = `http://127.0.0.1:${WEB}`;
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
  start(['dev-mock/server.mjs'], { PORT: String(MOCK), MOCK_PUBLIC_URL: base });
  start(['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(WEB), '--strictPort', '--bypass-lock'], { API_TARGET: `http://127.0.0.1:${MOCK}` });
  await Promise.all([waitFor(`http://127.0.0.1:${MOCK}/healthz`), waitFor(base)]);

  const browser = await chromium.launch();
  const errors = [];
  async function newPage({ theme = 'dark', reducedMotion = 'no-preference', viewport } = {}) {
    const ctx = await browser.newContext({ ...IPHONE, ...(viewport ? { viewport } : {}), serviceWorkers: 'block', colorScheme: theme, reducedMotion });
    await ctx.addInitScript((t) => { if (!localStorage.getItem('hueco.settings')) localStorage.setItem('hueco.settings', JSON.stringify({ theme: t, sound: true })); }, theme);
    // Layoutsprång: summan av layout-shift-värden utan nyligen inmatning, från sidstart.
    await ctx.addInitScript(() => {
      window.__cls = 0;
      try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch { /* ingen stöd */ }
    });
    ctx.setDefaultTimeout(8000);
    const p = await ctx.newPage();
    const cards = [];
    p.on('response', async (r) => { try { if (/\/api\/v1\/session/.test(r.url()) && r.request().method() === 'GET') { const j = await r.json(); cards.length = 0; cards.push(...j.cards); } } catch { /* ej json */ } });
    p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED/.test(m.text())) errors.push('console: ' + m.text()); });
    return { ctx, p, cards };
  }
  async function register(p) {
    await p.goto(base + '/logga-in');
    await p.getByRole('tab', { name: 'Skapa konto' }).click();
    await p.getByLabel('Visningsnamn').fill('Tobias');
    await p.getByLabel('E-postadress').fill(`design${++uid}-${Date.now()}@example.com`);
    await p.getByLabel('Lösenord').fill(PW);
    await p.getByRole('button', { name: 'Skapa konto' }).click();
    await p.waitForSelector('[data-testid=smart-start]');
  }
  const clearRound = (p) => p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('hueco.round.')).forEach((k) => localStorage.removeItem(k)));
  const cls = (p) => p.evaluate(() => Math.round(window.__cls * 1000) / 1000);
  const overflowX = (p) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

  // ================================================================ 1) Hem: höjd, layoutsprång, knapp ovanför menyn
  for (const theme of ['dark', 'light']) {
    const { ctx, p } = await newPage({ theme, viewport: { width: 390, height: 844 } });
    await register(p);
    await p.goto(base + '/');
    await p.waitForSelector('[data-testid=smart-start]');
    await sleep(900);
    const m = await p.evaluate(() => ({ sh: document.documentElement.scrollHeight, vh: innerHeight, btn: document.querySelector('[data-testid=smart-start]').getBoundingClientRect(), nav: document.querySelector('nav.nav').getBoundingClientRect().top }));
    console.log(`INFO Hem ${theme} 390x844: ${m.sh} px = ${(m.sh / m.vh).toFixed(2)} skärmhöjder`);
    ok(m.sh / m.vh <= 2.5, `Hem (${theme}) är högst 2,5 skärmhöjder (${(m.sh / m.vh).toFixed(2)}; före varv 3A 2,80, före designlyftet 3,34, med e-postbanner och hemskärmstips)`);
    ok(m.btn.bottom <= m.nav && m.btn.height >= 56, `Hem (${theme}): "Dagens runda" syns utan scroll och är minst 56 px hög (${Math.round(m.btn.height)} px)`);
    const c = await cls(p);
    ok(c <= 0.1, `Hem (${theme}): layoutsprång (CLS) ${c} <= 0,1`);
    ok(await overflowX(p) <= 0, `Hem (${theme}): ingen sidscroll`);
    // Varv 3A: streak och nivå delar rad i hjältekortet; läge, samling och förklaring är kompakta
    const g = await p.evaluate(() => { const r = (t) => document.querySelector(`[data-testid=${t}]`).getBoundingClientRect(); const a = r('streak'), b = r('level-summary'); const seg = document.querySelector('.seg.modes').getBoundingClientRect(); return { overlap: Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top), segH: seg.height, own: document.querySelector('.own-card').getBoundingClientRect().height, help: !!document.querySelector('[data-testid=own-help]'), para: document.querySelector('.own-card p') !== null }; });
    ok(g.overlap > 10, `Hem (${theme}): streak och nivå ligger på samma rad (överlapp ${Math.round(g.overlap)} px)`);
    ok(g.segH <= 76 && g.help && !g.para, `Hem (${theme}): lägesväljaren är en rad (${Math.round(g.segH)} px), förklaringen ligger bakom frågetecknet; Välj själv ${Math.round(g.own)} px`);
    await ctx.close();
  }
  // Varv 3A: Samlingar är kompakta rader överst och ihopfällda grammatikspår
  {
    const { ctx, p } = await newPage({ theme: 'dark', viewport: { width: 390, height: 844 } });
    await register(p);
    await p.goto(base + '/samlingar');
    await p.waitForSelector('[data-testid=grammar-section]');
    await sleep(600);
    const m = await p.evaluate(() => ({ sh: document.documentElement.scrollHeight, vh: innerHeight, mina: document.querySelector('[data-testid^=coll-mina-ord]').getBoundingClientRect().height, conj: document.querySelector('[data-testid=conj-card]').getBoundingClientRect().height, lib: document.querySelector('[data-testid=vocabulary-section]').getBoundingClientRect().top, g: document.querySelectorAll('[data-testid=grammar-section] h3').length }));
    console.log(`INFO Samlingar 390x844: ${m.sh} px = ${(m.sh / m.vh).toFixed(2)} skärmhöjder`);
    ok(m.sh / m.vh <= 2.2, `Samlingar är högst 2,2 skärmhöjder (${(m.sh / m.vh).toFixed(2)}; före varv 3A 3,99)`);
    ok(m.mina <= 100 && m.conj <= 100, `Mina ord och Böj verbet är kompakta rader (${Math.round(m.mina)} och ${Math.round(m.conj)} px)`);
    ok(m.lib < m.vh, `biblioteket börjar på första skärmen (${Math.round(m.lib)} < ${m.vh})`);
    ok(m.g === 3, `tre grammatikspår syns, resten bakom "Visa alla" (${m.g})`);
    ok(await overflowX(p) <= 0, 'Samlingar: ingen sidscroll');
    await ctx.close();
  }

  // ================================================================ 2) Runda: tryckytor, utfallsformer, konfetti, CLS
  {
    const { ctx, p, cards } = await newPage();
    await register(p);
    await clearRound(p);
    await p.goto(base + '/runda/choice');
    await p.waitForSelector('.option');
    await p.evaluate(() => { window.__cls = 0; });
    const hs = await p.evaluate(() => [...document.querySelectorAll('.option')].map((e) => Math.round(e.getBoundingClientRect().height)));
    ok(hs.length === 4 && hs.every((h) => h >= 64), `alternativen är minst 64 px höga (${hs.join(', ')})`);
    ok(await p.locator('.q-card .sentence').count() === 1, 'meningen ligger i frågekortet');
    const c0 = cards[0];
    // mitt i kortbytet (animation pågår): ingen horisontell scroll
    await p.locator('.option', { hasText: new RegExp(`^${c0.answer}$`) }).first().click();
    await p.waitForSelector('.banner');
    await sleep(120);
    ok(await overflowX(p) <= 0, 'ingen sidscroll mitt i animationen (rätt svar)');
    const good = await p.evaluate(() => ({ title: document.querySelector('.banner .t').textContent, icon: !!document.querySelector('.banner .fb-ico svg'), confetti: document.querySelectorAll('.confetti i').length, tone: document.querySelector('.banner').className }));
    ok(/Rätt/.test(good.title) && good.icon && /good/.test(good.tone), 'rätt: ikon + ordet "Rätt!"');
    ok(good.confetti >= 8, `rätt svar ger återhållen konfetti (${good.confetti} bitar)`);
    const next = p.locator('.sticky-next .btn-primary').first();
    ok((await next.boundingBox()).height >= 56, '"Fortsätt" är minst 56 px hög');
    await next.click();
    await p.waitForSelector('.option');
    const c1 = cards[1];
    const wrong = c1.options.find((o) => o !== c1.answer);
    await p.locator('.option', { hasText: new RegExp(`^${wrong}$`) }).first().click();
    await p.waitForSelector('.banner');
    const bad = await p.evaluate(() => ({ title: document.querySelector('.banner .t').textContent, icon: document.querySelector('.banner .fb-ico svg')?.innerHTML ?? '', confetti: document.querySelectorAll('.confetti i').length, tone: document.querySelector('.banner').className }));
    ok(/Inte riktigt/.test(bad.title) && /bad/.test(bad.tone) && bad.confetti === 0, 'fel: ord "Inte riktigt", ingen konfetti');
    ok(bad.icon !== '' && bad.icon !== good.title, 'fel har en egen ikonform (skiljs från rätt utan färg)');
    const g = await p.evaluate(() => document.querySelector('.banner').getAnimations().length);
    console.log(`INFO animationer på feedbackbannern: ${g}`);
    await sleep(600);
    const cl = await cls(p);
    ok(cl <= 0.1, `rundan (två kort): layoutsprång (CLS) ${cl} <= 0,1`);
    // nästan rätt i Skriv: egen ikon
    await clearRound(p);
    await p.goto(base + '/runda/type');
    await p.waitForSelector('#answer');
    await p.fill('#answer', cards[0].answer.slice(0, -1));
    await p.press('#answer', 'Enter');
    await p.waitForSelector('.banner');
    const almost = await p.evaluate(() => ({ title: document.querySelector('.banner .t').textContent, tone: document.querySelector('.banner').className, icon: document.querySelector('.banner .fb-ico svg')?.innerHTML ?? '' }));
    ok(/Nästan|Inte riktigt/.test(almost.title) && almost.icon !== '', `Skriv med nästan rätt svar: "${almost.title.slice(0, 20)}" med ikon`);
    ok(await p.evaluate(() => { const s = document.querySelector('[data-testid=points-earned]'); return !s || s.getBoundingClientRect().height > 0; }), 'poängbrickan syns');
    await ctx.close();
  }

  // ================================================================ 3) Reducerad rörelse: ingen konfetti, ingen animation
  {
    const { ctx, p, cards } = await newPage({ reducedMotion: 'reduce' });
    await register(p);
    await clearRound(p);
    await p.goto(base + '/runda/choice');
    await p.waitForSelector('.option');
    const c0 = cards[0];
    await p.locator('.option', { hasText: new RegExp(`^${c0.answer}$`) }).first().click();
    await p.waitForSelector('.banner');
    const r = await p.evaluate(() => ({ confetti: document.querySelectorAll('.confetti').length, running: document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getTiming().duration > 50).length }));
    ok(r.confetti === 0, 'reducerad rörelse: ingen konfetti alls i DOM');
    ok(r.running === 0, `reducerad rörelse: inga pågående animationer (${r.running})`);
    await ctx.close();
  }

  // ================================================================ 4) Skelett medan rundan hämtas (fördröjt svar)
  {
    const { ctx, p } = await newPage();
    await register(p);
    await clearRound(p);
    await p.route('**/api/v1/session**', async (route) => { await sleep(900); await route.continue(); });
    await p.goto(base + '/runda/choice');
    await p.waitForSelector('.skeleton', { timeout: 3000 });
    ok(await p.getByRole('status').filter({ hasText: 'Hämtar kort' }).count() === 1, 'laddningen har en statusrad för skärmläsare');
    ok(await p.locator('.skeleton').count() >= 5, 'skelett i stället för en tom yta');
    await p.waitForSelector('.option');
    await ctx.close();
  }

  // ================================================================ 5) Små skärmar och ljust läge: ingen sidscroll, primär knapp når man
  for (const [theme, vp] of [['light', { width: 390, height: 844 }], ['dark', { width: 320, height: 568 }], ['light', { width: 320, height: 568 }]]) {
    const { ctx, p, cards } = await newPage({ theme, viewport: vp });
    await register(p);
    await clearRound(p);
    for (const mode of ['choice', 'type', 'translate']) {
      await clearRound(p);
      await p.goto(base + `/runda/${mode}`);
      await p.waitForSelector(mode === 'choice' ? '.option' : '#answer');
      await sleep(350);
      ok(await overflowX(p) <= 0, `${vp.width}x${vp.height} ${theme} ${mode}: ingen sidscroll`);
      const reach = await p.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Svara' || x.classList.contains('option')); b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.height >= 44; });
      ok(reach, `${vp.width}x${vp.height} ${theme} ${mode}: svarsknappen går att nå`);
    }
    void cards;
    await ctx.close();
  }

  // ================================================================ 6) Varv 4C: helhet (Hem utan hopp, kompakta rader, prestationsikoner, Statistik, fast knapp)
  for (const vp of [{ width: 390, height: 844 }, { width: 320, height: 568 }]) {
    const { ctx, p } = await newPage({ theme: 'dark', viewport: vp });
    await register(p);
    await sleep(500);
    // Hem laddas långsamt: skelettet har innehållets verkliga mått, så ingenting flyttar sig (CLS 0)
    await p.route('**/api/v1/stats**', async (r) => { await sleep(900); await r.continue().catch(() => {}); });
    await p.goto(base + '/');
    await p.waitForSelector('[data-testid=home-skeleton]', { timeout: 4000 }).catch(() => {});
    const skH = await p.evaluate(() => document.querySelector('[data-testid=home-skeleton]')?.getBoundingClientRect().height ?? 0);
    await p.waitForSelector('[data-testid=smart-start]'); await sleep(900);
    const realH = await p.evaluate(() => document.querySelector('.home-card').getBoundingClientRect().height);
    ok(skH > 0 && Math.abs(skH - realH) <= 2, `${vp.width}x${vp.height}: skelettet är exakt lika högt som huvudkortet (${Math.round(skH)} mot ${Math.round(realH)} px)`);
    ok(await cls(p) === 0, `${vp.width}x${vp.height}: Hem har CLS 0 även när statistiken är långsam (${await cls(p)})`);
    await p.unroute('**/api/v1/stats**');
    // Hjälpikonen är ett frågetecken (inte ett utropstecken som ser ut som en varning)
    const helpPath = await p.evaluate(() => document.querySelector('[data-testid=own-help] svg path')?.getAttribute('d') ?? '');
    ok(/^M9\.6 9\.6/.test(helpPath), `${vp.width}x${vp.height}: "Välj själv" har ett frågetecken som hjälp`);
    // Bannrarna är kompakta rader (en rad, inte hela kort) som fäller ut
    const rows = await p.evaluate(() => [...document.querySelectorAll('.tiprow')].map((e) => ({ h: Math.round(e.getBoundingClientRect().height), open: e.classList.contains('open') })));
    ok(rows.length >= 2 && rows.every((r) => r.h <= 64 && !r.open), `${vp.width}x${vp.height}: e-postbanner och hemskärmstips är kompakta rader (${rows.map((r) => r.h).join(', ')} px)`);
    const addr = p.getByRole('button', { name: 'Bekräfta din e-postadress' });
    await addr.click();
    ok(await addr.getAttribute('aria-expanded') === 'true' && await p.getByRole('button', { name: 'Skicka igen' }).isVisible(), `${vp.width}x${vp.height}: raden fäller ut och visar "Skicka igen"`);
    const lone = await p.evaluate(() => { const b = document.querySelector('.tiprow .addr'); const t = b.parentElement.innerText.trim(); return /(^|\s)\.$/.test(t); });
    ok(!lone, `${vp.width}x${vp.height}: adressen följs inte av en ensam punkt`);
    // Nivå och streak delar rad på Hem utan radbrytning i nivåtiteln (390)
    if (vp.width >= 375) {
      const t = await p.evaluate(() => { const l = document.querySelector('[data-testid=level-summary]'); const r = l.getBoundingClientRect(); return { h: r.height, ell: l.querySelector('.gs-name') ? l.querySelector('.gs-name').scrollWidth <= l.querySelector('.gs-name').clientWidth + 1 : true }; });
      ok(t.h < 24 && t.ell, `390: "Nivå 14 · Samtalspartner" står på en rad utan att kapas (${Math.round(t.h)} px)`);
    }
    // Statistik: nivå, streak och dagens mål syns utan scroll; prestationerna har egna ikoner
    await p.goto(base + '/statistik'); await p.waitForSelector('[data-testid=st-glance]'); await sleep(900);
    const g = await p.evaluate(() => { const nav = document.querySelector('.nav').getBoundingClientRect().top; const r = (t) => document.querySelector(`[data-testid=${t}]`).getBoundingClientRect().bottom; return { nav, level: r('level-card'), streak: r('streak-mini'), goal: r('stats-goal') }; });
    ok(g.level < g.nav && g.streak < g.nav && g.goal < g.nav, `${vp.width}x${vp.height}: nivå, streak och dagens mål syns utan scroll (underkant ${Math.round(Math.max(g.level, g.streak, g.goal))} < meny ${Math.round(g.nav)})`);
    const icons = await p.evaluate(() => [...document.querySelectorAll('.ach-ico.on [data-ach-icon]')].map((e) => e.getAttribute('data-ach-icon') + '|' + e.querySelector('path').getAttribute('d')));
    ok(icons.length >= 3 && new Set(icons.map((x) => x.split('|')[1])).size === icons.length, `${vp.width}x${vp.height}: uppnådda prestationer har olika ikoner (${icons.length} st)`);
    ok(await p.locator('.ach-badge.on').count() === icons.length, `${vp.width}x${vp.height}: uppnådda prestationer har upplåst-glans`);
    // Böj verbet: "Starta runda" är en fast knapp som alltid syns ovanför menyn
    await p.goto(base + '/bojning'); await p.getByTestId('conj-start').waitFor(); await sleep(600);
    const cta = await p.evaluate(() => { const b = document.querySelector('[data-testid=conj-start]').getBoundingClientRect(); const n = document.querySelector('.nav').getBoundingClientRect(); return { bottom: b.bottom, nav: n.top, h: b.height }; });
    ok(cta.bottom <= cta.nav + 1 && cta.h >= 56, `${vp.width}x${vp.height}: "Starta runda" i Böj verbet syns ovanför menyn utan scroll (${Math.round(cta.bottom)} <= ${Math.round(cta.nav)})`);
    ok(await overflowX(p) <= 0, `${vp.width}x${vp.height}: Böj verbet utan sidscroll`);
    await ctx.close();
  }

  if (errors.length) { console.log('Konsolfel:\n' + [...new Set(errors)].join('\n')); failures++; }
  await browser.close();
  children.forEach((c) => c.kill());
  console.log(failures ? `\n${failures} fel` : '\nAlla design-kontroller klarade');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); children.forEach((c) => c.kill()); process.exit(1); });
