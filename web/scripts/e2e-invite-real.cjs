// Registrering med inbjudningskod mot den RIKTIGA backenden i Production-läge (inte mocken), i riktig Chromium.
//
// Förutsättningar: API:t kör som Production och serverar den byggda PWA:n, med ett slumpat databaslösenord, e-post i log-läge (för provet),
//   Auth__RegistrationMode=<invite|closed> (eller utelämnat: standarden i Production är invite), Auth__InviteCodes__0=<kod> och Auth__AdminEmails__0=<adress>.
// Körning:
//   BASE_URL=http://127.0.0.1:5370 MODE=invite INVITE_CODE=<kod> ADMIN_EMAIL=<adress> node web/scripts/e2e-invite-real.cjs
//   BASE_URL=http://127.0.0.1:5371 MODE=closed INVITE_CODE=<kod> ADMIN_EMAIL=<adress> node web/scripts/e2e-invite-real.cjs
const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:5370';
const MODE = process.env.MODE ?? 'invite';
const CODE = process.env.INVITE_CODE;
const ADMIN = process.env.ADMIN_EMAIL;
if (!CODE || !ADMIN || !['invite', 'closed'].includes(MODE)) {
  console.error('Sätt INVITE_CODE, ADMIN_EMAIL och MODE=invite|closed (se huvudet i filen).');
  process.exit(2);
}
const { chromium } = require('playwright');

const PW = 'correct-horse-battery';
const stamp = Date.now();
let failed = 0;
const ok = (n, c) => { console.log((c ? 'OK   ' : 'FEL  ') + n); if (!c) failed++; };

(async () => {
  const b = await chromium.launch();
  const logs = [];
  const errs = [];
  async function page() {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    await ctx.addInitScript(() => document.addEventListener('securitypolicyviolation', (e) => console.error('CSP-ÖVERTRÄDELSE ' + e.violatedDirective + ' ' + e.blockedURI)));
    const p = await ctx.newPage();
    p.setDefaultTimeout(10000);
    p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
    p.on('console', (m) => { logs.push(m.text()); if (m.type() === 'error' && !/status of (400|401|403|409)/.test(m.text())) errs.push('console: ' + m.text()); });
    p.on('request', (r) => logs.push(r.method() + ' ' + r.url()));
    return p;
  }
  const fill = async (p, name, email, code) => {
    await p.getByLabel('Visningsnamn').fill(name);
    await p.getByLabel('E-postadress').fill(email);
    await p.getByLabel('Lösenord').fill(PW);
    if (code !== undefined) await p.getByLabel('Inbjudningskod').fill(code);
  };
  const submit = (p) => p.getByRole('button', { name: 'Skapa konto', exact: true }).last().click();
  const api = async (path, body) => {
    const r = await fetch(BASE + '/api/v1/auth/' + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => null) };
  };

  const mode = await api('registration');
  ok(`API:t anger läget ${MODE} (anonymt)`, mode.status === 200 && mode.body?.mode === MODE);
  ok('svaret innehåller ingen kod och ingen adress', !JSON.stringify(mode.body).includes(CODE) && !JSON.stringify(mode.body).includes(ADMIN));

  if (MODE === 'invite') {
    const p = await page();
    await p.goto(BASE + '/'); await p.getByTestId('lp-cta').first().click(); await p.waitForURL(/logga-in/);   // landningssidans Kom igång
    await p.getByRole('tab', { name: 'Skapa konto' }).click();
    await p.getByLabel('Inbjudningskod').waitFor();
    ok('fältet Inbjudningskod visas', true);

    // Fel kod.
    await fill(p, 'Anna', `fel-${stamp}@example.com`, 'fel-kod-1234567');
    await submit(p);
    await p.locator('#invite-error').waitFor();
    ok('fel kod: felet vid fältet', /Inbjudningskoden saknas eller stämmer inte/.test(await p.locator('#invite-error').innerText()));
    ok('fel kod: man är kvar på inloggningssidan', /logga-in/.test(p.url()));

    // Rätt kod.
    await p.getByLabel('Inbjudningskod').fill(CODE);
    await submit(p);
    await p.waitForSelector('text=Starta runda');
    ok('rätt kod: kontot skapas och man kommer in', true);

    // Ingen kontouppräkning mot den riktiga servern: befintlig adress med fel kod ser ut som en ny adress med fel kod.
    const bad = { password: PW, displayName: 'X', inviteCode: 'fel-kod-1234567' };
    const a = await api('register', { email: `fel-${stamp}@example.com`, ...bad });
    const n = await api('register', { email: `finns-inte-${stamp}@example.com`, ...bad });
    ok('befintlig och ny adress med fel kod ger samma svar', a.status === 403 && JSON.stringify(a) === JSON.stringify(n) && a.body.code === 'invite_required');
    const dup = await api('register', { email: `fel-${stamp}@example.com`, password: PW, displayName: 'X', inviteCode: CODE });
    ok('befintlig adress med rätt kod ger 409 som förut', dup.status === 409);

    // Administratörens adress utan kod.
    const q = await page();
    await q.goto(BASE + '/logga-in');
    await q.getByRole('tab', { name: 'Skapa konto' }).click();
    await fill(q, 'Admin', ADMIN);
    await submit(q);
    await q.waitForSelector('text=Starta runda');
    ok('administratörens adress registrerar sig utan kod', true);
  } else {
    const p = await page();
    await p.goto(BASE + '/logga-in');
    await p.getByText('Registreringen är stängd just nu').waitFor();
    ok('stängt: texten visas och fliken Skapa konto saknas', (await p.getByRole('tab', { name: 'Skapa konto' }).count()) === 0);
    const r = await api('register', { email: `x-${stamp}@example.com`, password: PW, displayName: 'X', inviteCode: CODE });
    ok('stängt: även rätt kod nekas med registration_closed', r.status === 403 && r.body?.code === 'registration_closed');
    const a = await api('register', { email: ADMIN, password: PW, displayName: 'Admin', inviteCode: null });
    ok('stängt: administratörens adress får registrera sig', a.status === 201);
    await p.getByLabel('E-postadress').fill(ADMIN);
    await p.getByLabel('Lösenord').fill(PW);
    await p.getByRole('button', { name: 'Logga in', exact: true }).click();
    await p.waitForSelector('text=Starta runda');
    ok('stängt: inloggning fungerar', true);
  }

  ok('koden syns inte i konsolen eller i någon adress', !logs.some((l) => l.includes(CODE)));
  ok('inga skript- eller CSP-fel', errs.length === 0);
  if (errs.length) console.log(errs.join('\n'));
  await b.close();
  console.log(failed ? `\n${failed} kontroll(er) misslyckades` : '\nAlla kontroller OK');
  process.exitCode = failed ? 1 : 0;
})().catch((e) => { console.error('E2E AVBRÖTS:', e.message.split('\n')[0]); process.exitCode = 1; });
