// Helhetstest i riktig Chromium (mot mocken) för registreringslägena: invite (inbjudningskod) och closed (stängd registrering).
// Startar själv två mock-/preview-par: A (MOCK_REGISTRATION=invite, 5360/4360) och B (MOCK_REGISTRATION=closed, 5361/4361).
// Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-invite.cjs
// Mot den riktiga backenden i Production-läge: se scripts/e2e-invite-real.cjs.
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const root = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const A = { mock: 5360, web: 4360 };
const B = { mock: 5361, web: 4361 };
const baseA = `http://127.0.0.1:${A.web}`;
const baseB = `http://127.0.0.1:${B.web}`;
const CODE = 'e2e-inbjudan-7Hq2';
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
function stack({ mock, web }, mockEnv) {
  start(process.execPath, ['dev-mock/server.mjs'], { PORT: String(mock), MOCK_PUBLIC_URL: `http://127.0.0.1:${web}`, ...mockEnv });
  start(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(web), '--strictPort', '--bypass-lock'], { API_TARGET: `http://127.0.0.1:${mock}` });
}

let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'OK  ' : 'FEL '} ${msg}`); if (!cond) failures++; };

(async () => {
  stack(A, { MOCK_REGISTRATION: 'invite', MOCK_INVITE_CODE: CODE });
  stack(B, { MOCK_REGISTRATION: 'closed' });
  await Promise.all([waitFor(`http://127.0.0.1:${A.mock}/healthz`), waitFor(`http://127.0.0.1:${B.mock}/healthz`), waitFor(baseA), waitFor(baseB)]);

  const browser = await chromium.launch();
  const logs = [];       // allt klienten skriver i konsolen och alla adresser den anropar: koden får inte finnas där
  const errors = [];
  async function newPage() {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block', colorScheme: 'dark' });
    await ctx.addInitScript(() => { if (!localStorage.getItem('hueco.settings')) localStorage.setItem('hueco.settings', JSON.stringify({ theme: 'dark', sound: false })); });
    ctx.setDefaultTimeout(8000);
    const p = await ctx.newPage();
    globalThis.__p = p;
    p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    p.on('console', (m) => { logs.push(m.text()); if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
    p.on('request', (r) => logs.push(r.method() + ' ' + r.url()));
    p.on('response', (r) => { if (r.status() >= 500) errors.push(`5xx: ${r.status()} ${r.url()}`); });
    return p;
  }
  const body = async (p) => (await p.locator('body').innerText()).replace(/\s+/g, ' ');
  async function fillRegister(p, { name = 'Anna', email, code }) {
    await p.getByLabel('Visningsnamn').fill(name);
    await p.getByLabel('E-postadress').fill(email);
    await p.getByLabel('Lösenord').fill(PW);
    if (code !== undefined) await p.getByLabel('Inbjudningskod').fill(code);
  }
  const submit = (p) => p.getByRole('button', { name: 'Skapa konto', exact: true }).last().click();

  // ======================= A: invite =======================
  const p = await newPage();
  await p.goto(baseA + '/logga-in');
  await p.getByRole('tab', { name: 'Skapa konto' }).waitFor();
  ok((await p.getByLabel('Inbjudningskod').count()) === 0, 'fliken Logga in har inget kodfält');
  await p.getByRole('tab', { name: 'Skapa konto' }).click();
  const code = p.getByLabel('Inbjudningskod');
  await code.waitFor();
  ok(true, 'fliken Skapa konto visar fältet "Inbjudningskod" (label kopplad till fältet)');
  ok((await code.getAttribute('autocomplete')) === 'off', 'fältet har autocomplete=off');
  ok((await code.getAttribute('autocapitalize')) === 'off', 'fältet har autocapitalize=off');
  ok((await code.getAttribute('spellcheck')) === 'false', 'fältet har spellcheck=false');
  ok(/invite-hint/.test((await code.getAttribute('aria-describedby')) ?? ''), 'fältet beskrivs av hjälptexten (aria-describedby)');
  const box = await code.boundingBox();
  ok(box && box.height >= 44, `kodfältet är minst 44 px högt (${box && Math.round(box.height)})`);
  const btn = await p.getByRole('button', { name: 'Skapa konto', exact: true }).last().boundingBox();
  ok(btn && btn.height >= 44, `knappen är minst 44 px hög (${btn && Math.round(btn.height)})`);

  // Piltangenter mellan flikarna fungerar som förut.
  await p.getByRole('tab', { name: 'Skapa konto' }).focus();
  await p.keyboard.press('ArrowLeft');
  ok((await p.getByRole('tab', { name: 'Logga in' }).getAttribute('aria-selected')) === 'true', 'ArrowLeft väljer fliken Logga in');
  await p.keyboard.press('ArrowRight');
  ok((await p.getByRole('tab', { name: 'Skapa konto' }).getAttribute('aria-selected')) === 'true', 'ArrowRight väljer fliken Skapa konto');

  // Fel kod: tydligt svenskt fel vid fältet, fokus dit, inget konto.
  await fillRegister(p, { email: 'anna@example.com', code: 'fel-kod' });
  await submit(p);
  await p.locator('#invite-error').waitFor();
  const err = p.locator('#invite-error');
  ok(/Inbjudningskoden saknas eller stämmer inte/.test(await err.innerText()), 'fel kod ger felet "Inbjudningskoden saknas eller stämmer inte"');
  ok((await err.getAttribute('role')) === 'alert', 'felet har role=alert');
  ok((await code.getAttribute('aria-invalid')) === 'true', 'kodfältet markeras aria-invalid');
  ok(/invite-error/.test((await code.getAttribute('aria-describedby')) ?? ''), 'kodfältet pekar på felet via aria-describedby');
  ok(await p.waitForFunction(() => document.activeElement?.id === 'invite-code', null, { timeout: 3000 }).then(() => true, () => false), 'fokus flyttas till kodfältet');
  ok(new URL(p.url()).pathname === '/logga-in', 'man är kvar på inloggningssidan');
  ok((await p.locator('[role=alert]').count()) === 1, 'felet visas bara en gång');

  // Tom kod ger samma fel (fältet är inte obligatoriskt: administratörens adress får registrera sig utan kod).
  await code.fill('');
  await submit(p);
  await p.locator('#invite-error').waitFor();
  ok(/Inbjudningskoden saknas/.test(await p.locator('#invite-error').innerText()), 'tom kod ger felet om saknad kod');

  // Rätt kod (inklistrad med blanksteg): kontot skapas.
  await code.fill('  ' + CODE + ' ');
  await submit(p);
  await p.waitForSelector('text=Starta runda');
  ok(/Anna/.test(await body(p)), 'rätt kod skapar kontot och man kommer in i appen');

  // Samma kod flera gånger (inget engångsbruk), i en ny webbläsarsession.
  const p2 = await newPage();
  await p2.goto(baseA + '/logga-in');
  await p2.getByRole('tab', { name: 'Skapa konto' }).click();
  await fillRegister(p2, { name: 'Bo', email: 'bo@example.com', code: CODE });
  await submit(p2);
  await p2.waitForSelector('text=Starta runda');
  ok(true, 'samma kod fungerar för fler personer');

  // Befintlig adress med fel kod: samma fel som för en ny adress (ingen uppräkning), inte "finns redan".
  const p3 = await newPage();
  await p3.goto(baseA + '/logga-in');
  await p3.getByRole('tab', { name: 'Skapa konto' }).click();
  await fillRegister(p3, { name: 'Bo', email: 'bo@example.com', code: 'fel-kod' });
  await submit(p3);
  await p3.locator('#invite-error').waitFor();
  ok(!/redan/.test(await body(p3)), 'befintlig adress med fel kod avslöjas inte ("finns redan" visas inte)');
  // Befintlig adress med rätt kod: det vanliga beskedet.
  await p3.getByLabel('Inbjudningskod').fill(CODE);
  await submit(p3);
  await p3.waitForSelector('text=redan ett konto');
  ok(true, 'befintlig adress med rätt kod ger "redan ett konto"');

  // Administratörens adress: ingen kod behövs.
  const p4 = await newPage();
  await p4.goto(baseA + '/logga-in');
  await p4.getByRole('tab', { name: 'Skapa konto' }).click();
  await fillRegister(p4, { name: 'Admin', email: 'admin@example.com' });
  await submit(p4);
  await p4.waitForSelector('text=Starta runda');
  ok(true, 'administratörens adress registrerar sig utan kod');

  // Klienten kunde inte läsa läget (offline eller fel): formuläret visas som öppet, och 403 från servern rättar bilden och visar fältet.
  const p5 = await newPage();
  await p5.route('**/api/v1/auth/registration', (r) => r.abort());
  await p5.goto(baseA + '/logga-in');
  await p5.getByRole('tab', { name: 'Skapa konto' }).click();
  ok((await p5.getByLabel('Inbjudningskod').count()) === 0, 'utan läsbart läge visas inget kodfält från början');
  await fillRegister(p5, { name: 'Cia', email: 'cia@example.com' });
  await submit(p5);
  await p5.locator('#invite-error').waitFor();
  ok(await p5.waitForFunction(() => document.activeElement?.id === 'invite-code', null, { timeout: 3000 }).then(() => true, () => false), '403 invite_required visar kodfältet och flyttar fokus dit');
  await p5.getByLabel('Inbjudningskod').fill(CODE);
  await submit(p5);
  await p5.waitForSelector('text=Starta runda');
  ok(true, 'därefter går registreringen igenom med rätt kod');

  // Koden får inte läcka: varken i adresser, konsol eller sidans URL.
  ok(!logs.some((l) => l.includes(CODE)), 'koden står inte i konsolen eller i någon adress');
  ok(!logs.some((l) => /registration\?/.test(l)), 'läget hämtas utan frågeparametrar');

  // ======================= B: closed =======================
  const q = await newPage();
  await q.goto(baseB + '/logga-in');
  await q.getByRole('button', { name: 'Logga in', exact: true }).waitFor();
  await q.getByText('Registreringen är stängd just nu').waitFor();
  ok((await q.getByRole('tab', { name: 'Skapa konto' }).count()) === 0, 'stängd registrering: fliken Skapa konto finns inte');
  ok((await q.getByRole('tablist').count()) === 0, 'stängd registrering: inga flikar alls');
  ok((await q.locator('#registration-closed').getAttribute('role')) === 'status', 'texten "Registreringen är stängd" har role=status');
  ok((await q.getByLabel('Visningsnamn').count()) === 0 && (await q.getByLabel('Inbjudningskod').count()) === 0, 'inget registreringsformulär visas');
  ok((await q.getByLabel('E-postadress').count()) === 1, 'inloggningsformuläret finns kvar');
  // Befintligt konto kan logga in? Mocken har inga konton i B ännu: skapa admin-kontot (får alltid registrera sig) via API:t och logga in i appen.
  const reg = await fetch(`http://127.0.0.1:${B.mock}/api/v1/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin@example.com', password: PW, displayName: 'Admin', inviteCode: null }) });
  ok(reg.status === 201, 'stängd registrering: administratörens adress får registrera sig (API)');
  const blocked = await fetch(`http://127.0.0.1:${B.mock}/api/v1/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'x@example.com', password: PW, displayName: 'X', inviteCode: CODE }) });
  ok(blocked.status === 403 && (await blocked.json()).code === 'registration_closed', 'stängd registrering: andra nekas med registration_closed, även med kod');
  await q.getByLabel('E-postadress').fill('admin@example.com');
  await q.getByLabel('Lösenord').fill(PW);
  await q.getByRole('button', { name: 'Logga in', exact: true }).click();
  await q.waitForSelector('text=Starta runda');
  ok(true, 'stängd registrering påverkar inte inloggning');

  // Läget ändras medan sidan är öppen (klienten trodde invite, servern säger closed): rätt vy visas.
  const q2 = await newPage();
  await q2.route('**/api/v1/auth/registration', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ mode: 'open' }) }));
  await q2.goto(baseB + '/logga-in');
  await q2.getByRole('tab', { name: 'Skapa konto' }).click();
  await fillRegister(q2, { name: 'Dan', email: 'dan@example.com' });
  await submit(q2);
  await q2.getByText('Registreringen är stängd just nu').first().waitFor();
  ok((await q2.getByRole('tab', { name: 'Skapa konto' }).count()) === 0, 'servern svarar registration_closed: fliken försvinner och felet visas');

  ok(errors.length === 0, `inga konsol- eller 5xx-fel${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await browser.close();
  console.log(failures ? `\n${failures} kontroll(er) misslyckades` : '\nAlla kontroller OK');
  process.exitCode = failures ? 1 : 0;
})().catch(async (e) => {
  console.error('E2E AVBRÖTS:', e.message.split('\n')[0]);
  try { const pg = globalThis.__p; console.error('  url:', pg.url(), '\n  sida:', (await pg.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 500)); } catch { /* */ }
  process.exitCode = 1;
})
  .finally(() => { for (const c of children) c.kill(); });
