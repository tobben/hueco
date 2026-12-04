// Ordförrådet över tid (E14-03) och produktmått för ägaren (E14-12), ADR 0027, i riktig Chromium mot mocken:
//  - nytt konto: Statistik > Framsteg visar en vänlig inbjudan och ingen graf
//  - med data: rubriken "~N ord du kan · +M senaste månaden", linjegrafen i SVG (bana, textalternativ, tabell), meningen om hur mycket text du förstår,
//    ärlig förklaring ("uppskattning", "Så räknar vi")
//  - 320 px och 390 px: ingen sidscroll, grafen ryms, tryckytor >= 44 px, a11y-reglerna; bred skärm: kortet syns
//  - administratörens vy /admin/matt: aktiva, retention per kohort, studietid; ingen e-post; vanlig användare får 403-vyn; 320 px ryms
//  - inga konsolfel, ingen begäran till någon annan värd än mocken
// Startar eget mock-/preview-par (portar 5560/4560, plus E2E_PORT_OFFSET). Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-progress.cjs
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const { auditDom } = require('./a11y-rules.cjs');
const root = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const OFF = Number(process.env.E2E_PORT_OFFSET || 0);
const MOCK = 5560 + OFF, WEB = 4560 + OFF;
const base = `http://127.0.0.1:${WEB}`;
const mock = `http://127.0.0.1:${MOCK}`;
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
const errors = [], foreign = [];
let uid = 0;

