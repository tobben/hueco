// Helhetstest i riktig Chromium (mot mocken) för lärfunktionerna: placeringstest, dagligt mål, svåra ord, AI-förklaring,
// anteckning/dölj/rapportera och adminvyn. Startar själv ett mock-/preview-par och använder en egen Chromium med
// serviceWorkers: 'block' (390×844).
// Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-learning.cjs [--shots]   (--shots sparar skärmdumpar i docs/screens/)
const { chromium } = require('playwright');
const { openSections } = require('./settings-helper.cjs');
const { openMore, closeMore } = require('./round-helper.cjs');
const { spawn } = require('child_process');
const path = require('path');
const out = path.resolve(__dirname, '../docs/screens');
const root = path.resolve(__dirname, '..');
const SHOTS = process.argv.includes('--shots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MOCK = 5292, WEB = 4292;
const base = `http://127.0.0.1:${WEB}`;
const api = `http://127.0.0.1:${MOCK}/api/v1`;
const PW = 'ett-langt-losenord';

const children = [];
function start(cmd, args, env) {
  const c = spawn(cmd, args, { cwd: root, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(c);
  c.stdout.on('data', () => {});
  c.stderr.on('data', (d) => { if (process.env.E2E_DEBUG) process.stderr.write(`[${args.slice(0, 2).join(' ')}] ${d}`); });
  return c;
}
async function waitFor(url, ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { if ((await fetch(url)).status < 500) return; } catch { /* inte uppe än */ } await sleep(150); }
  throw new Error(`startade inte: ${url}`);
}

let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'OK  ' : 'FEL '} ${msg}`); if (!cond) failures++; };

(async () => {
  start(process.execPath, ['dev-mock/server.mjs'], { PORT: String(MOCK), MOCK_PUBLIC_URL: base });
  start(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(WEB), '--strictPort', '--bypass-lock'], { API_TARGET: `http://127.0.0.1:${MOCK}` });
  await Promise.all([waitFor(`http://127.0.0.1:${MOCK}/healthz`), waitFor(base)]);

  // Facit (översättning -> rätt ord) hämtas direkt ur mocken med ett eget konto, så att testet kan svara rätt.
  const helper = await (await fetch(`${api}/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'facit@example.com', password: PW, displayName: 'Facit' }) })).json();
  const facit = new Map();
  for (const mode of ['type']) {
    const r = await (await fetch(`${api}/session?mode=${mode}&size=50`, { headers: { Authorization: `Bearer ${helper.accessToken}` } })).json();
    for (const c of r.cards) facit.set(c.translation, c.answer);
  }
  const ctl = (b) => fetch(`http://127.0.0.1:${MOCK}/__mock/explain`, { method: 'POST', body: JSON.stringify(b) });

  const browser = await chromium.launch();
  const newCtx = () => browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block', colorScheme: 'dark' });
  const ctx = await newCtx();
  await ctx.addInitScript(() => { if (!localStorage.getItem('hueco.settings')) localStorage.setItem('hueco.settings', JSON.stringify({ theme: 'dark', sound: false })); });
  ctx.setDefaultTimeout(8000);
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  // 4xx/5xx och avbrutna anrop är väntade i felvägarna (429, 502, offline); skriptfel är alltid fel.
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED/.test(m.text())) errors.push('console: ' + m.text()); });

  const bodyText = async () => (await p.locator('body').innerText()).replace(/\s+/g, ' ');
  const shot = (name, o = {}) => SHOTS ? p.screenshot({ path: `${out}/${name}.png`, ...o }) : Promise.resolve();
  const light = async (fn) => { await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('hueco.settings') || '{}'); localStorage.setItem('hueco.settings', JSON.stringify({ ...s, theme: 'light' })); }); await p.reload(); await fn(); await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('hueco.settings') || '{}'); localStorage.setItem('hueco.settings', JSON.stringify({ ...s, theme: 'dark' })); }); await p.reload(); };

  const requests = [];
  p.on('request', (r) => { if (r.url().includes('/api/v1/')) requests.push({ url: r.url(), method: r.method(), body: r.postData() }); });
  const seen = (re, method) => requests.filter((r) => re.test(r.url) && (!method || r.method === method));

  /** Starta en NY runda: rensa en ev. sparad (återupptagbar) runda först. Utan det fortsätter en avbruten runda (E1-09). */
  async function freshRound(url) {
    await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('hueco.round.')).forEach((k) => localStorage.removeItem(k)));
    await p.goto(url);
  }
  async function register(email, name) {
    await p.goto(base + '/logga-in');
    await p.getByRole('tab', { name: 'Skapa konto' }).click();
    await p.getByLabel('Visningsnamn').fill(name);
    await p.getByLabel('E-postadress').fill(email);
    await p.getByLabel('Lösenord').fill(PW);
    await p.getByRole('button', { name: 'Skapa konto' }).click();
    await p.waitForSelector('text=Starta runda');
  }
  async function logout() {
    await p.goto(base + '/installningar');
    await openSections(p, 'konto');
    await p.getByRole('button', { name: 'Logga ut', exact: true }).click();
    await p.waitForURL('**/logga-in');
  }
  async function pickAnswer(correct = true) {
    await p.waitForSelector('.option');
    const tr = (await p.locator('.translation').first().innerText()).trim();
    const want = facit.get(tr);
    const opt = correct && want ? p.locator('.option', { hasText: new RegExp(`^${want}$`) }).first() : p.locator('.option').first();
    await opt.click();
  }
  const explainBtn = () => p.getByRole('button', { name: 'Förklara', exact: true });

  // ---------------------------------------------------------------- 1) placeringstest
  await register('lars@example.com', 'Lars');
  // Förklaringar kräver bekräftad e-post (kostnadsskydd, även när sajten inte kräver det): bekräfta via mockens mejl.
  const larsMail = (await (await fetch(`http://127.0.0.1:${MOCK}/__mock/mails?to=lars%40example.com`)).json()).filter((m) => m.purpose === 'verify-email').at(-1);
  await fetch(`${api}/auth/verify-email`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: larsMail.token }) });
  ok(await p.getByTestId('placement-card').isVisible(), 'Hem: kortet "Hitta din nivå" visas när inget test är gjort');
  ok((await bodyText()).includes('Dagens mål: 0 av 100 poäng'), 'Hem: dagens mål visas som "0 av 100 poäng"');
  await p.getByTestId('own-more').click();   // Varv 5B: svåra ord ligger i arket "Fler val"
  ok(await p.getByRole('button', { name: 'Träna mina svåra ord' }).isVisible(), 'Hem: "Träna mina svåra ord" visas när det finns svåra ord');
  await p.keyboard.press('Escape'); await p.getByTestId('own-more-sheet').waitFor({ state: 'detached' });
  await shot('23-hem-nivakort-mal');

  await p.getByTestId('placement-card').click();
  await p.waitForURL('**/placering');
  await p.getByRole('button', { name: 'Starta testet' }).waitFor();
  ok((await bodyText()).includes('Vet inte') && (await bodyText()).includes('uppskattning'), 'Introt förklarar "Vet inte" och att resultatet är en uppskattning');
  await shot('24-placering-intro');

  // offline: tydligt meddelande, sedan försök igen
  await ctx.setOffline(true);
  await p.getByRole('button', { name: 'Starta testet' }).click();
  await p.waitForSelector('[role=alert]');
  ok((await p.locator('[role=alert]').innerText()).includes('kräver nät'), 'Offline: placeringstestet säger tydligt att det kräver nät');
  await ctx.setOffline(false);
  await p.getByRole('button', { name: 'Försök igen' }).click();
  await p.waitForSelector('.option');
  const progressText = await p.getByTestId('placement-progress').innerText();
  ok(/^1 av \d+$/.test(progressText.trim()), `Progress visar x av N (${progressText.trim()})`);
  const total = Number(progressText.trim().split(' av ')[1]);
  await shot('25-placering-fraga');

  // svara utan rätt/fel-återkoppling: rätt på de första 14, "Vet inte" på resten
  let unknown = 0;
  let feedbackSeen = false;
  for (let i = 0; i < total; i++) {
    const t = (await p.locator('.translation').first().innerText()).trim();
    if (i < 14 && facit.get(t)) {
      await p.locator('.option', { hasText: new RegExp(`^${facit.get(t)}$`) }).first().click();
    } else {
      await p.getByRole('button', { name: 'Vet inte' }).click();
      unknown++;
    }
    const txt = await bodyText();
    if (/Rätt!|Inte riktigt|Nästan rätt/.test(txt)) feedbackSeen = true;
    if (i < total - 1) await p.waitForFunction((n) => document.querySelector('[data-testid=placement-progress]')?.textContent?.startsWith(`${n} av`), i + 2);
  }
  ok(!feedbackSeen, 'Ingen rätt/fel-återkoppling visas under testet');
  await p.waitForSelector('[data-testid=placement-estimate]');
  const post = seen(/\/placement\/results/, 'POST').at(-1);
  const sent = JSON.parse(post.body).answers;
  ok(sent.length === total && sent.filter((a) => a.answer === null).length === unknown && unknown > 0, `Alla ${total} svar skickades i en POST, "Vet inte" som answer: null (${unknown} st)`);

  const est = await p.getByTestId('placement-estimate').innerText();
  ok(/^≈ [\d\s ]+ ord$/.test(est.trim()), `Resultatet visar uppskattat ordförråd (${est.trim()})`);
  ok(/^(A1|A2|B1|B2|C1|C2)/.test((await p.getByTestId('placement-cefr').innerText()).trim()), 'Resultatet visar CEFR-nivå');
  const bands = p.getByTestId('placement-bands');
  ok(((await bands.getAttribute('role')) === 'img') && ((await bands.getAttribute('aria-label')) || '').includes('kända'), 'Stapeldiagrammet har textalternativ (role=img + aria-label med procent)');
  ok((await bodyText()).includes('uppskattning'), 'Resultatet förklarar osäkerheten');
  ok(await p.getByTestId('placement-partial').isVisible(), 'Resultatet varnar när något band har för få frågor ("nedre gräns")');
  ok(await p.getByRole('button', { name: 'Börja på min nivå' }).isVisible() && await p.getByRole('button', { name: 'Börja från början' }).isVisible(), 'Två val: "Börja på min nivå" och "Börja från början"');
  await shot('26-placering-resultat');
  await light(async () => {
    // omladdning tappar resultatet; ta ljus skärmdump på introt i stället
    await p.waitForSelector('text=Hitta din nivå');
    await shot('26b-placering-intro-ljus');
  });

  // "Börja från början" i första försöket? Nej: välj "på min nivå" i ett nytt test, så att startrang > 0 kan kontrolleras.
  await p.goto(base + '/placering');
  await p.getByRole('button', { name: 'Starta testet' }).click();
  await p.waitForSelector('.option');
  for (let i = 0; i < total; i++) {
    const t = (await p.locator('.translation').first().innerText()).trim();
    if (facit.get(t) && i < 18) await p.locator('.option', { hasText: new RegExp(`^${facit.get(t)}$`) }).first().click();
    else await p.getByRole('button', { name: 'Vet inte' }).click();
    if (i < total - 1) await p.waitForFunction((n) => document.querySelector('[data-testid=placement-progress]')?.textContent?.startsWith(`${n} av`), i + 2);
  }
  await p.waitForSelector('[data-testid=placement-estimate]');
  await p.getByRole('button', { name: 'Börja på min nivå' }).click();
  await p.waitForURL(base + '/');
  const startPut = seen(/\/courses\/\d+\/start-rank/, 'PUT').at(-1);
  ok(!!startPut && JSON.parse(startPut.body).startRank > 0, `"Börja på min nivå" skickar suggestedStartRank (${startPut?.body})`);
  await p.waitForSelector('[data-testid=placement-row]');
  ok(!(await p.getByTestId('placement-card').count()), 'Hem: "Hitta din nivå"-kortet försvinner efter testet');
  ok((await p.getByTestId('placement-row').innerText()).includes('≈'), 'Hem: senaste uppskattning visas som en liten rad');
  await shot('27-hem-uppskattning');

  // statistik: senaste + historik
  await p.goto(base + '/statistik?flik=svagheter');   // varv 6A: placeringshistoriken ligger i Svagheter
  await p.waitForSelector('[data-testid=placement-history]');
  ok((await p.locator('[data-testid=placement-history] li').count()) === 2, 'Statistik: historiken listar båda placeringstesten');
  await shot('28-statistik-placering');

  // statistik: framsteg över tid (E14-03)
  await p.locator('[data-testid=st-tab-framsteg]').click();
  await p.waitForSelector('[data-testid=progress]');
  for (const id of ['chart-learned', 'chart-points']) {
    const svg = p.getByTestId(id);
    const label = (await svg.getAttribute('aria-label')) || '';
    ok(label.length > 40 && /tabellen/.test(label), `Framsteg: ${id} har textalternativ (aria-label: "${label.slice(0, 60)}...")`);
    const box = await svg.boundingBox();
    ok(!!box && box.x >= 0 && box.x + box.width <= 390, `Framsteg: ${id} ryms på 390 px (x ${box && Math.round(box.x)}, bredd ${box && Math.round(box.width)})`);
  }
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Framsteg: ingen horisontell scroll på 390 px');
  ok((await p.locator('[data-testid=chart-learned] circle').count()) === 12 && (await p.locator('[data-testid=chart-points] rect').count()) === 12, 'Framsteg: 12 punkter och 12 staplar');
  await p.locator('[data-testid=progress-how] summary').click();   // varv 2B: förklaringen är hopfällbar
  const how = await p.getByTestId('progress-how').innerText();
  ok(/Så räknar vi/.test(how) && /60 dagar/.test(how), 'Framsteg: "Så räknar vi"-förklaring finns');
  await p.locator('.progress-table summary').click();
  const rows = p.locator('[data-testid=progress-table] tbody tr');
  ok((await rows.count()) === 12, 'Framsteg: tabellen för skärmläsare har 12 veckor');
  const lastLearned = (await rows.last().locator('td').first().innerText()).replace(/\s/g, '');
  const tileLearned = (await p.getByTestId('coverage-words').evaluate((e) => e.textContent)).replace(/\s/g, '');
  ok(lastLearned === tileLearned, `Framsteg: sista veckan (${lastLearned}) stämmer med rutan "inlärda ord" (${tileLearned})`);
  ok(/\+\d+ på 11 veckor/.test((await p.getByTestId('progress-change').innerText()).replace(/\s/g, ' ')), 'Framsteg: förändring över perioden visas');
  await p.getByTestId('progress').scrollIntoViewIfNeeded();
  await shot('28b-statistik-framsteg');
  const strokeOf = () => p.evaluate(() => getComputedStyle(document.querySelector('[data-testid=chart-learned] .line')).stroke);
  const darkStroke = await strokeOf();
  await light(async () => {
    await p.waitForSelector('[data-testid=chart-learned]');
    const lightStroke = await strokeOf();
    ok(lightStroke !== darkStroke && lightStroke !== 'none', `Framsteg: linjens färg följer temat (mörkt ${darkStroke}, ljust ${lightStroke})`);
    await shot('28c-statistik-framsteg-ljust');
  });

  // inställningar: startrang och återställning
  await p.goto(base + '/installningar');
  await openSections(p, 'ovrigt');
  await p.waitForSelector('[data-testid=start-rank]');
  ok(!(await p.getByTestId('start-rank').innerText()).includes('(från början)'), 'Inställningar visar startrang > 0');
  await shot('29-installningar-niva');
  ok(await p.getByRole('link', { name: 'Gör om placeringstestet' }).isVisible(), 'Inställningar: länk "Gör om placeringstestet"');
  await p.getByRole('button', { name: 'Börja från början' }).click();
  await p.waitForSelector('text=Nya ord börjar nu från början igen.');
  ok((await p.getByTestId('start-rank').innerText()).includes('(från början)'), '"Börja från början" nollställer startrangen (PUT startRank 0)');
  ok(JSON.parse(seen(/\/start-rank/, 'PUT').at(-1).body).startRank === 0, 'PUT start-rank skickade 0');

  // "Börja från början" direkt i resultatet
  await p.goto(base + '/placering');
  await p.getByRole('button', { name: 'Starta testet' }).click();
  await p.waitForSelector('.option');
  for (let i = 0; i < total; i++) {
    await p.getByRole('button', { name: 'Vet inte' }).click();
    if (i < total - 1) await p.waitForFunction((n) => document.querySelector('[data-testid=placement-progress]')?.textContent?.startsWith(`${n} av`), i + 2);
  }
  await p.waitForSelector('[data-testid=placement-estimate]');
  await p.getByRole('button', { name: 'Börja från början' }).click();
  await p.waitForURL(base + '/');
  ok(JSON.parse(seen(/\/start-rank/, 'PUT').at(-1).body).startRank === 0, 'Resultatets "Börja från början" skickar startRank 0');

  // ---------------------------------------------------------------- 2) dagligt mål
  await p.goto(base + '/installningar');
  await p.getByLabel('Dagligt mål (poäng)').fill('8');
  await p.getByRole('button', { name: 'Spara', exact: true }).click();
  await p.waitForSelector('text=Sparat.');
  ok(JSON.parse(seen(/\/settings$/, 'PUT').at(-1).body).dailyGoalPoints === 8, 'Dagligt mål sparas i inställningarna (8)');
  await p.goto(base + '/');
  await p.waitForSelector('[data-testid=daily-goal]');
  const pb = p.getByTestId('daily-goal').getByRole('progressbar');
  ok((await pb.getAttribute('aria-valuetext')).includes('av 8 poäng'), 'Målfältet har textalternativ ("… av 8 poäng")');
  ok(!(await p.getByTestId('goal-reached').count()), 'Målet är inte nått ännu');
  await p.getByRole('group', { name: 'Spelläge' }).getByRole('button', { name: 'Flerval' }).click();
  await p.getByRole('button', { name: /^Starta runda/ }).click();
  await pickAnswer(true);
  await p.waitForSelector('text=Fortsätt');
  await p.getByRole('button', { name: /Fortsätt|Avsluta/ }).click();
  await pickAnswer(true);
  await p.waitForSelector('text=Fortsätt');
  await p.goto(base + '/');
  await p.waitForSelector('[data-testid=daily-goal]');
  ok(await p.getByTestId('goal-reached').isVisible(), 'Hem: "Målet är nått" när målet är uppnått');
  await shot('30-hem-mal-natt');
  await p.goto(base + '/installningar');
  await p.getByLabel('Dagligt mål (poäng)').fill('0');
  await p.getByRole('button', { name: 'Spara', exact: true }).click();
  await p.waitForSelector('text=Sparat.');
  await p.goto(base + '/');
  await p.waitForSelector('text=Starta runda');
  await p.waitForTimeout(300);
  ok(!(await p.getByTestId('daily-goal').count()), 'Mål 0 = inget mål: förloppet döljs helt');
  await p.goto(base + '/installningar');
  await p.getByLabel('Dagligt mål (poäng)').fill('100');
  await p.getByRole('button', { name: 'Spara', exact: true }).click();
  await p.waitForSelector('text=Sparat.');

  // ---------------------------------------------------------------- 3) svåra ord
  await p.goto(base + '/');
  await p.getByTestId('own-more').click();
  await p.getByRole('button', { name: 'Träna mina svåra ord' }).click();
  await p.waitForURL('**/runda/choice?focus=hard');
  await p.waitForSelector('.option');
  ok(seen(/\/session\?.*focus=hard/).length > 0, 'Svåra ord hämtar GET /session?focus=hard');
  let n = 0;
  while (true) {
    await pickAnswer(true);
    await p.getByRole('button', { name: /Fortsätt|Avsluta/ }).waitFor();
    n++;
    const last = await p.getByRole('button', { name: 'Avsluta' }).count();
    await p.getByRole('button', { name: /Fortsätt|Avsluta/ }).click();
    if (last) break;
  }
  await p.waitForSelector('[data-testid=round-summary]');
  ok((await bodyText()).includes('Extra övning'), `Sammanfattningen säger "Extra övning" (${n} kort)`);
  await shot('31-extra-ovning-klar');
  await freshRound(base + '/runda/choice?focus=hard&collection=top-2000');
  await p.waitForSelector('text=Inga svåra ord än');
  ok((await bodyText()).includes('Du har inga svåra ord just nu'), 'Tom lista: vänligt meddelande');

  // ---------------------------------------------------------------- 4) AI-förklaring
  await freshRound(base + '/runda/choice?focus=hard');
  await pickAnswer(true);
  await p.waitForSelector('text=Fortsätt');
  await openMore(p);
  await explainBtn().waitFor();
  ok(true, 'Förklara-knappen visas när servern säger enabled');
  await shot('32-feedback-verktyg');
  await explainBtn().click();
  await p.waitForSelector('[data-testid=explain-card]');
  const ex = await p.getByTestId('explain-card').innerText();
  ok(ex.includes('Förklaring skriven av AI. Den kan innehålla fel.'), 'Förklaringen är tydligt märkt som AI-skriven');
  ok(/kvar idag: \d+/.test(ex), 'Förklaringen visar "kvar idag: N"');
  ok(JSON.parse(seen(/\/explain$/, 'POST').at(-1).body).language === 'sv', 'Förklaring begärs på svenska som standard');
  await shot('33-forklaring');
  await closeMore(p);
  await p.getByRole('button', { name: /Fortsätt|Avsluta/ }).click();

  // engelska + 429 + 502 + offline
  await p.goto(base + '/installningar');
  await openSections(p, 'ovrigt');
  await p.getByRole('button', { name: 'English' }).click();
  await freshRound(base + '/runda/choice?focus=hard');
  await ctl({ dailyLimit: 0 });
  await pickAnswer(true);
  await openMore(p);
  await explainBtn().click();
  await p.waitForSelector('[data-testid=explain-error]');
  ok((await p.getByTestId('explain-error').innerText()).includes('Dagens gräns är nådd'), '429 limit_reached: "dagens gräns är nådd, redan hämtade förklaringar går att läsa"');
  ok(JSON.parse(seen(/\/explain$/, 'POST').at(-1).body).language === 'en', 'Språkvalet English skickas som language: en');
  await ctl({ dailyLimit: 30, fail: true });
  await explainBtn().click();
  await p.waitForFunction(() => /inte skapas/.test(document.querySelector('[data-testid=explain-error]')?.textContent ?? ''));
  ok(true, '502 explain_failed: svenskt felmeddelande, knappen går att försöka om');
  await ctl({ fail: false });
  await ctx.setOffline(true);
  await explainBtn().click();
  await p.waitForFunction(() => /kräver nät/.test(document.querySelector('[data-testid=explain-error]')?.textContent ?? ''));
  ok(true, 'Offline: förklaringen säger att den kräver nät (köas inte)');
  await ctx.setOffline(false);
  await p.goto(base + '/installningar');
  await openSections(p, 'ovrigt');
  await p.getByRole('button', { name: 'Svenska' }).click();
  await ctl({ enabled: false });
  await freshRound(base + '/runda/choice?focus=hard');
  await pickAnswer(true);
  await p.waitForSelector('text=Fortsätt');
  await p.waitForTimeout(400);
  await openMore(p);
  ok(!(await explainBtn().count()), 'Funktionen av (enabled: false): Förklara-knappen döljs');
  await ctl({ enabled: true });

  // ---------------------------------------------------------------- 5) anteckning
  await freshRound(base + '/runda/choice?focus=hard');
  await pickAnswer(true);
  await openMore(p);
  await p.waitForSelector('[data-testid=note-editor]');
  const noteBox = p.getByLabel('Min anteckning');
  ok((await p.getByTestId('note-count').innerText()).includes('500'), 'Anteckningens räknare startar på 500 kvar');
  await noteBox.fill('x'.repeat(520));
  ok((await noteBox.inputValue()).length === 500 && (await p.getByTestId('note-count').innerText()).includes('0 tecken kvar'), 'Anteckningen stoppas vid 500 tecken');
  await noteBox.fill('Por = orsak, para = syfte');
  await noteBox.blur();
  await p.waitForSelector('text=Sparad');
  const notePut = seen(/\/cards\/\d+\/note/, 'PUT').at(-1);
  ok(JSON.parse(notePut.body).text === 'Por = orsak, para = syfte', 'Anteckningen sparas när fältet lämnas');
  const noteId = notePut.url.match(/cards\/(\d+)\/note/)[1];
  await shot('34-anteckning');
  await closeMore(p);
  await p.getByRole('button', { name: /Fortsätt|Avsluta/ }).click();
  // samma kort visas i nästa hårda runda med anteckningen
  await freshRound(base + '/runda/choice?focus=hard');
  await p.waitForSelector('.option');
  let found = false;
  for (let i = 0; i < 8 && !found; i++) {
    if (await p.getByTestId('card-note').count()) { found = true; break; }
    await pickAnswer(true);
    await p.getByRole('button', { name: /Fortsätt|Avsluta/ }).click();
    if (!(await p.locator('.option').count()) && await p.getByTestId('round-summary').count()) break;
  }
  ok(found && (await p.getByTestId('card-note').innerText()).includes('Por = orsak'), 'Befintlig anteckning visas diskret på kortet');
  // radera (tom text) och offline-fel
  await pickAnswer(true);
  await openMore(p);
  await p.waitForSelector('[data-testid=note-editor]');
  await p.getByLabel('Min anteckning').fill('');
  await p.getByLabel('Min anteckning').blur();
  await p.waitForSelector('text=Sparad');
  ok(JSON.parse(seen(/\/cards\/\d+\/note/, 'PUT').at(-1).body).text === '', 'Tom anteckning skickas som tom text (raderar)');
  await ctx.setOffline(true);
  await p.getByLabel('Min anteckning').fill('offline');
  await p.getByLabel('Min anteckning').blur();
  await p.waitForSelector('text=kräver nät');
  ok(true, 'Offline: anteckningen visar tydligt fel och köas aldrig');
  await ctx.setOffline(false);

  // ---------------------------------------------------------------- 6) dölj
  await freshRound(base + '/runda/choice?focus=hard');
  await pickAnswer(true);
  await openMore(p);
  await p.waitForSelector('[data-testid=more-menu]');
  await shot('35-mer-meny');
  await p.getByRole('button', { name: 'Dölj den här meningen' }).click();
  await p.waitForSelector('[data-testid=round-toast]');
  const hid = seen(/\/cards\/\d+\/hide/, 'POST').at(-1);
  const hiddenId = hid.url.match(/cards\/(\d+)\/hide/)[1];
  ok(!!hid && (await p.getByTestId('round-toast').innerText()).includes('dold'), 'Dölj: bekräftelse och rundan går vidare till nästa kort');
  await p.goto(base + '/installningar');
  await openSections(p, 'ovrigt');
  await p.waitForSelector('[data-testid=hidden-list] li');
  ok((await p.locator('[data-testid=hidden-list] li').count()) === 1, 'Inställningar → Dolda meningar listar den dolda meningen');
  await shot('36-dolda-meningar');
  await p.getByRole('button', { name: /^Visa igen/ }).click();
  await p.waitForSelector('text=Du har inte dolt några meningar.');
  ok(seen(new RegExp(`/cards/${hiddenId}/hide`), 'DELETE').length === 1, '"Visa igen" ångrar döljningen (DELETE)');

  // ---------------------------------------------------------------- 7) rapportera
  await freshRound(base + '/runda/choice?focus=hard');
  await pickAnswer(true);
  await openMore(p);
  await p.getByRole('button', { name: 'Rapportera meningen…' }).click();
  ok((await p.getByRole('radio').count()) === 4, 'Rapport: fyra orsaker som riktiga radioknappar');
  await p.getByRole('button', { name: 'Skicka rapport' }).click();
  await p.waitForSelector('text=Välj vad som är fel först.');
  await p.getByRole('radio', { name: 'Fel översättning' }).check();
  await p.getByLabel('Kommentar (valfri)').fill('Översättningen stämmer inte');
  await shot('37-rapportera');
  await p.getByRole('button', { name: 'Skicka rapport' }).click();
  await p.waitForSelector('[data-testid=round-toast]');
  const rep = seen(/\/cards\/\d+\/report/, 'POST').at(-1);
  ok(JSON.parse(rep.body).reason === 'wrong-translation' && JSON.parse(rep.body).comment === 'Översättningen stämmer inte', 'Rapport skickas med orsak och kommentar');
  ok((await p.getByTestId('round-toast').innerText()).includes('rapporten är skickad'), 'Bekräftelse efter rapport, rundan fortsätter');
  const reportedId = rep.url.match(/cards\/(\d+)\/report/)[1];
  // offline
  await freshRound(base + '/runda/choice?focus=hard');
  await pickAnswer(true);
  await openMore(p);
  await p.getByRole('button', { name: 'Dölj den här meningen' }).waitFor();
  await ctx.setOffline(true);
  await p.getByRole('button', { name: 'Dölj den här meningen' }).click();
  await p.waitForSelector('[role=alert]:has-text("kräver nät")');
  ok(true, 'Offline: dölj visar tydligt fel och köas aldrig');
  await ctx.setOffline(false);

  // ---------------------------------------------------------------- 8) admin
  await p.goto(base + '/admin/rapporter');
  await p.waitForSelector('[data-testid=admin-forbidden]');
  ok((await p.getByTestId('admin-forbidden').innerText()).includes('bara för administratörer'), 'Vanlig användare som går direkt till /admin/rapporter får ett vänligt 403-meddelande');
  ok(!seen(/\/admin\/reports/).length, 'Och klienten frågar inte ens servern');
  await shot('38-admin-forbjuden');
  await p.goto(base + '/installningar');
  await p.waitForSelector('text=Utseende');
  ok(!(await p.getByTestId('admin-link').count()), 'Ingen länk till admin i vanliga användares inställningar');
  await logout();

  await register('admin@example.com', 'Admin');
  await p.goto(base + '/installningar');
  await openSections(p, 'ovrigt');
  await p.waitForSelector('[data-testid=admin-link]');
  await shot('39-installningar-admin');
  await p.getByTestId('admin-link').click();
  await p.waitForURL('**/admin/rapporter');
  await p.waitForSelector('[data-testid=admin-report]');
  const card = await p.getByTestId('admin-report').first().innerText();
  ok(card.includes('1 rapport') && card.includes('Fel översättning') && card.includes('Översättningen stämmer inte'), 'Admin: rapporterad mening med antal, orsak och kommentar');
  await shot('40-admin-rapporter');
  await p.getByRole('button', { name: 'Stäng av meningen för alla' }).click();
  await p.waitForSelector('[data-testid=admin-empty]');
  ok(seen(new RegExp(`/admin/clozes/${reportedId}/disabled`), 'PUT').length === 1, 'Admin: "Stäng av meningen för alla" (PUT disabled)');
  await p.getByRole('button', { name: 'Hanterade' }).click();
  await p.waitForSelector('[data-testid=admin-report]');
  const done = await p.getByTestId('admin-report').first().innerText();
  ok(done.includes('Avstängd för alla'), 'Admin: fliken Hanterade visar meningen som avstängd');
  await p.getByRole('button', { name: 'Slå på igen' }).click();
  await p.waitForFunction(() => !/Avstängd för alla/.test(document.body.innerText));
  ok(true, 'Admin: "Slå på igen" återställer meningen');
  await shot('41-admin-hanterade');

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
