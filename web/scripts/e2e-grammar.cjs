// Grammatikspår (ADR 0011) i riktig Chromium mot mocken:
//  - Samlingar har avsnittet "Grammatik" med alla spår, svenska förklaringar, h2/h3, lang-märkning och tryckytor på minst 44 px
//  - en grammatikrunda: "Verb: lemma" före svar (aldrig för ser/estar och por/para), ingen förklaring före svar, och efter svar raden
//    "Pretérito indefinido · 3:e person singular · ir → fue" samt reglerna för ser/estar och por/para
//  - strikt accent i grammatikluckor: entro för entró är fel form (Hard), även i förlåtande läge
//  - svagpunkter i Statistik: sorterade svagast först, minst 10 svar, "Träna <spår>" startar en runda i spåret, andra användares data syns inte
//  - den vanliga rundan innehåller inga nya grammatikkort
//  - 320 px och kontrast
// Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-grammar.cjs
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const root = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MOCK = 5410, WEB = 4410;
const base = `http://127.0.0.1:${WEB}`;
const mock = `http://127.0.0.1:${MOCK}`;
const children = [];
function start(cmd, args, env) {
  const c = spawn(cmd, args, { cwd: root, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(c); c.stdout.on('data', () => {}); c.stderr.on('data', () => {}); return c;
}
async function waitFor(url, ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { if ((await fetch(url)).status < 500) return; } catch { /* inte uppe än */ } await sleep(150); }
  throw new Error(`startade inte: ${url}`);
}
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'OK  ' : 'FEL '} ${msg}`); if (!cond) failures++; };
const PW = 'ett-langt-losenord';
// Läroplansordning A2 till B2 (ADR 0026).
const TRACKS = ['Ser eller estar', 'Gerundio', 'Pretérito perfecto', 'Pretérito indefinido', 'Pretérito imperfecto', 'Imperativo', 'Futuro simple', 'Condicional', 'Por eller para', 'Pretérito o imperfecto', 'Presente de subjuntivo', 'Imperfecto de subjuntivo'];
const TAGS = ['ser-estar', 'gerundio', 'participio', 'preteritum', 'imperfekt', 'imperativ', 'futurum', 'konditionalis', 'por-para', 'preteritum-imperfekt', 'presens-konjunktiv', 'imperfekt-konjunktiv'];

async function register(ctx, name, email) {
  const p = await ctx.newPage();
  const state = { cards: [], replies: [], errors: [] };
  p.on('pageerror', (e) => state.errors.push(e.message));
  p.on('response', async (r) => {
    const u = r.url();
    if (/\/api\/v1\/reviews$/.test(u) && r.request().method() === 'POST') state.replies.push(await r.json().catch(() => null));
    if (/\/api\/v1\/session\?/.test(u) && r.status() === 200) {
      try { const j = JSON.parse(await r.text()); if (j.cards.length) state.cards = j.cards; } catch { /* ignorera */ }
    }
  });
  await p.goto(base + '/logga-in');
  await p.getByRole('tab', { name: 'Skapa konto' }).click();
  await p.getByLabel('Visningsnamn').fill(name);
  await p.getByLabel('E-postadress').fill(email);
  await p.getByLabel('Lösenord').fill(PW);
  await p.getByRole('button', { name: 'Skapa konto' }).click();
  await p.waitForSelector('text=Starta runda');
  // Förklaringsarket (ADR 0026) visas av sig självt i spårets första runda; det har ett eget e2e-test (e2e-grammarlessons). Här är det redan sett.
  await p.evaluate((tags) => { const u = JSON.parse(localStorage.getItem('hueco.auth')).user.id; for (const t of tags) localStorage.setItem(`hueco.gramLesson:${u}:${t}`, '1'); }, TAGS);
  return { p, state, email };
}

async function newContext(browser, width = 390) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, serviceWorkers: 'block' });
  await ctx.addInitScript(() => { if (!localStorage.getItem('hueco.settings')) localStorage.setItem('hueco.settings', JSON.stringify({ theme: 'dark' })); });
  ctx.setDefaultTimeout(8000);
  return ctx;
}

async function answerTyped({ p, state }, text) {
  const n = state.replies.length + 1;
  await p.locator('#answer').fill(text);
  await p.getByRole('button', { name: 'Svara' }).click();
  await p.waitForSelector('.banner');
  for (let i = 0; i < 80 && state.replies.length < n; i++) await sleep(50);
  await sleep(150);
  return state.replies[n - 1];
}
async function answerChoice({ p, state }, text) {
  const n = state.replies.length + 1;
  await p.locator('.option', { hasText: new RegExp(`^${text}$`) }).click();
  await p.waitForSelector('.banner');
  for (let i = 0; i < 80 && state.replies.length < n; i++) await sleep(50);
  await sleep(150);
  return state.replies[n - 1];
}
const nextCard = async (p) => { await sleep(400); await p.keyboard.press('Enter'); };   // Enter-lyssnaren i feedbackvyn aktiveras först efter 300 ms
const noScroll = (p) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const textOf = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ').trim();

(async () => {
  start(process.execPath, ['dev-mock/server.mjs'], { PORT: String(MOCK), MOCK_PUBLIC_URL: base });
  start(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(WEB), '--strictPort', '--bypass-lock'], { API_TARGET: mock });
  await Promise.all([waitFor(`${mock}/healthz`), waitFor(base)]);
  const browser = await chromium.launch();
  try {
    const ctx = await newContext(browser);
    const user = await register(ctx, 'Grammatik', 'grammatik@example.com');
    const { p, state } = user;

    // ================================================================ 1) Samlingar: avsnittet Grammatik
    await p.goto(base + '/samlingar');
    await p.waitForSelector('[data-testid=grammar-section]');
    ok(await p.getByRole('heading', { level: 2, name: 'Grammatik' }).isVisible(), 'Samlingar har en h2 "Grammatik"');
    ok(await p.getByRole('heading', { level: 2, name: 'Ordförråd' }).isVisible(), 'ordförrådssamlingarna har en egen h2 "Ordförråd"');
    ok(await p.locator('[data-testid=grammar-section] h3').count() === 3, 'tre spår syns direkt, resten är ihopfällda');
    await p.getByTestId('gram-toggle').click();
    await p.waitForFunction(() => document.querySelectorAll('[data-testid=grammar-section] h3').length === 12);
    const names = await p.locator('[data-testid=grammar-section] h3').allInnerTexts();
    ok(names.join('|') === TRACKS.join('|'), `alla tolv spår visas i läroplansordning (${names.join(' | ')})`);
    const desc = await p.locator('[data-testid=coll-gram-preteritum] [data-testid=coll-desc]').innerText();
    ok(desc.startsWith('Avslutade händelser i det förflutna'), `spåret har en kort svensk förklaring: ${desc}`);
    ok(await p.locator('[data-testid=coll-gram-preteritum] [data-testid=coll-desc]').getAttribute('lang') === 'sv', 'förklaringen är märkt lang="sv"');
    ok(await p.locator('[data-testid=coll-gram-preteritum] h3 [lang=es]').count() === 1, 'spårets spanska namn är märkt lang="es"');
    ok(await p.locator('[data-testid=coll-gram-ser-estar] h3 [lang=es]').count() === 2, '"Ser eller estar": båda spanska orden är märkta lang="es"');
    ok((await textOf(p.locator('[data-testid=coll-gram-preteritum]'))).includes('inlärda 0 av 6 meningar'), 'inlärningsprogress visas som för övriga samlingar');
    const small = await p.evaluate(() => [...document.querySelectorAll('[data-testid=grammar-section] button')].filter((b) => { const r = b.getBoundingClientRect(); return r.height < 44 || r.width < 44; }).length);
    ok(small === 0, 'alla knappar i Grammatik har tryckytor på minst 44 px');
    ok(await noScroll(p), 'ingen sidscroll i Samlingar på 390 px');

    // ================================================================ 2) Den vanliga rundan har inga nya grammatikkort
    await p.goto(base + '/runda/choice');
    await p.waitForSelector('.option');
    ok(state.cards.length > 0 && state.cards.every((c) => !c.collection.startsWith('gram-') && c.grammarTag === null), `den vanliga rundan har bara frekvenskort (${state.cards.length} st)`);

    // ================================================================ 3) En grammatikrunda i Flerval: pretérito indefinido
    await p.goto(base + '/samlingar');
    await p.waitForSelector('[data-testid=gram-toggle]');
    await p.getByTestId('gram-toggle').click();
    await p.waitForSelector('[data-testid=coll-gram-preteritum]');
    await p.locator('[data-testid=coll-gram-preteritum]').getByRole('button', { name: 'Träna bara den här' }).click();
    await p.waitForSelector('.option');
    ok(p.url().includes('collection=gram-preteritum'), 'Träna bara den här startar en runda i spåret');
    ok(state.cards.every((c) => c.collection === 'gram-preteritum' && c.grammarTag === 'preteritum'), 'alla kort i rundan är pretérito-kort');
    const first = state.cards[0];
    ok((await textOf(p.locator('[data-testid=gram-verb]'))) === `Verb: ${first.lemma}`, `före svar visas verbet: ${await textOf(p.locator('[data-testid=gram-verb]'))}`);
    ok(await p.locator('[data-testid=gram-verb] b[lang=es]').count() === 1, 'verbet är märkt lang="es"');
    ok(await p.locator('[data-testid=grammar-note]').count() === 0, 'ingen grammatikförklaring före svar');
    ok(!(await p.locator('body').innerText()).includes('person singular'), 'ingen person- eller tempusuppgift i sidan före svar');
    ok(!(await p.locator('.sentence').innerText()).includes(first.answer), 'svaret står inte i meningen före svar');
    await answerChoice(user, first.answer);
    await p.waitForSelector('[data-testid=grammar-note]');
    const form = await textOf(p.locator('[data-testid=grammar-form]'));
    ok(form === `Pretérito indefinido · 3:e person singular · ${first.lemma} → ${first.answer}`, `förklaringsraden på feedbackkortet: ${form}`);
    ok(await p.locator('[data-testid=grammar-note]').getAttribute('lang') === 'sv', 'grammatikrutan är märkt lang="sv"');
    ok(await p.locator('[data-testid=grammar-form] [lang=es]').count() === 2, 'tempusnamnet och "lemma → svar" är märkta lang="es"');
    ok(await p.getByRole('heading', { level: 2, name: 'Grammatik' }).count() === 1, 'rutan har en h2 "Grammatik"');
    ok(await p.locator('[data-testid=grammar-rule]').count() === 0, 'verbspåren har ingen regelrad');
    ok(await noScroll(p), 'feedbacken ryms på 390 px');
    // kontrast på förklaringstexten (WCAG AA 4,5:1) i mörkt tema
    const contrast = await p.evaluate(() => {
      const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const parse = (s) => s.match(/[\d.]+/g).slice(0, 3).map(Number);
      const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
      const bg = parse(getComputedStyle(document.body).backgroundColor);
      return ratio(parse(getComputedStyle(document.querySelector('[data-testid=grammar-form]')).color), bg);
    });
    ok(contrast >= 4.5, `förklaringsraden har kontrasten ${contrast.toFixed(1)}:1 (krav 4,5:1)`);
    await nextCard(p);

    // ================================================================ 4) Skriv: en saknad accent är fel form, även i förlåtande läge
    await p.goto(base + '/runda/type?collection=gram-preteritum');
    await p.waitForSelector('#answer');
    const cards = state.cards;
    const idx = cards.findIndex((c) => c.answer === 'entró');
    ok(idx >= 0, `rundan har entró (${cards.map((c) => c.answer).join(', ')})`);
    for (let i = 0; i < idx; i++) { await answerTyped(user, cards[i].answer); await nextCard(p); await p.waitForSelector('#answer'); }
    const r = await answerTyped(user, 'entro');
    ok(r.verdict === 'accent' && r.rating === 'hard', `entro för entró är accent och svår, inte förlåten (${r.verdict}/${r.rating})`);
    const banner = await textOf(p.locator('.banner'));
    ok(banner.includes('Nästan rätt') && banner.includes('Accenten avgör formen'), `feedbacken säger att accenten avgör formen: ${banner}`);
    ok((await textOf(p.locator('[data-testid=grammar-form]'))).startsWith('Pretérito indefinido · 3:e person singular · entrar → entró'), 'förklaringsraden visas även efter ett fel');
    // ett annat tempus är fel, inte stavfel
    await nextCard(p);
    await p.waitForSelector('#answer');
    const wrong = await answerTyped(user, 'llegaba');
    ok(wrong.verdict === 'wrong' && wrong.rating === 'again', `fel tempus (llegaba för llegaron) är fel, inte stavfel (${wrong.verdict}/${wrong.rating})`);

    // ================================================================ 5) Ser/estar och por/para: regler, och ingen ledtråd före svar
    await p.goto(base + '/runda/choice?collection=gram-ser-estar');
    await p.waitForSelector('.option');
    ok(await p.locator('[data-testid=gram-verb]').count() === 0, 'ser/estar visar inget verb före svar (det skulle avslöja svaret)');
    ok(state.cards.length === 3, 'ser/estar har tre kort i mocken');
    const estarIdx = state.cards.findIndex((c) => c.lemma === 'estar');
    for (let i = 0; i < state.cards.length; i++) {
      const c = state.cards[i];
      await answerChoice(user, c.answer);
      await p.waitForSelector('[data-testid=grammar-rule]');
      const rule = await textOf(p.locator('[data-testid=grammar-rule]'));
      ok(c.lemma === 'estar' ? rule.startsWith('Estar används för tillstånd som kan ändras') : rule.startsWith('Ser används för vad någon eller något är'), `${c.answer}: regel ${rule.slice(0, 40)}…`);
      ok(rule.includes('tumregel'), `${c.answer}: regeln säger att det är en tumregel`);
      ok(await p.locator('[data-testid=grammar-rule] i[lang=es]').count() >= 1, `${c.answer}: spanska exempel i regeln är märkta lang="es"`);
      if (i < state.cards.length - 1) { await nextCard(p); await p.waitForSelector('.option'); }
    }
    ok(estarIdx >= 0, 'ett av korten var estar');
    await p.goto(base + '/runda/choice?collection=gram-por-para');
    await p.waitForSelector('.option');
    ok(await p.locator('[data-testid=gram-verb]').count() === 0, 'por/para visar inget verb före svar');
    const pc = state.cards[0];
    await answerChoice(user, pc.answer);
    await p.waitForSelector('[data-testid=grammar-rule]');
    const pr = await textOf(p.locator('[data-testid=grammar-rule]'));
    ok(pr.startsWith(pc.answer === 'por' ? 'Por används för orsak' : 'Para används för syfte'), `por/para: regeln följer svaret (${pc.answer}): ${pr.slice(0, 40)}…`);
    ok(pr.includes('Båda kan passa grammatiskt'), 'por/para: regeln säger att båda kan passa och att översättningen avgör');
    ok(await p.locator('[data-testid=grammar-form]').count() === 0, 'por/para har ingen formrad (inget tempus eller verb att förklara), bara regeln');
    ok(await noScroll(p), 'feedbacken med regel ryms på 390 px');

    // ================================================================ 6) Svagpunkter i Statistik
    const log = (body) => fetch(`${mock}/__mock/grammar`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: user.email, ...body }) });
    await log({ tag: 'imperfekt', answers: 10, correct: 4 });
    await log({ tag: 'preteritum', answers: 12, correct: 11 });
    await log({ tag: 'futurum', answers: 3, correct: 0 });          // för få svar: visas inte
    await log({ tag: 'konditionalis', answers: 20, correct: 0, daysAgo: 45 });   // utanför 30 dagar: visas inte
    await p.goto(base + '/statistik?flik=svagheter');
    await p.waitForSelector('[data-testid=weak-points]');
    ok(await p.getByRole('heading', { level: 2, name: 'Dina svagaste grammatikpunkter' }).isVisible(), 'Statistik har h2 "Dina svagaste grammatikpunkter"');
    const items = await p.locator('[data-testid=weak-points] li h3').allInnerTexts();
    ok(items[0] === 'Pretérito imperfecto' && items.length >= 2, `svagast först: ${items.join(' | ')}`);
    ok(!items.includes('Futuro simple') && !items.includes('Condicional'), 'spår med för få svar eller gamla svar visas inte');
    const accs = await p.locator('[data-testid=weak-points] [data-testid=weak-acc]').allInnerTexts();
    ok(accs[0] === '40 % rätt, 4 av 10 svar', `träffsäkerheten visas som text: ${accs[0]}`);
    const smallW = await p.evaluate(() => [...document.querySelectorAll('[data-testid=weak-points] button')].filter((b) => b.getBoundingClientRect().height < 44).length);
    ok(smallW === 0, 'träningsknapparna har tryckytor på minst 44 px');
    ok(await p.locator('[data-testid=weak-points] [role=progressbar]').first().getAttribute('aria-valuenow') === '40', 'stapeln har ett värde för skärmläsare (40)');
    await p.locator('[data-testid=train-imperfekt]').click();
    await p.waitForSelector('.option');
    ok(p.url().includes('collection=gram-imperfekt'), 'Träna <spår> startar en runda i just den samlingen');
    ok(state.cards.every((c) => c.collection === 'gram-imperfekt'), 'rundan har bara imperfekt-kort');

    // ================================================================ 7) Andra användares svagpunkter syns inte, och ett tomt läge förklarar
    const other = await register(await newContext(browser), 'Annan', 'annan@example.com');
    await other.p.goto(base + '/statistik?flik=svagheter');
    await other.p.waitForSelector('[data-testid=weak-empty]');
    ok(await other.p.locator('[data-testid=weak-points] li').count() === 0, 'en annan användare ser inga svagpunkter');
    ok((await textOf(other.p.locator('[data-testid=weak-empty]'))).includes('minst 10 svar'), 'det tomma läget förklarar kravet på 10 svar');

    // ================================================================ 8) Smal skärm
    const narrow = await newContext(browser, 320);
    const nu = await register(narrow, 'Smal', 'smal-gram@example.com');
    await nu.p.goto(base + '/samlingar');
    await nu.p.waitForSelector('[data-testid=grammar-section]');
    ok(await noScroll(nu.p), 'Samlingar med Grammatik ryms på 320 px');
    await nu.p.goto(base + '/runda/choice?collection=gram-por-para');
    await nu.p.waitForSelector('.option');
    await answerChoice(nu, nu.state.cards[0].answer);
    await nu.p.waitForSelector('[data-testid=grammar-rule]');
    ok(await noScroll(nu.p), 'feedbacken med grammatikregel ryms på 320 px');
    await nu.p.goto(base + '/statistik?flik=svagheter');
    await nu.p.waitForSelector('[data-testid=weak-points]');
    ok(await noScroll(nu.p), 'Statistik med svagpunkter ryms på 320 px');
    ok(state.errors.length === 0 && nu.state.errors.length === 0, `inga sidfel (${[...state.errors, ...nu.state.errors].join('; ')})`);
  } catch (e) {
    failures++;
    console.log('FEL  oväntat fel:', e);
  } finally {
    await browser.close().catch(() => {});
    children.forEach((c) => c.kill());
  }
  console.log(failures ? `\n${failures} fel` : '\nAlla kontroller gick bra');
  process.exit(failures ? 1 : 0);
})();
