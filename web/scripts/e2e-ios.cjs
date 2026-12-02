// iOS-anpassning i Chromium med iPhone-emulering (devices['iPhone 15']), mot mocken (docs/IOS.md).
// OBS: det här är INTE WebKit. Ingen playwright-webkit finns i miljön, och vi laddar inte ner något. Chromium kan inte efterlikna
// Safari-verktygsfältet, hemindikatorn (env(safe-area-inset-*) är 0), riktiga skärmtangentbord, Dynamic Type via -apple-system-body,
// iOS dubbeltryckszoom eller kantgesten för "bakåt". Därför prövas här det som går: att reglerna finns och är kopplade rätt
// (safe-area-variablerna förstoras av testet), fältens storlek, tryckytor, tangentbordslogiken mot en falsk visualViewport,
// textstorlek via rot-fontstorleken, reducerad rörelse, haptik per plattform och att inga onödiga rullningar uppstår.
// Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-ios.cjs
const { chromium, devices } = require('playwright');
const { openMore, closeMore } = require('./round-helper.cjs');
const { spawn } = require('child_process');
const path = require('path');
const root = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MOCK = 5330, WEB = 4330;
const base = `http://127.0.0.1:${WEB}`;
const api = `http://127.0.0.1:${MOCK}/api/v1`;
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
  async function newPage({ theme = 'dark', reducedMotion = 'no-preference', ua, init, settings } = {}) {
    const ctx = await browser.newContext({ ...IPHONE, ...(ua ? { userAgent: ua } : {}), serviceWorkers: 'block', colorScheme: theme, reducedMotion });
    await ctx.addInitScript(([t, s]) => { if (!localStorage.getItem('hueco.settings')) localStorage.setItem('hueco.settings', JSON.stringify({ theme: t, sound: true, ...s })); }, [theme, settings ?? {}]);
    if (init) await ctx.addInitScript(init);
    ctx.setDefaultTimeout(8000);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED/.test(m.text())) errors.push('console: ' + m.text()); });
    return { ctx, p };
  }
  async function register(p) {
    const email = `ios${++uid}-${Date.now()}@example.com`;
    await p.goto(base + '/logga-in');
    await p.getByRole('tab', { name: 'Skapa konto' }).click();
    await p.getByLabel('Visningsnamn').fill('Tobias');
    await p.getByLabel('E-postadress').fill(email);
    await p.getByLabel('Lösenord').fill(PW);
    await p.getByRole('button', { name: 'Skapa konto' }).click();
    await p.waitForSelector('text=Starta runda');
  }
  async function freshRound(p, url) {
    await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('hueco.round.')).forEach((k) => localStorage.removeItem(k)));
    await p.goto(url);
  }
  /** Mått på alla synliga fält och tryckbara kontroller. */
  const audit = (p) => p.evaluate(() => {
    const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && !e.closest('[hidden],[inert]'); };
    const fields = [...document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=hidden]), textarea, select')].filter(vis)
      .map((e) => ({ id: e.id || e.tagName, size: parseFloat(getComputedStyle(e).fontSize) }));
    const taps = [...document.querySelectorAll('button, a[href], summary, [role=tab], select, input[type=checkbox], input[type=radio]')].map((e) => ((e.type === 'radio' || e.type === 'checkbox') && e.closest('label')) || e).filter(vis)
      .filter((e) => !(e.classList.contains('ext-link') || e.closest('.credit, .sentence-words:not(.big), p, li, label') && e.tagName === 'A'))
      .map((e) => { const r = e.getBoundingClientRect(); return { name: (e.getAttribute('aria-label') || e.textContent || e.id || e.tagName).trim().slice(0, 28), h: Math.round(r.height * 10) / 10, w: Math.round(r.width * 10) / 10, cls: e.className?.toString?.().slice(0, 24) }; });
    return { fields, taps, overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  });
  const smallTaps = (a) => a.taps.filter((t) => t.h < 43.5 || (t.w < 43.5 && !/^(Avsluta|Fortsätt|Svara|Visa)/.test(t.name) && t.w < 30));

  // ================================================================ 1) tillgångar och meta som server levererar
  {
    for (const f of ['/apple-touch-icon.png', '/apple-touch-icon-120.png', '/apple-touch-icon-152.png', '/apple-touch-icon-167.png', '/apple-touch-icon-180.png', '/splash/splash-1179x2556-dark.png', '/splash/splash-750x1334-light.png', '/manifest.webmanifest']) {
      const r = await fetch(base + f);
      ok(r.status === 200 && /image\/png|manifest/.test(r.headers.get('content-type') ?? ''), `${f} serveras (${r.status} ${r.headers.get('content-type')})`);
    }
    const html = await (await fetch(base + '/')).text();
    ok((html.match(/apple-touch-startup-image/g) ?? []).length >= 20, 'index.html har startskärmsbilder för många iPhone-storlekar');
    ok(/apple-mobile-web-app-capable/.test(html) && /viewport-fit=cover/.test(html), 'index.html har apple-mobile-web-app-capable och viewport-fit=cover');
    const sw = await (await fetch(base + '/sw.js')).text();
    ok(!/splash\/splash-/.test(sw), 'startskärmsbilderna ligger inte i service workerns förhandscache');
    const man = await (await fetch(base + '/manifest.webmanifest')).json();
    ok(man.display === 'standalone' && man.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable'), 'manifestet: standalone och maskerbar ikon');
  }

  {
    const { ctx, p } = await newPage({ settings: { theme: 'auto' } });
    await p.goto(base + '/logga-in');
    const m = await p.evaluate(() => [...document.querySelectorAll('meta[name=theme-color]')].map((x) => `${x.media}=${x.content}`));
    ok(m.some((x) => /dark\)=#111315/.test(x)) && m.some((x) => /light\)=#FAF8F4/.test(x)), `tema auto: mörkt och ljust läge har varsin theme-color (${m.join(' ')})`);
    await ctx.close();
  }

  // ================================================================ 2) fält, tryckytor och reglerna per skärm (mörkt och ljust)
  for (const theme of ['dark', 'light']) {
    const { ctx, p } = await newPage({ theme });
    await register(p);
    const metas = await p.evaluate(() => [...document.querySelectorAll('meta[name=theme-color]')].map((m) => `${m.media}=${m.content}`));
    const want = theme === 'dark' ? '#111315' : '#FAF8F4';
    ok(metas.length === 2 && metas.every((m) => m.endsWith('=' + want)), `valt ${theme} tema: theme-color i båda metataggarna är ${want} (${metas.join(' ')})`);

    const screens = [
      ['Hem', '/', 'text=Starta runda'], ['Samlingar', '/samlingar', 'h1'], ['Statistik', '/statistik', 'h1'], ['Vecka', '/vecka', 'h1'], ['Inställningar', '/installningar', 'h1'],
      ['Skriv', '/runda/type', '#answer'], ['Flerval', '/runda/choice', '.option'], ['Lyssna', '/runda/listen', '#heard'], ['Översätt', '/runda/translate', '#answer'], ['Diktamen', '/runda/dictate', '#dictation']
    ];
    for (const [name, url, sel] of screens) {
      if (url.startsWith('/runda')) await freshRound(p, base + url); else await p.goto(base + url);
      await p.waitForSelector(sel);
      if (name === 'Inställningar') while (await p.locator('.set-btn[aria-expanded=false]').count()) await p.locator('.set-btn[aria-expanded=false]').first().click();
      await p.waitForTimeout(150);
      const a = await audit(p);
      ok(a.fields.every((f) => f.size >= 16), `${theme} ${name}: alla fält är minst 16 px (${a.fields.map((f) => f.size).join(', ') || 'inga fält'})`);
      const small = smallTaps(a);
      ok(small.length === 0, `${theme} ${name}: alla ${a.taps.length} tryckytor är minst 44 px${small.length ? ' – för små: ' + JSON.stringify(small) : ''}`);
      ok(a.overflowX <= 0, `${theme} ${name}: ingen horisontell rullning (${a.overflowX}px)`);
    }

    // Feedbackvyn och ordslagningsläget.
    await freshRound(p, base + '/runda/type');
    await p.waitForSelector('#answer');
    await p.fill('#answer', 'xyzzy');
    await p.press('#answer', 'Enter');
    await p.waitForSelector('.banner');
    await openMore(p);
    await p.getByTestId('lookup-toggle').click();
    await closeMore(p);   // "Slå upp ord" ligger i Mer-arket; läget gäller meningen bakom det
    const fb = await audit(p);
    ok(smallTaps(fb).length === 0, `${theme} Feedback med ordslagning: alla ${fb.taps.length} tryckytor ≥ 44 px${smallTaps(fb).length ? ' ' + JSON.stringify(smallTaps(fb)) : ''}`);
    await ctx.close();
  }

  // ================================================================ 3) beräknade stilar: tryck, markering, bounce, rörelse
  {
    const { ctx, p } = await newPage();
    await register(p);
    await freshRound(p, base + '/runda/type');
    await p.waitForSelector('#answer');
    const st = await p.evaluate(() => {
      const cs = (e) => getComputedStyle(e);
      const html = document.documentElement;
      return {
        btnTouch: cs(document.querySelector('button')).touchAction,
        inputTouch: cs(document.querySelector('#answer')).touchAction,
        bounce: cs(html).overscrollBehaviorY,
        highlight: cs(document.querySelector('button')).webkitTapHighlightColor,
        sentenceSelect: cs(document.querySelector('.sentence')).userSelect,
        inputSelect: cs(document.querySelector('#answer')).userSelect,
        callout: cs(document.querySelector('.sentence')).webkitTouchCallout,
        viewport: document.querySelector('meta[name=viewport]').content
      };
    });
    ok(st.btnTouch === 'manipulation' && st.inputTouch === 'manipulation', 'touch-action: manipulation på knappar och fält');
    ok(st.bounce === 'none', 'overscroll-behavior-y: none (inget gummiband på rundan)');
    ok(/rgba\(0, 0, 0, 0\)|transparent/.test(st.highlight), `-webkit-tap-highlight-color är genomskinlig (${st.highlight})`);
    ok(st.sentenceSelect === 'none', 'rundans mening kan inte markeras med långtryck (user-select: none)');
    ok(st.inputSelect === 'text', 'svarsfältet har user-select: text (annars går det inte att skriva i iOS Safari)');
    await p.fill('#answer', 'hola');
    ok((await p.inputValue('#answer')) === 'hola', 'det går att skriva i svarsfältet trots user-select: none på kortet');
    ok(!/maximum-scale|user-scalable/.test(st.viewport), 'zoom är inte avstängd');
    // Fältens inmatningsattribut per skrivläge.
    const attrs = async (sel) => p.evaluate((s) => { const e = document.querySelector(s); return { ac: e.getAttribute('autocapitalize'), ax: e.getAttribute('autocorrect'), sc: e.getAttribute('spellcheck'), au: e.getAttribute('autocomplete'), eh: e.getAttribute('enterkeyhint'), im: e.getAttribute('inputmode'), lang: e.getAttribute('lang') }; }, sel);
    let a = await attrs('#answer');
    ok(a.ac === 'off' && a.ax === 'off' && a.sc === 'false' && a.au === 'off' && a.eh === 'send' && a.im === 'text' && a.lang === 'es', `Skriv-fältet: autocapitalize/autocorrect/spellcheck/autocomplete av, enterkeyhint=send, lang=es (${JSON.stringify(a)})`);
    await freshRound(p, base + '/runda/listen');
    await p.waitForSelector('#heard');
    a = await attrs('#heard');
    ok(a.ac === 'off' && a.ax === 'off' && a.sc === 'false' && a.au === 'off' && a.eh === 'send', `Lyssna-fältet: ett ord, allt automatiskt av (${JSON.stringify(a)})`);
    await freshRound(p, base + '/runda/translate');
    await p.waitForSelector('#answer');
    a = await attrs('#answer');
    ok(a.ac === 'sentences' && a.ax === 'off' && a.sc === 'false' && a.au === 'off', `Översätt-fältet: hel mening (versal först), ingen autokorrigering (${JSON.stringify(a)})`);
    await freshRound(p, base + '/runda/dictate');
    await p.waitForSelector('#dictation');
    a = await attrs('#dictation');
    ok(a.ac === 'sentences' && a.ax === 'off' && a.sc === 'false' && a.au === 'off', `Diktamen-fältet: hel mening, ingen autokorrigering (${JSON.stringify(a)})`);
    // Landmärke och rubrikordning för skärmläsare.
    ok((await p.locator('main.screen').count()) === 1, 'rundan är ett main-landmärke (VoiceOver-rotorn)');
    await ctx.close();
  }

  // ================================================================ 4) safe areas: variablerna kopplas till rätt ytor
  {
    const { ctx, p } = await newPage();
    await register(p);
    // Chromium har inga safe areas (env() = 0). Testet sätter variablerna som iOS skulle ge (iPhone 15 stående: 59 upptill, 34 nedtill)
    // och liggande (47 vänster/höger), och kontrollerar att allt som ska flytta sig flyttar sig.
    const inject = () => p.addStyleTag({ content: ':root{--sat:59px;--sab:34px;--sal:47px;--sar:47px}' });
    await p.goto(base + '/');
    await p.waitForSelector('.nav');
    const before = await p.evaluate(() => ({ nav: parseFloat(getComputedStyle(document.querySelector('.nav')).paddingBottom), top: parseFloat(getComputedStyle(document.querySelector('.page')).paddingTop) }));
    await inject();
    const after = await p.evaluate(() => {
      const c = (s) => getComputedStyle(document.querySelector(s));
      return { nav: parseFloat(c('.nav').paddingBottom), navL: parseFloat(c('.nav').paddingLeft), top: parseFloat(c('.page').paddingTop), left: parseFloat(c('.page').paddingLeft), right: parseFloat(c('.page').paddingRight) };
    });
    ok(after.nav === before.nav + 34, `bottenmenyn flyttas upp över hemindikatorn (${before.nav} → ${after.nav} px)`);
    ok(after.top === before.top + 59, `sidan börjar under hacket/statusfältet (${before.top} → ${after.top} px)`);
    ok(after.left === 47 && after.right === 47 && after.navL === 47, `liggande läge: sidan och menyn håller sig utanför hacket (vänster ${after.left}, höger ${after.right}, meny ${after.navL})`);
    await freshRound(p, base + '/runda/choice');
    await inject();
    await p.waitForSelector('.option');
    const sc = await p.evaluate(() => { const cs = getComputedStyle(document.querySelector('.screen')); return { t: parseFloat(cs.paddingTop), b: parseFloat(cs.paddingBottom) }; });
    ok(sc.t === 16 + 59 && sc.b === 28 + 34, `rundan: ovanför statusfältet/hacket och ovanför hemindikatorn (topp ${sc.t}, botten ${sc.b})`);
    await p.locator('.option').first().click();
    await p.waitForSelector('.banner');
    await p.waitForTimeout(400);
    const sn = await p.evaluate(() => {
      const el = document.querySelector('.sticky-next'); const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
      return { pb: parseFloat(cs.paddingBottom), bottom: Math.round(r.bottom), vh: innerHeight, left: Math.round(r.left), right: Math.round(r.right), vw: innerWidth };
    });
    ok(sn.pb === 12 + 34 && sn.bottom <= sn.vh, `"Fortsätt"-fältet har utrymme för hemindikatorn (${sn.pb}px) och ligger i vyn`);
    ok(sn.left <= 0 && sn.right >= sn.vw, 'fältet går ändå ut till kanterna trots sidomarginalerna (negativ marginal följer variablerna)');
    await ctx.close();
  }

  // ================================================================ 5) tangentbordet: falsk visualViewport
  {
    const fakeVV = () => {
      const t = new EventTarget();
      const vv = Object.assign(t, { height: window.innerHeight, width: window.innerWidth, offsetTop: 0, offsetLeft: 0, scale: 1, pageTop: 0, pageLeft: 0 });
      Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
      window.__setKb = (px) => { vv.height = window.innerHeight - px; vv.dispatchEvent(new Event('resize')); };
    };
    for (const [mode, url, sel, btn] of [['Skriv', '/runda/type', '#answer', 'Svara'], ['Översätt', '/runda/translate', '#answer', 'Svara'], ['Lyssna', '/runda/listen', '#heard', 'Svara'], ['Diktamen', '/runda/dictate', '#dictation', 'Svara']]) {
      const { ctx, p } = await newPage({ init: fakeVV });
      await register(p);
      await freshRound(p, base + url);
      await p.waitForSelector(sel);
      await p.focus(sel);
      const kb = 336; // ungefär ett iPhone-tangentbord med prediktionsfält
      await p.evaluate((px) => window.__setKb(px), kb);
      await p.waitForFunction(() => document.documentElement.classList.contains('kb-open'));
      await p.waitForTimeout(200);
      const m = await p.evaluate(([s, b]) => {
        const vvH = window.visualViewport.height;
        const f = document.querySelector(s).getBoundingClientRect();
        const btn = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === b).getBoundingClientRect();
        return { kb: getComputedStyle(document.documentElement).getPropertyValue('--kb'), vvH, fieldTop: Math.round(f.top), fieldBottom: Math.round(f.bottom), btnBottom: Math.round(btn.bottom), btnTop: Math.round(btn.top), focused: document.activeElement.id };
      }, [sel, btn]);
      ok(m.kb.trim() === `${kb}px`, `${mode}: --kb = ${m.kb.trim()} när tangentbordet är uppe`);
      ok(m.btnBottom <= m.vvH && m.btnTop >= 0, `${mode}: Svara-knappen ligger ovanför tangentbordet (y ${m.btnTop}–${m.btnBottom} av synliga ${m.vvH})`);
      ok(m.fieldTop >= 0 && m.fieldBottom <= m.vvH, `${mode}: svarsfältet syns (y ${m.fieldTop}–${m.fieldBottom})`);
      ok(m.focused === sel.slice(1), `${mode}: fokus ligger kvar i fältet`);
      await p.evaluate(() => window.__setKb(0));
      await p.waitForFunction(() => !document.documentElement.classList.contains('kb-open'));
      ok(true, `${mode}: utrymmet tas bort när tangentbordet fälls ner`);
      await ctx.close();
    }
  }

  // ================================================================ 6) textstorlek (Dynamic Type): rot-fontstorleken ändras
  {
    for (const [label, px] of [['liten (14 px)', 14], ['stor (23 px, AX1)', 23], ['mycket stor (31 px, AX3)', 31]]) {
      const { ctx, p } = await newPage();
      await register(p);
      await p.goto(base + '/');
      await p.waitForSelector('text=Starta runda');
      await p.addStyleTag({ content: `html{font-size:${px}px !important}` });
      const hs = await p.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.hello, h1')).fontSize));
      ok(hs > 0 && (px === 14 ? hs < 26 : hs > 26), `${label}: rubriken följer rot-storleken (${hs.toFixed(1)} px)`);
      let a = await audit(p);
      ok(a.overflowX <= 0, `${label}: Hem utan horisontell rullning`);
      ok(smallTaps(a).length === 0, `${label}: Hem, tryckytor ≥ 44 px`);
      for (const [name, url, sel] of [['Skriv', '/runda/type', '#answer'], ['Flerval', '/runda/choice', '.option']]) {
        await freshRound(p, base + url);
        await p.waitForSelector(sel);
        await p.addStyleTag({ content: `html{font-size:${px}px !important}` });
        a = await audit(p);
        ok(a.fields.every((f) => f.size >= 16), `${label}: ${name}-fält minst 16 px (${a.fields.map((f) => f.size)})`);
        ok(a.overflowX <= 0, `${label}: ${name} utan horisontell rullning (${a.overflowX}px)`);
        ok(smallTaps(a).length === 0, `${label}: ${name}, tryckytor ≥ 44 px`);
        const reach = await p.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Svara' || x.classList.contains('option')); b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
        ok(reach, `${label}: ${name}, knappen går att rulla fram`);
      }
      await ctx.close();
    }
  }

  // ================================================================ 7) reducerad rörelse
  {
    const { ctx, p } = await newPage({ reducedMotion: 'reduce' });
    await register(p);
    await p.goto(base + '/installningar');
    await p.waitForSelector('.set-btn');
    const d = await p.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.set-chev')).transitionDuration));
    ok(d <= 0.001, `reducerad rörelse: övergångar är i praktiken avstängda (${d}s)`);
    await freshRound(p, base + '/runda/choice');
    await p.waitForSelector('.option');
    await p.locator('.option').first().click();
    await p.waitForSelector('.banner');
    ok(true, 'reducerad rörelse: rundan fungerar');
    await ctx.close();
    const n = await newPage({ reducedMotion: 'no-preference' });
    await register(n.p);
    await n.p.goto(base + '/installningar');
    await n.p.waitForSelector('.set-btn');
    const d2 = await n.p.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.set-chev')).transitionDuration));
    ok(d2 > 0.05, `utan reducerad rörelse: övergångar finns kvar (${d2}s)`);
    await n.ctx.close();
  }

  // ================================================================ 8) haptik: no-op på iOS, vibration på Android
  {
    const spy = () => { window.__vib = []; Object.defineProperty(navigator, 'vibrate', { value: (p) => { window.__vib.push(p); return true; }, configurable: true }); };
    for (const [label, ua, expectVib] of [['iPhone (iOS Safari)', IPHONE.userAgent, false], ['Android Chrome', devices['Pixel 7'].userAgent, true]]) {
      const { ctx, p } = await newPage({ ua, init: spy });
      await register(p);
      await freshRound(p, base + '/runda/choice');
      await p.waitForSelector('.option');
      await p.locator('.option').first().click();
      await p.waitForSelector('.banner');
      const n = await p.evaluate(() => window.__vib.length);
      ok(expectVib ? n >= 2 : n === 0, `${label}: ${n} vibrationsanrop (${expectVib ? 'förväntat minst 2' : 'förväntat 0, no-op'})`);
      await ctx.close();
    }
  }

  // ================================================================ 9) tema: theme-color följer valt tema, layouten hoppar inte när höjden ändras
  {
    const { ctx, p } = await newPage({ theme: 'dark', settings: { theme: 'light' } });
    await register(p);
    await p.goto(base + '/');
    await p.waitForSelector('.nav');
    const m = await p.evaluate(() => [...document.querySelectorAll('meta[name=theme-color]')].map((x) => x.content));
    ok(m.length === 2 && m.every((c) => c === '#FAF8F4'), `valt ljust tema i mörkt system: båda theme-color blir ljusa (${m.join(',')})`);
    // Safari-verktygsfältet fälls: vyns höjd växer. Menyn ska följa med ner utan att sidan får rullning eller sidled.
    for (const h of [664, 760, 852]) {
      await p.setViewportSize({ width: 393, height: h });
      await p.waitForTimeout(80);
      const r = await p.evaluate(() => ({ navBottom: Math.round(document.querySelector('.nav').getBoundingClientRect().bottom), vh: innerHeight, sx: document.documentElement.scrollWidth - innerWidth }));
      ok(r.navBottom === r.vh && r.sx <= 0, `höjd ${h}: bottenmenyn ligger i underkant (${r.navBottom}/${r.vh}), ingen sidoscroll`);
    }
    await freshRound(p, base + '/runda/type');
    await p.waitForSelector('#answer');
    await p.waitForTimeout(600);   // kortets inkörsanimation (220 ms, ca 1 px) ska vara klar; annars fångar första mätningen den i farten
    const tops = [];
    for (const h of [664, 760, 852]) { await p.setViewportSize({ width: 393, height: h }); await p.waitForTimeout(80); tops.push(await p.evaluate(() => Math.round(document.querySelector('.sentence').getBoundingClientRect().top))); }
    ok(new Set(tops).size === 1, `Skriv: meningen hoppar inte när vyns höjd ändras (y ${tops.join(' / ')})`);
    await ctx.close();
  }

  ok(errors.length === 0, `Inga konsolfel (${errors.join(' | ')})`);
  await browser.close();
  for (const c of children) c.kill();
  console.log(failures ? `\n${failures} misslyckade kontroller` : '\nAlla kontroller gick bra');
  process.exit(failures ? 1 : 0);
})().catch(async (e) => {
  console.error('KRASCH:', e.stack || e.message);
  for (const c of children) c.kill();
  process.exit(1);
});
