// Landningssidan (web/src/landing) i riktig Chromium mot mocken. Provar:
//  - en oinloggad besökare på `/` landar på landningssidan; inloggad ser Hem; installerad app (standalone) utan inloggning går direkt till inloggning
//  - båda CTA:erna (huvud, hero, slutlig) leder rätt (Kom igång = Skapa konto, Logga in = Logga in); direktlänkar och skyddade rutter är oförändrade
//  - FAQ går att fälla med tangentbord (Tab, Enter, Mellanslag)
//  - ingen sidscroll i sidled på 320/390/768/1440, i både mörkt och ljust läge
//  - reducerad rörelse ger inga animationer (och allt innehåll syns); utan reducerad rörelse finns animationerna och scroll-reveal fungerar
//  - demon spelar (faserna passeras, två olika kort), visar rätt svar och stigande behärskning
//  - inga konsolfel, inga CSP-överträdelser, inga externa anrop, inga API-anrop från landningssidan
//  - kontrast (WCAG AA) för synlig text i båda teman, rubriknivåer och landmärken, tryckytor >= 44 px
//  - delning: title/description/canonical/Open Graph/Twitter, robots.txt, sitemap.xml och og-image.png (1200 x 630) serveras
//  - inga påhittade omdömen eller siffror ("tusentals användare", betyg, pressloggor)
// Startar eget mock-/preview-par (portar 5530/4530). Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-landing.cjs
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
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

/** Rullar igenom hela sidan så att scroll-reveal hinner, och tillbaka. */
async function scrollThrough(p) {
  const h = await p.evaluate(() => document.documentElement.scrollHeight);
  const vh = await p.evaluate(() => window.innerHeight);
  for (let y = 0; y < h; y += Math.round(vh * 0.7)) { await p.evaluate((yy) => window.scrollTo(0, yy), y); await sleep(140); }
  await p.evaluate(() => window.scrollTo(0, 0));
  await sleep(1300);   // vänta ut övergångar innan geometri mäts
}

