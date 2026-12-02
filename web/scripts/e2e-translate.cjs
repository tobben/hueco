// Översätt (E14-06) i riktig Chromium mot mocken, i mobilbredd (390 px): välj läge, skriv rätt och fel mening, se ordvis jämförelse och poäng,
// ångra, "Visa svaret", återuppta runda, samling och ljud av.
// Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-translate.cjs
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const root = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MOCK = 5310, WEB = 4310;
const base = `http://127.0.0.1:${WEB}`;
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

(async () => {
  start(process.execPath, ['dev-mock/server.mjs'], { PORT: String(MOCK), MOCK_PUBLIC_URL: base });
  start(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(WEB), '--strictPort', '--bypass-lock'], { API_TARGET: `http://127.0.0.1:${MOCK}` });
  await Promise.all([waitFor(`http://127.0.0.1:${MOCK}/healthz`), waitFor(base)]);
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await ctx.addInitScript(() => { if (!localStorage.getItem('hueco.settings')) localStorage.setItem('hueco.settings', JSON.stringify({ theme: 'dark' })); });
  ctx.setDefaultTimeout(8000);
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  const reviews = [];          // skickade review-kroppar
  const reviewReplies = [];    // svar från servern
  const sessions = [];         // session-anrop (url)
  let cards = [];              // senaste rundan från servern (översätt)
  const undos = [];
  p.on('request', (r) => { if (/\/api\/v1\/reviews$/.test(r.url()) && r.method() === 'POST') reviews.push(JSON.parse(r.postData())); });
  p.on('response', async (r) => {
    const u = r.url();
    if (/\/api\/v1\/reviews$/.test(u) && r.request().method() === 'POST') reviewReplies.push(await r.json().catch(() => null));
    if (/\/undo$/.test(u)) undos.push(r.status());
    if (/\/api\/v1\/session\?/.test(u)) {
      sessions.push(u);
      if (/mode=translate/.test(u) && r.status() === 200) { const j = await r.json().catch(() => null); if (j && j.cards.length) cards = j.cards; }
    }
  });
  const nextCard = async () => { await sleep(400); await p.keyboard.press('Enter'); };   // Enter-lyssnaren i feedbackvyn aktiveras först efter 300 ms
  try {
    await p.goto(base + '/logga-in');
    await p.getByRole('tab', { name: 'Skapa konto' }).click();
    await p.getByLabel('Visningsnamn').fill('Översättare');
    await p.getByLabel('E-postadress').fill('oversatt@example.com');
    await p.getByLabel('Lösenord').fill('ett-langt-losenord');
    await p.getByRole('button', { name: 'Skapa konto' }).click();
    await p.waitForSelector('text=Starta runda');

    // ---- Läget syns på startsidan och ryms på 390 px
    const seg = p.getByRole('group', { name: 'Spelläge' });
    const labels = await seg.getByRole('button').allInnerTexts();
    ok(labels.join('|') === 'Flerval|Skriv|Lyssna|Diktamen|Översätt', `fem lägen på startsidan (Diktamen finns när talsyntes finns): ${labels.join(', ')}`);
    const fit = await seg.evaluate((el) => ({
      clipped: [...el.querySelectorAll('button')].some((b) => b.scrollWidth > b.clientWidth + 1),
      pageOverflow: document.documentElement.scrollWidth > window.innerWidth,
      minWidth: Math.min(...[...el.querySelectorAll('button')].map((b) => b.getBoundingClientRect().width))
    }));
    ok(!fit.clipped && !fit.pageOverflow, `fem segment ryms på 390 px utan avklippt text eller sidscroll (smalaste knappen ${Math.round(fit.minWidth)} px)`);

    // ---- Välj Översätt och en samling, starta runda
    await p.getByTestId('own-more').click();   // Varv 5B: samlingarna ligger i arket "Fler val"
    await p.locator('.coll-row[aria-label]').first().click();
    await seg.getByRole('button', { name: 'Översätt' }).click();
    ok(await seg.getByRole('button', { name: 'Översätt' }).getAttribute('aria-pressed') === 'true', 'Översätt blir valt');
    await p.getByRole('button', { name: /Starta runda/ }).click();
    await p.waitForSelector('[data-testid=translate-prompt]');
    ok(new URL(p.url()).pathname === '/runda/translate', 'rundan startar på /runda/translate');
    ok(sessions.some((u) => /mode=translate/.test(u) && /collection=/.test(u)), 'sessionen hämtades med mode=translate och vald samling');
    ok(cards.length >= 4, `rundan har kort (${cards.length})`);
    ok(await p.locator('.option').count() === 0 && await p.locator('.gap').count() === 0, 'inga svarsalternativ och ingen lucka i frågevyn');
    const promptText = (await p.getByTestId('translate-prompt').innerText()).trim();
    ok(promptText === cards[0].translation, 'den engelska översättningen visas som uppgift');
    ok(!(await p.locator('body').innerText()).includes(cards[0].answer), 'målordet avslöjas inte i frågan');
    ok((await p.getByTestId('translate-lemma').innerText()).includes(cards[0].lemma), 'ordet (lemma) som ska användas visas');
    ok(await p.getByRole('textbox').evaluate((el) => el.tagName) === 'TEXTAREA', 'svaret skrivs i ett flerradigt fält');

    // ---- Tangenter i fältet: siffror skriver, Shift+Enter ger ny rad, accenttangent infogar
    await p.keyboard.type('12 ');
    await p.keyboard.press('Shift+Enter');
    await p.keyboard.type('x');
    ok((await p.getByRole('textbox').inputValue()) === '12 \nx', 'siffror och Shift+Enter hamnar i fältet');
    ok(reviews.length === 0, 'och inget svar skickas av det');
    await p.getByRole('textbox').fill('');
    await p.getByRole('button', { name: 'Infoga ¿' }).click();
    await p.getByRole('button', { name: 'Infoga á' }).click();
    ok((await p.getByRole('textbox').inputValue()) === '¿á', 'accenttangenterna (och ¿ ¡) infogar tecken');
    const keyRowOk = await p.locator('.keyrow').evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= window.innerWidth);
    ok(keyRowOk, 'tangentraden ryms på 390 px');

    // ---- Kort 1: ledtråd + rätt mening med målordet (versaler, ¿?) -> Rätt, halva poäng, ordvis jämförelse
    await p.getByRole('textbox').fill('');
    await p.getByRole('button', { name: 'Ledtråd' }).click();
    ok((await p.locator('text=/börjar på/').innerText()).includes(cards[0].answer[0]), 'ledtråden är målordets första bokstav');
    const c1 = cards[0];
    const reference = c1.before + c1.answer + c1.after;
    await p.getByRole('textbox').fill(`¿Yo quiero ${c1.answer.toUpperCase()} y otra cosa extra?`);
    await p.keyboard.press('Enter');
    await p.waitForSelector('[data-testid=translate-diff]');
    await p.waitForSelector('[data-testid=points-earned]');
    ok(reviews.length === 1 && reviews[0].mode === 'translate' && reviews[0].hintUsed === true, 'svaret skickades med mode=translate och ledtråd');
    ok(reviews[0].answer.startsWith('¿Yo quiero'), 'hela meningen skickas som svar');
    // Poängformeln: 8 × (nivå ÷ 25), halverat av ledtråden. Mockens minnesmodell ger en annan nivå än riktiga FSRS, så nivån läses ur svaret.
    const pts = (reply, hint) => { const full = 8 * Math.max(1, Math.floor(reply.masteryPct / 25)); return Math.max(1, hint ? Math.floor(full / 2) : full); };
    for (let i = 0; i < 100 && reviewReplies.length < 1; i++) await sleep(100);   // svarslyssnaren hinner efter gränssnittet på en långsam runner
    ok(reviewReplies[0].verdict === 'correct' && reviewReplies[0].points === pts(reviewReplies[0], true), `servern: correct och halva poängen av ledtråd: ${JSON.stringify(reviewReplies[0])}`);
    ok((await p.locator('.banner .t').innerText()).includes('Rätt!'), 'feedback: Rätt!');
    ok((await p.getByTestId('points-earned').innerText()).includes(String(reviewReplies[0].points)), 'poängen syns');
    ok((await p.locator('.diff').innerText()).includes('Det finns flera sätt att översätta; jämför med exemplet'), 'texten om flera översättningar finns');
    const hitGiven = await p.locator('[data-testid=diff-given] .dw.hit').allInnerTexts();
    ok(hitGiven.some((t) => t.toLowerCase() === c1.answer.toLowerCase()), 'målordet markeras som träff i din mening (skiftlägesokänsligt)');
    ok((await p.locator('[data-testid=diff-given] .dw.extra').allInnerTexts()).includes('extra'), 'extra ord hos dig markeras');
    ok(await p.locator('[data-testid=diff-reference] .dw').count() === (await p.locator('[data-testid=diff-reference] .dw.hit').count() + await p.locator('[data-testid=diff-reference] .dw.missing').count()), 'exemplets ord är träff eller saknas');
    ok((await p.locator('.sentence').first().innerText()).replace(/\s+/g, ' ').trim() === reference.replace(/\s+/g, ' ').trim(), 'det riktiga exemplet visas med luckan ifylld');
    const noOverflow = await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    ok(noOverflow, 'feedbackvyn ger ingen sidscroll på 390 px');

    // ---- Kort 2: fel mening (utan målordet) -> Inte riktigt, 0 poäng, ångra och försök igen
    await nextCard();
    await p.waitForSelector('[data-testid=translate-prompt]');
    const c2 = cards[1];
    ok((await p.getByTestId('translate-prompt').innerText()).trim() === c2.translation, 'kort 2 visas');
    await p.getByRole('textbox').fill('Una frase totalmente distinta aquí');
    await p.keyboard.press('Enter');
    await p.waitForSelector('text=Inte riktigt');
    await p.waitForSelector('[data-testid=translate-diff]');
    for (let i = 0; i < 100 && reviewReplies.length < 2; i++) await sleep(100);   // svarslyssnaren hinner efter gränssnittet på en långsam runner
    ok(reviewReplies[1].verdict === 'wrong' && reviewReplies[1].points === 0 && reviewReplies[1].rating === 'again', 'servern: wrong, 0 poäng, again');
    ok(await p.getByTestId('points-earned').count() === 0, 'inga poäng visas för fel svar');
    ok(await p.locator('[data-testid=diff-reference] .dw.missing').count() > 0 && await p.locator('[data-testid=diff-given] .dw.extra').count() > 0, 'saknade och extra ord markeras');
    await p.getByRole('button', { name: 'Ångra' }).click();
    await p.waitForSelector('text=Svaret ångrades.');
    await p.waitForSelector('[data-testid=translate-prompt]');
    ok(undos.length === 1 && undos[0] === 204, 'ångra anropade servern och fick 204');
    ok((await p.getByTestId('translate-prompt').innerText()).trim() === c2.translation, 'samma kort visas igen efter ångra');
    ok(await p.getByRole('textbox').inputValue() === '', 'fältet är tomt igen');
    await p.getByRole('textbox').fill(`Esto es ${c2.answer} y es una frase larga con muchas palabras más.`);
    await p.keyboard.press('Enter');
    await p.waitForSelector('[data-testid=points-earned]');
    for (let i = 0; i < 100 && reviewReplies.length < 3; i++) await sleep(100);   // svarslyssnaren hinner efter gränssnittet på en långsam runner
    ok(reviewReplies[2].verdict === 'correct' && reviewReplies[2].points === pts(reviewReplies[2], false) && reviewReplies[2].points > reviewReplies[0].points / 2, `omförsök efter ångra: correct och hela poängen utan ledtråd: ${JSON.stringify(reviewReplies[2])}`);

    // ---- Avbruten runda: ladda om på kort 3, fortsätt i samma läge
    await nextCard();
    await p.waitForSelector('[data-testid=translate-prompt]');
    const c3 = cards[2];
    await p.reload();
    await p.waitForSelector('[data-testid=translate-prompt]');
    ok((await p.locator('body').innerText()).includes('fortsätter där du slutade'), 'omladdad runda återupptas');
    ok((await p.getByTestId('translate-prompt').innerText()).trim() === c3.translation && new URL(p.url()).pathname === '/runda/translate', 'samma kort och samma läge efter omladdning');

    // ---- Kort 3: bara ordet räcker inte, det ska vara en mening
    const minN = Math.ceil(new Set((c3.before + c3.answer + c3.after).toLowerCase().normalize('NFD').replace(/[\u0301\u0308]/g, '').match(/[\p{L}\p{N}]+/gu)).size / 2);
    ok((await p.getByTestId('translate-lemma').innerText()).includes(`minst ${minN} ord`), `frågevyn visar kravet "minst ${minN} ord"`);
    await p.getByRole('textbox').fill(c3.answer);
    await p.keyboard.press('Enter');
    await p.waitForSelector('text=Skriv hela meningen, inte bara ordet');
    await sleep(400);
    const bare = reviewReplies[reviewReplies.length - 1];
    ok(bare.verdict === 'almost' && bare.points === 0 && bare.rating === 'hard', `servern: bara ordet ger almost, 0 poäng och hard: ${JSON.stringify(bare)}`);
    ok(await p.getByTestId('points-earned').count() === 0, 'inga poäng visas');
    ok(await p.getByTestId('translate-diff').count() === 1, 'jämförelsen visas som vanligt');
    await p.getByRole('button', { name: 'Ångra' }).click();
    await p.waitForSelector('[data-testid=translate-prompt]');

    // ---- Kort 3: Visa svaret -> Här är svaret, ingen jämförelse
    await p.getByRole('button', { name: 'Visa svaret' }).click();
    await p.waitForSelector('text=Här är svaret');
    await sleep(400);
    ok(reviews[reviews.length - 1].answer === null && reviewReplies[reviewReplies.length - 1].verdict === 'shown', 'servern: shown');
    ok(await p.getByTestId('translate-diff').count() === 0, 'ingen jämförelse när man visar svaret');
    await nextCard();

    // ---- Accent: rätt ord utan accent (om något av korten har accent i målordet) -> Nästan rätt
    // (mocken rättar som servern; det täcks av enhets- och kontraktstesterna, här bara att feedbacken inte kraschar)

    // ---- Ljud av: Lyssna döljs, Översätt finns kvar och fungerar
    await p.goto(base + '/');
    await p.evaluate(() => localStorage.setItem('hueco.settings', JSON.stringify({ theme: 'dark', sound: false, mode: 'translate' })));
    await p.reload();
    await p.waitForSelector('text=Starta runda');
    const labels2 = await p.getByRole('group', { name: 'Spelläge' }).getByRole('button').allInnerTexts();
    ok(labels2.join('|') === 'Flerval|Skriv|Översätt', `ljud av döljer Lyssna men inte Översätt: ${labels2.join(', ')}`);
    ok(await p.getByRole('group', { name: 'Spelläge' }).getByRole('button', { name: 'Översätt' }).getAttribute('aria-pressed') === 'true', 'valt läge Översätt består');
    await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('hueco.round.')).forEach((k) => localStorage.removeItem(k)));
    await p.getByRole('button', { name: /Starta runda/ }).click();
    await p.waitForSelector('[data-testid=translate-prompt]');
    ok(true, 'Översätt-runda startar med ljud av');
  } finally {
    ok(errors.length === 0, 'inga skriptfel i webbläsaren' + (errors.length ? ': ' + errors.join(' | ') : ''));
    await browser.close();
    children.forEach((c) => c.kill());
  }
  console.log(failures ? `\n${failures} fel` : '\nAlla kontroller gick bra');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); children.forEach((c) => c.kill()); process.exit(1); });
