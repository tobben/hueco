// Dagens runda (E15-05, ADR 0016) i riktig Chromium mot mocken:
//  - Hem: stor primärknapp "Dagens runda · N kort" (≥ 44 px, ovanför navigeringen på 320×568 och 375×667), vad rundan innehåller,
//    "Välj själv" med lägen och "Starta runda" kvar, ingen sidscroll på 320 px
//  - knappen startar /runda/<favoritläge>?smart=1 och hämtar /session?smart=true; varje kort bär en diskret förklaringsrad ("Därför: repetition")
//  - en avbruten runda återupptas (omladdning mitt i), Hem visar "Fortsätt dagens runda · N kvar", samma kort aldrig två gånger
//  - dagens mål klart: "Bra jobbat, dagens mål är klart. Vill du köra en till?" och knappen "En runda till"
//  - förklaringsraden går att dölja i Inställningar
//  - svag punkt (grammatikspår under 80 % med minst tio svar) och sparat ord kommer med och är märkta: repetitioner, svag punkt, sparat ord, nytt ord
//  - en annan användares svar och sparade ord påverkar inte rundan
// Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-smart.cjs
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const root = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MOCK = 5460, WEB = 4460;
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

async function newContext(browser, width = 390, height = 844) {
  const ctx = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block' });
  // Favoritläget är Skriv: Dagens runda använder det senast valda läget.
  await ctx.addInitScript(() => { if (!localStorage.getItem('hueco.settings')) localStorage.setItem('hueco.settings', JSON.stringify({ theme: 'dark', mode: 'type' })); });
  ctx.setDefaultTimeout(8000);
  return ctx;
}

async function register(ctx, name, email) {
  const p = await ctx.newPage();
  const state = { smart: [], smartUrls: [], replies: [], errors: [] };
  p.on('pageerror', (e) => state.errors.push(e.message));
  p.on('response', async (r) => {
    const u = r.url();
    if (/\/api\/v1\/reviews$/.test(u) && r.request().method() === 'POST') state.replies.push(await r.json().catch(() => null));
    if (/\/api\/v1\/session\?/.test(u) && /smart=true/.test(u) && r.status() === 200) {
      try { state.smart.push(JSON.parse(await r.text())); state.smartUrls.push(u); } catch { /* ignorera */ }
    }
  });
  await p.goto(base + '/logga-in');
  await p.getByRole('tab', { name: 'Skapa konto' }).click();
  await p.getByLabel('Visningsnamn').fill(name);
  await p.getByLabel('E-postadress').fill(email);
  await p.getByLabel('Lösenord').fill(PW);
  await p.getByRole('button', { name: 'Skapa konto' }).click();
  await p.waitForSelector('[data-testid=smart-start]');
  // Dagens runda är alltid den stora knappen (nivåtestet är bara ett tips).
  await p.waitForFunction(() => /btn-primary/.test(document.querySelector('[data-testid=smart-start]')?.className ?? ''));
  return { p, state, email };
}

