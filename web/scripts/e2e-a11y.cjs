// UX- och tillgänglighetstest i riktig Chromium (mot mocken): facit läcker inte till tillgänglighetsträdet, "Fortsätt" är nåbar utan
// scroll, fokus flyttas efter svar/Fortsätt/Ångra, språkmärkning, rubriker och progressbar, flikar med piltangenter, begripliga fel,
// tryckytor och ramkontrast. Startar själv ett mock-/preview-par (portar 5320/4320).
// Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-a11y.cjs
// Kan inte ersätta test med riktig VoiceOver/iOS: ariaSnapshot visar Chromiums tillgänglighetsträd, inte vad VoiceOver säger.
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const root = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MOCK = 5320, WEB = 4320;
const base = `http://127.0.0.1:${WEB}`;
const api = `http://127.0.0.1:${MOCK}/api/v1`;
const PW = 'ett-langt-losenord';
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';

const children = [];
function start(args, env) { const c = spawn(process.execPath, args, { cwd: root, env: { ...process.env, ...env }, stdio: 'ignore' }); children.push(c); }
async function waitFor(url, ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { if ((await fetch(url)).status < 500) return; } catch { /* inte uppe än */ } await sleep(150); }
  throw new Error(`startade inte: ${url}`);
}
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'OK  ' : 'FEL '} ${msg}`); if (!cond) failures++; };
const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
let uid = 0;

(async () => {
  start(['dev-mock/server.mjs'], { PORT: String(MOCK), MOCK_PUBLIC_URL: base });
  start(['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(WEB), '--strictPort', '--bypass-lock'], { API_TARGET: `http://127.0.0.1:${MOCK}` });
  await Promise.all([waitFor(`http://127.0.0.1:${MOCK}/healthz`), waitFor(base)]);

  // Facit (översättning -> rätt ord) ur mocken med ett eget konto, så att testet vet vad som är rätt svar.
  const helper = await (await fetch(`${api}/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'a11y-facit@example.com', password: PW, displayName: 'Facit' }) })).json();
  const facit = new Map();
  const r0 = await (await fetch(`${api}/session?mode=type&size=50`, { headers: { Authorization: `Bearer ${helper.accessToken}` } })).json();
  for (const c of r0.cards) facit.set(c.translation, c.answer);

  const browser = await chromium.launch();
  const errors = [];

  async function newPage({ w = 375, h = 667, theme = 'dark', ua, sound = true } = {}) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, serviceWorkers: 'block', colorScheme: theme, hasTouch: true, isMobile: true, ...(ua ? { userAgent: ua } : {}) });
    await ctx.addInitScript(([t, s]) => { if (!localStorage.getItem('hueco.settings')) localStorage.setItem('hueco.settings', JSON.stringify({ theme: t, sound: s })); }, [theme, sound]);
    ctx.setDefaultTimeout(8000);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED/.test(m.text())) errors.push('console: ' + m.text()); });
    return { ctx, p };
  }
  /** `verify`: bekräfta e-posten via mockens mejl (AI-förklaringar kräver bekräftad e-post; då försvinner också e-postbannern). */
  async function register(p, name = 'Tobias', verify = true) {
    const email = `a11y${++uid}-${Date.now()}@example.com`;
    await p.goto(base + '/logga-in');
    await p.getByRole('tab', { name: 'Skapa konto' }).click();
    await p.getByLabel('Visningsnamn').fill(name);
    await p.getByLabel('E-postadress').fill(email);
    await p.getByLabel('Lösenord').fill(PW);
    await p.getByRole('button', { name: 'Skapa konto' }).click();
    await p.waitForSelector('text=Starta runda');
    if (verify) {
      const mail = (await (await fetch(`http://127.0.0.1:${MOCK}/__mock/mails?to=${encodeURIComponent(email)}`)).json()).filter((m) => m.purpose === 'verify-email').at(-1);
      await fetch(`${api}/auth/verify-email`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: mail.token }) });
    }
  }
  async function freshRound(p, url) {
    await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('hueco.round.')).forEach((k) => localStorage.removeItem(k)));
    await p.goto(url);
  }
  const active = (p) => p.evaluate(() => {
    const a = document.activeElement;
    return { tag: a?.tagName, id: a?.id, cls: a?.className?.toString?.() ?? '', inStatus: !!a?.closest?.('[role=status]'), focusTarget: a?.hasAttribute?.('data-focus-target'), label: a?.getAttribute?.('aria-label') };
  });
  const wrongWord = 'xyzzy';
  const re_ok = (snap, re) => !!re && re.test(snap) && !/lucka/.test(snap);

  // ================================================================ 1) facit läcker inte till tillgänglighetsträdet
  {
    const { ctx, p } = await newPage();
    await register(p);

    // Skriv: ingen annan text än meningen och översättningen visar ordet.
    await freshRound(p, base + '/runda/type');
    await p.waitForSelector('#answer');
    const tr = (await p.locator('.translation').first().innerText()).trim();
    const want = facit.get(tr);
    ok(!!want, `facit för kortet finns (${want})`);
    const re = new RegExp(`(^|[^\\p{L}])${esc(want)}([^\\p{L}]|$)`, 'iu');
    const q = await p.locator('.sentence').ariaSnapshot();
    ok(/img "lucka"/.test(q), 'Skriv, frågefas: luckan finns i trädet som img "lucka"');
    ok(!re.test(q), `Skriv, frågefas: facit "${want}" finns INTE i meningens tillgänglighetsträd`);
    ok(!re.test(await p.locator('.sentence').evaluate((e) => e.textContent)), 'Skriv, frågefas: facit finns inte heller i DOM-texten (Läs upp, sidsökning)');
    const bodyQ = await p.locator('body').ariaSnapshot();
    ok(re.test(tr) || !re.test(bodyQ), 'Skriv, frågefas: facit finns inte någonstans i sidans tillgänglighetsträd');
    ok((await p.locator('.gap').getAttribute('role')) === 'img', 'Luckan har role=img');

    await p.fill('#answer', wrongWord);
    await p.press('#answer', 'Enter');
    await p.waitForSelector('.banner');
    const f = await p.locator('.sentence').ariaSnapshot();
    ok(re.test(f) && !/lucka/.test(f), 'Skriv, feedbackfas: facit finns i meningen och luckan är borta');
    ok(re.test(await p.locator('[role=status]').first().ariaSnapshot()), 'Skriv, feedbackfas: svarsbanderollen nämner rätt ord');

    // Flerval: meningen (alternativen är knappar och innehåller naturligt rätt ord).
    await freshRound(p, base + '/runda/choice');
    await p.waitForSelector('.option');
    const trC = (await p.locator('.translation').first().innerText()).trim();
    const wantC = facit.get(trC);
    const reC = new RegExp(`(^|[^\\p{L}])${esc(wantC)}([^\\p{L}]|$)`, 'iu');
    const qc = await p.locator('.sentence').ariaSnapshot();
    ok(/img "lucka"/.test(qc) && !reC.test(qc), `Flerval, frågefas: facit "${wantC}" inte i meningens tillgänglighetsträd`);
    await p.locator('.option').first().click();
    await p.waitForSelector('.banner');
    ok(reC.test(await p.locator('.sentence').ariaSnapshot()), 'Flerval, feedbackfas: facit finns i meningen');

    // Lyssna: "Visa texten" visar meningen med lucka, utan facit.
    await freshRound(p, base + '/runda/listen');
    await p.waitForSelector('#heard');
    await p.getByRole('button', { name: 'Visa texten' }).click();
    await p.waitForSelector('.sentence');
    const gapL = await p.locator('.sentence .gap').count();
    ok(gapL === 1, 'Lyssna, "Visa texten": luckan visas');
    const ql = await p.locator('.sentence').ariaSnapshot();
    ok(/img "lucka"/.test(ql), 'Lyssna, "Visa texten": luckan är img "lucka" i trädet');
    ok(!/[^\s]/.test(await p.locator('.sentence .gap').evaluate((e) => e.textContent.replace(/ /g, ''))), 'Lyssna: luckans element innehåller ingen text alls (facit finns inte i DOM:en)');

    // Placeringstestets lucka.
    await p.goto(base + '/placering');
    await p.getByRole('button', { name: 'Starta testet' }).click();
    await p.waitForSelector('.option');
    ok(/img "lucka"/.test(await p.locator('.sentence').ariaSnapshot()), 'Placeringstestet: luckan är img "lucka"');
    await ctx.close();
  }

  // ================================================================ 2) "Fortsätt" syns utan scroll (320/375/390/412, mörkt och ljust)
  for (const [w, h] of [[320, 568], [375, 667], [390, 844], [412, 915]]) {
    for (const theme of ['dark', 'light']) {
      const { ctx, p } = await newPage({ w, h, theme });
      await register(p);
      await freshRound(p, base + '/runda/choice');
      await p.waitForSelector('.option');
      await p.locator('.option').first().click();
      await p.waitForSelector('.banner');
      await p.waitForTimeout(450);
      const measure = () => p.evaluate(() => {
        const b = [...document.querySelectorAll('button')].find((x) => /^(Fortsätt|Avsluta)/.test(x.textContent.trim()));
        const r = b.getBoundingClientRect();
        return { top: Math.round(r.top), bottom: Math.round(r.bottom), vh: innerHeight, scrolls: document.documentElement.scrollHeight > innerHeight, sticky: getComputedStyle(b.parentElement).position };
      });
      let m = await measure();
      ok(m.bottom <= m.vh && m.top >= 0 && m.sticky === 'sticky', `${w}×${h} ${theme}: "Fortsätt" ligger inom vyn utan scroll (y ${m.top}–${m.bottom} av ${m.vh}), sticky`);
      // Lång förklaring och lång anteckning, "Mer" öppen: sidan är högre än vyn men knappen ligger kvar.
      await p.getByRole('button', { name: 'Förklara', exact: true }).click();
      await p.waitForSelector('[data-testid=explain-card]');
      await p.getByLabel('Min anteckning').fill('En lång anteckning som tar plats. '.repeat(12));
      await p.getByRole('button', { name: 'Mer', exact: true }).click();
      await p.evaluate(() => window.scrollTo(0, 0));
      m = await measure();
      ok(m.scrolls && m.bottom <= m.vh && m.top >= 0, `${w}×${h} ${theme}: med lång förklaring/anteckning och "Mer" öppen scrollar sidan men "Fortsätt" syns kvar (y ${m.top}–${m.bottom})`);
      // Längst ner överlappar knappen inget innehåll.
      await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const overlap = await p.evaluate(() => {
        const bar = document.querySelector('.sticky-next').getBoundingClientRect();
        const kids = [...document.querySelectorAll('.screen > *')].filter((e) => !e.classList.contains('sticky-next') && e.getBoundingClientRect().height > 1);
        const lowest = Math.max(...kids.map((e) => e.getBoundingClientRect().bottom));
        return { lowest: Math.round(lowest), barTop: Math.round(bar.top) };
      });
      ok(overlap.lowest <= overlap.barTop + 1, `${w}×${h} ${theme}: längst ner döljer knappen inget innehåll (innehåll slutar ${overlap.lowest}, knappfältet börjar ${overlap.barTop})`);
      const pad = await p.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.sticky-next')).paddingBottom));
      ok(pad >= 12, `${w}×${h} ${theme}: knappfältet har bottenutrymme (padding ${pad}px, plus env(safe-area-inset-bottom) på enheter med hemindikator)`);
      await ctx.close();
    }
  }

  // ================================================================ 3) fokus efter svar, Fortsätt och Ångra
  {
    const { ctx, p } = await newPage();
    await register(p);
    const waitUndo = () => p.getByRole('button', { name: 'Ångra', exact: true }).waitFor();

    // Flerval
    await freshRound(p, base + '/runda/choice');
    await p.waitForSelector('.option');
    await p.locator('.option').first().click();
    await p.waitForSelector('.banner');
    let a = await active(p);
    ok(a.inStatus && a.focusTarget, `Flerval: efter svar ligger fokus i svarsbanderollen (${a.tag}.${a.cls.split(' ')[0]})`);
    await waitUndo();
    await p.getByRole('button', { name: 'Ångra', exact: true }).click();
    await p.waitForSelector('.option');
    a = await active(p);
    ok(a.tag === 'P' && /sentence/.test(a.cls), 'Flerval: efter Ångra ligger fokus på frågan (meningen)');
    await p.locator('.option').first().click();
    await p.waitForSelector('.banner');
    await p.waitForTimeout(450);
    await p.getByRole('button', { name: /Fortsätt/ }).click();
    await p.waitForSelector('.option');
    a = await active(p);
    ok(a.tag === 'P' && /sentence/.test(a.cls) && a.tag !== 'BODY', 'Flerval: efter Fortsätt ligger fokus på nästa fråga (meningen)');
    // Enter fungerar fortfarande för att gå vidare när fokus ligger i banderollen
    await p.locator('.option').first().click();
    await p.waitForSelector('.banner');
    await p.waitForTimeout(450);
    await p.keyboard.press('Enter');
    await p.waitForSelector('.option');
    ok(/^Kort 3 av/.test(await p.getByRole('progressbar').first().getAttribute('aria-label') ?? ''), 'Flerval: Enter går vidare från banderollen (kort 3)');

    // Skriv
    await freshRound(p, base + '/runda/type');
    await p.waitForSelector('#answer');
    await p.fill('#answer', wrongWord);
    await p.press('#answer', 'Enter');
    await p.waitForSelector('.banner');
    a = await active(p);
    ok(a.inStatus && a.focusTarget, 'Skriv: efter svar ligger fokus i svarsbanderollen');
    await waitUndo();
    await p.getByRole('button', { name: 'Ångra', exact: true }).click();
    await p.waitForSelector('#answer');
    a = await active(p);
    ok(a.id === 'answer', 'Skriv: efter Ångra ligger fokus i svarsfältet');
    await p.fill('#answer', wrongWord);
    await p.press('#answer', 'Enter');
    await p.waitForSelector('.banner');
    await p.waitForTimeout(450);
    await p.getByRole('button', { name: /Fortsätt/ }).click();
    await p.waitForSelector('#answer');
    a = await active(p);
    ok(a.id === 'answer', 'Skriv: efter Fortsätt ligger fokus i svarsfältet');

    // Lyssna
    await freshRound(p, base + '/runda/listen');
    await p.waitForSelector('#heard');
    await p.fill('#heard', wrongWord);
    await p.press('#heard', 'Enter');
    await p.waitForSelector('.banner');
    a = await active(p);
    ok(a.inStatus && a.focusTarget, 'Lyssna: efter svar ligger fokus i svarsbanderollen');
    await waitUndo();
    await p.getByRole('button', { name: 'Ångra', exact: true }).click();
    await p.waitForSelector('#heard');
    a = await active(p);
    ok(a.tag === 'BUTTON' && a.label === 'Spela upp', 'Lyssna: efter Ångra ligger fokus på uppspelningsknappen');
    await p.fill('#heard', wrongWord);
    await p.press('#heard', 'Enter');
    await p.waitForSelector('.banner');
    await p.waitForTimeout(450);
    await p.getByRole('button', { name: /Fortsätt/ }).click();
    await p.waitForSelector('#heard');
    a = await active(p);
    ok(a.tag === 'BUTTON' && a.label === 'Spela upp', 'Lyssna: efter Fortsätt ligger fokus på uppspelningsknappen');
    await ctx.close();
  }

  // ================================================================ 4) språkmärkning, mobiltangentbord, rubriker, progressbar, live-region
  {
    const { ctx, p } = await newPage();
    await register(p);
    await freshRound(p, base + '/runda/choice');
    await p.waitForSelector('.option');
    ok((await p.locator('.sentence').getAttribute('lang')) === 'es', 'Flerval: meningen har lang="es"');
    ok(await p.locator('.option:not([lang=es])').count() === 0 && await p.locator('.option').count() >= 2, 'Flerval: alla alternativ har lang="es"');
    ok((await p.locator('.translation').first().getAttribute('lang')) === 'en', 'Översättningen har lang="en"');
    const pb = p.getByRole('progressbar', { name: /^Kort 1 av \d+$/ });
    ok(await pb.count() === 1, 'Rundans progressbar har namn "Kort 1 av N"');
    ok(/^Kort 1 av \d+$/.test(await pb.getAttribute('aria-valuetext') ?? ''), 'Rundans progressbar har aria-valuetext');
    await p.locator('.option').first().click();
    await p.waitForSelector('.banner');
    ok(await p.locator('.banner .w[lang=es]').count() >= 1, 'Feedback: rätt ord i banderollen har lang="es"');
    ok((await p.locator('.word-card [lang=es]').count()) >= 1, 'Feedback: lemmat har lang="es"');
    ok((await p.locator('.translation').first().getAttribute('lang')) === 'en', 'Feedback: översättningen har lang="en"');
    // Förklaringen: i en polite live-region
    await p.getByRole('button', { name: 'Förklara', exact: true }).click();
    await p.waitForSelector('[data-testid=explain-card]');
    ok(await p.getByTestId('explain-card').evaluate((e) => !!e.closest('[aria-live=polite]')), 'AI-förklaringen ligger i en aria-live="polite"-region');

    await freshRound(p, base + '/runda/type');
    await p.waitForSelector('#answer');
    ok((await p.locator('#answer').getAttribute('lang')) === 'es', 'Skriv: #answer har lang="es"');
    ok((await p.locator('#answer').getAttribute('enterkeyhint')) === 'send' && (await p.locator('#answer').getAttribute('inputmode')) === 'text', 'Skriv: enterkeyhint="send" och inputmode="text"');
    await freshRound(p, base + '/runda/listen');
    await p.waitForSelector('#heard');
    ok((await p.locator('#heard').getAttribute('lang')) === 'es' && (await p.locator('#heard').getAttribute('enterkeyhint')) === 'send', 'Lyssna: #heard har lang="es" och enterkeyhint="send"');

    // Rubriker på Hem och Statistik
    await p.goto(base + '/');
    await p.waitForSelector('text=Inlärda ord');
    ok(await p.getByRole('heading', { level: 1 }).count() === 1, 'Hem: exakt en h1');
    for (const n of ['Inlärda ord', 'Samlingar', 'Dagens runda']) ok(await p.getByRole('heading', { level: 2, name: n, exact: true }).count() === 1, `Hem: "${n}" är en h2`);
    ok(await p.getByRole('heading', { level: 2, name: /^Dagens mål: / }).count() === 1, 'Hem: "Dagens mål" är en h2');
    ok(/ av .* ord$/.test(await p.getByRole('progressbar', { name: 'Framsteg mot nästa milstolpe' }).getAttribute('aria-valuetext') ?? ''), 'Hem: milstolpens progressbar har aria-valuetext');
    await p.goto(base + '/statistik');
    await p.waitForSelector('.bars');
    for (const n of ['Poäng', 'Repetitioner per dag']) ok(await p.getByRole('heading', { level: 2, name: n, exact: true }).count() === 1, `Statistik: "${n}" är en h2`);
    ok(await p.getByRole('heading', { level: 2, name: 'Svårast just nu', exact: true }).count() === 1, 'Statistik: "Svårast just nu" är en h2');
    await ctx.close();
  }

  // ================================================================ 5) flikar med piltangenter (ARIA)
  {
    const { ctx, p } = await newPage();
    await p.goto(base + '/logga-in');
    const tab = (id) => p.locator(`#tab-${id}`);
    const state = () => p.evaluate(() => ({ sel: document.querySelector('[role=tab][aria-selected=true]')?.id, focus: document.activeElement?.id, tabidx: [...document.querySelectorAll('[role=tab]')].map((t) => t.tabIndex) }));
    let s = await state();
    ok(s.tabidx.join() === '0,-1', 'Flikar: bara den valda fliken är tabbbar (roving tabindex)');
    await tab('login').focus();
    await p.keyboard.press('ArrowRight');
    s = await state();
    ok(s.sel === 'tab-register' && s.focus === 'tab-register' && s.tabidx.join() === '-1,0', 'Flikar: ArrowRight väljer och fokuserar "Skapa konto"');
    ok(await p.getByLabel('Visningsnamn').isVisible(), 'Flikar: panelen byts (Visningsnamn syns)');
    await p.keyboard.press('ArrowRight');
    ok((await state()).sel === 'tab-login', 'Flikar: ArrowRight från sista fliken går runt till första');
    await p.keyboard.press('ArrowLeft');
    ok((await state()).sel === 'tab-register', 'Flikar: ArrowLeft från första fliken går runt till sista');
    await p.keyboard.press('Home');
    ok((await state()).sel === 'tab-login', 'Flikar: Home går till första');
    await p.keyboard.press('End');
    s = await state();
    ok(s.sel === 'tab-register' && s.focus === 'tab-register', 'Flikar: End går till sista');
    await ctx.close();
  }

  // ================================================================ 6) Hem: förstagångsflöde och liten skärm
  {
    const { ctx, p } = await newPage({ w: 375, h: 667, ua: IPHONE_UA });
    await register(p, 'Tobias', false);
    await p.waitForSelector('[data-testid=placement-card]');
    const ys = await p.evaluate(() => ({
      placement: document.querySelector('[data-testid=placement-card]').getBoundingClientRect().top,
      card: document.querySelector('.home-card').getBoundingClientRect().top,
      startCls: [...document.querySelectorAll('button')].find((x) => /Starta runda/.test(x.textContent)).className,
    }));
    ok(ys.placement < ys.card, `Hem, nytt konto: "Hitta din nivå" ligger ovanför dagens runda (${Math.round(ys.placement)} < ${Math.round(ys.card)})`);
    ok(/btn-ghost/.test(ys.startCls), '"Starta runda" är sekundär (btn-ghost) tills testet är gjort eller avfärdat');
    ok(/5 minuter/.test(await p.getByTestId('placement-card').innerText()) && /hoppa över/i.test(await p.getByTestId('placement-card').innerText()), 'Kortet säger att testet tar under 5 minuter och att man kan hoppa över det');
    ok(await p.getByTestId('placement-skip').isVisible(), '"Hoppa över för nu" finns');
    await p.getByTestId('placement-skip').click();
    await p.waitForTimeout(200);
    ok(await p.getByTestId('placement-card').count() === 1, 'Efter avfärdande ligger kortet kvar längre ner som ett lugnt tips');
    const after = await p.evaluate(() => {
      const start = [...document.querySelectorAll('button')].find((x) => /Starta runda/.test(x.textContent));
      const nav = document.querySelector('nav.nav').getBoundingClientRect();
      const pl = document.querySelector('[data-testid=placement-card]').getBoundingClientRect().top;
      const card = document.querySelector('.home-card').getBoundingClientRect().top;
      return { cls: start.className, bottom: Math.round(start.getBoundingClientRect().bottom), navTop: Math.round(nav.top), pl, card, hint: !!document.querySelector('[data-testid=install-hint]'), verify: !!document.querySelector('.verify:not(.calm)') };
    });
    ok(/btn-primary/.test(after.cls) && after.pl > after.card, '"Starta runda" blir primär och nivåkortet flyttas under dagens runda');
    ok(after.hint && after.verify, 'e-postbanner och hemskärmstips finns (iPhone-UA)');
    ok(after.bottom <= after.navTop, `375×667: "Starta runda" syns utan scroll även med banners (knappens underkant ${after.bottom} <= menyns överkant ${after.navTop})`);
    const bannersBelow = await p.evaluate(() => document.querySelector('.verify').getBoundingClientRect().top > document.querySelector('.home-card').getBoundingClientRect().bottom - 1);
    ok(bannersBelow, 'Bannrarna ligger efter huvudkortet');
    await p.reload();
    await p.waitForSelector('text=Starta runda');
    ok(/btn-primary/.test(await p.evaluate(() => [...document.querySelectorAll('button')].find((x) => /Starta runda/.test(x.textContent)).className)), 'Avfärdandet består efter omladdning');
    await ctx.close();
  }

  // ================================================================ 7) begripliga fel i stället för "Servern svarade 502."
  {
    const { ctx, p } = await newPage();
    await register(p);
    await p.route(/\/api\/v1\/stats(\?|$)/, (r) => r.fulfill({ status: 502, contentType: 'application/json', body: '{}' }));
    await p.goto(base + '/');
    await p.getByTestId('load-error').waitFor();
    const t = (await p.locator('body').innerText()).replace(/\s+/g, ' ');
    ok(/Kunde inte hämta dagens runda\. Kontrollera nätet och försök igen\./.test(t) && !/Servern svarade|502/.test(t), 'Hem vid 502: begriplig svenska, ingen statuskod');
    ok(await p.locator('.streak').count() === 0 && await p.getByTestId('points-today').count() === 0 && !/\b0 dagar\b/.test(t), 'Hem vid fel: streak och poäng döljs (inga nollor)');
    await p.unroute(/\/api\/v1\/stats(\?|$)/);
    await p.getByRole('button', { name: 'Försök igen' }).click();
    await p.locator('.streak').waitFor();
    ok(await p.getByTestId('load-error').count() === 0, '"Försök igen" hämtar om och felet försvinner');
    await p.route(/\/api\/v1\/session\?/, (r) => r.fulfill({ status: 502, contentType: 'application/json', body: '{}' }));
    await freshRound(p, base + '/runda/choice');
    await p.waitForSelector('[role=alert]');
    const rt = await p.locator('[role=alert]').innerText();
    ok(!/Servern svarade|\d{3}/.test(rt) && /Försök|problem/.test(rt), `Rundan vid 502: begriplig svenska (${rt.trim()})`);
    ok(await p.getByRole('button', { name: 'Försök igen' }).isVisible(), 'Rundan vid fel: "Försök igen"-knapp');
    await p.unroute(/\/api\/v1\/session\?/);
    await p.route(/\/api\/v1\/stats(\?|$)/, (r) => r.fulfill({ status: 502, contentType: 'application/json', body: '{}' }));
    await p.goto(base + '/statistik');
    await p.getByTestId('load-error').waitFor();
    ok(!/Servern svarade|502/.test(await p.locator('body').innerText()), 'Statistik vid 502: ingen statuskod');
    await ctx.close();
  }

  // ================================================================ 8) tryckytor och ramkontrast (uppmätt i webbläsaren)
  for (const theme of ['dark', 'light']) {
    const { ctx, p } = await newPage({ w: 320, h: 568, theme });
    await register(p);
    await freshRound(p, base + '/runda/type');
    await p.waitForSelector('.accent-keys button');
    const keys = await p.evaluate(() => [...document.querySelectorAll('.accent-keys button')].map((b) => { const r = b.getBoundingClientRect(); return [Math.round(r.width * 10) / 10, Math.round(r.height * 10) / 10]; }));
    ok(keys.length === 7 && keys.every(([w, h]) => w >= 44 && h >= 44), `320 px ${theme}: alla accenttangenter är minst 44×44 (${keys.map((k) => k.join('×')).join(' ')})`);
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `320 px ${theme}: ingen horisontell scroll`);
    // Ramar mot omgivande yta (3:1)
    const ratios = await p.evaluate(() => {
      const parse = (c) => c.match(/[\d.]+/g).slice(0, 3).map(Number);
      const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
      const bg = parse(getComputedStyle(document.body).backgroundColor);
      const out = {};
      for (const [name, sel] of [['inputfält', '.text-input'], ['accenttangent', '.accent-keys button']]) {
        const el = document.querySelector(sel);
        out[name] = ratio(parse(getComputedStyle(el).borderTopColor), bg);
      }
      return out;
    });
    for (const [k, v] of Object.entries(ratios)) ok(v >= 3, `${theme}: ${k}ens ram har ${v.toFixed(2)}:1 mot bakgrunden (krav 3:1)`);
    await p.goto(base + '/');
    await p.waitForSelector('text=Inlärda ord');
    const ratios2 = await p.evaluate(() => {
      const parse = (c) => c.match(/[\d.]+/g).slice(0, 3).map(Number);
      const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
      const surface = parse(getComputedStyle(document.querySelector('.home-card')).backgroundColor);
      const seg = document.querySelector('.seg');
      const bar = document.querySelector('.bar');
      return { segment: ratio(parse(getComputedStyle(seg).borderTopColor), surface), progressbar: ratio(parse(getComputedStyle(bar).borderTopColor), parse(getComputedStyle(document.body).backgroundColor)) };
    });
    for (const [k, v] of Object.entries(ratios2)) ok(v >= 3, `${theme}: ${k}ens ram har ${v.toFixed(2)}:1 mot omgivande yta (krav 3:1)`);
    await ctx.close();
  }
  {
    const { ctx, p } = await newPage({ w: 375, h: 667 });
    await register(p);
    await freshRound(p, base + '/runda/choice');
    await p.waitForSelector('.option');
    await p.locator('.option').first().click();
    await p.waitForSelector('.banner');
    const h = await p.locator('.credit .ext-link').evaluate((e) => Math.round(e.getBoundingClientRect().height));
    ok(h >= 43, `Inline-länken "Tatoeba" har ~44 px tryckyta i höjd (${h} px)`);
    await p.goto(base + '/om');
    await p.waitForSelector('.ext-link');
    const hs = await p.locator('.ext-link').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
    ok(hs.length >= 2 && hs.every((x) => x >= 43), `Källänkarna på Om-sidan har ~44 px tryckyta (${hs.join(', ')} px)`);
    await ctx.close();
  }

  // ================================================================ 9) Översätt-vyn, Statistik-diagram och fem lägessegment (efter sammanslagningen och Diktamen)
  const LONGSENT = 'donde vives ahora mismo con tu familia y tus amigos cuando hace buen tiempo en la ciudad grande de madrid o barcelona siempre';
  for (const theme of ['dark', 'light']) {
    const { ctx, p } = await newPage({ w: 320, h: 568, theme });
    await register(p);
    // Hem: fem lägen (Diktamen finns när enheten har talsyntes) ryms med tillräcklig tryckyta och oklippt text, som 3 + 2 rader
    const seg = await p.evaluate(() => [...document.querySelectorAll('.seg button')].map((x) => { const r = x.getBoundingClientRect(); return { t: x.textContent, w: r.width, h: r.height, top: Math.round(r.top), clipped: x.scrollWidth > x.clientWidth }; }));
    ok(seg.length === 5 && seg.every((x) => x.h >= 44 && x.w >= 44 && !x.clipped) && new Set(seg.map((x) => x.top)).size === 2, `320 px ${theme}: fem lägessegment i två rader, alla ≥ 44 px och oklippta (${seg.map((x) => `${x.t} ${Math.round(x.w)}×${Math.round(x.h)}`).join(', ')})`);
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `320 px ${theme}: Hem utan horisontell scroll`);

    // Översätt, frågefas: referensmeningen och facit finns inte i trädet
    await freshRound(p, base + '/runda/translate');
    await p.waitForSelector('#answer');
    const trT = (await p.locator('[data-testid=translate-prompt]').innerText()).trim();
    const wantT = facit.get(trT);
    const reT = wantT ? new RegExp(`(^|[^\\p{L}])${esc(wantT)}([^\\p{L}]|$)`, 'iu') : null;
    const snapT = await p.locator('body').ariaSnapshot();
    ok(!!wantT && !reT.test(snapT) && !(await p.locator('body').innerText()).match(reT) && !(await p.locator('.diff').count()), `Översätt ${theme}, frågefas: facit "${wantT}" och diffen finns inte i trädet/DOM:en`);
    ok((await p.locator('#answer').getAttribute('lang')) === 'es' && (await p.locator('[data-testid=translate-prompt]').getAttribute('lang')) === 'en', 'Översätt: textarean har lang="es" och den engelska frågan lang="en"');
    ok((await p.locator('#answer').getAttribute('enterkeyhint')) === 'send', 'Översätt: enterkeyhint="send"');
    const keys = await p.evaluate(() => [...document.querySelectorAll('.accent-keys button')].map((b) => { const r = b.getBoundingClientRect(); return [r.width, r.height]; }));
    ok(keys.length === 9 && keys.every(([w, h]) => w >= 44 && h >= 44), `Översätt 320 px ${theme}: nio specialtecken, alla ≥ 44×44 (${keys.length} st, min ${Math.round(Math.min(...keys.map((k) => k[0])))}×${Math.round(Math.min(...keys.map((k) => k[1])))})`);
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Översätt 320 px ${theme}: ingen horisontell scroll`);
    // feedback med lång diff
    await p.fill('#answer', LONGSENT);
    await p.press('#answer', 'Enter');
    await p.waitForSelector('[data-testid=translate-diff]');
    await p.waitForTimeout(450);
    let a = await active(p);
    ok(a.inStatus && a.focusTarget, `Översätt ${theme}: efter svar ligger fokus i svarsbanderollen`);
    ok(await p.locator('.diff-text[lang=es]').count() === 2, 'Översätt: båda diffraderna har lang="es"');
    ok(re_ok(await p.locator('.sentence').ariaSnapshot(), reT), 'Översätt, feedbackfas: facit finns i meningen');
    const m = await p.evaluate(() => {
      const b = [...document.querySelectorAll('button')].find((x) => /^Fortsätt/.test(x.textContent.trim())); const r = b.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, vh: innerHeight, scrolls: document.documentElement.scrollHeight > innerHeight };
    });
    ok(m.scrolls && m.top >= 0 && m.bottom <= m.vh, `Översätt ${theme}: med lång diff scrollar sidan men "Fortsätt" syns (y ${Math.round(m.top)}–${Math.round(m.bottom)} av ${m.vh})`);
    await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const ov = await p.evaluate(() => {
      const bar = document.querySelector('.sticky-next').getBoundingClientRect();
      const kids = [...document.querySelectorAll('.screen > *')].filter((e) => !e.classList.contains('sticky-next') && e.getBoundingClientRect().height > 1);
      return { lowest: Math.max(...kids.map((e) => e.getBoundingClientRect().bottom)), barTop: bar.top };
    });
    ok(ov.lowest <= ov.barTop + 1, `Översätt ${theme}: längst ner döljs inget av diffen bakom knappen (${Math.round(ov.lowest)} <= ${Math.round(ov.barTop)})`);
    await p.evaluate(() => window.scrollTo(0, 0));
    await p.getByRole('button', { name: 'Ångra', exact: true }).waitFor();
    await p.getByRole('button', { name: 'Ångra', exact: true }).click();
    await p.waitForSelector('#answer');
    a = await active(p);
    ok(a.id === 'answer', `Översätt ${theme}: efter Ångra ligger fokus i textarean`);
    await p.fill('#answer', LONGSENT);
    await p.press('#answer', 'Enter');
    await p.waitForSelector('.banner');
    await p.waitForTimeout(450);
    await p.getByRole('button', { name: /Fortsätt/ }).click();
    await p.waitForSelector('#answer');
    a = await active(p);
    ok(a.id === 'answer', `Översätt ${theme}: efter Fortsätt ligger fokus i textarean`);
    // textareans ram 3:1
    const tr = await p.evaluate(() => {
      const parse = (c) => c.match(/[\d.]+/g).slice(0, 3).map(Number);
      const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const ratio = (x, y) => { const [h, l] = [lum(x), lum(y)].sort((u, v) => v - u); return (h + 0.05) / (l + 0.05); };
      const el = document.querySelector('#answer');
      return ratio(parse(getComputedStyle(el).borderTopColor), parse(getComputedStyle(document.body).backgroundColor));
    });
    ok(tr >= 3, `Översätt ${theme}: textareans ram ${tr.toFixed(2)}:1 mot bakgrunden`);

    // Statistik
    await p.goto(base + '/statistik');
    await p.waitForSelector('.bars');
    await p.waitForTimeout(300);
    ok(await p.getByRole('heading', { level: 2, name: 'Framsteg', exact: true }).count() === 1, `Statistik ${theme}: "Framsteg" är en h2`);
    ok(await p.getByTestId('progress').getByRole('heading', { level: 3 }).count() === 2, 'Statistik: diagramrubrikerna är h3 under Framsteg');
    ok(await p.getByTestId('chart-learned').getAttribute('role') === 'img' && /./.test(await p.getByTestId('chart-learned').getAttribute('aria-label') ?? '') && /./.test(await p.getByTestId('chart-points').getAttribute('aria-label') ?? ''), 'Statistik: diagrammen har textalternativ (role=img + aria-label)');
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Statistik 320 px ${theme}: ingen horisontell scroll`);
    const gc = await p.evaluate(() => {
      const parse = (c) => c.match(/[\d.]+/g).slice(0, 3).map(Number);
      const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const ratio = (x, y) => { const [h, l] = [lum(x), lum(y)].sort((u, v) => v - u); return (h + 0.05) / (l + 0.05); };
      const surface = parse(getComputedStyle(document.querySelector('[data-testid=progress]')).backgroundColor);
      const q = (sel, prop) => parse(getComputedStyle(document.querySelector(sel))[prop]);
      return { linje: ratio(q('.chart .line', 'stroke'), surface), staplar: ratio(q('.chart .chart-bar', 'fill'), surface), axel: ratio(q('.chart .grid', 'stroke'), surface), dagsstaplar: ratio(q('.bars div', 'backgroundColor'), parse(getComputedStyle(document.body).backgroundColor)) };
    });
    for (const [k, v] of Object.entries(gc)) ok(v >= 3, `Statistik ${theme}: ${k} har ${v.toFixed(2)}:1 mot ytan (grafik, krav 3:1)`);
    await ctx.close();
  }

  // ================================================================ 10) Diktamen: meningen läcker inte före svar, fokus, tryckytor och 320 px
  const FAKE_SYNTH = () => {
    window.__spoken = [];
    window.SpeechSynthesisUtterance = function (text) { this.text = text; this.lang = ''; this.rate = 1; this.voice = null; };
    Object.defineProperty(window, 'speechSynthesis', { value: { speak(u) { window.__spoken.push({ text: u.text, lang: u.lang, rate: u.rate }); setTimeout(() => { u.onstart?.(); setTimeout(() => u.onend?.(), 20); }, 5); }, cancel() {}, getVoices: () => [{ lang: 'es-ES', name: 'Monica', localService: true, default: true }] }, configurable: true });
  };
  for (const [theme, w, h] of [['dark', 320, 568], ['light', 375, 667]]) {
    const { ctx, p } = await newPage({ w, h, theme });
    await ctx.addInitScript(FAKE_SYNTH);
    await register(p);
    let dictCards = [];
    p.on('response', async (r) => { if (/\/api\/v1\/session\?.*mode=dictate/.test(r.url()) && r.status() === 200) { const j = await r.json().catch(() => null); if (j?.cards?.length) dictCards = j.cards; } });
    await freshRound(p, base + '/runda/dictate');
    await p.waitForSelector('#dictation');
    await p.waitForTimeout(400);
    // Meningen ur sessionssvaret (kortets data): den ska inte finnas i DOM:en trots att den finns i kortet.
    const sentenceD = dictCards[0] ? dictCards[0].before + dictCards[0].answer + dictCards[0].after : '';
    const bigD = (sentenceD.normalize('NFC').match(/[\p{L}]{4,}/gu) ?? []);
    const hitD = (t) => bigD.filter((x) => new RegExp(`(^|[^\\p{L}])${esc(x)}([^\\p{L}]|$)`, 'iu').test(t));
    ok(bigD.length > 0, `Diktamen ${theme}: meningen som läses upp är känd för testet ("${sentenceD}")`);
    const snapD = await p.locator('body').ariaSnapshot();
    ok(hitD(snapD).length === 0 && hitD(await p.locator('body').innerText()).length === 0, `Diktamen ${theme}, frågefas: meningens ord finns varken i tillgänglighetsträdet eller i den synliga texten`);
    ok(!(await p.evaluate(() => document.documentElement.outerHTML)).includes(sentenceD.replace(/[¿?¡!.]/g, '').trim()) && await p.locator('.sentence, .gap, .skel, [aria-label*=lucka]').count() === 0, `Diktamen ${theme}, frågefas: meningen finns inte i DOM:en och ingen lucka eller skelett visas`);
    ok((await p.locator('#dictation').getAttribute('lang')) === 'es' && (await p.locator('#dictation').getAttribute('enterkeyhint')) === 'send', `Diktamen ${theme}: textarean har lang="es" och enterkeyhint="send"`);
    ok((await p.locator('label[for=dictation]').count()) === 1, `Diktamen ${theme}: textarean har en synlig label`);
    let a = await active(p);
    ok(a.id === 'dictation', `Diktamen ${theme}: fokus i textarean när kortet visas`);
    const tapD = await p.evaluate(() => [...document.querySelectorAll('.accent-keys button, .btn-chip, .btn-text, .btn-ghost, .btn-primary')].map((b) => { const r = b.getBoundingClientRect(); return [b.textContent.trim() || b.getAttribute('aria-label'), r.width, r.height]; }));
    ok(tapD.length >= 14 && tapD.every(([, bw, bh]) => bw >= 44 && bh >= 44), `Diktamen ${theme}: alla ${tapD.length} knappar ≥ 44×44 (${tapD.filter(([, bw, bh]) => bw < 44 || bh < 44).map(([t]) => t).join(', ') || 'inga för små'})`);
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Diktamen ${w} px ${theme}: frågevyn utan horisontell scroll`);
    const brD = await p.evaluate(() => {
      const parse = (c) => c.match(/[\d.]+/g).slice(0, 3).map(Number);
      const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const ratio = (x, y) => { const [hh, l] = [lum(x), lum(y)].sort((u, v) => v - u); return (hh + 0.05) / (l + 0.05); };
      return ratio(parse(getComputedStyle(document.querySelector('#dictation')).borderTopColor), parse(getComputedStyle(document.body).backgroundColor));
    });
    ok(brD >= 3, `Diktamen ${theme}: textareans ram ${brD.toFixed(2)}:1 mot bakgrunden`);

    // svar, fokus, Fortsätt synlig, facit i meningen
    await p.fill('#dictation', sentenceD.toLowerCase().replace(/[¿?¡!.]/g, '') + ' y otra cosa más aquí');
    await p.press('#dictation', 'Enter');
    await p.waitForSelector('[data-testid=dictate-diff]');
    await p.waitForTimeout(450);
    a = await active(p);
    ok(a.inStatus && a.focusTarget, `Diktamen ${theme}: efter svar ligger fokus i svarsbanderollen`);
    const fbD = await p.locator('.sentence').first().ariaSnapshot();
    ok(bigD.every((x) => new RegExp(esc(x), 'iu').test(fbD)) && !/lucka/.test(fbD), `Diktamen ${theme}, feedbackfas: hela meningen finns i trädet och ingen lucka`);
    ok(await p.getByRole('heading', { level: 2, name: 'Så här lät meningen' }).count() === 1 && await p.locator('.diff-text[lang=es]').count() === 2, `Diktamen ${theme}: h2 "Så här lät meningen" och diffraderna har lang="es"`);
    const mD = await p.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /^Fortsätt/.test(x.textContent.trim())); const r = b.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, vh: innerHeight, h: r.height }; });
    ok(mD.top >= 0 && mD.bottom <= mD.vh && mD.h >= 44, `Diktamen ${theme}: "Fortsätt" syns utan scroll (y ${Math.round(mD.top)}–${Math.round(mD.bottom)} av ${mD.vh})`);
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Diktamen ${w} px ${theme}: feedbackvyn utan horisontell scroll`);
    await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const ovD = await p.evaluate(() => {
      const bar = document.querySelector('.sticky-next').getBoundingClientRect();
      const kids = [...document.querySelectorAll('.screen > *')].filter((e) => !e.classList.contains('sticky-next') && e.getBoundingClientRect().height > 1);
      return { lowest: Math.max(...kids.map((e) => e.getBoundingClientRect().bottom)), barTop: bar.top };
    });
    ok(ovD.lowest <= ovD.barTop + 1, `Diktamen ${theme}: längst ner döljs inget bakom Fortsätt-knappen`);
    await p.evaluate(() => window.scrollTo(0, 0));
    await p.getByRole('button', { name: 'Ångra', exact: true }).waitFor();
    await p.getByRole('button', { name: 'Ångra', exact: true }).click();
    await p.waitForSelector('#dictation');
    a = await active(p);
    ok(a.id === 'dictation', `Diktamen ${theme}: efter Ångra ligger fokus i textarean`);
    ok(hitD(await p.locator('body').ariaSnapshot()).length === 0, `Diktamen ${theme}: efter Ångra är meningen dold igen`);
    await p.fill('#dictation', 'xyzzy');
    await p.press('#dictation', 'Enter');
    await p.waitForSelector('.banner');
    await p.waitForTimeout(450);
    await p.getByRole('button', { name: /Fortsätt/ }).click();
    await p.waitForSelector('#dictation');
    a = await active(p);
    ok(a.id === 'dictation', `Diktamen ${theme}: efter Fortsätt ligger fokus i textarean`);
    await ctx.close();
  }

  ok(errors.length === 0, `Inga konsolfel (${errors.join(' | ')})`);
  await browser.close();
  for (const c of children) c.kill();
  console.log(failures ? `\n${failures} misslyckade kontroller` : '\nAlla kontroller gick bra');
  process.exit(failures ? 1 : 0);
})().catch(async (e) => {
  console.error('KRASCH:', e.message);
  for (const c of children) c.kill();
  process.exit(1);
});
