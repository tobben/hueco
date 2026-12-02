// Strukturerad tillgänglighetsgranskning av ALLA skärmar (varv 3C) i riktig Chromium mot mocken. Bygger ut e2e-a11y.cjs:
//   1) egna regelkontroller (scripts/a11y-rules.cjs) per skärm, mörkt och ljust tema, 390 och 320 px, och med rot-storlek 31 px (största Dynamic Type)
//   2) landmärken, en h1, titel per sida, "hoppa till innehåll", fokus till sidans rubrik efter navigering
//   3) tangentbord: Tab/Shift+Tab når allt och tappar aldrig fokus, fokusringen syns, Sheet fångar fokus och Escape stänger och återställer fokus
//   4) reducerad rörelse: inga oändliga animationer, aria-live för feedback
// Startar eget mock-/preview-par (portar 5530/4530). Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-a11y-audit.cjs
// Kan inte ersätta VoiceOver/TalkBack: kontrollerar struktur och namn, inte hur det låter (se docs/IOS.md, checklistan).
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const { auditDom } = require('./a11y-rules.cjs');
const { openSections } = require('./settings-helper.cjs');
const root = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MOCK = 5530, WEB = 4530;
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

// [namn, url, väntar på]. Skärmar som kräver inloggning ligger efter "public".
const PUBLIC = [['Logga in', '/logga-in', 'h1'], ['Glömt lösenord', '/glomt-losenord', 'h1'], ['Om', '/om', 'h1'], ['404', '/finns-inte', 'h1']];
const APP = [
  ['Hem', '/', '[data-testid=smart-start]'], ['Samlingar', '/samlingar', 'main h1'], ['Mina ord', '/mina-ord', 'main h1'], ['Böj verbet', '/bojning', 'main h1'],
  ['Statistik Översikt', '/statistik?flik=oversikt', 'main h1'], ['Statistik Framsteg', '/statistik?flik=framsteg', 'main h1'], ['Statistik Prestationer', '/statistik?flik=prestationer', 'main h1'], ['Statistik Svagheter', '/statistik?flik=svagheter', 'main h1'], ['Vecka', '/vecka', 'main h1'], ['Placeringstest', '/placering', 'main'], ['Inställningar', '/installningar', 'main h1'],
  ['Runda Skriv', '/runda/type', '#answer'], ['Runda Flerval', '/runda/choice', '.option'], ['Runda Lyssna', '/runda/listen', '#heard']
];