async function token(email) {
  const r = await fetch(`${mock}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: PW }) });
  return (await r.json()).accessToken;
}
async function api(email, method, p, body) {
  const r = await fetch(`${mock}/api/v1${p}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await token(email)}` }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  return { status: r.status, body: t ? JSON.parse(t) : null };
}

const text = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ').trim();
const noScroll = (p) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const homeReady = async (p) => { await p.waitForFunction(() => /Dagens runda · \d+ kort|En runda till · \d+ kort|Fortsätt dagens runda/.test(document.querySelector('[data-testid=smart-start]')?.textContent ?? '')); };

/** Svarar rätt på det visade kortet (Skriv-läget) och går vidare. */
async function playCurrent({ p, state }, answer) {
  const n = state.replies.length + 1;
  await p.locator('#answer').fill(answer);
  await p.getByRole('button', { name: 'Svara' }).click();
  await p.waitForSelector('.banner');
  for (let i = 0; i < 80 && state.replies.length < n; i++) await sleep(50);
  await sleep(450);   // Enter-lyssnaren i feedbackvyn aktiveras först efter 300 ms
  await p.keyboard.press('Enter');
}

(async () => {
  start(process.execPath, ['dev-mock/server.mjs'], { PORT: String(MOCK), MOCK_PUBLIC_URL: base });
  start(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(WEB), '--strictPort', '--bypass-lock'], { API_TARGET: mock });
  await Promise.all([waitFor(`${mock}/healthz`), waitFor(base)]);
  const browser = await chromium.launch();
  try {
    // ================================================================ 1) Hem
    const ctx = await newContext(browser);
    const user = await register(ctx, 'Smart', 'smart@example.com');
    const { p, state } = user;
    await homeReady(p);
    const btn = p.getByTestId('smart-start');
    const label = await text(btn);
    ok(/^Dagens runda · 10 kort$/.test(label), `Hem har en stor knapp "Dagens runda · 10 kort" (${label})`);
    ok(/btn-primary/.test(await btn.getAttribute('class')), 'knappen är primär');
    ok((await btn.boundingBox()).height >= 44, `knappen är minst 44 px hög (${Math.round((await btn.boundingBox()).height)})`);
    const plan = await text(p.getByTestId('smart-plan'));
    ok(plan === 'Appen har valt åt dig: 6 repetitioner, 4 nya ord.', `rundans innehåll står under knappen (${plan})`);
    ok(await btn.getAttribute('aria-describedby') === 'smart-plan', 'knappen är kopplad till förklaringen (aria-describedby)');
    ok(await p.getByRole('heading', { level: 2, name: 'Välj själv' }).isVisible(), 'de manuella valen ligger under rubriken "Välj själv"');
    ok(await p.getByRole('group', { name: 'Spelläge' }).isVisible() && await p.getByRole('button', { name: /^Starta runda/ }).isVisible(), 'lägesvalet och "Starta runda" finns kvar');
    ok(await p.getByRole('button', { name: 'Skriv' }).getAttribute('aria-pressed') === 'true', 'favoritläget (Skriv) är det valda läget');
    ok(!/btn-primary/.test(await p.getByRole('button', { name: /^Starta runda/ }).getAttribute('class')), '"Starta runda" är sekundär nu när Dagens runda är den stora knappen');
    ok(await noScroll(p), 'ingen sidscroll på 390 px');
    ok(state.smartUrls.some((u) => /mode=type/.test(u)), 'Hem förhämtar Dagens runda i favoritläget (mode=type)');

    // Layout på små skärmar: knappen ligger ovanför navigeringen och ingenting rinner över.
    for (const [w, h] of [[320, 568], [375, 667]]) {
      const c2 = await newContext(browser, w, h);
      const q = await register(c2, 'Liten', `liten${w}@example.com`);
      await homeReady(q.p);
      const b = await q.p.getByTestId('smart-start').boundingBox(), nav = await q.p.locator('.nav').boundingBox();
      ok(b.y + b.height <= nav.y, `${w}×${h}: "Dagens runda" ligger ovanför navigeringen (botten ${Math.round(b.y + b.height)}, nav ${Math.round(nav.y)})`);
      ok(await noScroll(q.p), `${w}×${h}: ingen sidscroll`);
      ok(await q.p.evaluate(() => [...document.querySelectorAll('[data-testid=smart-block] button')].every((x) => x.getBoundingClientRect().height >= 44)), `${w}×${h}: tryckytor i blocket ≥ 44 px`);
      await c2.close();
    }

    // ================================================================ 2) Starta, förklaringsrad, avbruten runda återupptas
    await api('smart@example.com', 'PUT', '/settings', { ...(await api('smart@example.com', 'GET', '/settings')).body, dailyGoalPoints: 30 });
    await p.reload(); await homeReady(p);
    ok(!(await p.getByTestId('smart-plan').innerText()).includes('dagens mål är klart'), 'målet är inte klart före rundan');
    await btn.click();
    await p.waitForSelector('#answer');
    ok(new URL(p.url()).pathname === '/runda/type' && new URL(p.url()).search === '?smart=1', `knappen startar /runda/type?smart=1 (${p.url().replace(base, '')})`);
    const round = state.smart[state.smart.length - 1];
    const cards = round.cards;
    ok(cards.length === 10, `rundan har 10 kort (rundstorleken) (${cards.length})`);
    ok(new Set(cards.map((c) => c.clozeId)).size === 10 && new Set(cards.map((c) => c.sentenceId)).size === 10, 'samma kort eller mening aldrig två gånger');
    ok(cards.slice(0, 6).every((c) => c.reason === 'due' && c.reasonLabel === 'repetition') && cards.slice(6).every((c) => c.reason === 'new' && c.reasonLabel === 'nytt ord'), `6 repetitioner följda av 4 nya ord (${cards.map((c) => c.reason).join(',')})`);
    const reasonEl = p.getByTestId('card-reason');
    ok((await text(reasonEl)) === 'Därför: repetition', `kortet visar varför det kom med: "${await text(reasonEl)}"`);
    ok(await p.evaluate(() => !document.body.innerText.includes('Appen har valt')), 'rundan visar inte Hems förklaringstext');
    // Facit får inte finnas i DOM:en före svaret (förklaringsraden röjer inget).
    ok(!(await p.content()).includes(`>${cards[0].answer}<`), 'förklaringsraden röjer inte svaret');

    for (let i = 0; i < 3; i++) await playCurrent(user, cards[i].answer);
    await p.waitForSelector('#answer');
    ok((await text(p.getByTestId('card-reason'))) === 'Därför: repetition', 'fjärde kortet har sin förklaring');
    await p.reload();
    await p.waitForSelector('#answer');
    ok(/Du fortsätter där du slutade/.test(await p.getByTestId('round-toast').innerText()), 'omladdning mitt i rundan: "Du fortsätter där du slutade."');
    ok(/Därför: repetition/.test(await text(p.getByTestId('card-reason'))), 'förklaringen finns kvar efter återupptagning');
    await p.goto(base + '/');
    await homeReady(p);
    const resume = await text(btn);
    ok(resume === 'Fortsätt dagens runda · 7 kvar', `Hem erbjuder att fortsätta: "${resume}"`);
    ok((await text(p.getByTestId('smart-plan'))).startsWith('Du har en påbörjad runda.'), 'och säger det i klartext');
    ok(await p.getByRole('button', { name: /^Starta runda/ }).count() === 1, 'den manuella knappen finns kvar under "Välj själv"');
    await btn.click();
    await p.waitForSelector('#answer');
    ok(/Du fortsätter där du slutade/.test(await p.getByTestId('round-toast').innerText()), 'Fortsätt återupptar samma runda (inga nya kort hämtas)');
    for (let i = 3; i < 10; i++) { await playCurrent(user, cards[i].answer); }
    await p.getByRole('heading', { name: 'Bra jobbat!' }).waitFor();
    ok(/Dagens runda · 10 kort i rundan/.test(await p.locator('.center .muted').first().innerText()), 'rundan slutar med "Dagens runda · 10 kort i rundan"');
    ok(await p.getByRole('button', { name: 'Dagens runda igen' }).isVisible(), '"Dagens runda igen" startar en ny Dagens runda');

    // ================================================================ 3) Dagens mål klart
    await p.goto(base + '/');
    await homeReady(p);
    ok(/^En runda till · \d+ kort$/.test(await text(btn)), `målet är nått: knappen blir "En runda till" (${await text(btn)})`);
    ok((await text(p.getByTestId('smart-plan'))).startsWith('Bra jobbat, dagens mål är klart. Vill du köra en till?'), `Hem säger "Bra jobbat, dagens mål är klart. Vill du köra en till?"`);
    ok(await p.getByTestId('goal-reached').isVisible(), 'dagsmålets stapel visar "Målet är nått"');
    ok(await noScroll(p), 'ingen sidscroll efter rundan');

    // ================================================================ 4) Dölj förklaringen
    await p.goto(base + '/installningar');
    const hide = p.getByRole('switch', { name: 'Varför kortet kom med' });
    ok((await hide.boundingBox()).height >= 44, 'brytaren är minst 44 px hög');
    await hide.click();
    await p.waitForFunction(() => document.querySelector('[role=switch][aria-checked=false]'));
    await p.goto(base + '/'); await homeReady(p);
    await p.getByTestId('smart-start').click();
    await p.waitForSelector('#answer');
    ok(await p.getByTestId('card-reason').count() === 0, 'avstängd i Inställningar: ingen förklaringsrad på kortet');
    await p.goto(base + '/installningar');
    await p.getByRole('switch', { name: 'Varför kortet kom med' }).click();
    await p.waitForFunction(() => document.querySelector('[role=switch][aria-checked=true]'));
    await p.goto(base + '/runda/type?smart=1');
    await p.waitForSelector('#answer');
    ok(await p.getByTestId('card-reason').count() === 1, 'Visa igen: förklaringsraden är tillbaka');
    ok(state.errors.length === 0, `inga sidfel (${state.errors.join('; ')})`);
    await ctx.close();

    // ================================================================ 5) Svag punkt och sparat ord, och tenancy
    const ctx2 = await newContext(browser, 320, 568);
    const two = await register(ctx2, 'Svag', 'svag@example.com');
    const r2 = await fetch(`${mock}/__mock/grammar`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'svag@example.com', tag: 'preteritum', answers: 12, correct: 3, daysAgo: 1 }) });
    ok(r2.status === 200, 'tolv svar i pretéritum-spåret loggades (3 rätt: 25 %)');
    const saved = await api('svag@example.com', 'PUT', '/me/words/aprender');
    ok(saved.status === 200, `ordet "aprender" sparades (${saved.status})`);
    await two.p.reload(); await homeReady(two.p);
    const plan2 = await text(two.p.getByTestId('smart-plan'));
    ok(/6 repetitioner, 2 svaga punkter, 2 nya ord/.test(plan2), `Hem: 6 repetitioner, 2 svaga punkter, 2 nya ord (${plan2})`);
    await two.p.getByTestId('smart-start').click();
    await two.p.waitForSelector('#answer');
    const c2cards = two.state.smart[two.state.smart.length - 1].cards;
    ok(c2cards.map((c) => c.reason).join(',') === 'due,due,due,due,due,due,weak,weak,mine,new', `ordning: förfallna, svaga punkter, sparat ord, nytt ord (${c2cards.map((c) => c.reason).join(',')})`);
    ok(c2cards.slice(6, 8).every((c) => c.reasonLabel === 'svag punkt: Pretérito indefinido' && c.collection === 'gram-preteritum'), 'svaga punkter kommer ur pretéritum-spåret och är märkta så');
    ok(c2cards[8].reasonLabel === 'mina ord' && c2cards[8].lemma === 'aprender', 'det sparade ordet är märkt "mina ord"');
    ok(new Set(c2cards.map((c) => c.clozeId)).size === 10, 'inga dubbletter');
    for (let i = 0; i < 6; i++) await playCurrent(two, c2cards[i].answer);
    await two.p.waitForSelector('#answer');
    ok((await text(two.p.getByTestId('card-reason'))) === 'Därför: svag punkt: Pretérito indefinido', `förklaringsraden för en svag punkt (${await text(two.p.getByTestId('card-reason'))})`);
    ok(await noScroll(two.p), 'ingen sidscroll på 320 px med den längsta förklaringen');
    ok((await two.p.getByTestId('card-reason').boundingBox()).width <= 320 - 2 * 16 + 1, 'förklaringsraden ryms inom sidmarginalerna på 320 px');
    ok(two.state.errors.length === 0, `inga sidfel (${two.state.errors.join('; ')})`);
    await ctx2.close();

    // Den första användaren (inga svar i spåret, inga sparade ord) fick aldrig svaga punkter eller sparade ord från den andra.
    ok(round.cards.every((c) => c.reason === 'due' || c.reason === 'new'), 'en annan användares svar och sparade ord påverkade inte den första rundan');
  } finally {
    await browser.close();
    for (const c of children) c.kill();
  }
  console.log(failures ? `\n${failures} fel` : '\nAlla kontroller klarade');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); for (const c of children) c.kill(); process.exit(1); });
