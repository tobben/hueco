// Helhetskontroll i riktig Chromium mot den RIKTIGA backenden för inlärningsfunktionerna: placeringstest, startrang, dagligt mål,
// svåra ord, AI-förklaring (mot en lokal låtsasserver som imiterar Anthropic, så HELA vår sida av kedjan körs), anteckning, dölj,
// rapportera och adminvyn.
//
// Förutsättningar (API:t startas med):
//   Auth__PublicUrl=http://127.0.0.1:5082 ASPNETCORE_URLS=http://127.0.0.1:5082 Web__Directory=<web/dist> Auth__RateLimitPerMinute=1000
//   Auth__AdminEmails__0=admin-e2e@example.com Explain__Provider=anthropic Explain__ApiKey=test-key Explain__BaseUrl=http://127.0.0.1:5099
//   Email__Provider=log och demo-innehåll inläst (seed/demo). Körning:  node web/scripts/e2e-real-learning.cjs <sökväg till API:ts loggfil>   (kräver playwright)
// AI-förklaringar och admin-rollen kräver verifierad e-post, så skriptet hämtar verifieringslänkarna ur serverloggen (log-läget skriver dem där).
// OBS: kräver en FÄRSK databas för varje körning. Den delade förklaringscachen och inlästa konton bevaras annars mellan körningar,
// och kontrollen "förklaringen kom ur den delade cachen" förutsätter att ingen förklaring finns sedan tidigare.
const { chromium } = require('playwright');
const { openSections } = require('./settings-helper.cjs');
const http = require('http');

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:5082';
const FAKE_PORT = Number(process.env.FAKE_PORT ?? 5099);
const STAMP = Date.now();
const LOG = process.argv[2];
if (!LOG) { console.error('Ange sökvägen till API:ts loggfil som första argument (verifieringslänkarna hämtas därifrån).'); process.exit(2); }
const fs = require('fs');
const USER = `elev-${STAMP}@example.com`, ADMIN = 'admin-e2e@example.com', PW = 'correct-horse-battery';
let failed = 0;
const ok = (n, c) => { console.log((c ? 'OK   ' : 'FEL  ') + n); if (!c) failed++; };

// ---- låtsas-Anthropic: samma form som Messages API, och den kontrollerar nyckel och version ----
const fakeCalls = [];
const fake = http.createServer((req, res) => {
  let body = '';
  req.on('data', d => (body += d));
  req.on('end', () => {
    fakeCalls.push({ url: req.url, key: req.headers['x-api-key'], version: req.headers['anthropic-version'], body });
    res.setHeader('content-type', 'application/json');
    if (req.method !== 'POST' || req.url !== '/v1/messages' || req.headers['x-api-key'] !== 'test-key') { res.statusCode = 401; return res.end('{"error":"nej"}'); }
    res.end(JSON.stringify({ model: 'claude-haiku-5-5', content: [{ type: 'text', text: 'LÅTSASFÖRKLARING: meningen betyder något och ordet står i rätt form.' }], usage: { input_tokens: 150, output_tokens: 40 } }));
  });
});

