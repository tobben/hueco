// Förlåtande rättning (E15) i riktig Chromium mot mocken, i mobilbredd (390 px):
//  - stavfel (en förväxlad grannbokstav) ger "Nästan rätt" och betyget svår, aldrig missad
//  - ett annat riktigt ord (sala för sale) är fel, inte ett stavfel
//  - accenter: förlåtande (standard) räknas som rätt och feedbacken visar hur ordet skrivs; strikt som förut; betydelsepar (esta/está) förlåts aldrig
//  - godtagbara alternativ (quiero/deseo) räknas som rätt (bra, aldrig lätt) och läcker aldrig till klienten före svar
//  - "Mitt svar borde ha godkänts": rapport, admin godkänner, och svaret godtas därefter
//  - Inställningar: Accenter (förlåtande/strikt), tryckytor och att valet sparas
// Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-forgiving.cjs
const { chromium } = require('playwright');
const { openMore, closeMore } = require('./round-helper.cjs');
const { spawn } = require('child_process');
const path = require('path');
const root = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MOCK = 5380, WEB = 4380;
const base = `http://127.0.0.1:${WEB}`;
const api = `http://127.0.0.1:${MOCK}/api/v1`;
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

async function register(ctx, name, email) {
  const p = await ctx.newPage();
  const state = { cards: [], replies: [], sessionBodies: [], errors: [] };
  p.on('pageerror', (e) => state.errors.push(e.message));
  p.on('response', async (r) => {
    const u = r.url();
    if (/\/api\/v1\/reviews$/.test(u) && r.request().method() === 'POST') state.replies.push(await r.json().catch(() => null));
    if (/\/api\/v1\/session\?/.test(u) && r.status() === 200) {
      const text = await r.text().catch(() => '');
      state.sessionBodies.push(text);
      try { const j = JSON.parse(text); if (j.cards.length) state.cards = j.cards; } catch { /* ignorera */ }
    }
  });
  await p.goto(base + '/logga-in');
  await p.getByRole('tab', { name: 'Skapa konto' }).click();
  await p.getByLabel('Visningsnamn').fill(name);
  await p.getByLabel('E-postadress').fill(email);
  await p.getByLabel('Lösenord').fill(PW);
  await p.getByRole('button', { name: 'Skapa konto' }).click();
  await p.waitForSelector('text=Starta runda');
  return { p, state };
}

async function newContext(browser, width = 390) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, serviceWorkers: 'block' });
  await ctx.addInitScript(() => { if (!localStorage.getItem('hueco.settings')) localStorage.setItem('hueco.settings', JSON.stringify({ theme: 'dark' })); });
  ctx.setDefaultTimeout(8000);
  return ctx;
}

/** Skriver svaret och trycker Svara. Väntar på serverns svar nummer `n` (betyg och poäng kommer från servern). */
async function answerAs({ p, state }, text) {
  const n = state.replies.length + 1;
  await p.locator('#answer').fill(text);
  await p.getByRole('button', { name: 'Svara' }).click();
  await p.waitForSelector('.banner');
  for (let i = 0; i < 80 && state.replies.length < n; i++) await sleep(50);
  await sleep(150);   // klienten byter ut sitt eget utfall mot serverns
  return state.replies[n - 1];
}
const nextCard = async (p) => { await sleep(400); await p.keyboard.press('Enter'); };   // Enter-lyssnaren i feedbackvyn aktiveras först efter 300 ms
const bannerText = async (p) => (await p.locator('.banner').innerText()).replace(/\s+/g, ' ').trim();
// "Räknas som" ligger i Mer-arket (varv 2A): öppna, läs, stäng.
const ratingText = async (p) => { await openMore(p); const t = (await p.locator('text=/Räknas som/').first().innerText()).replace(/\s+/g, ' ').trim(); await closeMore(p); return t; };

