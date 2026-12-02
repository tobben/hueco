// Designgranskning av ALLA skärmar (docs/DESIGN.md, Varv 4C).
// Tar skärmdumpar (viewport + hel sida) och mäter objektivt med computed styles:
//   textstorlekar utanför skalan / < 12 px, radier och avstånd utanför tokenmängden, tryckytor < 44 px,
//   ensamma ord på sista raden (widows), horisontell overflow, element utanför viewport, kontrast, sidhöjd.
// Användning: node scripts/design-audit.cjs <utkatalog> [portförskjutning=0] [--only=390-dark] [--screens=hem,statistik]
// Startar eget mock-/preview-par (vanlig + MOCK_FRESH). Kräver byggd dist (npm run build). Skriver metrics.json och findings.json i utkatalogen.
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const out = path.resolve(args[0] || 'design-audit-out');
const OFF = Number(args[1] && !args[1].startsWith('--') ? args[1] : 0);
const only = (args.find((a) => a.startsWith('--only=')) || '').slice(7);
const screensOnly = (args.find((a) => a.startsWith('--screens=')) || '').slice(10).split(',').filter(Boolean);
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const IPHONE = devices['iPhone 15'];
const PW = 'ett-langt-losenord';
const children = [];
function start(a, env) { children.push(spawn(process.execPath, a, { cwd: root, env: { ...process.env, ...env }, stdio: 'ignore' })); }
async function waitFor(url, ms = 60000) { const end = Date.now() + ms; while (Date.now() < end) { try { if ((await fetch(url)).status < 500) return; } catch { /* inte uppe än */ } await sleep(150); } throw new Error('startade inte ' + url); }
async function stack(mock, web, env) {
  const base = `http://127.0.0.1:${web}`;
  start(['dev-mock/server.mjs'], { PORT: String(mock), MOCK_PUBLIC_URL: base, ...env });
  start(['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(web), '--strictPort', '--bypass-lock'], { API_TARGET: `http://127.0.0.1:${mock}` });
  await Promise.all([waitFor(`http://127.0.0.1:${mock}/healthz`), waitFor(base)]);
  return base;
}

// ---- mätning i sidan (körs med page.evaluate) ----
function measure() {
  const REM = parseFloat(getComputedStyle(document.documentElement).fontSize) || 17;
  const FS = [11, 12, 13, 14, 15, 16, 18, 22, 26, 34, 44].map((x) => Math.round(x));   // --fs-* (px vid 17)
  const RADII = new Set([0, 10, 14, 20, 28]);
  const vw = innerWidth, vh = innerHeight;
  const vis = (e) => { const r = e.getBoundingClientRect(); if (r.width === 0 || r.height === 0) return false; const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0) return false; if (e.closest('[hidden],[inert],[aria-hidden=true]')) return false; return true; };
  const srOnly = (e) => { const r = e.getBoundingClientRect(); return r.width <= 1 && r.height <= 1; };
  const label = (e) => { const t = (e.getAttribute('data-testid') ? '[' + e.getAttribute('data-testid') + '] ' : '') + e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : ''); return t + ' "' + (e.innerText || e.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 28) + '"'; };
  const res = { fontOff: {}, fontSmall: [], radiusOff: {}, padOff: {}, gapOff: {}, tap: [], widows: [], offscreen: [], contrast: [], hscroll: document.documentElement.scrollWidth > vw + 1, scrollH: document.documentElement.scrollHeight, vh, vw };
  const add = (o, k, el) => { (o[k] = o[k] || []).push(label(el)); };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const parse = (s) => { const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; };
  const bgOf = (el) => { let layers = []; for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); const c = parse(cs.backgroundColor); if (c && c[3] > 0) { layers.push(c); if (c[3] >= 1) break; } if (cs.backgroundImage !== 'none') return null; } let base = [255, 255, 255]; for (let i = layers.length - 1; i >= 0; i--) { const a = layers[i][3]; base = base.map((v, k) => layers[i][k] * a + v * (1 - a)); } return base; };
  const els = [...document.body.querySelectorAll('*')].filter((e) => !['SCRIPT', 'STYLE', 'SVG', 'PATH', 'CIRCLE', 'RECT', 'LINE', 'POLYLINE', 'G', 'DEFS'].includes(e.tagName.toUpperCase()) && !(e instanceof SVGElement));
  for (const e of els) {
    if (!vis(e)) continue;
    const cs = getComputedStyle(e);
    const hasText = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (hasText && !srOnly(e)) {
      const fs = parseFloat(cs.fontSize);
      if (fs < 11.9) res.fontSmall.push(label(e) + ' ' + fs.toFixed(1) + 'px');
      if (!FS.includes(Math.round(fs)) && !e.closest('.il-wrap, svg')) add(res.fontOff, fs.toFixed(1), e);
      // widows: sista raden = ett ord
      for (const n of e.childNodes) {
        if (n.nodeType !== 3) continue; const txt = n.textContent; if (txt.trim().split(/\s+/).length < 3) continue;
        const range = document.createRange(); const words = []; const re = /\S+/g; let m;
        while ((m = re.exec(txt))) { range.setStart(n, m.index); range.setEnd(n, m.index + m[0].length); const rr = range.getClientRects(); if (rr.length) words.push(Math.round(rr[rr.length - 1].top)); }
        if (words.length < 3) continue; const last = words[words.length - 1]; const onLast = words.filter((t) => Math.abs(t - last) < 4).length;
        if (onLast === 1 && words.some((t) => Math.abs(t - last) >= 4) && getComputedStyle(e).textAlign !== 'center') res.widows.push(label(e));
      }
      // kontrast
      const fg = parse(cs.color); const bg = bgOf(e);
      if (fg && bg && fg[3] > 0.5) { const eff = fg.slice(0, 3).map((v, k) => v * fg[3] + bg[k] * (1 - fg[3])); const L1 = lum(eff), L2 = lum(bg); const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05); const large = fs >= 24 || (fs >= 18.66 && +cs.fontWeight >= 700); if (ratio < (large ? 3 : 4.5)) res.contrast.push(label(e) + ' ' + ratio.toFixed(2)); }
    }
    const r = e.getBoundingClientRect();
    if (!srOnly(e) && (r.right > vw + 1 || r.left < -1) && !e.closest('.skeleton, .confetti, [class*=confetti], .mo-leave')) res.offscreen.push(label(e) + ` ${Math.round(r.left)}..${Math.round(r.right)}`);
    // radier
    for (const k of ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomLeftRadius', 'borderBottomRightRadius']) { const v = cs[k]; if (v.includes('%')) continue; const px = Math.round(parseFloat(v)); if (px >= 200 || RADII.has(px)) continue; if (px * 2 >= Math.min(r.width, r.height) - 1) continue; /* pill/cirkel: radien är halva höjden */ add(res.radiusOff, px + 'px', e); break; }
    // avstånd
    for (const k of ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft']) { const px = Math.round(parseFloat(cs[k])); if (px > 0 && px % 4 !== 0 && px > 2) { if (!(e.matches('input, textarea, select') )) add(res.padOff, px + 'px', e); break; } }
    if (cs.display.includes('flex') || cs.display.includes('grid')) { const g = Math.round(parseFloat(cs.rowGap) || 0); const g2 = Math.round(parseFloat(cs.columnGap) || 0); for (const px of [g, g2]) if (px > 0 && px % 4 !== 0) { add(res.gapOff, px + 'px', e); break; } }
    // tryckytor
    if (e.matches('button, a[href], [role=button], [role=switch], [role=tab], [role=radio], [role=checkbox], input:not([type=hidden]), select, summary') && !srOnly(e)) {
      const inline = cs.display === 'inline' && e.tagName === 'A' && e.parentElement && /\S/.test(e.parentElement.innerText.replace(e.innerText, ''));
      if ((r.height < 43.5 || r.width < 43.5) && !inline && !e.matches('input[type=checkbox], input[type=radio], .word-btn'))   /* ord i meningen: dokumenterat undantag (47 px höga via padding, inline i texten) */ res.tap.push(label(e) + ` ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
  }
  // tryck-listor: komprimera
  const sum = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { n: v.length, ex: [...new Set(v)].slice(0, 3) }]));
  res.fontOff = sum(res.fontOff); res.radiusOff = sum(res.radiusOff); res.padOff = sum(res.padOff); res.gapOff = sum(res.gapOff);
  return res;
}

const metrics = {}; const findings = {}; const errors = [];
(async () => {
  const vet = await stack(15701 + OFF, 14701 + OFF, {});
  const fresh = await stack(15702 + OFF, 14702 + OFF, { MOCK_FRESH: '1' });
  const browser = await chromium.launch();
  for (const vp of [{ n: '390', w: 390, h: 844 }, { n: '320', w: 320, h: 568 }]) {
    for (const theme of ['dark', 'light']) {
      const tag = `${vp.n}-${theme}`;
      if (only && only !== tag) continue;
      metrics[tag] = {}; findings[tag] = {};
      const mk = async () => {
        const ctx = await browser.newContext({ ...IPHONE, viewport: { width: vp.w, height: vp.h }, serviceWorkers: 'block', colorScheme: theme, reducedMotion: 'no-preference' });
        await ctx.addInitScript(([t]) => {
          if (!localStorage.getItem('hueco.settings')) localStorage.setItem('hueco.settings', JSON.stringify({ theme: t, sound: true }));
          window.__cls = 0;
          try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch { /* */ }
        }, [theme]);
        ctx.setDefaultTimeout(8000);
        const p = await ctx.newPage();
        p.on('pageerror', (e) => errors.push(tag + ' pageerror: ' + e.message));
        const cards = [];
        p.on('response', async (r) => { try { if (/\/api\/v1\/session/.test(r.url()) && r.request().method() === 'GET') { const j = await r.json(); cards.length = 0; cards.push(...j.cards); } } catch { /* */ } });
        return { ctx, p, cards };
      };
      const want = (name) => screensOnly.length === 0 || screensOnly.some((s) => name.includes(s));
      const shot = async (p, name, { full = true, wait = 700 } = {}) => {
        if (!want(name)) return;
        await sleep(wait);
        const m = await p.evaluate(measure);
        metrics[tag][name] = { h: m.scrollH, vh: m.vh, screens: +(m.scrollH / m.vh).toFixed(2), hscroll: m.hscroll };
        findings[tag][name] = { fontSmall: m.fontSmall, fontOff: m.fontOff, radiusOff: m.radiusOff, padOff: m.padOff, gapOff: m.gapOff, tap: m.tap, widows: m.widows, offscreen: m.offscreen, contrast: m.contrast };
        await p.screenshot({ path: `${out}/${tag}-${name}.png` });
        if (full && m.scrollH > m.vh + 4) await p.screenshot({ path: `${out}/${tag}-${name}-full.png`, fullPage: true });
      };
      async function register(p, base) {
        await p.goto(base + '/logga-in');
        await p.getByRole('tab', { name: 'Skapa konto' }).click();
        await p.getByLabel('Visningsnamn').fill('Tobias');
        await p.getByLabel('E-postadress').fill(`au${Date.now()}${Math.floor(Math.random() * 1e6)}@example.com`);
        await p.getByLabel('Lösenord').fill(PW);
        await p.getByRole('button', { name: 'Skapa konto' }).click();
      }
      const clearRound = (p) => p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('hueco.round.')).forEach((k) => localStorage.removeItem(k)));
      const openAll = async (p) => { for (const id of ['ovning', 'utseende', 'konto', 'data', 'ovrigt']) { const b = p.locator(`#${id} > h2 > button`); if (await b.count()) { if ((await b.getAttribute('aria-expanded')) === 'false') await b.click(); } } await sleep(300); };

      // ---- inloggning, 404 (utloggad)
      { const { ctx, p } = await mk(); await p.goto(vet + '/logga-in'); await sleep(900); await shot(p, '01-logga-in');
        await p.getByRole('tab', { name: 'Skapa konto' }).click(); await shot(p, '02-skapa-konto');
        await p.goto(vet + '/finns-inte'); await sleep(600); await shot(p, '03-404');
        await p.goto(vet + '/glomt-losenord'); await sleep(600); await shot(p, '04-glomt'); await ctx.close(); }

      // ---- nytt konto
      { const { ctx, p } = await mk(); await register(p, fresh);
        await p.waitForSelector('[data-testid=first-start]').catch(() => {}); await sleep(900); await shot(p, '10-hem-forsta');
        await p.goto(fresh + '/samlingar'); await sleep(900); await shot(p, '11-samlingar-nytt');
        await p.goto(fresh + '/statistik'); await sleep(1200); await shot(p, '12-statistik-nytt');
        await p.goto(fresh + '/mina-ord'); await sleep(900); await shot(p, '13-mina-ord-tomt');
        await ctx.close(); }

      // ---- veteran
      { const { ctx, p, cards } = await mk(); await register(p, vet);
        await p.waitForSelector('[data-testid=smart-start]').catch(() => {}); await sleep(900);
        await shot(p, '20-hem');
        await p.getByTestId('own-help').click().catch(() => {}); await sleep(500); await shot(p, '21-hem-hjalp-ark', { full: false });
        await p.keyboard.press('Escape'); await sleep(300);
        await p.goto(vet + '/samlingar'); await sleep(1000); await shot(p, '22-samlingar');
        await p.evaluate(async (words) => { const a = JSON.parse(localStorage.getItem('hueco.auth')); for (const w of words) await fetch('/api/v1/me/words/' + encodeURIComponent(w), { method: 'PUT', headers: { Authorization: 'Bearer ' + a.accessToken } }); }, ['tren', 'estación', 'billete', 'hambre', 'playa', 'cocina', 'hermano']);
        await p.goto(vet + '/mina-ord'); await sleep(1000); await shot(p, '23-mina-ord');
        await p.goto(vet + '/bojning'); await sleep(1000); await shot(p, '24-bojning-val');
        const start = p.getByRole('button', { name: /Starta runda/ }); if (await start.count()) { await start.first().click(); await sleep(900); await shot(p, '25-bojning-fraga'); }
        await p.goto(vet + '/statistik'); await sleep(1500); await shot(p, '30-statistik');
        await p.goto(vet + '/statistik'); await sleep(1500); await p.locator('.st-ach, [data-testid=ach-grid] button, .ach-grid button').first().click().catch(() => {}); await sleep(500); await shot(p, '31-prestation-ark', { full: false }); await p.keyboard.press('Escape');
        await p.goto(vet + '/vecka'); await sleep(1500); await shot(p, '32-vecka');
        await p.goto(vet + '/installningar'); await sleep(1200); await shot(p, '40-installningar');
        await openAll(p); await shot(p, '41-installningar-alla');
        await p.goto(vet + '/om'); await sleep(900); await shot(p, '42-om');
        await p.goto(vet + '/placering').catch(() => {}); await sleep(900); await shot(p, '43-nivatest');
        // Rundan
        await clearRound(p);
        await p.goto(vet + '/runda/choice'); await p.waitForSelector('.option'); await shot(p, '50-flerval-fraga', { full: false });
        let c0 = cards[0];
        await p.locator('.option', { hasText: new RegExp(`^${c0.answer}$`) }).first().click(); await p.waitForSelector('.banner, [data-testid=outcome]').catch(() => {}); await shot(p, '51-flerval-ratt', { wait: 1500 });
        await clearRound(p);
        await p.goto(vet + '/runda/choice'); await p.waitForSelector('.option'); c0 = cards[0];
        await p.locator('.option', { hasText: new RegExp(`^${c0.options.find((o) => o !== c0.answer)}$`) }).first().click(); await p.waitForSelector('.banner').catch(() => {}); await shot(p, '52-flerval-fel', { wait: 1500 });
        await clearRound(p);
        await p.goto(vet + '/runda/type'); await p.waitForSelector('#answer'); await shot(p, '53-skriv-fraga', { full: false }); c0 = cards[0];
        await p.fill('#answer', c0.answer.slice(0, -1)); await p.press('#answer', 'Enter'); await p.waitForSelector('.banner').catch(() => {}); await shot(p, '54-skriv-nastan', { wait: 1500 });
        await clearRound(p);
        await p.goto(vet + '/runda/listen'); await p.waitForSelector('#heard'); await shot(p, '55-lyssna-fraga', { full: false });
        await clearRound(p);
        await p.goto(vet + '/runda/dictate'); await sleep(900);
        if (await p.locator('#dictation').count()) { await shot(p, '56-diktamen-fraga'); c0 = cards[0]; await p.fill('#dictation', (c0.before + c0.answer + c0.after).replace(/a/, 'e')); await p.press('#dictation', 'Enter'); await p.waitForSelector('.banner').catch(() => {}); await shot(p, '57-diktamen-feedback', { wait: 1500 }); }
        await clearRound(p);
        await p.goto(vet + '/runda/translate'); await p.waitForSelector('#answer'); await shot(p, '58-oversatt-fraga'); c0 = cards[0];
        await p.fill('#answer', 'Yo no sé nada de esto ' + c0.answer); await p.keyboard.press('Enter'); await p.waitForSelector('.banner').catch(() => {}); await shot(p, '59-oversatt-feedback', { wait: 1500 });
        await clearRound(p);
        await p.goto(vet + '/'); await p.waitForSelector('[data-testid=smart-start]'); await p.getByTestId('smart-start').click(); await p.waitForSelector('.option, #answer, #heard, #dictation');
        for (let i = 0; i < 40; i++) {
          if (await p.locator('.option').count()) { const ans = cards[Math.min(i, cards.length - 1)]?.answer; const loc = ans ? p.locator('.option', { hasText: new RegExp(`^${ans}$`) }) : p.locator('.option'); await ((await loc.count()) ? loc.first() : p.locator('.option').first()).click(); }
          else if (await p.locator('#answer').count()) { await p.fill('#answer', cards[i]?.answer ?? 'x'); await p.press('#answer', 'Enter'); }
          else if (await p.locator('#heard').count()) { await p.fill('#heard', cards[i]?.answer ?? 'x'); await p.press('#heard', 'Enter'); }
          else if (await p.locator('#dictation').count()) { await p.fill('#dictation', 'x'); await p.press('#dictation', 'Enter'); }
          else break;
          await p.waitForSelector('.banner', { timeout: 4000 }).catch(() => {});
          await p.getByRole('button', { name: /^(Fortsätt|Avsluta)/ }).click().catch(() => {}); await sleep(250);
        }
        await sleep(2800); await shot(p, '60-runda-klar');
        await ctx.close(); }

      // ---- CLS på Hem, långsamt svar (skelettet byts mot innehåll)
      { const { ctx, p } = await mk(); await register(p, vet); await p.waitForSelector('[data-testid=smart-start]'); await sleep(500);
        await p.route('**/api/v1/stats**', async (r) => { await sleep(900); await r.continue().catch(() => {}); });
        await p.route('**/api/v1/me**', async (r) => { await sleep(300); await r.continue().catch(() => {}); });
        await p.goto(vet + '/'); await p.waitForSelector('[data-testid=smart-start]'); await sleep(1500);
        metrics[tag]['cls-hem'] = await p.evaluate(() => window.__cls); await ctx.close(); }
    }
  }
  await browser.close();
  fs.writeFileSync(`${out}/metrics.json`, JSON.stringify(metrics, null, 1));
  fs.writeFileSync(`${out}/findings.json`, JSON.stringify(findings, null, 1));
  if (errors.length) console.log('SIDFEL', [...new Set(errors)].slice(0, 10));
  console.log('klart', out);
  children.forEach((c) => c.kill());
  process.exit(0);
})().catch((e) => { console.error(e); children.forEach((c) => c.kill()); process.exit(1); });
