// Adaptiv layout (docs/DESIGN.md, "Varv 4B") i riktig Chromium mot mocken:
//  - sidolist (nav-rail) från 600 px, bottenmeny under; utfälld sidomeny med sammanfattning från 1200 px
//  - ingen sidled scroll på någon bredd 320–1920 på Hem, Samlingar, Statistik, Vecka, Mina ord, Böj verbet, Inställningar och rundan
//  - rundan ryms utan scroll där det är rimligt (dator, surfplatta, liggande telefon)
//  - Sheet är en centrerad modal på bred skärm (fokusfälla, Escape, fokus tillbaka) och ett bottenark på smal skärm
//  - tangentbordsgenvägar fungerar och visas bara med muspekare (aldrig på touch)
//  - Statistik, Samlingar och Inställningar blir rutnät/två kolumner på bred skärm och är oförändrade på smal
//  - resize och rotation ger ingen layoutförskjutning (CLS 0) och inget överflöd
//  - kontrasten i sidolisten (ljust och mörkt) klarar 4,5:1
// Startar eget mock-/preview-par (5361/4361). Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-wide.cjs
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const root = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MOCK = 5361, WEB = 4361;
const base = `http://127.0.0.1:${WEB}`;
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

(async () => {
  start(['dev-mock/server.mjs'], { PORT: String(MOCK), MOCK_PUBLIC_URL: base });
  start(['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(WEB), '--strictPort', '--bypass-lock'], { API_TARGET: `http://127.0.0.1:${MOCK}` });
  await Promise.all([waitFor(`http://127.0.0.1:${MOCK}/healthz`), waitFor(base)]);
  const browser = await chromium.launch();
  const errors = [];

  /** touch: pekskärm (telefon, surfplatta); annars mus. */
  async function newPage({ w, h, theme = 'dark', touch = false } = {}) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, serviceWorkers: 'block', colorScheme: theme, hasTouch: touch, isMobile: touch, reducedMotion: 'reduce' });
    await ctx.addInitScript((t) => { if (!localStorage.getItem('hueco.settings')) localStorage.setItem('hueco.settings', JSON.stringify({ theme: t, sound: true })); }, theme);
    await ctx.addInitScript(() => {
      window.__cls = 0;
      try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch { /* inget stöd */ }
    });
    ctx.setDefaultTimeout(8000);
    const p = await ctx.newPage();
    const cards = [];
    p.on('response', async (r) => { try { if (/\/api\/v1\/session/.test(r.url()) && r.request().method() === 'GET') { const j = await r.json(); cards.length = 0; cards.push(...j.cards); } } catch { /* ej json */ } });
    p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    return { ctx, p, cards };
  }
  async function register(p) {
    await p.goto(base + '/logga-in');
    await p.getByRole('tab', { name: 'Skapa konto' }).click();
    await p.getByLabel('Visningsnamn').fill('Tobias');
    await p.getByLabel('E-postadress').fill(`wide${++uid}-${Date.now()}@example.com`);
    await p.getByLabel('Lösenord').fill(PW);
    await p.getByRole('button', { name: 'Skapa konto' }).click();
    await p.waitForSelector('[data-testid=smart-start]');
  }
  const overflowX = (p) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const clearRound = (p) => p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('hueco.round.')).forEach((k) => localStorage.removeItem(k)));
  const luminance = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const ratio = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

  try {
    // ================================================================ 1) menyn: bottenmeny under 600, sidolist från 600, utfälld från 1200
    const navShape = (p) => p.evaluate(() => {
      const n = document.querySelector('nav.nav'); const r = n.getBoundingClientRect(); const cs = getComputedStyle(n);
      const vis = (s) => { const e = n.querySelector(s); return !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0; };
      return { left: Math.round(r.left), top: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), vh: innerHeight, vw: innerWidth, bottom: Math.round(r.bottom), pos: cs.position, brand: vis('.nav-brand'), set: vis('.nav-set'), sum: !!n.querySelector('[data-testid=rail-summary]') && vis('[data-testid=rail-summary]'), links: n.querySelectorAll('a').length };
    });
    {
      const { ctx, p } = await newPage({ w: 390, h: 844, touch: true });
      await register(p);
      const widths = [[320, 568], [360, 740], [390, 844], [430, 932], [599, 900], [600, 900], [768, 1024], [899, 800], [900, 700], [1024, 768], [1199, 800], [1200, 800], [1280, 800], [1440, 900], [1920, 1080]];
      for (const [w, h] of widths) {
        await p.setViewportSize({ width: w, height: h });
        await p.goto(base + '/');
        await p.waitForSelector('[data-testid=smart-start]'); await sleep(250);
        const m = await navShape(p);
        if (w < 600) {
          ok(m.bottom === m.vh && m.w === Math.min(m.vw, 480) && m.h < 100 && !m.brand && !m.set && !m.sum, `${w}×${h}: bottenmeny (${m.w}×${m.h}, längst ner), ingen logga/Inställningar/sammanfattning i menyn`);
        } else {
          ok(m.left === 0 && m.top === 0 && m.h === m.vh && m.w >= 80 && m.w < 330, `${w}×${h}: sidolist till vänster i full höjd (${m.w}×${m.h})`);
          ok(m.set && m.brand === (h >= 500), `${w}×${h}: Inställningar finns i sidolisten${h >= 500 ? ' och loggan syns' : ''}`);
          if (w >= 1200) ok(m.w >= 240 && m.brand, `${w}×${h}: utfälld sidomeny (${m.w} px) med logga`);
          else ok(m.w < 130, `${w}×${h}: kompakt sidolist (${m.w} px)`);
        }
        ok(await overflowX(p) <= 0, `${w}×${h}: Hem har ingen sidscroll`);
      }
      // sammanfattningen (streak och nivå) bara när sidolisten finns
      await p.setViewportSize({ width: 1280, height: 800 }); await p.goto(base + '/statistik'); await p.waitForSelector('nav.nav [data-testid=rail-summary]');
      const sum = await p.getByTestId('rail-summary').innerText();
      ok(/dagar|dag/.test(sum) && /Nivå/.test(sum), `sidomenyn visar streak och nivå (${sum.replace(/\n/g, ' · ')})`);
      await p.setViewportSize({ width: 390, height: 844 }); await p.goto(base + '/statistik'); await sleep(400);
      ok(!(await navShape(p)).sum, 'på 390 px visas ingen sammanfattning i menyn');
      await ctx.close();
    }

    // ================================================================ 2) ingen sidscroll på någon bredd, på alla skärmar
    {
      const { ctx, p } = await newPage({ w: 1280, h: 800 });
      await register(p);
      const routes = [['/', '[data-testid=smart-start]'], ['/samlingar', '[data-testid=grammar-section]'], ['/statistik', '.st-page'], ['/vecka', '.wk2-page'], ['/mina-ord', 'main'], ['/bojning', 'main'], ['/installningar', 'text=Inloggad som'], ['/placering', 'main'], ['/om', 'main']];
      const bad = [];
      for (const w of [320, 375, 430, 600, 768, 900, 1024, 1280, 1440, 1920]) {
        await p.setViewportSize({ width: w, height: w < 600 ? 800 : 900 });
        for (const [r, sel] of routes) {
          await p.goto(base + r); await p.waitForSelector(sel); await sleep(200);
          const o = await overflowX(p);
          if (o > 0) bad.push(`${r}@${w} (+${o}px)`);
        }
      }
      ok(bad.length === 0, `ingen sidscroll på ${routes.length} skärmar × 10 bredder (320–1920)${bad.length ? ': ' + bad.join(', ') : ''}`);
      await ctx.close();
    }

    // ================================================================ 3) rundan: ryms utan scroll, centrerad kolumn, alla lägen
    for (const [w, h, touch, label] of [[1280, 800, false, 'dator'], [1440, 900, false, 'dator'], [1024, 768, true, 'iPad liggande'], [768, 1024, true, 'iPad stående'], [844, 390, true, 'iPhone liggande'], [932, 430, true, 'iPhone Pro Max liggande']]) {
      const { ctx, p, cards } = await newPage({ w, h, touch });
      await register(p); await clearRound(p);
      await p.goto(base + '/runda/choice'); await p.waitForSelector('.option'); await sleep(300);
      const m = await p.evaluate(() => { const s = document.querySelector('main.screen'); const r = s.getBoundingClientRect(); const o = [...document.querySelectorAll('.option')].map((e) => e.getBoundingClientRect()); return { sh: document.documentElement.scrollHeight, vh: innerHeight, left: Math.round(r.left), w: Math.round(r.width), vw: innerWidth, optBottom: Math.max(...o.map((x) => x.bottom)), optMin: Math.min(...o.map((x) => x.height)) }; });
      ok(m.sh <= m.vh + 1 && m.optBottom <= m.vh, `${label} ${w}×${h}: Flerval ryms utan scroll (${m.sh} av ${m.vh}, alternativen slutar på ${Math.round(m.optBottom)})`);
      if (h >= 500) ok(m.w <= 700 && Math.abs(m.left - (m.vw - m.w) / 2) <= 2, `${label} ${w}×${h}: rundan är en centrerad kolumn (${m.w} px bred, ${m.left} px från kanten)`);
      ok(m.optMin >= 44, `${label}: alternativen är minst 44 px höga (${Math.round(m.optMin)})`);
      ok(await overflowX(p) <= 0, `${label} ${w}×${h}: ingen sidscroll i rundan`);
      // feedbacken
      await p.locator('.option', { hasText: new RegExp(`^${cards[0].answer}$`) }).first().click();
      await p.waitForSelector('.screen.fb'); await sleep(500);
      const f = await p.evaluate(() => { const b = document.querySelector('.sticky-next .btn-primary').getBoundingClientRect(); return { sh: document.documentElement.scrollHeight, vh: innerHeight, bb: b.bottom, top: b.top }; });
      ok(f.bb <= f.vh && f.top >= 0, `${label} ${w}×${h}: "Fortsätt" syns i vyn i feedbacken`);
      ok(f.sh <= f.vh + 1, `${label} ${w}×${h}: feedbacken ryms utan scroll (${f.sh} av ${f.vh})`);
      // Skriv, Lyssna, Översätt, Diktamen: inget klipps (allt som finns går att nå) och ingen sidscroll
      for (const mode of ['type', 'listen', 'translate', 'dictate']) {
        await clearRound(p);
        await p.goto(base + '/runda/' + mode); await p.waitForSelector('main.screen[data-mode]'); await sleep(300);
        const r = await p.evaluate(() => { const els = [...document.querySelectorAll('.screen button, .screen input, .screen textarea')].filter((e) => e.getBoundingClientRect().width > 0); const bad = els.filter((e) => { const r = e.getBoundingClientRect(); return r.right > innerWidth + 1 || r.left < -1; }); return { n: els.length, bad: bad.length, ox: document.documentElement.scrollWidth - document.documentElement.clientWidth }; });
        ok(r.bad === 0 && r.ox <= 0, `${label} ${w}×${h}: ${mode}: ${r.n} kontroller, ingen klipps i sidled`);
      }
      await ctx.close();
    }

    // ================================================================ 4) Sheet: modal på bred skärm, bottenark på smal
    for (const [w, h, touch, modal] of [[1280, 800, false, true], [768, 1024, true, true], [844, 390, true, true], [390, 844, true, false]]) {
      const { ctx, p } = await newPage({ w, h, touch });
      await register(p);
      await p.goto(base + '/'); await p.waitForSelector('[data-testid=own-help]');
      const opener = p.getByTestId('own-help');
      await opener.focus(); await p.keyboard.press('Enter');
      await p.getByTestId('own-help-sheet').waitFor(); await sleep(200);
      const m = await p.evaluate(() => { const s = document.querySelector('[data-testid=own-help-sheet]'); const r = s.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, vw: innerWidth, vh: innerHeight, focusIn: s.contains(document.activeElement) || document.activeElement === s, radius: getComputedStyle(s).borderBottomLeftRadius, inert: document.getElementById('root').hasAttribute('inert'), role: s.getAttribute('role'), modal: s.getAttribute('aria-modal') }; });
      if (modal) ok(m.top >= 0 && m.bottom <= m.vh && parseFloat(m.radius) > 0 && (m.vh - m.bottom >= 8 || h < 500) && Math.abs((m.left + m.right) / 2 - m.vw / 2) <= 2, `${w}×${h}: Sheet är en centrerad modal (y ${Math.round(m.top)}–${Math.round(m.bottom)}, hörnradie ${m.radius})`);
      else ok(Math.abs(m.bottom - m.vh) <= 1 && parseFloat(m.radius) === 0, `${w}×${h}: Sheet är ett bottenark (slutar vid ${Math.round(m.bottom)} av ${m.vh}, nedre hörn ${m.radius})`);
      ok(m.focusIn && m.inert && m.role === 'dialog' && m.modal === 'true', `${w}×${h}: fokus i arket, resten inert, role=dialog aria-modal`);
      // fokusfälla: Tab många gånger stannar i arket
      let stays = true;
      for (let i = 0; i < 6; i++) { await p.keyboard.press('Tab'); if (!(await p.evaluate(() => document.querySelector('[data-testid=own-help-sheet]').contains(document.activeElement)))) stays = false; }
      await p.keyboard.press('Shift+Tab');
      ok(stays && await p.evaluate(() => document.querySelector('[data-testid=own-help-sheet]').contains(document.activeElement)), `${w}×${h}: Tab och Shift+Tab stannar i arket (fokusfälla)`);
      await p.keyboard.press('Escape');
      await p.getByTestId('own-help-sheet').waitFor({ state: 'detached' }); await sleep(120);
      ok(await p.evaluate(() => document.activeElement?.getAttribute('data-testid') === 'own-help'), `${w}×${h}: Escape stänger och fokus går tillbaka till frågetecknet`);
      // tryck utanför stänger
      await opener.click(); await p.getByTestId('own-help-sheet').waitFor();
      await p.mouse.click(4, 4);
      await p.getByTestId('own-help-sheet').waitFor({ state: 'detached' });
      ok(true, `${w}×${h}: tryck utanför arket stänger det`);
      await ctx.close();
    }

    // ================================================================ 5) tangentbordsgenvägar: syns bara med pekare, fungerar
    {
      const hint = (p, sel) => p.evaluate((s) => getComputedStyle(document.querySelector(s), '::after').content, sel);
      // dator (mus)
      let { ctx, p, cards } = await newPage({ w: 1280, h: 800 });
      await register(p); await clearRound(p);
      await p.goto(base + '/runda/choice'); await p.waitForSelector('.option');
      const k1 = await p.evaluate(() => [...document.querySelectorAll('.option')].map((e) => getComputedStyle(e, '::before').content));
      ok(k1.length === 4 && k1.every((c, i) => c === `"${i + 1}"`), `dator: alternativen visar siffrorna 1–4 (${k1.join(' ')})`);
      ok((await hint(p, '.q-links [data-kbd]')).includes('0'), 'dator: "Visa svaret" visar genvägen 0');
      await p.keyboard.press('2');
      await p.waitForSelector('.screen.fb');
      ok(/Enter/.test(await hint(p, '.sticky-next .btn-primary')), 'dator: "Fortsätt" visar genvägen Enter');
      await sleep(400);
      await p.keyboard.press('Enter');
      await p.waitForSelector('.option');
      ok(await p.locator('.sentence').count() === 1, 'dator: tangent 2 svarar och Enter går vidare till nästa kort');
      await p.goto(base + '/runda/type'); await p.waitForSelector('#answer');
      ok(/Enter/.test(await hint(p, '.actions .btn-primary')), 'dator: "Svara" visar genvägen Enter');
      await p.keyboard.press('Escape');
      ok((await p.locator('main.screen').count()) === 1, 'Escape i ett fält lämnar rundan kvar (ingen oavsiktlig stängning)');
      await ctx.close();
      // touch (iPad liggande 1024 bred, telefon): inga ledtrådar
      for (const [w, h] of [[1024, 768], [390, 844]]) {
        ({ ctx, p, cards } = await newPage({ w, h, touch: true }));
        await register(p); await clearRound(p);
        await p.goto(base + '/runda/choice'); await p.waitForSelector('.option');
        const t1 = await p.evaluate(() => [...document.querySelectorAll('.option')].map((e) => getComputedStyle(e, '::before').content));
        ok(t1.every((c) => c === 'none' || c === 'normal'), `touch ${w}×${h}: inga sifferledtrådar på alternativen (${t1.join(' ')})`);
        ok(['none', 'normal'].includes(await hint(p, '.q-links [data-kbd]')), `touch ${w}×${h}: ingen genvägsledtråd på "Visa svaret"`);
        await p.locator('.option', { hasText: new RegExp(`^${cards[0].answer}$`) }).first().click();
        await p.waitForSelector('.screen.fb');
        ok(['none', 'normal'].includes(await hint(p, '.sticky-next .btn-primary')), `touch ${w}×${h}: ingen Enter-ledtråd på "Fortsätt"`);
        await ctx.close();
      }
    }

    // ================================================================ 6) rutnät och kolumner på bred skärm, oförändrat på smal
    {
      const cols = (p, sel) => p.evaluate((s) => new Set([...document.querySelectorAll(s)].filter((e) => e.offsetParent !== null).map((e) => Math.round(e.getBoundingClientRect().left))).size, sel);
      for (const [w, h, wide] of [[1280, 800, true], [1024, 768, true], [768, 1024, false], [390, 844, false]]) {
        const { ctx, p } = await newPage({ w, h, touch: w <= 1024 });
        await register(p);
        await p.goto(base + '/statistik'); await p.waitForSelector('.st-page'); await sleep(500);
        const c = await cols(p, '.st-page > *');
        ok(wide ? c >= 2 : c === 1, `${w}×${h}: Statistik är ${wide ? 'ett rutnät (' + c + ' kolumner)' : 'en kolumn'}`);
        await p.goto(base + '/installningar'); await p.waitForSelector('[data-testid=sec-ovning]'); await sleep(300);
        const s = await p.evaluate(() => ({ btns: document.querySelectorAll('.set-sec button.set-btn[aria-expanded]').length, secs: new Set([...document.querySelectorAll('.set-sec')].map((e) => Math.round(e.getBoundingClientRect().left))).size, hidden: document.querySelectorAll('.set-body[hidden]').length }));
        if (wide) ok(s.btns === 0 && s.secs === 2 && s.hidden === 0, `${w}×${h}: Inställningar är två kolumner med alla avsnitt öppna (${s.secs} kolumner, ${s.hidden} hopfällda)`);
        else ok(s.btns === 5 && s.secs === 1, `${w}×${h}: Inställningar är hopfällbara avsnitt i en kolumn (${s.btns} knappar)`);
        await p.goto(base + '/'); await p.waitForSelector('[data-testid=smart-start]'); await sleep(300);
        const hm = await p.evaluate(() => { const a = document.querySelector('.home-a'), b = document.querySelector('.home-b'); const d = (e) => getComputedStyle(e).display; return { a: d(a), cols: new Set([document.querySelector('[data-testid=smart-start]'), document.querySelector('[data-testid=daily-goal]') ?? document.querySelector('.words-card')].map((e) => Math.round(e.getBoundingClientRect().left))).size, b: d(b) }; });
        ok(wide ? hm.cols === 2 : hm.cols === 1, `${w}×${h}: Hem är ${wide ? 'två kolumner' : 'en kolumn'}`);
        await p.goto(base + '/samlingar'); await p.waitForSelector('[data-testid=vocabulary-section]'); await sleep(300);
        const cc = await cols(p, '[data-testid=vocabulary-section] .coll-card');
        ok(wide ? cc >= 2 : cc === 1, `${w}×${h}: Samlingar är ${wide ? 'kortrutnät (' + cc + ' kolumner)' : 'en kolumn'}`);
        await ctx.close();
      }
    }

    // ================================================================ 7) resize och rotation: CLS 0, inget överflöd
    {
      const { ctx, p } = await newPage({ w: 1280, h: 800 });
      await register(p);
      for (const route of ['/', '/statistik', '/samlingar']) {
        await p.goto(base + route); await sleep(900);
        await p.evaluate(() => { window.__cls = 0; });
        for (const [w, h] of [[1000, 700], [700, 1000], [844, 390], [390, 844], [1440, 900], [1280, 800]]) {
          await p.setViewportSize({ width: w, height: h }); await sleep(250);
          ok(await overflowX(p) <= 0, `${route} efter resize till ${w}×${h}: ingen sidscroll`);
        }
        const cls = await p.evaluate(() => Math.round(window.__cls * 1000) / 1000);
        ok(cls === 0, `${route}: resize och rotation ger CLS ${cls} (krav 0)`);
      }
      // rotation i rundan
      await clearRound(p);
      await p.goto(base + '/runda/choice'); await p.waitForSelector('.option'); await sleep(600);
      await p.evaluate(() => { window.__cls = 0; });
      for (const [w, h] of [[844, 390], [390, 844], [1280, 800]]) { await p.setViewportSize({ width: w, height: h }); await sleep(250); ok(await overflowX(p) <= 0, `rundan efter resize till ${w}×${h}: ingen sidscroll`); }
      ok(await p.evaluate(() => window.__cls) === 0, 'rundan: resize och rotation ger CLS 0');
      await ctx.close();
    }

    // ================================================================ 8) kontrast i sidolisten (ljust och mörkt)
    for (const theme of ['dark', 'light']) {
      const { ctx, p } = await newPage({ w: 1280, h: 800, theme });
      await register(p);
      await p.goto(base + '/statistik'); await p.waitForSelector('[data-testid=rail-summary]'); await sleep(300);
      const rows = await p.evaluate(() => {
        const rgb = (s) => { const v = (s.match(/[\d.]+/g) || []).slice(0, 3).map(Number); return /^color\(/.test(s) ? v.map((x) => x * 255) : v; };
        const bg = (e) => { let n = e; while (n) { const c = getComputedStyle(n).backgroundColor; const m = c.match(/[\d.]+/g); if (m && (m.length < 4 || Number(m[3]) > 0.95)) return rgb(c); n = n.parentElement; } return rgb(getComputedStyle(document.body).backgroundColor); };
        return [...document.querySelectorAll('nav.nav a')].map((a) => ({ name: a.textContent.trim().slice(0, 20), fg: rgb(getComputedStyle(a).color), bg: bg(a), sel: a.getAttribute('aria-current') }));
      });
      const bad = rows.filter((r) => r.fg.length === 3 && r.bg.length === 3 && ratio(r.fg, r.bg) < 4.5);
      ok(rows.length >= 5 && bad.length === 0, `${theme}: texten i sidolisten klarar 4,5:1 (${rows.map((r) => r.name + ' ' + ratio(r.fg, r.bg).toFixed(1)).join(', ')})`);
      await ctx.close();
    }
  } catch (e) {
    console.log('FEL oväntat: ' + e.stack);
    failures++;
  }
  ok(errors.length === 0, `inga sidfel (${errors.slice(0, 3).join(' | ')})`);
  await browser.close();
  children.forEach((c) => c.kill());
  console.log(failures ? `\n${failures} FEL` : '\nAlla kontroller OK');
  process.exit(failures ? 1 : 0);
})();