(async () => {
  start(process.execPath, ['dev-mock/server.mjs'], { PORT: String(MOCK), MOCK_PUBLIC_URL: base });
  start(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(WEB), '--strictPort', '--bypass-lock'], { API_TARGET: `http://127.0.0.1:${MOCK}` });
  await Promise.all([waitFor(`http://127.0.0.1:${MOCK}/healthz`), waitFor(base)]);
  const browser = await chromium.launch();
  try {
    // ================================================================ 1) Inställningar: Accenter, och strikt läge
    const strictCtx = await newContext(browser);
    const strict = await register(strictCtx, 'Sträng', 'strikt@example.com');
    const sp = strict.p;
    await sp.goto(base + '/installningar');
    await sp.waitForSelector('#accents-l');
    const group = sp.getByRole('group', { name: 'Accenter' });
    ok(await group.isVisible(), 'Inställningar har gruppen "Accenter"');
    ok((await group.getByRole('button').allInnerTexts()).join('|') === 'Förlåtande|Strikt', 'Accenter har valen Förlåtande och Strikt');
    ok(await group.getByRole('button', { name: 'Förlåtande' }).getAttribute('aria-pressed') === 'true', 'Förlåtande är standard');
    const small = await group.evaluate((el) => [...el.querySelectorAll('button')].some((b) => b.getBoundingClientRect().height < 44 || b.getBoundingClientRect().width < 44));
    ok(!small, 'valen i Accenter har tryckytor på minst 44 px');
    ok((await sp.getByTestId('accents-hint').innerText()).includes('esta/está'), 'förklaringen nämner undantaget (betydelsepar)');
    await group.getByRole('button', { name: 'Strikt' }).click();
    ok((await sp.getByTestId('accents-hint').innerText()).startsWith('Strikt:'), 'förklaringen byter text för Strikt');
    await sp.getByRole('button', { name: 'Spara', exact: true }).click();
    await sp.getByText(/Sparat|sparad/i).first().waitFor().catch(() => {});
    await sp.reload();
    await sp.waitForSelector('#accents-l');
    ok(await sp.getByRole('group', { name: 'Accenter' }).getByRole('button', { name: 'Strikt' }).getAttribute('aria-pressed') === 'true', 'Strikt sparas på servern och finns kvar efter omladdning');
    ok(!(await sp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), 'inga sidscroll i Inställningar på 390 px');

    // Strikt: en saknad accent är "Nästan rätt" och svår, som före förlåtande rättning.
    await sp.goto(base + '/runda/type?collection=top-2000');
    await sp.waitForSelector('#answer');
    const sCards = strict.state.cards;
    ok(sCards.length >= 2 && sCards[1].answer === 'frío', `rundan i top-2000 har frío som andra kort (${sCards.map((c) => c.answer).join(', ')})`);
    ok(strict.state.sessionBodies.some((b) => { try { return JSON.parse(b).accents === 'strict'; } catch { return false; } }), 'rundan bär accentläget strikt från servern');
    await answerAs(strict, sCards[0].answer);
    await nextCard(sp);
    await sp.waitForSelector('#answer');
    const r1 = await answerAs(strict, 'frio');
    ok(r1.verdict === 'accent' && r1.rating === 'hard', `strikt: frio för frío är accent och svår (${r1.verdict}/${r1.rating})`);
    ok((await bannerText(sp)).includes('Nästan rätt') && (await bannerText(sp)).includes('strikt'), `strikt: feedbacken säger "Nästan rätt" och nämner strikt rättning: ${await bannerText(sp)}`);
    ok((await ratingText(sp)).includes('svår'), 'strikt: kortet räknas som svårt');
    await strictCtx.close();

    // ================================================================ 2) Förlåtande (standard): accenter, stavfel, andra ord och alternativ
    const ctx = await newContext(browser);
    const user = await register(ctx, 'Förlåtande', 'forlatande@example.com');
    const p = user.p;
    const { state } = user;

    // 2a) Accent förlåts: "Rätt!" och feedbacken visar hur ordet skrivs.
    await p.goto(base + '/runda/type?collection=top-2000');
    await p.waitForSelector('#answer');
    ok(state.cards[1].answer === 'frío', 'andra kortet i top-2000 är frío');
    await answerAs(user, state.cards[0].answer);
    await nextCard(p);
    await p.waitForSelector('#answer');
    const a1 = await answerAs(user, 'frio');
    ok(a1.verdict === 'accent' && a1.rating === 'good' && a1.points > 0, `förlåtande: frio för frío är accent, bra och ger poäng (${a1.verdict}/${a1.rating}/${a1.points} p)`);
    const accentText = await bannerText(p);
    ok(accentText.includes('Rätt!') && accentText.includes('Med accent skrivs det frío'), `förlåtande: feedbacken säger hur ordet skrivs: ${accentText}`);
    ok((await ratingText(p)).includes('bra'), 'förlåtande: kortet räknas som bra, inte svårt');
    await openMore(p);
    ok(await p.locator('[data-testid=alt-report]').count() === 0, 'ingen "Mitt svar borde ha godkänts" när svaret räknades som rätt');
    await closeMore(p);

    // 2b) Runda med stavfel, annat ord, alternativ och betydelsepar.
    await p.goto(base + '/runda/type');
    await p.waitForSelector('#answer');
    const cards = state.cards;
    const order = cards.map((c) => c.clozeId);
    ok(order.slice(0, 6).join(',') === '6,5,4,3,2,1', `rundan börjar med de förfallna korten 6,5,4,3,2,1 (${order.join(',')})`);
    const sale = cards.find((c) => c.clozeId === 13);
    ok(!!sale && sale.confusable.includes('sala') && !sale.confusable.includes('parte'), `kortet för "sale" bär lookalike-ordet "sala" men aldrig alternativet "parte" (${sale && sale.confusable.join(',')})`);
    const allSessions = state.sessionBodies.join('\n');
    ok(!allSessions.includes('deseo') && !allSessions.includes('"parte"') && !/alternative/i.test(allSessions), 'sessionens JSON innehåller inga alternativ ("deseo", "parte")');

    const plan = {
      6: { given: 'vivs', verdict: 'almost', rating: 'hard', title: 'Nästan rätt', report: true },
      5: { given: 'trabaaj', verdict: 'almost', rating: 'hard', title: 'Nästan rätt', report: true },   // ombytta grannbokstäver: ett fel
      4: { given: 'deseo', verdict: 'alternative', rating: 'good', title: 'Rätt!', text: 'Ett annat ord som också passar: deseo. Målordet var quiero.', report: false },
      3: { given: 'andar', verdict: 'wrong', rating: 'again', title: 'Inte riktigt', report: true, sendReport: true },
      2: { given: 'levantarme', verdict: 'correct', rating: 'easy', title: 'Rätt!', report: false },
      1: { given: 'esta', verdict: 'accent', rating: 'hard', title: 'Nästan rätt', text: 'Accenten ändrar betydelsen', report: false },
      9: { given: 'iremos', verdict: 'correct', title: 'Rätt!', report: false },
      21: { given: 'visto', verdict: 'correct', title: 'Rätt!', report: false },
      23: { given: 'sim', verdict: 'wrong', rating: 'again', title: 'Inte riktigt', report: true },        // kort ord: inget stavfel
      13: { given: 'sala', verdict: 'wrong', rating: 'again', title: 'Inte riktigt', report: true },       // ett annat riktigt ord
    };
    const seen = [];
    for (const card of cards) {
      const step = plan[card.clozeId];
      await p.waitForSelector('#answer');
      if (card.clozeId === 4) {
        const html = await p.evaluate(() => document.documentElement.outerHTML);
        const text = await p.locator('body').innerText();
        ok(!html.includes('deseo') && !text.includes('deseo') && !html.includes(card.answer), 'frågevyn avslöjar varken svaret eller alternativet (DOM och text)');
      }
      const reply = await answerAs(user, step ? step.given : card.answer);
      const text = await bannerText(p);
      seen.push(`${card.clozeId}:${reply.verdict}/${reply.rating}`);
      if (step) {
        ok(reply.verdict === step.verdict && (!step.rating || reply.rating === step.rating), `kort ${card.clozeId}: "${step.given}" ger ${step.verdict}${step.rating ? '/' + step.rating : ''} (fick ${reply.verdict}/${reply.rating})`);
        ok(text.includes(step.title), `kort ${card.clozeId}: rubriken är "${step.title}": ${text}`);
        if (step.text) ok(text.includes(step.text), `kort ${card.clozeId}: feedbacken innehåller "${step.text}"`);
        ok((await p.evaluate(() => document.activeElement?.getAttribute('role'))) === 'status', `kort ${card.clozeId}: fokus flyttas till svarsbanderollen (role=status)`);
        ok(!(await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), `kort ${card.clozeId}: ingen sidscroll i feedbackvyn`);
        await openMore(p);   // rapportknappen ligger i Mer-arket
        const reportBtn = p.getByRole('button', { name: 'Mitt svar borde ha godkänts' });
        const shown = await reportBtn.count() > 0;
        ok(shown === step.report, `kort ${card.clozeId}: knappen "Mitt svar borde ha godkänts" ${step.report ? 'visas' : 'visas inte'} (${shown})`);
        if (shown) {
          const box = await reportBtn.boundingBox();
          ok(box.height >= 44, `kort ${card.clozeId}: knappen är minst 44 px hög (${Math.round(box.height)} px)`);
        }
        if (step.sendReport) {
          await reportBtn.click();
          await p.getByText('Tack, vi tittar på det.').waitFor();
          ok(await p.getByRole('button', { name: 'Mitt svar borde ha godkänts' }).count() === 0, 'efter rapporten försvinner knappen och "Tack, vi tittar på det." visas');
          ok((await p.getByTestId('alt-report-status').getAttribute('aria-live')) === 'polite', 'bekräftelsen läses upp (aria-live=polite)');
        }
        await closeMore(p);
      }
      if (card.clozeId === 3) ok(true, 'rapporten skickades utan att meningen dolts (nästa kort kommer som vanligt)');
      if (card.clozeId === 13 || card === cards[cards.length - 1]) break;
      await nextCard(p);
    }
    console.log('    svar:', seen.join(' '));
    ok(state.errors.length === 0, `inga sidfel i webbläsaren (${state.errors.join(' | ')})`);

    // "Rapporten döljer inte meningen": inga dolda meningar.
    const login = await (await fetch(`${api}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'forlatande@example.com', password: PW }) })).json();
    const auth = { Authorization: `Bearer ${login.accessToken}`, 'Content-Type': 'application/json' };
    const hidden = await (await fetch(`${api}/cards/hidden`, { headers: auth })).json();
    ok(hidden.length === 0, `rapporten "alternative-answer" döljer inte meningen (${hidden.length} dolda)`);

    // ================================================================ 3) Admin godkänner förslaget
    const adminCtx = await newContext(browser);
    const admin = await register(adminCtx, 'Admin', 'admin@example.com');
    const ap = admin.p;
    await ap.goto(base + '/admin/rapporter');
    await ap.waitForSelector('[data-testid=admin-list]');
    const sugg = ap.getByTestId('admin-suggestions');
    await sugg.waitFor();
    ok((await sugg.innerText()).includes('andar'), 'adminvyn visar förslaget "andar"');
    ok(await ap.getByRole('heading', { name: 'Föreslagna alternativ' }).isVisible(), 'förslagen har en h2-rubrik');
    const approve = ap.getByRole('button', { name: /Godkänn som alternativ/ });
    const abox = await approve.boundingBox();
    ok(abox.height >= 44, `knappen "Godkänn som alternativ" är minst 44 px hög (${Math.round(abox.height)} px)`);
    ok(!(await ap.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), 'adminvyn har ingen sidscroll på 390 px');
    await approve.click();
    await ap.getByTestId('admin-empty').waitFor();
    ok(true, 'förslaget är hanterat och försvinner ur listan');
    await ap.getByRole('button', { name: 'Hanterade' }).click();
    await ap.getByTestId('admin-alternatives').waitFor();
    ok((await ap.getByTestId('admin-alternatives').innerText()).includes('andar'), 'det godkända alternativet syns under "Godtagna alternativ"');

    // Efter godkännandet godtas svaret, men det finns aldrig i korten.
    const accepted = await (await fetch(`${api}/reviews`, { method: 'POST', headers: auth, body: JSON.stringify({ clozeId: 3, mode: 'type', answer: 'andar', elapsedMs: 5000, hintUsed: false, clientId: 'efter-godkannande' }) })).json();
    ok(accepted.verdict === 'alternative' && accepted.rating === 'good' && accepted.alternative === 'andar', `efter godkännandet är "andar" ett alternativ (${accepted.verdict}/${accepted.rating})`);
    for (const m of ['choice', 'type', 'listen', 'translate', 'dictate']) {
      const body = await (await fetch(`${api}/session?mode=${m}&size=50&focus=hard&tts=true`, { headers: auth })).text();
      ok(!body.includes('andar'), `alternativet läcker inte i ${m}-kort`);
    }

    // En vanlig användare når inte admin.
    await p.goto(base + '/admin/rapporter');
    await p.getByTestId('admin-forbidden').waitFor();
    ok(true, 'en vanlig användare får "bara för administratörer" i adminvyn');

    // ================================================================ 4) Smal skärm: feedback med alternativ ryms på 320 px
    const narrow = await newContext(browser, 320);
    const nu = await register(narrow, 'Smal', 'smal@example.com');
    await nu.p.goto(base + '/runda/type');
    await nu.p.waitForSelector('#answer');
    const q4 = nu.state.cards.findIndex((c) => c.clozeId === 4);
    for (let i = 0; i < q4; i++) { await answerAs(nu, nu.state.cards[i].answer); await nextCard(nu.p); await nu.p.waitForSelector('#answer'); }
    const n4 = await answerAs(nu, 'deseo');
    ok(n4.verdict === 'alternative', 'alternativet godtas även i en ny användares runda');
    ok(!(await nu.p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), 'feedbacken ryms på 320 px utan sidscroll');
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
