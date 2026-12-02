// Rörelse och belöningsögonblick (docs/DESIGN.md, "Varv 3B") i Chromium med iPhone 15-emulering, mot mocken:
//  - svaret syns på kortet (valt alternativ, rätta svaret) innan feedbacken; inget av det vid reducerad rörelse
//  - tal som räknas upp har ALLTID slutvärdet som riktig text (läsbar direkt), och ingen uppräkning vid reducerad rörelse
//  - konfettin sprutar under utfallskortet, inte över dess text
//  - belöningsögonblicket (ordet, "Nytt ord", behärskningsmätaren) finns, utan layoutsprång
//  - Översätt och Diktamen ryms utan scroll på 320 × 568 (fråga och feedback)
//  - nivåtestets frågebyte har in- och utgång (och går direkt vid reducerad rörelse)
//  - första rundans slut är en belöning (poäng, rätt-bricka) med oförändrade testid
// Startar eget mock-/preview-par (5500/4500 och 5501/4501). Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-motion.cjs
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const root = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MOCK = 5500, WEB = 4500, MOCK2 = 5501, WEB2 = 4501;
const PW = 'ett-langt-losenord';
const IPHONE = devices['iPhone 15'];
const children = [];
function start(args, env) { const c = spawn(process.execPath, args, { cwd: root, env: { ...process.env, ...env }, stdio: 'ignore' }); children.push(c); }
async function waitFor(url, ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { if ((await fetch(url)).status < 500) return; } catch { /* inte uppe än */ } await sleep(150); }
  throw new Error(`startade inte: ${url}`);
}
const stack = async (mock, web, env) => {
  const b = `http://127.0.0.1:${web}`;
  start(['dev-mock/server.mjs'], { PORT: String(mock), MOCK_PUBLIC_URL: b, ...env });
  start(['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(web), '--strictPort', '--bypass-lock'], { API_TARGET: `http://127.0.0.1:${mock}` });
  await Promise.all([waitFor(`http://127.0.0.1:${mock}/healthz`), waitFor(b)]);
  return b;
};
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'OK  ' : 'FEL '} ${msg}`); if (!cond) failures++; };
let uid = 0;

(async () => {
  const base = await stack(MOCK, WEB, {});
  const fresh = await stack(MOCK2, WEB2, { MOCK_FRESH: '1' });
  const browser = await chromium.launch();
  const errors = [];
  async function newPage({ reducedMotion = 'no-preference', viewport } = {}) {
    const ctx = await browser.newContext({ ...IPHONE, ...(viewport ? { viewport } : {}), serviceWorkers: 'block', colorScheme: 'dark', reducedMotion });
    await ctx.addInitScript(() => {
      if (!localStorage.getItem('hueco.settings')) localStorage.setItem('hueco.settings', JSON.stringify({ theme: 'dark', sound: true }));
      window.__cls = 0;
      try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch { /* inget stöd */ }
    });
    ctx.setDefaultTimeout(8000);
    const p = await ctx.newPage();
    const cards = [];
    p.on('response', async (r) => { try { if (/\/api\/v1\/session/.test(r.url()) && r.request().method() === 'GET') { const j = await r.json(); cards.length = 0; cards.push(...j.cards); } } catch { /* ej json */ } });
    p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED/.test(m.text())) errors.push('console: ' + m.text()); });
    return { ctx, p, cards };
  }
  async function register(p, b) {
    await p.goto(b + '/logga-in');
    await p.getByRole('tab', { name: 'Skapa konto' }).click();
    await p.getByLabel('Visningsnamn').fill('Tobias');
    await p.getByLabel('E-postadress').fill(`motion${++uid}-${Date.now()}@example.com`);
    await p.getByLabel('Lösenord').fill(PW);
    await p.getByRole('button', { name: 'Skapa konto' }).click();
  }
  const clearRound = (p) => p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('hueco.round.')).forEach((k) => localStorage.removeItem(k)));
  const dims = (p) => p.evaluate(() => ({ scrollH: document.documentElement.scrollHeight, vh: innerHeight }));
  const optionBtn = (p, text) => p.locator('.option', { hasText: new RegExp(`^${text}$`) }).first();

  // ---------------------------------------------------------------- 1) svaret syns på kortet (flerval)
  {
    const { ctx, p, cards } = await newPage();
    await register(p, base);
    await p.waitForSelector('[data-testid=smart-start]');
    await clearRound(p);
    await p.goto(base + '/runda/choice'); await p.waitForSelector('.option'); await sleep(500);
    const c0 = cards[0];
    const wrong = c0.options.find((o) => o !== c0.answer);
    await optionBtn(p, wrong).click();
    await p.waitForSelector('.option.picked.bad', { timeout: 1500 });
    ok(true, 'fel svar: det valda alternativet markeras mjukt (picked bad) innan feedbacken');
    ok(await p.locator('.option.reveal').count() === 1 && (await p.locator('.option.reveal').innerText()).trim() === c0.answer, 'fel svar: det rätta alternativet markeras (reveal)');
    ok(await p.locator('.option.picked.ok').count() === 0, 'fel svar: ingen "rätt"-markering på det valda');
    await p.waitForSelector('.banner');
    ok((await p.locator('.fb-title').innerText()).includes('Inte riktigt'), 'efter reveal kommer feedbacken: "Inte riktigt" som text');
    ok(await p.locator('.option').count() === 0, 'feedbacken ersätter alternativen (inget kvar att trycka på)');

    // dubbeltryck under reveal räknas inte två gånger
    await clearRound(p);
    await p.goto(base + '/runda/choice'); await p.waitForSelector('.option'); await sleep(500);
    const c1 = cards[0];
    const reqs = [];
    p.on('request', (r) => { if (/\/api\/v1\/reviews$/.test(r.url()) && r.method() === 'POST') reqs.push(r.url()); });
    await optionBtn(p, c1.answer).click();
    await optionBtn(p, c1.options.find((o) => o !== c1.answer)).click({ force: true, timeout: 600 }).catch(() => undefined);
    await p.waitForSelector('.banner'); await sleep(600);
    ok(reqs.length === 1, `dubbeltryck skickar ett enda svar (${reqs.length})`);
    ok((await p.locator('.fb-title').innerText()).includes('Rätt'), 'det första svaret gäller (Rätt!)');

    // ---- räknaren: slutvärdet är riktig text direkt, och uppräkningen tar slut
    const pts = p.getByTestId('points-earned');
    if (await pts.count()) {
      const txt1 = (await pts.innerText()).trim();
      ok(/^\+\d+ poäng$/.test(txt1), `poängbrickan har slutvärdet som text redan under uppräkningen ("${txt1}")`);
      await p.waitForFunction(() => !document.querySelector('.cu-run'), null, { timeout: 4000 });
      ok((await pts.innerText()).trim() === txt1, 'texten är densamma när uppräkningen är klar');
    } else ok(false, 'poängbrickan saknas för rätt svar');

    // ---- konfettin ligger under utfallskortet
    const geo = await p.evaluate(() => {
      const b = document.querySelector('[data-testid=outcome]').getBoundingClientRect();
      const c = document.querySelector('.confetti');
      return { banner: b.bottom, confetti: c ? c.getBoundingClientRect().top : null, below: c ? c.classList.contains('below') : null };
    });
    ok(geo.below === true && geo.confetti !== null && geo.confetti >= geo.banner - 3, `konfettin startar vid utfallskortets underkant (${Math.round(geo.confetti)} ≥ ${Math.round(geo.banner)})`);

    // ---- belöningsögonblicket
    const rise = p.getByTestId('word-rise');
    if (await rise.count()) {
      ok(await p.getByTestId('reward-line').count() === 0 || /Behärskning \d+ → \d+ %/.test(await p.getByTestId('reward-line').innerText()), 'belöningsraden "Behärskning x → y %" är text');
      const box = await p.getByTestId('first-feedback').boundingBox();
      await sleep(1500);
      const box2 = await p.getByTestId('first-feedback').boundingBox();
      ok(Math.abs(box.y - box2.y) < 1, `meningen flyttar sig inte när belöningen kommer (${Math.round(box.y)} → ${Math.round(box2.y)})`);
    } else ok(true, 'ordet steg inte i nivå i mocken (inget belöningskort), ok');
    const cls = await p.evaluate(() => window.__cls);
    ok(cls < 0.02, `layoutsprång (CLS) i svar och feedback: ${cls.toFixed(4)}`);
    await ctx.close();
  }

  // ---------------------------------------------------------------- 2) reducerad rörelse: ingenting rör sig
  {
    const { ctx, p, cards } = await newPage({ reducedMotion: 'reduce' });
    await register(p, base);
    await p.waitForSelector('[data-testid=smart-start]');
    await clearRound(p);
    await p.goto(base + '/runda/choice'); await p.waitForSelector('.option'); await sleep(300);
    const c0 = cards[0];
    const seen = { picked: false, cu: false };
    await p.exposeFunction('__seen', (k) => { seen[k] = true; });
    await p.evaluate(() => { new MutationObserver(() => { if (document.querySelector('.option.picked')) window.__seen('picked'); if (document.querySelector('.cu-run')) window.__seen('cu'); }).observe(document.body, { subtree: true, attributes: true, childList: true }); });
    const t0 = Date.now();
    await optionBtn(p, c0.answer).click();
    await p.waitForSelector('.banner'); const dt = Date.now() - t0;
    ok(dt < 400, `reducerad rörelse: feedbacken kommer direkt, utan väntan på reveal (${dt} ms)`);
    await sleep(500);
    ok(!seen.picked, 'reducerad rörelse: ingen reveal-markering');
    ok(!seen.cu, 'reducerad rörelse: ingen uppräkning (cu-run)');
    ok(await p.locator('.confetti').count() === 0, 'reducerad rörelse: ingen konfetti');
    ok(await p.locator('.ach-toast').count() === 0, 'reducerad rörelse: ingen prestations-toast');
    const anim = await p.evaluate(() => [...document.querySelectorAll('.screen *')].filter((e) => getComputedStyle(e).animationName !== 'none' && getComputedStyle(e).animationDuration !== '0s').length);
    ok(anim === 0, `reducerad rörelse: inga CSS-animationer körs i rundan (${anim})`);
    await ctx.close();
  }

  // ---------------------------------------------------------------- 3) 320 × 568: Översätt och Diktamen ryms utan scroll
  {
    const { ctx, p, cards } = await newPage({ viewport: { width: 320, height: 568 } });
    await register(p, base);
    await p.waitForSelector('[data-testid=smart-start]');
    for (const [mode, field, text] of [['translate', '#answer', (c) => 'Yo no sé nada de esto ' + c.answer], ['dictate', '#dictation', (c) => (c.before + c.answer + c.after).replace(/a/, 'e')]]) {
      await clearRound(p);
      await p.goto(base + '/runda/' + mode).catch(() => undefined); await sleep(900);
      if (!(await p.locator(field).count())) { ok(true, `${mode}: inte tillgängligt i mocken, hoppar över`); continue; }
      await sleep(600);
      // Tre olika kort (meningarna har olika längd): varje fråga och varje feedback ska rymmas.
      for (let i = 0; i < 3; i++) {
        await p.waitForSelector(field); await sleep(700);
        let d = await dims(p);
        ok(d.scrollH <= d.vh, `${mode} kort ${i + 1}: frågekortet ryms utan scroll på 320 × 568 (${d.scrollH} ≤ ${d.vh})`);
        await p.fill(field, text(cards[i])); await p.press(field, 'Enter');
        await p.waitForSelector('.banner'); await sleep(1500);
        d = await dims(p);
        if (d.scrollH > d.vh) console.log('     diagnos:', JSON.stringify(await p.evaluate(() => { const h = (q) => { const e = document.querySelector(q); return e ? Math.round(e.getBoundingClientRect().height) : null; }; return { banner: h('.fb-banner'), center: h('.fb-center'), body: h('.fb-body'), sentence: h('.fb-body .sentence-words'), replay: h('.replay-chip'), diff: h('.diff'), slot: h('.fb-rise-slot'), more: h('.fb-more'), sticky: h('.sticky-next'), mode: document.querySelector('.screen')?.dataset.mode, cls: document.querySelector('.screen')?.className }; })));
        ok(d.scrollH <= d.vh, `${mode} kort ${i + 1}: feedbacken ryms utan scroll på 320 × 568 (${d.scrollH} ≤ ${d.vh})`);
        ok(await p.getByTestId(mode === 'translate' ? 'translate-diff' : 'dictate-diff').isVisible(), `${mode} kort ${i + 1}: jämförelsen syns`);
        await p.getByRole('button', { name: /^(Fortsätt|Avsluta)/ }).click();
      }
    }
    await ctx.close();
  }

  // ---------------------------------------------------------------- 4) nivåtestet: in- och utgång
  for (const rm of ['no-preference', 'reduce']) {
    const { ctx, p } = await newPage({ reducedMotion: rm });
    await register(p, base);
    await p.waitForSelector('[data-testid=smart-start]');
    await p.goto(base + '/placering');
    await p.getByRole('button', { name: 'Starta testet' }).click();
    await p.waitForSelector('.pl-q'); await sleep(700);
    const first = (await p.getByTestId('placement-progress').innerText()).trim();
    await p.locator('.pl .option').first().click();
    if (rm === 'no-preference') {
      await p.waitForSelector('.pl.mo-leave', { timeout: 1000 });
      ok(await p.locator('.pl .option.chosen').count() === 1, 'nivåtest: det valda alternativet markeras neutralt under utgången');
    }
    await p.waitForFunction((f) => document.querySelector('[data-testid=placement-progress]')?.textContent?.trim() !== f, first, { timeout: 3000 });
    ok(true, `nivåtest (${rm}): frågan byts och förloppet går framåt`);
    if (rm === 'reduce') {
      const anim = await p.evaluate(() => [...document.querySelectorAll('.pl *')].filter((e) => getComputedStyle(e).animationName !== 'none' && getComputedStyle(e).animationDuration !== '0s').length);
      ok(anim === 0, `nivåtest: inga animationer vid reducerad rörelse (${anim})`);
    }
    await ctx.close();
  }

  // ---------------------------------------------------------------- 5) första rundans slut är en belöning
  {
    const { ctx, p, cards } = await newPage();
    await register(p, fresh);
    await p.waitForSelector('[data-testid=first-start]');
    await p.getByTestId('first-start').click();
    for (let i = 0; i < 5; i++) {
      await p.waitForSelector('.option');
      await optionBtn(p, cards[i].answer).click();
      await p.waitForSelector('.banner');
      await p.getByRole('button', { name: /^(Fortsätt|Avsluta)/ }).click();
    }
    await p.getByTestId('first-done').waitFor();
    ok((await p.getByTestId('first-done').innerText()).includes('Snyggt, där satt den första rundan!'), 'första rundan: rubriken är oförändrad');
    ok(/5 av 5 rätt/.test(await p.getByTestId('first-done-line').innerText()), 'första rundan: raden "5 av 5 rätt" (oförändrad)');
    await p.getByTestId('first-points').waitFor();
    await p.waitForFunction(() => !document.querySelector('.cu-run'), null, { timeout: 5000 });
    ok(/\d+\s*poäng i första rundan/.test((await p.getByTestId('first-points').innerText()).replace(/\s+/g, ' ')), 'första rundan: poängen visas stort som i rundsammanfattningen');
    ok(await p.locator('.done-chips .done-chip.good').count() === 1, 'första rundan: rätt-bricka');
    await p.getByTestId('round-reward').waitFor();
    ok(await p.getByTestId('first-next').isVisible(), 'första rundan: "Dagens runda" syns som förut');
    await ctx.close();
  }

  await browser.close();
  children.forEach((c) => c.kill());
  if (errors.length) { console.log('FEL konsolfel:\n' + [...new Set(errors)].join('\n')); failures++; }
  console.log(failures ? `\n${failures} fel` : '\nAlla kontroller gröna');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); children.forEach((c) => c.kill()); process.exit(1); });
