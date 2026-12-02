// Inställningar i hopfällbara avsnitt (riktig Chromium mot mocken): standardläge, mus och tangentbord, hopfällt innehåll är
// inte fokuserbart och inte i tillgänglighetsträdet, minne efter omladdning, hash-länkar, obekräftad e-post öppnar Konto,
// alla etiketter finns kvar, skärmens höjd, ingen horisontell scroll på 320 px, Om-sidans versionsrad.
// Startar själv ett mock-/preview-par (portar 5430/4430). Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-settings.cjs
// SHOTS=<katalog> sparar skärmdumpar (mörkt och ljust, 320/375/390 px).
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const root = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MOCK = 5430, WEB = 4430;
const base = `http://127.0.0.1:${WEB}`;
const api = `http://127.0.0.1:${MOCK}/api/v1`;
const PW = 'ett-langt-losenord';
const SECTIONS = [['ovning', 'Övning'], ['utseende', 'Utseende och ljud'], ['konto', 'Konto'], ['data', 'Mina data'], ['ovrigt', 'Övrigt']];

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

  async function newPage({ w = 390, h = 844, theme = 'dark' } = {}) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, serviceWorkers: 'block', colorScheme: theme, hasTouch: true, isMobile: true });
    await ctx.addInitScript((t) => { if (!localStorage.getItem('hueco.settings')) localStorage.setItem('hueco.settings', JSON.stringify({ theme: t })); }, theme);
    ctx.setDefaultTimeout(8000);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
    return { ctx, p };
  }
  async function register(p, verify = true) {
    const email = `set${++uid}-${Date.now()}@example.com`;
    await p.goto(base + '/logga-in');
    await p.getByRole('tab', { name: 'Skapa konto' }).click();
    await p.getByLabel('Visningsnamn').fill('Tobias');
    await p.getByLabel('E-postadress').fill(email);
    await p.getByLabel('Lösenord').fill(PW);
    await p.getByRole('button', { name: 'Skapa konto' }).click();
    await p.waitForSelector('text=Starta runda');
    if (verify) {
      const mail = (await (await fetch(`http://127.0.0.1:${MOCK}/__mock/mails?to=${encodeURIComponent(email)}`)).json()).filter((m) => m.purpose === 'verify-email').at(-1);
      await fetch(`${api}/auth/verify-email`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: mail.token }) });
      // Appen cachar `me` (och räknar ut vilka avsnitt som tvingas öppna när skärmen monteras). E-posten bekräftades vid sidan om appen, så
      // låt appen först hämta `me` på nytt (som den gör på Hem), annars beror standardläget på om cachen hunnit uppdateras (flak 2 av 10).
      await Promise.all([p.waitForResponse((r) => /\/api\/v1\/me$/.test(r.url()) && r.status() === 200), p.goto(base + '/')]);
      await p.waitForSelector('text=Starta runda');
      await new Promise((r) => setTimeout(r, 400));
    }
    return email;
  }
  const btn = (p, id) => p.locator(`#${id} > h2 > button`);
  const expanded = async (p, id) => (await btn(p, id).getAttribute('aria-expanded')) === 'true';
  const states = async (p) => Object.fromEntries(await Promise.all(SECTIONS.map(async ([id]) => [id, await expanded(p, id)])));
  const gotoSettings = async (p, hash = '') => { await p.goto(base + '/installningar' + hash); await btn(p, 'ovning').waitFor(); await p.waitForSelector('#newpd'); };

  try {
    // ---------- standardläge (verifierad användare, iPhone 13) ----------
    const { ctx, p } = await newPage();
    await register(p, true);
    await p.goto(base + '/'); await p.waitForSelector('text=Starta runda');
    await gotoSettings(p);
    const heads = await p.locator('main h2').allInnerTexts();
    ok(JSON.stringify(heads.map((t) => t.trim())) === JSON.stringify(SECTIONS.map((s) => s[1])), `fem h2-rubriker i rätt ordning (${heads.join(' | ')})`);
    ok(await p.getByRole('heading', { level: 1 }).count() === 1, 'exakt en h1');
    const st = await states(p);
    ok(JSON.stringify(st) === JSON.stringify({ ovning: true, utseende: true, konto: false, data: false, ovrigt: false }), `standard: Övning och Utseende och ljud öppna, resten hopfällda (${JSON.stringify(st)})`);
    const m = await p.evaluate(() => ({ sh: document.documentElement.scrollHeight, vh: innerHeight }));
    const screens = m.sh / m.vh;
    console.log(`INFO Inställningar i standardläge på 390x844: ${m.sh} px = ${screens.toFixed(2)} skärmhöjder`);
    // 2,3 före påminnelsesektionen (ADR 0013), som nu är synlig som standard när servern har push på (mocken har det): ca 65 px extra.
    // Budgeten höjd medvetet från 2,5 till 2,6 i designvarv 1 (docs/DESIGN.md): den nya grunden ger fältens och knapparnas ytor mer luft (radier, 52 px knappar, radavstånd 1,3) och Inställningar mätte 2,50. Inställningar byggs om i varv 2; då ska budgeten tillbaka till 2,5 eller lägre.
    ok(screens <= 2.6, `skärmens höjd i standardläge är högst 2,6 skärmhöjder (${screens.toFixed(2)}; före ombyggnaden 4,87)`);

    // Hopfällt innehåll: ingen Tab-stopp, inget i tillgänglighetsträdet, men finns kvar i DOM.
    ok(await p.getByRole('button', { name: 'Logga ut', exact: true }).count() === 0, 'hopfällt: "Logga ut" finns inte i tillgänglighetsträdet');
    ok(!/Logga ut|Hämta min data|Dolda meningar|Radera mitt konto/.test(await p.locator('main').ariaSnapshot()), 'hopfällt: ariaSnapshot nämner inget innehåll från Konto, Mina data eller Övrigt');
    ok(await p.locator('#konto [role=region]').getAttribute('hidden') !== null && await p.locator('#konto input').first().isHidden(), 'hopfällt: panelen har hidden och fälten är dolda');
    const tabbed = new Set();
    await p.locator('body').click({ position: { x: 1, y: 1 } });
    for (let i = 0; i < 60; i++) {
      await p.keyboard.press('Tab');
      tabbed.add(await p.evaluate(() => { const a = document.activeElement; return a ? `${a.id}|${a.closest('[role=region][id]')?.parentElement?.id ?? ''}` : ''; }));
    }
    const inHidden = [...tabbed].filter((k) => /\|(konto|data|ovrigt)$/.test(k));
    ok(inHidden.length === 0, `hopfällt: Tab hamnar aldrig i Konto, Mina data eller Övrigt (${inHidden.join(',') || 'inga'})`);
    ok([...tabbed].some((k) => k.endsWith('|ovning')) && [...tabbed].some((k) => k.endsWith('|utseende')), 'öppna avsnitt går att nå med Tab');

    // Tryckyta och synlig fokusmarkering.
    for (const [id, name] of SECTIONS) {
      const box = await btn(p, id).boundingBox();
      ok(box.height >= 44 && box.width >= 200, `${name}: rubrikknappen är minst 44 px hög (${Math.round(box.height)})`);
    }
    await btn(p, 'konto').focus();
    await p.keyboard.press('Shift+Tab'); await p.keyboard.press('Tab');   // tangentbordsfokus så att :focus-visible gäller
    const outline = await btn(p, 'konto').evaluate((e) => { const c = getComputedStyle(e); return { w: parseFloat(c.outlineWidth), s: c.outlineStyle }; });
    ok(outline.w >= 2 && outline.s !== 'none', `fokusmarkering syns på rubrikknappen (${outline.w}px ${outline.s})`);
    ok((await p.locator('#konto .set-chev').count()) === 1 && (await p.locator('#konto .set-chev').evaluate((e) => getComputedStyle(e).transform)) === 'none', 'stängt: pilen pekar ner (ingen rotation)');

    // Mus: öppna Konto.
    await btn(p, 'konto').click();
    ok(await expanded(p, 'konto'), 'mus: klick öppnar Konto (aria-expanded=true)');
    ok((await p.locator('#konto .set-chev').evaluate((e) => getComputedStyle(e).transform)) !== 'none', 'öppet: pilen är vänd (indikator utöver färg)');
    ok(await p.getByRole('button', { name: 'Logga ut', exact: true }).isVisible(), 'Konto öppet: "Logga ut" syns och finns i tillgänglighetsträdet');
    // Tangentbord: Enter öppnar, Mellanslag stänger Mina data.
    await btn(p, 'data').focus();
    await p.keyboard.press('Enter');
    ok(await expanded(p, 'data') && await p.getByRole('button', { name: 'Hämta min data' }).isVisible(), 'tangentbord: Enter öppnar Mina data');
    await p.keyboard.press('Space');
    ok(!(await expanded(p, 'data')) && await p.getByRole('button', { name: 'Hämta min data' }).count() === 0, 'tangentbord: Mellanslag stänger Mina data igen');
    await p.keyboard.press('Space');   // öppna igen så att minnet nedan har både öppet och stängt
    await btn(p, 'ovning').click();    // stäng Övning (standard öppen)

    // Minne per enhet efter omladdning.
    await p.reload(); await btn(p, 'ovning').waitFor();
    const st2 = await states(p);
    ok(JSON.stringify(st2) === JSON.stringify({ ovning: false, utseende: true, konto: true, data: true, ovrigt: false }), `omladdning: valen minns (${JSON.stringify(st2)})`);
    ok(await p.getByRole('spinbutton', { name: 'Meningar per runda' }).count() === 0, 'omladdning: stängd Övning har inget nåbart innehåll');
    await btn(p, 'ovning').click(); await btn(p, 'konto').click(); await btn(p, 'data').click();   // tillbaka till standard

    // Hash-länkar: öppnar rätt avsnitt även när användaren stängt det.
    await p.goto(base + '/'); await p.waitForSelector('text=Starta runda'); await p.goto(base + '/installningar#konto'); await p.waitForSelector('#dname');
    ok(await expanded(p, 'konto'), 'hash #konto öppnar Konto');
    await p.goto(base + '/'); await p.waitForSelector('text=Starta runda'); await p.goto(base + '/installningar#anki'); await p.waitForSelector('[data-testid=anki-export]');
    ok(await expanded(p, 'data') && await p.getByTestId('anki-export').isVisible(), 'hash #anki öppnar Mina data och visar Anki-exporten');
    await p.goto(base + '/'); await p.waitForSelector('text=Starta runda'); await p.goto(base + '/installningar#finns-inte'); await btn(p, 'ovning').waitFor();
    ok(!(await expanded(p, 'konto')), 'okänd hash öppnar inget extra (och hash-öppning sparas inte som ett val)');
    await p.evaluate(() => { location.hash = '#ovrigt'; });
    await p.waitForSelector('[data-testid=level-section]', { state: 'visible' });
    ok(await expanded(p, 'ovrigt'), 'hashändring medan sidan är öppen öppnar Övrigt');
    await ctx.close();

    // ---------- alla etiketter finns kvar när avsnitten öppnas ----------
    {
      const { ctx: c2, p: q } = await newPage();
      await register(q, true);
      await gotoSettings(q);
      for (const [id] of SECTIONS) if (!(await expanded(q, id))) await btn(q, id).click();
      const labels = ['Meningar per runda', 'Högst så många repetitioner per runda', 'Nya meningar per dag', 'Högst repetitioner per dag', 'Dagligt mål (poäng)', 'Veckomål (dagar per vecka)', 'Målretention (%)', 'Röst',
        'Visningsnamn (visas i hälsningen)', 'API-adress (tom = samma server)'];
      for (const l of labels) ok(await q.getByLabel(l, { exact: false }).first().count() === 1, `etikett finns: ${l}`);
      for (const g of ['Accenter', 'Översättning på frågan', 'Tema', 'Accentfärg', 'Ljud', 'Språk för förklaringar']) ok(await q.getByRole('group', { name: g, exact: true }).count() === 1, `grupp finns: ${g}`);
      for (const b of ['Spara', 'Spara namn', 'Logga ut', 'Logga ut överallt', 'Byt lösenord', 'Byt e-postadress', 'Hämta min data', 'Ladda ner Anki-fil', 'Radera mitt konto…', 'Gör placeringstest', 'Avancerat']) {
        ok(await q.getByRole(b === 'Avancerat' ? 'group' : 'button', { name: b, exact: true }).count() + (b === 'Gör placeringstest' ? await q.getByRole('link', { name: b }).count() : 0) + (b === 'Avancerat' ? await q.getByText('Avancerat', { exact: true }).count() : 0) >= 1, `knapp finns: ${b}`);
      }
      for (const t of ['Exportera till Anki', 'Dolda meningar', 'Nivå', 'AI-förklaringar']) ok(await q.getByRole('heading', { level: 3, name: t, exact: true }).count() === 1, `h3 finns: ${t}`);
      ok(await q.getByRole('link', { name: 'Om Hueco och källor' }).count() === 1, 'länken "Om Hueco och källor" finns');
      const sw = await q.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
      ok(sw.sw <= sw.cw, `390 px, alla öppna: ingen horisontell scroll (${sw.sw}/${sw.cw})`);
      await c2.close();
    }

    // ---------- obekräftad e-post: Konto öppet, e-postbannern kvar ----------
    {
      const { ctx: c3, p: q } = await newPage();
      await register(q, false);
      await gotoSettings(q);
      ok(await expanded(q, 'konto'), 'obekräftad e-post: Konto är öppet så att statusen syns');
      ok(await q.getByTestId('verified-status').isVisible() && await q.getByRole('button', { name: 'Skicka igen' }).isVisible(), 'obekräftad e-post: statusraden och "Skicka igen" syns');
      await q.reload(); await btn(q, 'ovning').waitFor();
      await btn(q, 'konto').click(); await q.reload(); await btn(q, 'ovning').waitFor();
      ok(await expanded(q, 'konto'), 'obekräftad e-post: Konto förblir öppet (tvingat öppet, vald stängning gäller inte för obekräftade)');
      await c3.close();
    }

    // ---------- smala skärmar, mörkt och ljust, alla avsnitt öppna ----------
    for (const theme of ['dark', 'light']) for (const [w, h] of [[320, 568], [375, 667], [390, 844]]) {
      const { ctx: c4, p: q } = await newPage({ w, h, theme });
      await register(q, true);
      await q.goto(base + '/'); await q.waitForSelector('text=Starta runda');
      await gotoSettings(q);
      const defaultH = await q.evaluate(() => document.documentElement.scrollHeight);
      if (process.env.SHOTS) await q.screenshot({ path: path.join(process.env.SHOTS, `standard-${theme}-${w}.png`), fullPage: true });
      for (const [id] of SECTIONS) if (!(await expanded(q, id))) await btn(q, id).click();
      const d = await q.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
      ok(d.sw <= d.cw, `${w} px ${theme}: ingen horisontell scroll med alla avsnitt öppna (${d.sw}/${d.cw})`);
      console.log(`INFO ${w}x${h} ${theme}: standardhöjd ${defaultH} px = ${(defaultH / h).toFixed(2)} skärmhöjder`);
      if (process.env.SHOTS) await q.screenshot({ path: path.join(process.env.SHOTS, `alla-${theme}-${w}.png`), fullPage: true });
      await c4.close();
    }

    // ---------- Om-sidan ----------
    {
      const { ctx: c5, p: q } = await newPage();
      await q.goto(base + '/om');   // utloggad: /about är anonym
      await q.waitForSelector('[data-testid=version-server]');
      const app = await q.getByTestId('version-app').innerText();
      const srv = await q.getByTestId('version-server').innerText();
      ok(/byggd \d{4}-\d{2}-\d{2} \(UTC\)/.test(app), `Om: appens byggdatum visas (${app})`);
      ok(/byggd \d{4}-\d{2}-\d{2} \(UTC\), Development/.test(srv), `Om: serverns byggdatum och miljö visas utloggad (${srv})`);
      ok(!/syntetisk|genererat/i.test(await q.locator('main').innerText()), 'Om: texten påstår inte längre syntetiska röster');
      ok(/enhetens egen röst/.test(await q.locator('main').innerText()), 'Om: texten nämner enhetens egen röst');
      await c5.close();
    }
  } finally {
    await browser.close();
    children.forEach((c) => c.kill());
  }
  ok(errors.length === 0, `inga konsol- eller sidfel${errors.length ? ': ' + errors.slice(0, 3).join(' / ') : ''}`);
  console.log(failures ? `\n${failures} FEL` : '\nAlla kontroller OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); children.forEach((c) => c.kill()); process.exit(1); });