// ---- API-hjälpare (node fetch) ----
const api = async (path, { method = 'GET', token, body } = {}) => {
  const r = await fetch(BASE + '/api/v1' + path, { method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  return { status: r.status, json: text ? (() => { try { return JSON.parse(text); } catch { return text; } })() : null };
};
/** Senaste verifieringstoken för en adress ur serverloggen (log-läget skriver mejlet där). */
const verifyTokenFor = (to) => {
  const blocks = fs.readFileSync(LOG, 'utf8').split('E-POST (log-läge) till ').slice(1).filter((b) => b.startsWith(to));
  const m = blocks.reverse().map((b) => b.match(/verifiera-epost\?token=([A-Za-z0-9_%\-]+)/)).find(Boolean);
  return m ? decodeURIComponent(m[1]) : null;
};
/** Registrerar och bekräftar e-posten (krävs för AI-förklaringar och admin-rollen). Returnerar en inloggad session med rätt roll. */
const register = async (email, name) => {
  const reg = (await api('/auth/register', { method: 'POST', body: { email, password: PW, displayName: name } })).json;
  // Mejlet skickas i bakgrunden (svaret väntar inte in det), så länken kan dyka upp i loggen en stund efter registreringen.
  let token = null;
  for (let i = 0; i < 50 && !token; i++) { token = verifyTokenFor(email); if (!token) await new Promise((r) => setTimeout(r, 200)); }
  if (token) await api('/auth/verify-email', { method: 'POST', body: { token } });
  // roll och verifieringsstatus räknas på nytt vid inloggning
  return token ? (await api('/auth/login', { method: 'POST', body: { email, password: PW } })).json : reg;
};

(async () => {
  await new Promise(r => fake.listen(FAKE_PORT, '127.0.0.1', r));
  const admin = await register(ADMIN, 'Admin').catch(() => null);
  const adminSession = admin?.accessToken ? admin : (await api('/auth/login', { method: 'POST', body: { email: ADMIN, password: PW } })).json;
  const user = await register(USER, 'Elev');
  const tok = user.accessToken;
  ok('admin-rollen sätts via Auth:AdminEmails och en vanlig användare får inte den', adminSession.user.role === 'admin' && user.user.role === 'user');

  // förberedelse via API: tre svåra kort (två repetitioner vardera, båda fel)
  const prep = (await api('/session?mode=type&size=3', { token: tok })).json.cards;
  for (const c of prep) for (let i = 0; i < 2; i++) await api('/reviews', { method: 'POST', token: tok, body: { clozeId: c.clozeId, mode: 'type', answer: 'fel', elapsedMs: 4000 } });
  ok('tre svåra kort förberedda via API', prep.length === 3);

  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await ctx.addInitScript(() => document.addEventListener('securitypolicyviolation', e => console.error('CSP-ÖVERTRÄDELSE ' + e.violatedDirective + ' ' + e.blockedURI)));
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !/status of (400|401|403|409|429|501|502)/.test(m.text())) errs.push('console: ' + m.text()); });
  const body = async () => (await p.locator('body').innerText()).replace(/\s+/g, ' ');
  const login = async (email) => {
    await p.goto(BASE + '/logga-in');
    await p.getByLabel('E-postadress').fill(email); await p.getByLabel('Lösenord').fill(PW);
    await p.getByRole('button', { name: 'Logga in', exact: true }).click();
    await p.waitForSelector('text=Starta runda', { timeout: 10000 });
  };
  const logout = async () => { await p.goto(BASE + '/installningar'); await p.waitForSelector('text=Konto'); await openSections(p, 'konto'); await p.getByRole('button', { name: 'Logga ut', exact: true }).click(); await p.waitForURL(/logga-in/); };

  await login(USER);

  // ---- Hem ----
  let home = await body();
  ok('Hem: "Hitta din nivå" visas innan placeringstest är gjort', /Hitta din nivå/.test(home));
  // Knappen kommer när statistiken har laddats, så vänta på den i stället för att kolla direkt.
  const hardBtn = await p.getByRole('button', { name: 'Träna mina svåra ord' }).waitFor({ timeout: 8000 }).then(() => true, () => false);
  ok('Hem: "Träna mina svåra ord" visas när det finns svåra ord', hardBtn);

  // ---- placeringstest ----
  await p.goto(BASE + '/placering');
  await p.getByRole('button', { name: 'Starta testet' }).click();
  let answered = 0, guessed = 0;
  for (let guard = 0; guard < 30; guard++) {
    await p.waitForTimeout(150);
    if (await p.locator('[data-testid=placement-estimate]').count()) break;
    if (!(await p.locator('.option').count())) continue;
    const prog = (await p.locator('[data-testid=placement-progress]').innerText()).trim();
    if (answered % 2 === 0) { await p.locator('.option').first().click(); } else { await p.getByRole('button', { name: 'Vet inte' }).click(); guessed++; }
    answered++;
    await p.waitForFunction((prev) => document.querySelector('[data-testid=placement-estimate]') || document.querySelector('[data-testid=placement-progress]')?.textContent?.trim() !== prev, prog, { timeout: 5000 }).catch(() => {});
  }
  await p.waitForSelector('[data-testid=placement-estimate]', { timeout: 10000 });
  const est = await body();
  ok(`placeringstest: ${answered} frågor besvarade, resultat med uppskattat ordförråd`, answered >= 5 && /ord/.test(est));
  ok('resultatet visar en CEFR-nivå och en uppskattningsvarning', /\b(A1|A2|B1|B2|C1|C2)\b/.test(est) && /uppskattning/i.test(est));
  const placements = (await api('/placement/results', { token: tok })).json;
  ok('resultatet sparades på servern (riktig Postgres)', placements.length === 1 && placements[0].items === answered);
  await p.getByRole('button', { name: 'Börja på min nivå' }).click();
  await p.waitForTimeout(800);
  const me1 = (await api('/me', { token: tok })).json.courses[0];
  ok('"Börja på min nivå" sparade startrang och nivå på kursen', me1.startRank === placements[0].suggestedStartRank && me1.cefr === placements[0].cefr);
  // återställ så att resten av flödet har nya kort att öva på
  await p.goto(BASE + '/installningar'); await openSections(p, 'ovrigt'); await p.waitForSelector('[data-testid=start-rank]');
  if (me1.startRank > 0) { await p.getByRole('button', { name: 'Börja från början' }).click(); await p.waitForTimeout(600); }
  ok('startrang återställd till 0 från Inställningar', (await api('/me', { token: tok })).json.courses[0].startRank === 0);

  // ---- dagligt mål ----
  await p.getByLabel('Dagligt mål (poäng)').fill('8');
  await p.getByRole('button', { name: 'Spara', exact: true }).click(); await p.waitForTimeout(800);
  ok('dagligt mål sparades på servern', (await api('/settings', { token: tok })).json.dailyGoalPoints === 8);
  await p.goto(BASE + '/'); await p.waitForSelector('[data-testid=daily-goal]');
  ok('Hem visar dagligt mål', /Dagens mål/.test(await body()));

  // ---- svåra ord ----
  await p.getByRole('button', { name: 'Träna mina svåra ord' }).click();
  await p.waitForSelector('.option, input', { timeout: 8000 });
  const hardServer = (await api('/session?mode=choice&focus=hard', { token: tok })).json.cards;
  ok('svåra ord: riktiga servern ger de tre förberedda korten', hardServer.length === 3 && hardServer.every(c => !c.isNew));
  await p.goto(BASE + '/');

  // ---- en vanlig runda: förklaring, anteckning, dölj, rapportera ----
  await p.getByRole('group', { name: 'Spelläge' }).getByRole('button', { name: 'Flerval' }).click();
  await p.getByRole('button', { name: /^Starta runda/ }).click();
  await p.waitForSelector('.option');
  await p.locator('.option').first().click();
  await p.getByRole('button', { name: /Fortsätt|Avsluta/ }).waitFor();
  const stBefore = (await api('/explain/status', { token: tok })).json;
  // Knappen visas först när förklaringsstatusen hämtats, så vänta på den i stället för att läsa direkt.
  await p.getByRole('button', { name: 'Förklara', exact: true }).waitFor({ timeout: 8000 }).catch(() => {});
  ok('förklaringar är påslagna på servern och knappen "Förklara" visas', stBefore.enabled === true && await p.getByRole('button', { name: 'Förklara', exact: true }).isVisible());
  await p.getByRole('button', { name: 'Förklara', exact: true }).click();
  await p.waitForSelector('[data-testid=explain-card]', { timeout: 10000 });
  const exp = await p.locator('[data-testid=explain-card]').innerText();
  ok('förklaringen kom via riktiga ClaudeExplainer och är märkt som AI', /LÅTSASFÖRKLARING/.test(exp) && /AI/.test(exp));
  const stAfter = (await api('/explain/status', { token: tok })).json;
  if (fakeCalls.length === 1) {
    // Ny förklaring: kontrollera hela anropet till "Anthropic" och att dagsgränsen räknades.
    ok('anropet mot "Anthropic" hade rätt väg, nyckel och version', fakeCalls[0].url === '/v1/messages' && fakeCalls[0].key === 'test-key' && fakeCalls[0].version === '2023-06-01');
    const sent = JSON.parse(fakeCalls[0].body);
    ok('bara meningen skickades till modellen: ingen e-post, inget namn, inget id', !JSON.stringify(sent).includes('example.com') && !JSON.stringify(sent).includes('Elev') && !JSON.stringify(sent).includes(user.user.id) && /____/.test(sent.messages[0].content));
    ok('dagsgränsen räknades ner med 1', stAfter.remainingToday === stBefore.remainingToday - 1);
  } else {
    // Förklaringen fanns redan från en tidigare körning: den delade cachen ska ha svarat utan nytt anrop och utan att kosta något.
    ok('förklaringen kom ur den delade cachen (ingen ny begäran till modellen)', fakeCalls.length === 0);
    ok('en cachad förklaring räknades inte mot dagsgränsen', stAfter.remainingToday === stBefore.remainingToday);
  }

  const noteText = `min anteckning ${STAMP}`;
  await p.getByLabel('Min anteckning').fill(noteText); await p.getByLabel('Min anteckning').blur(); await p.waitForTimeout(800);
  const exported = (await api('/me/export', { token: tok })).json;
  ok('anteckningen sparades på servern och följer med exporten', exported.notes.some(n => n.text === noteText));

  await p.getByRole('button', { name: 'Mer', exact: true }).click();
  await p.getByRole('button', { name: 'Dölj den här meningen' }).click();
  await p.waitForSelector('[data-testid=round-toast]'); await p.waitForTimeout(600);
  const hidden = (await api('/cards/hidden', { token: tok })).json;
  ok('dölj: meningen finns i listan över dolda på servern', hidden.length === 1);
  await p.goto(BASE + '/installningar'); await openSections(p, 'ovrigt'); await p.waitForSelector('[data-testid=hidden-list] li');
  await p.getByRole('button', { name: /^Visa igen/ }).click(); await p.waitForTimeout(800);
  ok('"Visa igen" tog bort den ur listan på servern', (await api('/cards/hidden', { token: tok })).json.length === 0);

  await p.goto(BASE + '/'); await p.waitForSelector('text=Starta runda');
  await p.getByRole('button', { name: /^Starta runda/ }).click();
  await p.waitForSelector('.option'); await p.locator('.option').first().click();
  await p.getByRole('button', { name: /Fortsätt|Avsluta/ }).waitFor();
  await p.getByRole('button', { name: 'Mer', exact: true }).click();
  await p.getByRole('button', { name: 'Rapportera meningen…' }).click();
  await p.getByRole('radio', { name: 'Fel översättning' }).check();
  await p.getByLabel('Kommentar (valfri)').fill('Översättningen stämmer inte');
  await p.getByRole('button', { name: 'Skicka rapport' }).click();
  await p.waitForSelector('[data-testid=round-toast]'); await p.waitForTimeout(600);
  const reports = (await api('/admin/reports', { token: adminSession.accessToken })).json;
  ok('rapporten nådde servern och syns för administratören', Array.isArray(reports) && reports.length === 1 && reports[0].reasons['wrong-translation'] === 1);
  const reportedCloze = reports[0].clozeId;
  ok('rapporten döljer meningen för den som rapporterade', (await api('/cards/hidden', { token: tok })).json.some(h => h.clozeId === reportedCloze));
  ok('vanlig användare nekas adminvägarna med 403 (riktiga servern)', (await api('/admin/reports', { token: tok })).status === 403);

  // ---- vanlig användare går direkt till adminvyn ----
  await p.goto(BASE + '/admin/rapporter');
  await p.waitForSelector('[data-testid=admin-forbidden]', { timeout: 8000 });
  ok('adminvyn visar ett vänligt 403-meddelande för en vanlig användare', true);

  // ---- administratören hanterar rapporten ----
  await logout();
  await login(ADMIN);
  await p.goto(BASE + '/installningar'); await openSections(p, 'ovrigt'); await p.waitForSelector('[data-testid=admin-link]');
  await p.locator('[data-testid=admin-link]').click();
  await p.waitForSelector('[data-testid=admin-report]', { timeout: 8000 });
  const rep = await p.locator('[data-testid=admin-report]').innerText();
  ok('adminvyn visar rapporten med orsak och kommentar', /Översättningen stämmer inte/.test(rep));
  await p.getByRole('button', { name: 'Stäng av meningen för alla' }).click();
  await p.waitForSelector('[data-testid=admin-empty]', { timeout: 8000 });
  const adminList = (await api('/admin/reports?resolved=true', { token: adminSession.accessToken })).json;
  ok('avstängd mening: rapporten är hanterad och meningen avstängd för alla', adminList.some(r => r.clozeId === reportedCloze && r.disabled));
  // ingen användare får den längre, inte ens en ny
  const fresh = await register(`ny-${STAMP}@example.com`, 'Ny');
  const sessionIds = [];
  for (const mode of ['type', 'choice']) sessionIds.push(...(await api(`/session?mode=${mode}&size=50`, { token: fresh.accessToken })).json.cards.map(c => c.clozeId));
  ok('den avstängda meningen visas inte för någon användare', !sessionIds.includes(reportedCloze));

  console.log('konsolfel:', errs.length ? errs : 'inga');
  if (errs.length) failed++;
  await b.close(); fake.close();
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('E2E MISSLYCKADES:', e.message.split('\n')[0]); fake.close(); process.exit(1); });