(async () => {
  start(['dev-mock/server.mjs'], { PORT: String(MOCK), MOCK_PUBLIC_URL: base, MOCK_FRESH: '1' });
  start(['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(WEB), '--strictPort', '--bypass-lock'], { API_TARGET: `http://127.0.0.1:${MOCK}` });
  await Promise.all([waitFor(`http://127.0.0.1:${MOCK}/healthz`), waitFor(base)]);
  const browser = await chromium.launch();
  const problems = [];
  const requests = [];

  async function visitor(opts = {}, init) {
    const ctx = await browser.newContext({ serviceWorkers: 'block', ...opts });
    ctx.setDefaultTimeout(8000);
    if (init) await ctx.addInitScript(init);
    await ctx.addInitScript(() => {
      window.__csp = [];
      document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
    });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error') problems.push('console: ' + m.text()); });
    p.on('request', (r) => requests.push(r.url()));
    return { ctx, p };
  }

  try {
    // ------------------------------------------------------------ 1) landning, rubriker, landmärken (mörkt)
    {
      const { ctx, p } = await visitor({ ...devices['iPhone 15'], colorScheme: 'dark' });
      const before = requests.length;
      await p.goto(base + '/');
      await p.getByTestId('landing').waitFor();
      ok(new URL(p.url()).pathname === '/', 'oinloggad besökare på / stannar på / och ser landningssidan');
      ok(/lär dig spanska/i.test(await p.getByRole('heading', { level: 1 }).innerText()), 'rubriken (h1) säger vad Hueco är');
      ok((await p.title()).startsWith('Hueco'), `sidtiteln börjar med Hueco (${await p.title()})`);
      await scrollThrough(p);

      const struct = await p.evaluate(() => {
        const hs = [...document.querySelectorAll('h1,h2,h3,h4')].map((h) => Number(h.tagName[1]));
        let skip = false, prev = 0;
        for (const l of hs) { if (prev && l > prev + 1) skip = true; prev = l; }
        return {
          h1: hs.filter((l) => l === 1).length, h2: hs.filter((l) => l === 2).length, skip,
          main: document.querySelectorAll('main').length, banner: document.querySelectorAll('body > #root header, [role=banner]').length,
          footer: document.querySelectorAll('footer').length, lang: document.documentElement.lang,
          navs: [...document.querySelectorAll('nav')].map((n) => n.getAttribute('aria-label')),
          sections: [...document.querySelectorAll('main > section')].map((s) => !!(s.getAttribute('aria-labelledby') && document.getElementById(s.getAttribute('aria-labelledby')))),
          skipLink: !!document.querySelector('a.lp-skip[href="#lp-main"]'),
          imgsWithoutAlt: [...document.querySelectorAll('img:not([alt])')].length
        };
      });
      ok(struct.h1 === 1, 'exakt en h1');
      ok(struct.h2 >= 6, `sektionerna har egna h2 (${struct.h2})`);
      ok(!struct.skip, 'rubriknivåerna hoppar inte över något steg');
      ok(struct.main === 1 && struct.footer === 1 && struct.banner >= 1, 'landmärken: en main, en sidfot (contentinfo) och ett huvud (banner)');
      ok(struct.navs.every((n) => !!n), `alla nav har namn (${struct.navs.join(', ')})`);
      ok(struct.sections.length >= 7 && struct.sections.every(Boolean), `alla sektioner namnges av sin rubrik (${struct.sections.length})`);
      ok(struct.lang === 'sv' && struct.skipLink, 'språk sv och en "Hoppa till innehållet"-länk finns');
      ok(struct.imgsWithoutAlt === 0, 'inga bilder utan alt');

      // sanning: inget påhittat
      const txt = (await p.locator('body').innerText());
      ok(!/(\d[\d\s.]*)\s*(användare|nöjda|elever|nedladdningar)|★|betyg\s*\d|recension|som sett i|forbes|techcrunch|app store/i.test(txt), 'inga påhittade användarsiffror, betyg, omdömen eller pressloggor');
      ok(/Tatoeba/.test(txt) && /CC BY 2\.0 FR/.test(txt) && /CC BY-SA 3\.0/.test(txt), 'källor och licenser (Tatoeba, Wiktionary) står på sidan');
      ok(/FSRS-5/.test(txt) && /525/.test(txt) && /ingen reklam/i.test(txt) && /tidig tillgång/i.test(txt), 'sanna fakta finns med: FSRS-5, täckningströsklar, ingen reklam, tidig tillgång');
      ok(!/\bgratis\b/i.test(txt), 'inget löfte om gratis (ingen betalmodell lovas)');
      ok(!requests.slice(before).some((u) => /\/api\//.test(u) && !/\/api\/v1\/about$/.test(u)), 'landningssidan gör inga API-anrop (utom det anonyma GET /about som ger donationslänken till sidfoten)');
      const csp = await p.evaluate(() => window.__csp);
      ok(csp.length === 0, `inga CSP-överträdelser (${csp.join('; ')})`);
      await ctx.close();
    }

    // ------------------------------------------------------------ 1b) ordmärket, Stötta-länken i sidfoten, "Så ser det ut", fulla rutnät
    {
      const ctl = (b) => fetch(`http://127.0.0.1:${MOCK}/__mock/support`, { method: 'POST', body: JSON.stringify(b) });
      await ctl({ url: '' });
      let v = await visitor({ viewport: { width: 768, height: 1024 }, colorScheme: 'dark' });
      await v.p.goto(base + '/');
      await v.p.getByTestId('landing').waitFor();
      await scrollThrough(v.p);
      ok((await v.p.getByTestId('lp-support').count()) === 0, 'utan Support__Url finns ingen Stötta-länk i sidfoten');
      ok((await v.p.locator('.lp-header .wordmark svg, .lp-footer .wordmark svg').count()) === 2, 'ordmärket (Wordmark, banor) används i huvud och sidfot, inte text');
      ok(/lp-show/.test(await v.p.locator('#sa-ser-det-ut [role=img]').first().getAttribute('class') || ''), '"Så ser det ut" finns med en beskrivande bild');
      const rows = await v.p.evaluate(() => {
        const ul = document.querySelector('.lp-modes'); const r = ul.getBoundingClientRect();
        const items = [...ul.children].map((li) => li.getBoundingClientRect());
        const byRow = {}; items.forEach((b) => { (byRow[Math.round(b.top)] ||= []).push(b); });
        return Object.values(byRow).map((row) => ({ n: row.length, left: Math.min(...row.map((b) => b.left)) - r.left, right: r.right - Math.max(...row.map((b) => b.right)) }));
      });
      ok(rows.length === 2 && rows.every((r) => Math.abs(r.left - r.right) <= 2), `fem lägen fyller rutnätet på 768 px utan tom ruta (${JSON.stringify(rows.map((r) => [r.n, Math.round(r.left), Math.round(r.right)]))})`);
      await v.ctx.close();
      await ctl({ url: 'https://ko-fi.com/hueco' });
      v = await visitor({ ...devices['iPhone 15'], colorScheme: 'light' });
      await v.p.goto(base + '/');
      await v.p.getByTestId('lp-support').waitFor();
      const a = v.p.getByTestId('lp-support');
      const box = await a.boundingBox();
      ok(/^https:\/\/ko-fi\.com\/hueco/.test(await a.getAttribute('href')) && (await a.getAttribute('target')) === '_blank' && /noopener/.test(await a.getAttribute('rel')), 'med Support__Url finns Stötta-länken i sidfoten (ny flik, noopener)');
      ok(/öppnas i ny flik/.test(await a.getAttribute('aria-label')) && box.height >= 44, `Stötta-länken har ett namn som säger ny flik och en tryckyta på minst 44 px (${Math.round(box.height)} px)`);
      await v.ctx.close();
      await ctl({ url: '' });
    }

    // ------------------------------------------------------------ 2) CTA:er, direktlänkar, skyddade rutter
    {
      const { ctx, p } = await visitor({ ...devices['iPhone 15'], colorScheme: 'light' });
      const cta = async (name, locator, expectTab) => {
        await p.goto(base + '/');
        await p.getByTestId('landing').waitFor();
        await locator().click();
        await p.waitForURL(/\/logga-in/);
        await p.getByRole('tab', { name: expectTab }).waitFor();
        ok((await p.getByRole('tab', { name: expectTab }).getAttribute('aria-selected')) === 'true', `${name} leder till /logga-in med fliken ${expectTab} vald`);
      };
      await cta('Kom igång i huvudet', () => p.locator('.lp-nav-cta'), 'Skapa konto');
      await cta('Kom igång i hero', () => p.locator('.lp-hero [data-testid=lp-cta]'), 'Skapa konto');
      await cta('Kom igång i slutet', () => p.locator('.lp-final [data-testid=lp-cta]'), 'Skapa konto');
      await cta('Logga in i huvudet', () => p.getByTestId('lp-login-top'), 'Logga in');
      await cta('Logga in i hero', () => p.getByTestId('lp-login'), 'Logga in');
      await p.goto(base + '/');
      await p.getByRole('link', { name: 'Om Hueco och källor' }).click();
      await p.waitForURL(/\/om$/);
      ok(true, 'sidfotens länk "Om Hueco och källor" leder till /om');

      await p.goto(base + '/logga-in');
      await p.getByRole('tab', { name: 'Logga in' }).waitFor();
      ok((await p.getByRole('tab', { name: 'Logga in' }).getAttribute('aria-selected')) === 'true' && new URL(p.url()).search === '', 'direktlänken /logga-in är oförändrad (fliken Logga in)');
      await p.goto(base + '/statistik');
      await p.waitForURL(/\/logga-in/);
      ok(new URL(p.url()).pathname === '/logga-in', 'skyddade rutter (/statistik) går fortfarande till inloggning');
      await p.goto(base + '/finns-inte');
      ok(await p.getByRole('heading', { name: /finns inte|hittades inte/i }).count() > 0 || /finns inte|hittar/i.test(await p.locator('body').innerText()), '404 är oförändrad');

      // inloggad: Hem på /, inte landning
      await p.goto(base + '/logga-in');
      await p.getByRole('tab', { name: 'Skapa konto' }).click();
      await p.getByLabel('Visningsnamn').fill('Landa');
      await p.getByLabel('E-postadress').fill(`landa-${Date.now()}@example.com`);
      await p.getByLabel('Lösenord').fill(PW);
      await p.getByRole('button', { name: 'Skapa konto' }).click();
      await p.getByText('Börja', { exact: false }).first().waitFor({ timeout: 20000 });
      await p.goto(base + '/');
      await p.getByText('Börja', { exact: false }).first().waitFor({ timeout: 20000 });
      ok(await p.getByTestId('landing').count() === 0, 'inloggad användare ser Hem (inte landningssidan) på /');
      await ctx.close();
    }

    // ------------------------------------------------------------ 3) installerad app: direkt till inloggning
    {
      const standalone = () => {
        const mm = window.matchMedia.bind(window);
        window.matchMedia = (q) => (/display-mode:\s*standalone/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent() { return false; } } : mm(q));
      };
      const { ctx, p } = await visitor({ ...devices['iPhone 15'] }, standalone);
      await p.goto(base + '/');
      await p.waitForURL(/\/logga-in/);
      ok(await p.getByTestId('landing').count() === 0, 'installerad app (display-mode: standalone) utan inloggning går direkt till inloggning, utan landningssida');
      await ctx.close();
      const ios = await visitor({ ...devices['iPhone 15'] }, () => { Object.defineProperty(navigator, 'standalone', { value: true }); });
      await ios.p.goto(base + '/');
      await ios.p.waitForURL(/\/logga-in/);
      ok(true, 'iOS-hemskärmen (navigator.standalone) gör detsamma');
      await ios.ctx.close();
    }

    // ------------------------------------------------------------ 4) FAQ med tangentbord
    {
      const { ctx, p } = await visitor({ viewport: { width: 1280, height: 900 }, colorScheme: 'dark' });
      await p.goto(base + '/');
      await p.getByTestId('landing').waitFor();
      const n = await p.locator('details.lp-q').count();
      ok(n >= 4 && n <= 6, `FAQ har ${n} frågor (4–6)`);
      // Tab tills fokus når första frågans summary
      let reached = false;
      for (let i = 0; i < 120 && !reached; i++) { await p.keyboard.press('Tab'); reached = await p.evaluate(() => document.activeElement?.tagName === 'SUMMARY'); }
      ok(reached, 'första frågan nås med Tab');
      const first = p.locator('details.lp-q').first();
      ok(!(await first.evaluate((d) => d.open)), 'frågorna är hopfällda från start');
      await p.keyboard.press('Enter');
      await p.waitForFunction(() => document.querySelector('details.lp-q').open);
      ok(await first.locator('p').isVisible(), 'Enter fäller ut svaret');
      await p.keyboard.press('Space');
      await p.waitForFunction(() => !document.querySelector('details.lp-q').open);
      ok(true, 'Mellanslag fäller ihop igen');
      await p.keyboard.press('Tab');
      await p.keyboard.press('Enter');
      await p.waitForFunction(() => document.querySelectorAll('details.lp-q')[1].open);
      ok(true, 'nästa fråga går att fälla ut med Tab + Enter');
      const sumH = await p.locator('details.lp-q summary').first().evaluate((s) => s.getBoundingClientRect().height);
      ok(sumH >= 44, `frågeraden är minst 44 px hög (${Math.round(sumH)})`);
      await ctx.close();
    }

    // ------------------------------------------------------------ 5) ingen sidscroll, tryckytor och kontrast i båda teman
    const contrastFn = () => {
      const parse = (s) => {
        let m = /^rgba?\(([^)]+)\)$/.exec(s);
        if (m) { const v = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: v[0], g: v[1], b: v[2], a: v[3] ?? 1 }; }
        m = /^color\(srgb ([^)]+)\)$/.exec(s);
        if (m) { const v = m[1].split(/[ /]+/).filter(Boolean).map(Number); return { r: v[0] * 255, g: v[1] * 255, b: v[2] * 255, a: v[3] ?? 1 }; }
        return null;
      };
      const over = (top, bot) => { const a = top.a + bot.a * (1 - top.a); return a === 0 ? { r: 0, g: 0, b: 0, a: 0 } : { r: (top.r * top.a + bot.r * bot.a * (1 - top.a)) / a, g: (top.g * top.a + bot.g * bot.a * (1 - top.a)) / a, b: (top.b * top.a + bot.b * bot.a * (1 - top.a)) / a, a }; };
      const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
      const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
      const bgOf = (el) => {
        const chain = [];
        for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0) { chain.push(c); if (c.a >= 0.999) break; } }
        let acc = parse(getComputedStyle(document.documentElement).backgroundColor) || { r: 0, g: 0, b: 0, a: 1 };
        for (const c of chain.reverse()) acc = over(c, acc);
        return acc;
      };
      const fails = []; let checked = 0;
      const walker = document.createTreeWalker(document.querySelector('.lp'), NodeFilter.SHOW_TEXT);
      const seen = new Set();
      while (walker.nextNode()) {
        const t = walker.currentNode; if (!t.textContent.trim()) continue;
        const el = t.parentElement; if (!el || seen.has(el)) continue; seen.add(el);
        if (el.closest('[aria-hidden="true"], .sr-only, .lp-skip')) continue;
        const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.display === 'none') continue;
        const r = el.getBoundingClientRect(); if (r.width === 0 || r.height === 0) continue;
        let fg = parse(cs.color); if (!fg) continue;
        const bg = bgOf(el);
        // text med alfa blandas mot bakgrunden
        fg = over({ ...fg, a: fg.a * (parseFloat(cs.opacity) || 1) }, bg);
        const size = parseFloat(cs.fontSize), bold = parseInt(cs.fontWeight, 10) >= 700;
        const large = size >= 24 || (size >= 18.66 && bold);
        const need = large ? 3 : 4.5;
        const cr = ratio(fg, bg); checked++;
        if (cr < need) fails.push(`${(t.textContent.trim().slice(0, 40))} (${cr.toFixed(2)} < ${need}) ${el.className}`);
      }
      return { checked, fails };
    };
    for (const scheme of ['dark', 'light']) {
      for (const [w, h] of [[320, 568], [390, 844], [768, 1024], [1440, 900]]) {
        const { ctx, p } = await visitor({ viewport: { width: w, height: h }, deviceScaleFactor: 1, colorScheme: scheme, hasTouch: w < 500, isMobile: w < 500 });
        await p.goto(base + '/');
        await p.getByTestId('landing').waitFor();
        await scrollThrough(p);
        const m = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, bw: document.body.scrollWidth }));
        ok(m.sw <= m.cw && m.bw <= m.cw, `${scheme} ${w}: ingen sidscroll i sidled (scrollWidth ${m.sw}, bredd ${m.cw})`);
        if (w === 390 || w === 1440 || w === 320) {
          const c = await p.evaluate(contrastFn);
          ok(c.fails.length === 0 && c.checked > 60, `${scheme} ${w}: kontrast AA för ${c.checked} textstycken${c.fails.length ? ' – ' + c.fails.slice(0, 6).join(' | ') : ''}`);
          const small = await p.evaluate(() => {
            const out = [];
            for (const el of document.querySelectorAll('.lp a[href], .lp button, .lp summary')) {
              if (el.closest('[aria-hidden="true"]')) continue;
              const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') continue;
              const r = el.getBoundingClientRect(); if (r.width === 0) continue;
              const inline = cs.display === 'inline' && el.closest('p, li');   // löptextlänkar är undantagna (WCAG 2.5.8)
              if (inline) continue;
              if (r.height < 43.5 || r.width < 43.5) out.push(`${(el.textContent || '').trim().slice(0, 28)} ${Math.round(r.width)}x${Math.round(r.height)}`);
            }
            return out;
          });
          ok(small.length === 0, `${scheme} ${w}: alla tryckytor >= 44 px${small.length ? ' – ' + small.join(' | ') : ''}`);
        }
        await ctx.close();
      }
    }

    // ------------------------------------------------------------ 6) rörelse: reducerad rörelse = inga animationer; annars finns de
    {
      const rm = await visitor({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', colorScheme: 'dark' });
      await rm.p.goto(base + '/');
      await rm.p.getByTestId('landing').waitFor();
      await sleep(900);
      let anims = await rm.p.evaluate(() => document.getAnimations().length);
      await scrollThrough(rm.p);
      anims += await rm.p.evaluate(() => document.getAnimations().length);
      ok(anims === 0, `reducerad rörelse: inga animationer eller övergångar pågår (${anims})`);
      const hidden = await rm.p.evaluate(() => [...document.querySelectorAll('[data-reveal]')].filter((e) => parseFloat(getComputedStyle(e).opacity) < 0.99).length);
      ok(hidden === 0, 'reducerad rörelse: allt innehåll syns direkt (ingen scroll-reveal)');
      const phase = await rm.p.locator('.lp-hero .lp-demo').getAttribute('data-phase');
      ok(phase === 'learn' && (await rm.p.locator('.lp-hero .lp-demo .confetti').count()) === 0, `reducerad rörelse: demon är en still bild med rätt svar och stigande behärskning (fas ${phase}, ingen konfetti)`);
      ok(/Rätt!/.test(await rm.p.locator('.lp-hero .lp-demo').innerText()) && (await rm.p.locator('.lp-hero .lp-demo .lp-gap.filled').count()) === 1, 'still bild: luckan är ifylld och "Rätt!" syns');
      await rm.ctx.close();

      const mo = await visitor({ viewport: { width: 390, height: 844 }, reducedMotion: 'no-preference', colorScheme: 'dark' });
      await mo.p.goto(base + '/');
      await mo.p.getByTestId('landing').waitFor();
      await sleep(600);
      const n = await mo.p.evaluate(() => document.getAnimations().length);
      ok(n > 0, `utan reducerad rörelse: animationer finns (${n})`);
      const below = await mo.p.evaluate(() => { const e = document.querySelector('.lp-bento .lp-card'); return parseFloat(getComputedStyle(e).opacity); });
      ok(below < 0.5, 'scroll-reveal: kort under bilden är dolda tills de kommer in');
      await mo.p.evaluate(() => document.querySelector('.lp-bento .lp-card').scrollIntoView({ block: 'center' }));
      await mo.p.waitForFunction(() => parseFloat(getComputedStyle(document.querySelector('.lp-bento .lp-card')).opacity) > 0.99, null, { timeout: 5000 });
      ok(true, 'scroll-reveal: korten tonas in när de kommer i bild');

      // demon spelar: fas för fas, två olika kort
      await mo.p.evaluate(() => window.scrollTo(0, 0));
      const seen = new Set(); const cards = new Set();
      const end = Date.now() + 19000;
      let sawFb = false, sawMastery = false;
      while (Date.now() < end && (seen.size < 4 || cards.size < 2)) {
        const s = await mo.p.evaluate(() => { const d = document.querySelector('.lp-demo'); return d ? { phase: d.dataset.phase, card: d.dataset.card, fb: getComputedStyle(d.querySelector('.lp-d-fb')).visibility, m: d.querySelector('.lp-d-mastery-row')?.textContent || '' } : null; });
        if (s) { seen.add(s.phase); cards.add(s.card); if (s.phase === 'learn' && s.fb === 'visible') { sawFb = true; sawMastery = /\d+ → \d+/.test(s.m); } }
        await sleep(120);
      }
      ok(['ask', 'pick', 'right', 'learn'].every((x) => seen.has(x)), `demon passerar alla faser (${[...seen].join(', ')})`);
      ok(cards.size >= 2, 'demon byter till nästa mening');
      ok(sawFb && sawMastery, 'demon visar "Rätt!"-kortet med behärskning (t.ex. 25 → 50 %)');
      await mo.ctx.close();
    }

    // ------------------------------------------------------------ 7) CLS och delning
    {
      const { ctx, p } = await visitor({ ...devices['iPhone 15'], colorScheme: 'dark' });
      await p.addInitScript(() => { window.__cls = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); });
      await p.goto(base + '/');
      await p.getByTestId('landing').waitFor();
      await scrollThrough(p);
      const cls = await p.evaluate(() => window.__cls);
      ok(cls < 0.01, `layoutförskjutning (CLS) vid laddning och scroll: ${cls.toFixed(4)} (< 0,01)`);
      const meta = await p.evaluate(() => {
        const g = (s, a = 'content') => document.querySelector(s)?.getAttribute(a) || '';
        return { desc: g('meta[name=description]'), canon: g('link[rel=canonical]', 'href'), ogImg: g('meta[property="og:image"]'), ogTitle: g('meta[property="og:title"]'), ogDesc: g('meta[property="og:description"]'), tw: g('meta[name="twitter:card"]'), twImg: g('meta[name="twitter:image"]'), ogW: g('meta[property="og:image:width"]'), ogH: g('meta[property="og:image:height"]'), theme: [...document.querySelectorAll('meta[name=theme-color]')].length };
      });
      ok(meta.desc.length > 60 && meta.desc.length < 200 && /spanska/i.test(meta.desc), `meta description (${meta.desc.length} tecken)`);
      ok(/^https:\/\/hueco\.tillim\.xyz\/$/.test(meta.canon), 'canonical pekar på https://hueco.tillim.xyz/');
      ok(/og-image\.png$/.test(meta.ogImg) && meta.ogW === '1200' && meta.ogH === '630' && meta.ogTitle && meta.ogDesc, 'Open Graph: titel, beskrivning, bild 1200 × 630');
      ok(meta.tw === 'summary_large_image' && /og-image\.png$/.test(meta.twImg), 'Twitter-kort: summary_large_image med bilden');
      ok(meta.theme >= 2, 'theme-color finns kvar (mörkt och ljust)');
      const robots = await fetch(base + '/robots.txt'); const sm = await fetch(base + '/sitemap.xml'); const img = await fetch(base + '/og-image.png');
      const robotsTxt = await robots.text(); const smTxt = await sm.text(); const buf = Buffer.from(await img.arrayBuffer());
      ok(robots.ok && /Sitemap: https:\/\/hueco\.tillim\.xyz\/sitemap\.xml/.test(robotsTxt) && /Disallow: \/api\//.test(robotsTxt), 'robots.txt serveras (API:t är avstängt för sökrobotar, sitemap anges)');
      ok(sm.ok && /<loc>https:\/\/hueco\.tillim\.xyz\/<\/loc>/.test(smTxt), 'sitemap.xml serveras och innehåller startsidan');
      ok(img.ok && buf.readUInt32BE(16) === 1200 && buf.readUInt32BE(20) === 630 && buf.length < 100 * 1024, `og-image.png är 1200 × 630 och ${Math.round(buf.length / 1024)} kB (< 100)`);
      await ctx.close();
    }

    // ------------------------------------------------------------ 8) inga externa anrop, inga fel
    const foreign = requests.filter((u) => !u.startsWith(base) && !u.startsWith('data:') && !u.startsWith('blob:'));
    ok(foreign.length === 0, `inga externa anrop (bara ${base}) ${foreign.slice(0, 3).join(' ')}`);
    ok(problems.filter((x) => !/status of 4\d\d|Failed to load resource/.test(x)).length === 0, `inga konsolfel eller sidfel ${problems.slice(0, 4).join(' | ')}`);
  } catch (e) {
    console.log('FEL ' + e.stack);
    failures++;
  } finally {
    await browser.close();
    for (const c of children) c.kill();
  }
  console.log(failures ? `\n${failures} fel` : '\nAlla landnings-kontroller OK');
  process.exit(failures ? 1 : 0);
})();