(async () => {
  // MOCK_FRESH: nya konton är helt nya (inga kort, inga ord), som på servern.
  start(['dev-mock/server.mjs'], { PORT: String(MOCK), MOCK_PUBLIC_URL: base, MOCK_FRESH: '1' });
  start(['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(WEB), '--strictPort', '--bypass-lock'], { API_TARGET: mock });
  await Promise.all([waitFor(`${mock}/healthz`), waitFor(base)]);
  const browser = await chromium.launch();

  async function newPage({ w = 390, h = 844, theme = 'dark' } = {}) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, serviceWorkers: 'block', colorScheme: theme, hasTouch: w < 900, isMobile: w < 900 });
    await ctx.addInitScript((t) => { if (!localStorage.getItem('hueco.settings')) localStorage.setItem('hueco.settings', JSON.stringify({ theme: t })); }, theme);
    ctx.setDefaultTimeout(8000);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
    p.on('request', (r) => { const u = new URL(r.url()); if (!/^(127\.0\.0\.1|localhost)$/.test(u.hostname) && u.protocol.startsWith('http')) foreign.push(r.url()); });
    return { ctx, p };
  }
  async function register(p, email = `fr${++uid}-${Date.now()}@example.com`, name = 'Framsteg') {
    await p.goto(base + '/logga-in');
    await p.getByRole('tab', { name: 'Skapa konto' }).click();
    await p.getByLabel('Visningsnamn').fill(name);
    await p.getByLabel('E-postadress').fill(email);
    await p.getByLabel('Lösenord').fill(PW);
    await p.getByRole('button', { name: 'Skapa konto' }).click();
    await p.waitForSelector('[data-testid=smart-start], [data-testid=first-start]');
    return email;
  }
  const post = async (p, body) => (await (await fetch(`${mock}${p}`, { method: 'POST', body: JSON.stringify(body) })).json());
  const overflowX = (p) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const textOf = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ').trim();
  const tooSmall = (p, sel) => p.evaluate((s) => [...document.querySelectorAll(s)].filter((b) => { const r = b.getBoundingClientRect(); return b.offsetParent !== null && (r.height < 43.5 || r.width < 43.5); }).map((b) => (b.textContent || b.tagName).trim().slice(0, 30)), sel);

  try {
    // ============================================================ 1) Nytt konto: vänlig vy utan graf
    {
      const { ctx, p } = await newPage();
      await register(p);
      await p.goto(base + '/statistik?flik=framsteg');
      await p.waitForSelector('[data-testid=vocab-progress]');
      ok(await p.locator('[data-testid=vocab-empty]').isVisible(), 'nytt konto: en vänlig inbjudan i stället för en graf');
      ok((await textOf(p.locator('[data-testid=vocab-empty]'))).includes('första runda'), 'inbjudan säger vad som händer härnäst');
      ok(await p.locator('[data-testid=chart-vocab]').count() === 0, 'ingen graf utan data');
      ok(await p.locator('[data-testid=vocab-headline]').count() === 0, 'ingen rubrik med siffror utan data');
      ok(await overflowX(p) <= 0, 'ingen sidscroll i tomt läge');
      await ctx.close();
    }

    // ============================================================ 2) Med data, 390 px
    const email = `fr-data-${Date.now()}@example.com`;
    {
      const { ctx, p } = await newPage();
      await register(p, email);
      await post('/__mock/game', { email, learned: 1248 });
      await p.goto(base + '/statistik?flik=framsteg');
      await p.waitForSelector('[data-testid=chart-vocab]');
      const head = await textOf(p.locator('[data-testid=vocab-headline]'));
      ok(/^~[\d  ]+ ord du kan · \+[\d  ]+ senaste månaden$/.test(head), `rubriken följer mönstret "~N ord du kan · +M senaste månaden" (${head})`);
      ok(/~1[  ]250 ord/.test(head), `siffran är avrundad till närmaste tiotal (${head})`);
      ok((await textOf(p.locator('[data-testid=vocab-progress] .st-count'))) === 'uppskattning', 'kortet säger att det är en uppskattning');
      const understand = await textOf(p.locator('[data-testid=vocab-understand]'));
      ok(/^Om texten du läser: du förstår ungefär \d+(,\d)? % av orden i vanlig text\.$/.test(understand), `meningen om hur mycket text du förstår (${understand})`);

      const svg = p.locator('[data-testid=chart-vocab]');
      ok(await svg.getAttribute('role') === 'img', 'grafen är en bild för skärmläsare');
      const aria = await svg.getAttribute('aria-label');
      ok(/^Linjediagram: uppskattat antal ord du kan, \d+ dagar med aktivitet\. Från ungefär .* till ungefär /.test(aria), `grafen har ett textalternativ med början och slut (${aria})`);
      const d = await svg.locator('path.line').getAttribute('d');
      ok(/^M[\d. ]+( L[\d. ]+){5,}$/.test(d), 'linjen är en bana med flera punkter');
      const box = await svg.boundingBox();
      ok(box.width <= 390 - 31 && box.width > 200 && box.x >= 0, `grafen ryms i skärmen (${Math.round(box.width)} px bred)`);
      ok(await overflowX(p) <= 0, 'ingen sidscroll på 390 px');

      const how = p.locator('[data-testid=vocab-how]');
      ok(await how.evaluate((x) => !x.open), '"Så räknar vi" är hopfälld från början');
      await how.locator('summary').click();
      ok((await textOf(how)).includes('uppskattning, inte ett test'), '"Så räknar vi" är ärlig om osäkerheten');
      await p.locator('[data-testid=vocab-progress] .progress-table summary').click();
      const rows = await p.locator('[data-testid=vocab-table] tbody tr').count();
      ok(rows >= 6, `tabellen har en rad per dag med data (${rows})`);
      ok((await tooSmall(p, '[data-testid=vocab-progress] summary')).length === 0, 'tabell- och förklaringsraderna har tryckyta ≥ 44 px');
      ok((await tooSmall(p, '[data-testid=st-tabs] button')).length === 0, 'flikarna har tryckyta ≥ 44 px');
      ok((await p.evaluate(auditDom, { minTarget: 44 })).length === 0, `a11y-reglerna: inga brott (${JSON.stringify(await p.evaluate(auditDom, { minTarget: 44 })).slice(0, 200)})`);
      ok(await p.locator('[data-testid=vocab-progress]').evaluate((el) => !!el.closest('.st-page[data-tab=framsteg]') && getComputedStyle(el).display !== 'none'), 'kortet hör till fliken Framsteg och syns där');

      // Översikten visar det inte (fliken håller sig till sitt innehåll).
      await p.goto(base + '/statistik?flik=oversikt');
      await p.waitForSelector('[data-testid=st-glance]');
      ok(!(await p.locator('[data-testid=vocab-progress]').isVisible()), 'kortet visas inte på fliken Översikt');
      await ctx.close();
    }

    // ============================================================ 3) 320 px
    {
      const smallEmail = `fr-small-${Date.now()}@example.com`;
      const { ctx, p } = await newPage({ w: 320, h: 640, theme: 'light' });
      await register(p, smallEmail);
      await post('/__mock/game', { email: smallEmail, learned: 4300 });
      await p.goto(base + '/statistik?flik=framsteg');
      await p.waitForSelector('[data-testid=chart-vocab]');
      ok(await overflowX(p) <= 0, 'ingen sidscroll på 320 px');
      const box = await p.locator('[data-testid=chart-vocab]').boundingBox();
      ok(box.x >= 0 && box.x + box.width <= 320, `grafen ryms på 320 px (${Math.round(box.x)}–${Math.round(box.x + box.width)})`);
      const hbox = await p.locator('[data-testid=vocab-headline]').boundingBox();
      ok(hbox.x >= 0 && hbox.x + hbox.width <= 320, 'rubriken ryms på 320 px');
      ok((await tooSmall(p, '[data-testid=vocab-progress] summary, [data-testid=st-tabs] button')).length === 0, 'tryckytor ≥ 44 px på 320 px');
      await p.locator('[data-testid=vocab-progress] .progress-table summary').click();
      ok(await overflowX(p) <= 0, 'ingen sidscroll med tabellen öppen på 320 px');
      ok((await p.evaluate(auditDom, { minTarget: 44 })).length === 0, 'a11y-reglerna: inga brott på 320 px');
      await ctx.close();
    }

    // ============================================================ 4) Bred skärm
    {
      const wideEmail = `fr-wide-${Date.now()}@example.com`;
      const { ctx, p } = await newPage({ w: 1280, h: 900 });
      await register(p, wideEmail);
      await post('/__mock/game', { email: wideEmail, learned: 800 });
      await p.goto(base + '/statistik');
      await p.waitForSelector('[data-testid=chart-vocab]');
      ok(await p.locator('[data-testid=vocab-progress]').isVisible(), 'bred skärm: kortet visas utan flikar');
      ok(await overflowX(p) <= 0, 'bred skärm: ingen sidscroll');
      await ctx.close();
    }

    // ============================================================ 5) Administratörens mått
    {
      const { ctx, p } = await newPage({ w: 320, h: 700 });
      await register(p, `fr-user-${Date.now()}@example.com`);
      await p.goto(base + '/admin/matt');
      await p.getByTestId('admin-forbidden').waitFor();
      ok((await p.getByTestId('admin-forbidden').innerText()).includes('bara för administratörer'), 'vanlig användare får det vänliga 403-meddelandet på /admin/matt');
      await ctx.close();
    }
    {
      const { ctx, p } = await newPage({ w: 320, h: 700 });
      await register(p, 'admin@example.com', 'Chefen');
      await p.goto(base + '/admin/matt');
      await p.getByTestId('admin-metrics').waitFor();
      ok(await p.getByRole('heading', { level: 1, name: 'Mått' }).isVisible(), 'sidan har en h1 "Mått"');
      const tabs = await p.locator('.fb-admin-tabs a').allInnerTexts();
      ok(tabs.join(',') === 'Rapporter,Feedback,Mått', `fliken Mått ligger bredvid Rapporter och Feedback (${tabs.join(',')})`);
      ok(await p.getByTestId('admin-tab-metrics').getAttribute('aria-current') === 'page', 'aktuell flik markeras (aria-current)');
      const active = await textOf(p.getByTestId('am-active'));
      ok(/3.*senaste dygnet.*9.*7 dagar.*21.*30 dagar/.test(active), `aktiva användare 1/7/30 dagar (${active})`);
      const ret = await textOf(p.getByTestId('am-retention'));
      ok(/54,2 %.*dag 1 \(13 av 24\)/.test(ret) && /27,8 %.*dag 7/.test(ret) && /–.*dag 30/.test(ret), `retention dag 1/7/30 (${ret})`);
      ok(await p.locator('[data-testid=am-cohorts] tbody tr').count() === 3, 'kohorttabellen har en rad per registreringsvecka');
      ok(await p.locator('[data-testid=am-study] tbody tr').count() === 4, 'studietiden har fyra veckor');
      ok(!/@/.test(await p.getByTestId('admin-metrics').innerText()), 'ingen e-postadress syns någonstans');
      ok(await overflowX(p) <= 0, 'ingen sidscroll på 320 px');
      ok((await tooSmall(p, '.fb-admin-tabs a')).length === 0, 'flikarna har tryckyta ≥ 44 px');
      ok((await p.evaluate(auditDom, { minTarget: 44 })).length === 0, 'a11y-reglerna: inga brott i måttvyn');
      await ctx.close();
    }

    ok(errors.length === 0, `inga konsolfel eller sidfel (${errors.slice(0, 3).join(' | ')})`);
    ok(foreign.length === 0, `inga begäran till andra värdar än mocken (${foreign.slice(0, 2).join(' ')})`);
  } catch (e) {
    console.log('FEL ' + (e && e.stack || e));
    failures++;
  } finally {
    await browser.close();
    for (const c of children) c.kill();
  }
  console.log(failures === 0 ? '\nAlla kontroller OK' : `\n${failures} kontroll(er) FEL`);
  process.exit(failures === 0 ? 0 : 1);
})();