(async () => {
  start(['dev-mock/server.mjs'], { PORT: String(MOCK), MOCK_PUBLIC_URL: base });
  start(['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(WEB), '--strictPort', '--bypass-lock'], { API_TARGET: `http://127.0.0.1:${MOCK}` });
  await Promise.all([waitFor(`http://127.0.0.1:${MOCK}/healthz`), waitFor(base)]);
  const browser = await chromium.launch();
  const errors = [];

  async function newPage({ w = 390, h = 844, theme = 'dark', reducedMotion = 'no-preference' } = {}) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, serviceWorkers: 'block', colorScheme: theme, reducedMotion, hasTouch: true, isMobile: true });
    await ctx.addInitScript(([t]) => { if (!localStorage.getItem('hueco.settings')) localStorage.setItem('hueco.settings', JSON.stringify({ theme: t })); }, [theme]);
    ctx.setDefaultTimeout(10000);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    return { ctx, p };
  }
  async function register(p) {
    await p.goto(base + '/logga-in');
    await p.getByRole('tab', { name: 'Skapa konto' }).click();
    await p.getByLabel('Visningsnamn').fill('Granskare');
    await p.getByLabel('E-postadress').fill(`audit${++uid}-${Date.now()}@example.com`);
    await p.getByLabel('Lösenord').fill(PW);
    await p.getByRole('button', { name: 'Skapa konto' }).click();
    await p.waitForSelector('[data-testid=smart-start]');   // nytt konto: förstagångsvyn (5B) har "Börja", inte "Starta runda"
  }
  // Går till en skärm med riktig navigering i appen (så att lazy-chunken hämtas) och väntar tills skelettet är borta.
  async function visit(p, url, ready) {
    await p.goto(base + url);
    await p.waitForSelector(ready, { state: 'visible' });
    await p.waitForSelector('[data-testid=route-fallback]', { state: 'detached' });
    await p.waitForLoadState('networkidle');
    await p.waitForTimeout(250);   // låt sena inläsningar och animationer landa innan vi mäter
  }
  async function prep(p, name) {
    if (name === 'Inställningar') await openSections(p, 'ovning', 'utseende', 'konto', 'data', 'ovrigt').catch(() => {});
  }
  const report = (label, list) => {
    ok(list.length === 0, `${label}: inga regelbrott${list.length ? '\n      ' + list.slice(0, 12).join('\n      ') : ''}`);
  };

  // ================================================================ 1) regler per skärm
  for (const theme of ['dark', 'light']) {
    for (const [w, h] of [[390, 844], [320, 568]]) {
      {
        const { ctx, p } = await newPage({ w, h, theme });
        for (const [name, url, ready] of PUBLIC) { await visit(p, url, ready); report(`${name} ${theme} ${w}px`, await p.evaluate(auditDom)); }
        await register(p);
        for (const [name, url, ready] of APP) {
          await visit(p, url, ready); await prep(p, name);
          report(`${name} ${theme} ${w}px`, await p.evaluate(auditDom));
        }
        await ctx.close();
      }
    }
  }

  // ================================================================ 2) största textstorleken (Dynamic Type 31 px): ingen horisontell scroll, inget avklippt
  {
    const { ctx, p } = await newPage({ w: 390, h: 844 });
    await register(p);
    for (const root_px of [14, 23, 31]) {
      for (const [name, url, ready] of APP) {
        if (/Runda/.test(name) && root_px !== 31) continue;
        await visit(p, url, ready); await prep(p, name);
        await p.evaluate((px) => { document.documentElement.style.fontSize = px + 'px'; }, root_px);
        await p.waitForTimeout(120);
        const m = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth }));
        ok(m.sw <= m.iw + 1, `${name} med rot-storlek ${root_px} px: ingen horisontell scroll (${m.sw} <= ${m.iw})`);
      }
    }
    await ctx.close();
  }

  // ================================================================ 3) landmärken, titel, hoppa till innehåll, fokus efter navigering
  {
    const { ctx, p } = await newPage();
    await register(p);
    ok(await p.getByRole('main').count() === 1, 'Hem: exakt ett main-landmärke');
    // "Hoppa till innehållet" är första fokusmålet, syns bara vid fokus och flyttar fokus till main
    await visit(p, '/', '[data-testid=smart-start]');   // ny sidladdning: Tab börjar från sidans början
    await p.keyboard.press('Tab');
    const first = await p.evaluate(() => { const a = document.activeElement; const r = a.getBoundingClientRect(); return { text: a.textContent.trim(), cls: a.className, top: r.top, left: r.left, w: r.width, h: r.height, onScreen: r.top >= 0 && r.left >= 0 && r.width > 1 && r.height > 1 }; });
    ok(/Hoppa till innehållet/.test(first.text) && first.onScreen, `Första Tab-stoppet är "Hoppa till innehållet" och syns (${first.text}, ${Math.round(first.w)}×${Math.round(first.h)})`);
    await p.keyboard.press('Enter');
    const tgt = await p.evaluate(() => ({ tag: document.activeElement?.tagName, inMain: !!document.activeElement?.closest('main') || document.activeElement?.tagName === 'MAIN' }));
    ok(tgt.inMain, `Hoppa-länken flyttar fokus till huvudinnehållet (${tgt.tag})`);
    // sidtitlar följer skärmen
    const titles = {};
    for (const [name, url, ready] of APP.filter(([n]) => !/Runda|Placering|Statistik (Framsteg|Prestationer|Svagheter)/.test(n))) { await visit(p, url, ready); titles[name] = await p.title(); }
    ok(new Set(Object.values(titles)).size === Object.keys(titles).length && Object.values(titles).every((t) => /Hueco/.test(t)), `Varje skärm har en egen titel med "Hueco" (${JSON.stringify(titles)})`);
    // navigering i appen flyttar fokus till sidans rubrik (annars ligger fokus kvar i ett element som försvunnit)
    await visit(p, '/', '[data-testid=smart-start]');
    await p.getByRole('navigation', { name: 'Huvudmeny' }).getByRole('link', { name: 'Statistik' }).click();
    await p.waitForSelector('main h1');
    await p.waitForFunction(() => document.activeElement?.tagName === 'H1', null, { timeout: 5000 }).catch(() => {});
    const f = await p.evaluate(() => ({ tag: document.activeElement?.tagName, inMain: !!document.activeElement?.closest('main') }));
    ok(f.tag === 'H1' && f.inMain, `Efter navigering till Statistik ligger fokus på sidans rubrik (${f.tag})`);
    await ctx.close();
  }

  // ================================================================ 4) tangentbord: Tab runt hela sidan, Shift+Tab tillbaka, fokusring, ingen fokusförlust
  {
    const { ctx, p } = await newPage();
    await register(p);
    for (const [name, url, ready] of APP.filter(([n]) => ['Hem', 'Samlingar', 'Statistik', 'Inställningar', 'Mina ord'].includes(n))) {
      await visit(p, url, ready); await prep(p, name);
      const stops = []; let lostBody = 0; let noRing = [];
      for (let i = 0; i < 60; i++) {
        await p.keyboard.press('Tab');
        const s = await p.evaluate(() => {
          const a = document.activeElement; if (!a || a === document.body) return null;
          const cs = getComputedStyle(a); const r = a.getBoundingClientRect();
          const ring = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || cs.boxShadow !== 'none';
          return { id: `${a.tagName}${a.id ? '#' + a.id : ''}:${(a.getAttribute('aria-label') || a.textContent || '').trim().slice(0, 20)}`, ring, vis: r.width > 0 && r.height > 0 };
        });
        if (!s) { if (stops.length < 5) lostBody++; break; }   // efter sista målet går fokus ut ur sidan (body): det är slutet på varvet, inte en förlust
        if (stops.includes(s.id) && stops[0] === s.id) break;   // runt
        stops.push(s.id);
        if (!s.ring) noRing.push(s.id);
        if (!s.vis) noRing.push('osynligt: ' + s.id);
      }
      ok(lostBody === 0 && stops.length >= 5, `${name}: Tab når ${stops.length} fokusmål utan att tappa fokus till body`);
      ok(noRing.length === 0, `${name}: varje fokusmål har synlig fokusring${noRing.length ? ' (saknas: ' + noRing.slice(0, 5).join(', ') + ')' : ''}`);
      // Shift+Tab backar ett steg
      const a1 = await p.evaluate(() => document.activeElement?.outerHTML.slice(0, 60));
      await p.keyboard.press('Shift+Tab'); await p.keyboard.press('Tab');
      ok(a1 === await p.evaluate(() => document.activeElement?.outerHTML.slice(0, 60)), `${name}: Shift+Tab och Tab går tillbaka till samma mål`);
    }
    await ctx.close();
  }

  // ================================================================ 5) Sheet och dialoger: fokus in, fälla, Escape, fokus tillbaka, bakgrunden inert
  {
    const { ctx, p } = await newPage();
    await register(p);
    await p.goto(base + '/runda/type'); await p.waitForSelector('#answer');
    await p.fill('#answer', 'xyzzy'); await p.press('#answer', 'Enter'); await p.waitForSelector('.banner');
    await p.waitForTimeout(300);
    await p.getByTestId('more-open').focus();
    await p.keyboard.press('Enter');
    await p.getByTestId('more-sheet').waitFor();
    const inside = () => p.evaluate(() => !!document.activeElement?.closest('[role=dialog]'));
    ok(await p.evaluate(() => document.activeElement === document.querySelector('[role=dialog]') || !!document.activeElement?.closest('[role=dialog]')), 'Mer-arket: fokus flyttas in i dialogen');
    ok(await p.evaluate(() => document.getElementById('root').hasAttribute('inert')), 'Mer-arket: resten av sidan är inert');
    const d = await p.getByRole('dialog').first().evaluate((e) => ({ modal: e.getAttribute('aria-modal'), name: e.getAttribute('aria-labelledby') && document.getElementById(e.getAttribute('aria-labelledby'))?.textContent.trim() }));
    ok(d.modal === 'true' && !!d.name, `Mer-arket: aria-modal och namn via aria-labelledby ("${d.name}")`);
    let escaped = false;
    for (let i = 0; i < 25; i++) { await p.keyboard.press('Tab'); if (!(await inside())) { escaped = true; break; } }
    ok(!escaped, 'Mer-arket: Tab lämnar aldrig dialogen (25 steg framåt)');
    for (let i = 0; i < 25; i++) { await p.keyboard.press('Shift+Tab'); if (!(await inside())) { escaped = true; break; } }
    ok(!escaped, 'Mer-arket: Shift+Tab lämnar aldrig dialogen (25 steg bakåt)');
    await p.keyboard.press('Escape');
    await p.getByTestId('more-sheet').waitFor({ state: 'detached' });
    await p.waitForTimeout(120);
    ok(await p.evaluate(() => document.activeElement?.getAttribute('data-testid') === 'more-open'), 'Mer-arket: Escape stänger och fokus går tillbaka till Mer-knappen');
    ok(await p.evaluate(() => !document.getElementById('root').hasAttribute('inert')), 'Mer-arket: sidan är inte längre inert');
    await ctx.close();
  }

  // ================================================================ 6) feedback och reducerad rörelse
  {
    const { ctx, p } = await newPage({ reducedMotion: 'reduce' });
    await register(p);
    await p.goto(base + '/runda/choice'); await p.waitForSelector('.option');
    await p.locator('.option').first().click();
    await p.waitForSelector('.banner');
    ok(await p.locator('.banner').first().evaluate((e) => !!e.closest('[role=status], [role=alert], [aria-live]')), 'Svarsfeedbacken ligger i en live-region (role=status/alert/aria-live)');
    await p.waitForTimeout(400);
    const inf = await p.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().iterations === Infinity).map((a) => a.animationName || a.id || 'okänd'));
    ok(inf.length === 0, `Reducerad rörelse: inga oändliga animationer på rundan (${inf.join(', ') || 'inga'})`);
    await p.goto(base + '/'); await p.waitForSelector('[data-testid=smart-start]'); await p.waitForTimeout(500);
    const inf2 = await p.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().iterations === Infinity).length);
    ok(inf2 === 0, 'Reducerad rörelse: inga oändliga animationer på Hem');
    await ctx.close();
  }

  ok(errors.length === 0, `inga sidfel (${errors.slice(0, 3).join(' | ')})`);
  await browser.close();
  children.forEach((c) => c.kill());
  console.log(failures === 0 ? '\nAlla kontroller klarade.' : `\n${failures} kontroller föll.`);
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error('FEL ', e); children.forEach((c) => c.kill()); process.exit(1); });
