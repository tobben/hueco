// Ge feedback (riktig Chromium mot mocken):
//  - arket öppnas från Om-sidan, Inställningar (Om-avsnittet), rundans Mer-ark ("Något annat är fel? Berätta") och en felvy (LoadError, "Berätta vad som hände")
//  - fyra sorter som chips, ett textfält på minst 16 px, en rad som säger vad som skickas med (skärm, version, enhetstyp), Skicka och en tack-vy
//  - validering i klienten (sort och text krävs), offline: tydligt besked och texten finns kvar, skickas när nätet är tillbaka
//  - administratören ser meddelandet (sort, skärm, version, enhet), filtrerar på sort, markerar som hanterat; vanliga användare får 403-vyn
//  - 320 px ryms, tryckytor >= 44 px, namn och roller för skärmläsare (egna regler i a11y-rules.cjs), mörkt och ljust tema
//  - inga konsolfel, ingen begäran till någon annan värd än mocken
// Startar eget mock-/preview-par (portar 5920/4920). Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-feedback.cjs
// SHOTS=<katalog> sparar skärmdumpar.
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const { auditDom } = require('./a11y-rules.cjs');
const { openSections } = require('./settings-helper.cjs');
const root = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MOCK = 5920, WEB = 4920;
const base = `http://127.0.0.1:${WEB}`;
const PW = 'ett-langt-losenord';
const SHOTS = process.env.SHOTS;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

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
  const foreign = [];

  async function newPage({ w = 390, h = 844, theme = 'dark' } = {}) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, serviceWorkers: 'block', colorScheme: theme, hasTouch: true, isMobile: true });
    await ctx.addInitScript((t) => { if (!localStorage.getItem('hueco.settings')) localStorage.setItem('hueco.settings', JSON.stringify({ theme: t })); }, theme);
    ctx.setDefaultTimeout(8000);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
    p.on('request', (r) => { const u = new URL(r.url()); if (!/^(127\.0\.0\.1|localhost)$/.test(u.hostname) && u.protocol.startsWith('http')) foreign.push(r.url()); });
    return { ctx, p };
  }
  async function register(p, { email = `fb${++uid}-${Date.now()}@example.com`, name = 'Tobias' } = {}) {
    await p.goto(base + '/logga-in');
    await p.getByRole('tab', { name: 'Skapa konto' }).click();
    await p.getByLabel('Visningsnamn').fill(name);
    await p.getByLabel('E-postadress').fill(email);
    await p.getByLabel('Lösenord').fill(PW);
    await p.getByRole('button', { name: 'Skapa konto' }).click();
    await p.waitForSelector('[data-testid=smart-start], [data-testid=first-start]');
    const mail = (await (await fetch(`http://127.0.0.1:${MOCK}/__mock/mails?to=${encodeURIComponent(email)}`)).json()).filter((m) => m.purpose === 'verify-email').at(-1);
    await fetch(`http://127.0.0.1:${MOCK}/api/v1/auth/verify-email`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: mail.token }) });
    await Promise.all([p.waitForResponse((r) => /\/api\/v1\/me$/.test(r.url()) && r.status() === 200), p.goto(base + '/')]);
    await p.waitForSelector('[data-testid=smart-start], [data-testid=first-start]');
    await sleep(300);
    return email;
  }
  const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  const overflowX = (p) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const sheet = (p) => p.getByTestId('feedback-sheet');
  async function sendOne(p, kind, text) {
    await p.getByTestId(`feedback-kind-${kind}`).click();
    await p.getByTestId('feedback-text').fill(text);
    await p.getByTestId('feedback-send').click();
    await p.getByTestId('feedback-thanks').waitFor();
  }
  async function closeSheet(p) { await p.getByTestId('feedback-close').click(); await sheet(p).waitFor({ state: 'detached' }); await sleep(100); }

  try {
    // ============================================================ 1) Utloggad: ingen ingång
    {
      const { ctx, p } = await newPage();
      await p.goto(base + '/om');
      await p.waitForSelector('text=Källor och licenser');
      ok(await p.getByTestId('about-feedback').count() === 0, 'utloggad: Om-sidan visar ingen "Ge feedback" (servern kräver inloggning)');
      await ctx.close();
    }

    // ============================================================ 2) Från Om-sidan: sorter, fält, sammanhang, skicka, tack
    const { ctx, p } = await newPage();
    const userEmail = await register(p, { name: 'Anna' });
    await p.goto(base + '/om');
    await p.waitForSelector('text=Källor och licenser');
    await p.getByTestId('about-feedback').click();
    await sheet(p).waitFor();
    ok(await sheet(p).getAttribute('role') === 'dialog' && await sheet(p).getAttribute('aria-modal') === 'true', 'arket är en modal dialog');
    const labelledBy = await sheet(p).getAttribute('aria-labelledby');
    ok((await p.locator('#' + CSS_ESC(labelledBy)).innerText()) === 'Ge feedback', 'arket har rubriken "Ge feedback" som namn');
    ok(await p.locator('[data-testid^=feedback-kind-]').count() === 4, 'fyra sorter som chips');
    ok((await p.locator('[data-testid^=feedback-kind-][aria-pressed=true]').count()) === 0, 'ingen sort är vald från början (inget gissas åt användaren)');
    const ta = p.getByTestId('feedback-text');
    const fs16 = await ta.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    ok(fs16 >= 16, `textfältet är minst 16 px (${fs16}) så att iOS inte zoomar`);
    ok(await ta.getAttribute('maxlength') === '2000', 'textfältet tar högst 2000 tecken');
    ok(await p.getByLabel(/Berätta|fungerar|saknas|bra|annorlunda/).count() >= 1, 'textfältet har en synlig etikett');
    const priv = await p.getByTestId('feedback-privacy').innerText();
    ok(/\/om/.test(priv) && /version/i.test(priv) && /Inget annat/.test(priv), `raden om vad som skickas med nämner skärm, version och att inget annat följer med ("${priv.slice(0, 70)}…")`);
    await shot(p, 'ark-390-dark');

    await p.getByTestId('feedback-send').click();
    ok((await p.getByTestId('feedback-error').innerText()).includes('Välj'), 'Skicka utan sort ger "Välj vad det gäller först"');
    await p.getByTestId('feedback-kind-bug').click();
    ok(await p.getByTestId('feedback-kind-bug').getAttribute('aria-pressed') === 'true', 'vald sort syns med aria-pressed');
    await p.getByTestId('feedback-send').click();
    ok((await p.getByTestId('feedback-error').innerText()).includes('Skriv något'), 'Skicka utan text ger "Skriv något först"');
    await ta.fill('<b>fet</b>');
    await p.getByTestId('feedback-send').click();
    ok((await p.getByTestId('feedback-error').innerText()).includes('HTML'), 'HTML-taggar stoppas redan i klienten');

    // Offline: tydligt besked, texten finns kvar
    await ta.fill('Knappen Fortsätt syns inte i liggande läge.');
    await ctx.setOffline(true);
    await p.getByTestId('feedback-send').click();
    await p.getByTestId('feedback-error').waitFor();
    const off = await p.getByTestId('feedback-error').innerText();
    ok(/nät/.test(off) && /text finns kvar/.test(off), `offline: besked om nät och att texten finns kvar ("${off.slice(0, 60)}…")`);
    ok(await ta.inputValue() === 'Knappen Fortsätt syns inte i liggande läge.', 'offline: texten finns kvar i fältet');
    await ctx.setOffline(false);
    await p.getByTestId('feedback-send').click();
    await p.getByTestId('feedback-thanks').waitFor();
    ok((await p.locator('[data-testid=feedback-thanks] [role=status]').innerText()).includes('Det kom fram'), 'tack-vyn visas med role=status');
    await shot(p, 'tack-390-dark');
    await closeSheet(p);
    await p.getByTestId('about-feedback').click();
    await sheet(p).waitFor();
    ok(await p.getByTestId('feedback-text').inputValue() === '', 'efter skickat är fältet tomt när arket öppnas igen');
    await closeSheet(p);

    // ============================================================ 3) Inställningar (Om-avsnittet): raden finns och öppnar arket
    await p.goto(base + '/installningar');
    await p.waitForSelector('main h1');
    await openSections(p, 'ovrigt');
    const row = p.getByTestId('settings-feedback');
    ok(await row.isVisible(), 'Inställningar: raden "Ge feedback" finns i Om-gruppen');
    const rh = (await row.boundingBox()).height;
    ok(rh >= 56, `Inställningar: raden är minst 56 px hög (${Math.round(rh)})`);
    await row.click();
    await sheet(p).waitFor();
    ok(/\/installningar/.test(await p.getByTestId('feedback-privacy').innerText()), 'Inställningar: arket visar skärmen /installningar');
    await sendOne(p, 'praise', 'Tack, det här är en fin app.');
    await closeSheet(p);

    // ============================================================ 4) Rundans Mer-ark: fyller i meningen och ordet
    await p.goto(base + '/runda/choice');
    await p.waitForSelector('.option');
    await p.locator('.option').first().click();
    await p.getByTestId('more-open').click();
    await p.getByTestId('more-sheet').waitFor();
    ok(await p.getByRole('button', { name: /Rapportera meningen/ }).count() === 1, 'Mer-arket: den befintliga "Rapportera meningen…" finns kvar (inte duplicerad)');
    await p.getByTestId('more-feedback').click();
    await sheet(p).waitFor();
    ok(await p.getByTestId('more-sheet').count() === 0, 'Mer-arket stängs när feedbackarket öppnas (ett ark i taget)');
    ok(await p.getByTestId('feedback-kind-content').getAttribute('aria-pressed') === 'true', 'Mer-arket: sorten Innehåll är förvald');
    ok((await p.getByTestId('feedback-about').innerText()).includes('Gäller ordet'), 'Mer-arket: "Gäller ordet …" visas');
    await p.getByTestId('feedback-text').fill('Meningen låter onaturlig.');
    await p.getByTestId('feedback-send').click();
    await p.getByTestId('feedback-thanks').waitFor();
    await closeSheet(p);

    // ============================================================ 5) Felvy: "Berätta vad som hände"
    await p.route('**/api/v1/stats**', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Serverfel' }) }));
    await p.goto(base + '/statistik');
    await p.getByTestId('load-error').waitFor();
    const le = p.getByTestId('load-error-feedback');
    ok(await le.isVisible() && (await le.boundingBox()).height >= 44, 'felvyn har en "Berätta vad som hände"-knapp på minst 44 px');
    await le.click();
    await sheet(p).waitFor();
    ok(await p.getByTestId('feedback-kind-bug').getAttribute('aria-pressed') === 'true', 'felvyn: sorten "Något är fel" är förvald');
    ok((await sheet(p).locator('h2').first().innerText()) === 'Berätta vad som hände', 'felvyn: rubriken är "Berätta vad som hände"');
    await p.getByTestId('feedback-text').fill('Statistiken laddar inte.');
    await p.getByTestId('feedback-send').click();
    await p.getByTestId('feedback-thanks').waitFor();
    await closeSheet(p);
    await p.unroute('**/api/v1/stats**');

    // ============================================================ 6) Vanlig användare når inte administratörsvyn
    await p.goto(base + '/admin/feedback');
    await p.getByTestId('admin-forbidden').waitFor();
    ok((await p.getByTestId('admin-forbidden').innerText()).includes('bara för administratörer'), 'vanlig användare får det vänliga 403-meddelandet på /admin/feedback');
    await ctx.close();

    // ============================================================ 7) Administratören läser, filtrerar och markerar som hanterat
    {
      const { ctx: actx, p: ap } = await newPage();
      await register(ap, { email: 'admin@example.com', name: 'Chefen' });
      await ap.goto(base + '/installningar');
      await openSections(ap, 'ovrigt');
      ok(await ap.getByTestId('admin-feedback-link').isVisible(), 'administratör: Inställningar har en länk "Läs feedback"');
      await ap.getByTestId('admin-feedback-link').click();
      await ap.getByTestId('admin-feedback-list').waitFor();
      await ap.waitForSelector('[data-testid=admin-feedback]');
      const cards = await ap.getByTestId('admin-feedback').count();
      ok(cards === 4, `administratören ser alla fyra meddelandena från användaren (${cards})`);
      const first = await ap.getByTestId('admin-feedback').first().innerText();
      ok(/Statistiken laddar inte/.test(first) && /Skärm: \/statistik/.test(first) && /Version:/.test(first) && /Chrome|Safari/.test(first), `nyaste först, med skärm, version och enhet ("${first.replace(/\n+/g, ' | ').slice(0, 110)}…")`);
      ok(/från Anna/.test(first), 'avsändarens visningsnamn visas (aldrig e-postadressen)');
      ok(!(await ap.content()).includes(userEmail), 'användarens e-postadress finns inte någonstans på sidan');
      const all = await ap.getByTestId('admin-feedback').allInnerTexts();
      ok(all.some((t) => /Ord:/.test(t) && /Mening:/.test(t)), 'meddelandet från rundan bär med sig ord och mening');
      await shot(ap, 'admin-390-dark');
      await ap.getByRole('button', { name: 'Tack', exact: true }).click();
      await ap.waitForFunction(() => document.querySelectorAll('[data-testid=admin-feedback]').length === 1);
      ok(/fin app/.test(await ap.getByTestId('admin-feedback').first().innerText()), 'filter på sort: bara "Tack"');
      await ap.getByRole('button', { name: 'Alla', exact: true }).click();
      await ap.waitForFunction(() => document.querySelectorAll('[data-testid=admin-feedback]').length === 4);
      await ap.getByRole('button', { name: 'Markera som hanterad' }).first().click();
      await ap.waitForFunction(() => document.querySelectorAll('[data-testid=admin-feedback]').length === 3);
      await ap.getByRole('button', { name: 'Hanterade' }).click();
      await ap.waitForFunction(() => document.querySelectorAll('[data-testid=admin-feedback]').length === 1);
      ok(await ap.getByRole('button', { name: 'Markera som hanterad' }).count() === 0, 'hanterade meddelanden har ingen "Markera som hanterad"');
      ok(await ap.getByRole('button', { name: /^Nya \(3\)/ }).count() === 1, 'fliken "Nya" visar antalet kvar (3)');
      // Flikarna binder ihop rapporter och feedback
      await ap.getByRole('link', { name: 'Rapporter', exact: true }).click();
      await ap.waitForURL('**/admin/rapporter');
      ok(await ap.getByTestId('admin-tab-feedback').isVisible(), 'flikarna Rapporter och Feedback finns på båda administratörssidorna');
      // Tryckytor och regler på administratörssidan
      await ap.getByTestId('admin-tab-feedback').click();
      await ap.getByTestId('admin-feedback-list').waitFor();
      await sleep(300);
      const issues = await ap.evaluate(auditDom, { minTarget: 44 });
      ok(issues.length === 0, `administratörssidan: inga tillgänglighetsfel${issues.length ? ': ' + issues.slice(0, 4).join(' | ') : ''}`);
      ok(await overflowX(ap) <= 0, 'administratörssidan: ingen sidoscroll vid 390 px');
      await actx.close();
    }

    // ============================================================ 8) 320 px och båda teman: ryms, tryckytor, namn
    for (const theme of ['dark', 'light']) {
      const { ctx: c, p: q } = await newPage({ w: 320, h: 640, theme });
      await register(q, { name: 'Smal' });
      await q.goto(base + '/om');
      await q.waitForSelector('text=Källor och licenser');
      await q.getByTestId('about-feedback').click();
      await sheet(q).waitFor();
      await sleep(400);
      ok(await overflowX(q) <= 0, `${theme} 320 px: ingen sidoscroll med arket öppet`);
      const box = await sheet(q).boundingBox();
      ok(box.x >= -0.5 && box.x + box.width <= 320.5, `${theme} 320 px: arket ryms i bredd (${Math.round(box.x)}..${Math.round(box.x + box.width)})`);
      const small = await q.evaluate(() => [...document.querySelectorAll('[data-testid=feedback-sheet] button, [data-testid=feedback-sheet] a, [data-testid=feedback-sheet] textarea')]
        .filter((e) => e.getBoundingClientRect().height > 0).map((e) => ({ t: (e.getAttribute('data-testid') || e.textContent).slice(0, 20), h: e.getBoundingClientRect().height, w: e.getBoundingClientRect().width })).filter((x) => x.h < 44 || x.w < 44));
      ok(small.length === 0, `${theme} 320 px: alla tryckytor i arket är minst 44 px${small.length ? ': ' + JSON.stringify(small) : ''}`);
      const issues = await q.evaluate(auditDom, { minTarget: 44 });
      ok(issues.length === 0, `${theme} 320 px: egna tillgänglighetsregler ger inga fel${issues.length ? ': ' + issues.slice(0, 4).join(' | ') : ''}`);
      // Tangentbordet: Escape stänger och fokus går tillbaka till knappen som öppnade
      await q.keyboard.press('Escape');
      await sheet(q).waitFor({ state: 'detached' });
      await sleep(100);
      ok(await q.evaluate(() => document.activeElement?.getAttribute('data-testid') === 'about-feedback'), `${theme}: Escape stänger arket och fokus går tillbaka till "Ge feedback"`);
      await shot(q, `ark-320-${theme}`);
      await c.close();
    }

    // ============================================================ 9) Inga främmande värdar
    ok(foreign.length === 0, `inga begäranden till andra värdar än mocken (${[...new Set(foreign.map((u) => new URL(u).host))].join(', ') || 'inga'})`);
  } catch (e) {
    console.log('FEL ' + (e && e.stack || e));
    failures++;
  }
  ok(errors.length === 0, `inga konsol- eller sidfel${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  await browser.close();
  children.forEach((c) => c.kill());
  console.log(failures ? `\n${failures} FEL` : '\nAlla kontroller OK');
  process.exit(failures ? 1 : 0);
})();

/** id:n från useId innehåller kolon (":r1:"): escape för CSS-väljare. */
function CSS_ESC(id) { return id.replace(/([:.[\],])/g, '\\$1'); }
