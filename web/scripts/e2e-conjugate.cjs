// Böj verbet (E15-06, ADR 0017) i riktig Chromium mot mocken:
//  - Samlingar har kortet "Böj verbet" som leder till /bojning
//  - valet av tempus (radiogrupp, Anpassat först, svag punkt markerad, tryckytor ≥ 44 px) och att valet minns
//  - en runda: verb, betydelse, tempus och person i sidan; fältet har iOS-attributen; accentknapparna infogar tecken
//  - rättningen: rätt, annan form (med förklaring), saknad accent, "Visa svaret"; felen kommer igen sist i rundan
//  - sammanfattningen, "Öva de felen igen" och att enheten minns (skip/retry i nästa begäran)
//  - inget skickas till POST /reviews (inga kort, inga loggrader)
//  - tomt läge när datat saknas (MOCK_NO_CONJ=1)
//  - 320 px: ingen sidscroll och fält och knappar ryms utan att rulla
// Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-conjugate.cjs
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const root = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MOCK = 5480, WEB = 4480, MOCK2 = 5481, WEB2 = 4481;
const base = `http://127.0.0.1:${WEB}`;
const mock = `http://127.0.0.1:${MOCK}`;
const base2 = `http://127.0.0.1:${WEB2}`;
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
const TENSE_NAMES = ['Presente', 'Pretérito indefinido', 'Pretérito imperfecto', 'Futuro simple', 'Condicional', 'Presente de subjuntivo', 'Participio', 'Gerundio'];
const PERSON_TEXT = { '1s': 'yo (jag)', '2s': 'tú (du)', '3s': 'él / ella / usted (han / hon)', '1p': 'nosotros (vi)', '2p': 'vosotros (ni)', '3p': 'ellos / ellas / ustedes (de)' };
const stripAccents = (s) => s.normalize('NFD').replace(/[̀-̂̄-ͯ]/g, '').normalize('NFC');

async function register(ctx, name, email, b = base) {
  const p = await ctx.newPage();
  const state = { sets: [], urls: [], reviews: 0, errors: [] };
  p.on('pageerror', (e) => state.errors.push(e.message));
  p.on('request', (r) => {
    if (/\/api\/v1\/conjugation/.test(r.url())) state.urls.push(r.url());
    if (/\/api\/v1\/reviews/.test(r.url()) && r.method() === 'POST') state.reviews++;
  });
  p.on('response', async (r) => {
    if (/\/api\/v1\/conjugation/.test(r.url()) && r.status() === 200) {
      try { state.sets.push({ url: r.url(), set: JSON.parse(await r.text()) }); } catch { /* ignorera */ }
    }
  });
  await p.goto(b + '/logga-in');
  await p.getByRole('tab', { name: 'Skapa konto' }).click();
  await p.getByLabel('Visningsnamn').fill(name);
  await p.getByLabel('E-postadress').fill(email);
  await p.getByLabel('Lösenord').fill(PW);
  await p.getByRole('button', { name: 'Skapa konto' }).click();
  await p.waitForSelector('text=Starta runda');
  return { p, state, email };
}
async function newContext(browser, width = 390, height = 844) {
  const ctx = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block' });
  await ctx.addInitScript(() => { if (!localStorage.getItem('hueco.settings')) localStorage.setItem('hueco.settings', JSON.stringify({ theme: 'dark' })); });
  ctx.setDefaultTimeout(8000);
  return ctx;
}
const noScroll = (p) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const textOf = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ').trim();
const lastRound = (state) => [...state.sets].reverse().find((s) => !s.url.includes('size=5') && s.set.items.length > 0)?.set.items ?? [];

async function ask(p, text) {
  await p.locator('#conj-answer').fill(text);
  await p.getByRole('button', { name: 'Svara' }).click();
  await p.waitForSelector('[data-testid=conj-feedback]');
}
async function next(p) {
  await p.locator('[data-testid=conj-next]').click();
  await p.waitForSelector('[data-testid=conj-input], [data-testid=conj-done]');
}
const verdict = (p) => p.locator('[data-testid=conj-feedback]').getAttribute('data-verdict');
const prompt = async (p) => ({
  lemma: await textOf(p.locator('[data-testid=conj-lemma]')),
  tense: await textOf(p.locator('[data-testid=conj-tense]')),
  person: (await p.locator('[data-testid=conj-person]').count()) ? await textOf(p.locator('[data-testid=conj-person]')) : null,
});

(async () => {
  start(process.execPath, ['dev-mock/server.mjs'], { PORT: String(MOCK), MOCK_PUBLIC_URL: base });
  start(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(WEB), '--strictPort', '--bypass-lock'], { API_TARGET: mock });
  start(process.execPath, ['dev-mock/server.mjs'], { PORT: String(MOCK2), MOCK_PUBLIC_URL: base2, MOCK_NO_CONJ: '1' });
  start(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(WEB2), '--strictPort', '--bypass-lock'], { API_TARGET: `http://127.0.0.1:${MOCK2}` });
  await Promise.all([waitFor(`${mock}/healthz`), waitFor(base), waitFor(`http://127.0.0.1:${MOCK2}/healthz`), waitFor(base2)]);
  const browser = await chromium.launch();
  try {
    const user = await register(await newContext(browser), 'Böj', 'boj@example.com');
    const { p, state } = user;

    // ================================================================ 1) Samlingar leder hit
    await p.goto(base + '/samlingar');
    await p.waitForSelector('[data-testid=conj-card]');
    ok(await p.locator('[data-testid=conj-section] [data-testid=conj-card]').count() === 1 && await p.locator('[data-testid=grammar-section] [data-testid=conj-card]').count() === 0, 'kortet ligger i ett eget avsnitt, inte som ett grammatikspår');
    ok(await p.getByRole('heading', { level: 2, name: 'Böj verbet' }).isVisible(), 'avsnittet har en h2 "Böj verbet"');
    ok(await p.locator('[data-testid=conj-card] [lang=es]').count() >= 2, 'de spanska exemplen i kortet är märkta lang="es"');
    await p.locator('[data-testid=conj-card]').getByRole('link', { name: 'Öva böjning' }).click();
    await p.waitForSelector('[data-testid=conj-start]');
    ok(p.url().endsWith('/bojning'), 'länken leder till /bojning');
    ok(await p.getByRole('heading', { level: 1, name: 'Böj verbet' }).isVisible(), 'sidan har en h1 "Böj verbet"');

    // ================================================================ 2) Val av tempus
    ok(await p.getByRole('radiogroup', { name: 'Tempus' }).isVisible(), 'tempusen är en radiogrupp med namn');
    const radios = p.getByRole('radio');
    ok(await radios.count() === 9, `Anpassat och åtta tempus (${await radios.count()})`);
    ok(await p.getByRole('radio', { name: /^Anpassat/ }).isChecked(), 'Anpassat är förvalt');
    for (const name of TENSE_NAMES) ok(await p.getByRole('radio', { name: new RegExp(`^${name}`) }).count() >= 1, `tempuset "${name}" finns`);
    ok((await textOf(p.locator('[data-testid=conj-tense-preteritum]'))).includes('former') && (await textOf(p.locator('[data-testid=conj-tense-preteritum]'))).includes('verb'), 'varje tempus visar antal former och verb');
    const smallTargets = await p.evaluate(() => [...document.querySelectorAll('.conj-tense, [data-testid=conj-start]')].filter((e) => e.getBoundingClientRect().height < 44).length);
    ok(smallTargets === 0, 'alla tempusval och startknappen har tryckytor på minst 44 px');
    ok(await p.locator('.conj-tense input').first().evaluate((i) => { const r = i.getBoundingClientRect(); return r.width >= 44 && r.height >= 44; }), 'radioknappen täcker hela raden (minst 44 px)');
    ok(await noScroll(p), 'ingen sidscroll på 390 px');

    // Svag punkt: tio svar i futurum, två rätt, markeras och kommer först i Anpassat.
    await fetch(`${mock}/__mock/grammar`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: user.email, tag: 'futurum', answers: 10, correct: 2 }) });
    await p.reload();
    await p.waitForSelector('[data-testid=conj-start]');
    ok((await textOf(p.locator('[data-testid=conj-tense-futurum]'))).includes('Svag punkt'), 'ett svagt tempus är märkt "Svag punkt"');
    ok((await textOf(p.locator('[data-testid=conj-tense-auto]'))).includes('Svaga punkter först: Futuro simple'), 'Anpassat säger vilka svaga punkter som kommer först');

    // Valet minns.
    await p.getByRole('radio', { name: /^Pretérito indefinido/ }).check();
    await p.reload();
    await p.waitForSelector('[data-testid=conj-start]');
    ok(await p.getByRole('radio', { name: /^Pretérito indefinido/ }).isChecked(), 'valt tempus minns enheten');

    // ================================================================ 3) En runda i pretérito
    await p.getByRole('button', { name: 'Starta runda' }).click();
    await p.waitForSelector('[data-testid=conj-input]');
    let items = lastRound(state);
    ok(items.length === 10 && items.every((i) => i.tense === 'preteritum'), `rundan har 10 pretérito-former (${items.length})`);
    ok(items.every((i) => i.person !== '1p'), 'ingen 1:a person plural i pretéritum (finns inte bekräftad i datat)');
    ok(new Set(items.map((i) => i.lemma)).size === 6, 'alla sex verb kommer med innan något upprepas');
    const q1 = await prompt(p);
    ok(q1.lemma === items[0].lemma && q1.tense === 'Pretérito indefinido' && q1.person === PERSON_TEXT[items[0].person], `uppgiften visas: ${q1.lemma} · ${q1.tense} · ${q1.person}`);
    ok(await p.locator('[data-testid=conj-lemma][lang=es]').count() === 1 && await p.locator('[data-testid=conj-tense][lang=es]').count() === 1, 'verb och tempus är märkta lang="es"');
    ok((await textOf(p.locator('[data-testid=conj-gloss]'))) === items[0].gloss && await p.locator('[data-testid=conj-gloss][lang=en]').count() === 1, 'betydelsen visas (engelska, lang="en")');
    ok(await p.getByRole('group', { name: /^Uppgift: Pretérito indefinido, / }).isVisible(), 'uppgiften är en grupp med tillgängligt namn');
    ok(await p.getByRole('progressbar', { name: 'Fråga 1 av 10' }).count() === 1, 'förloppet har en text för skärmläsare ("Fråga 1 av 10")');

    // iOS-krav på fältet och knapparna.
    const input = p.locator('#conj-answer');
    const attrs = await input.evaluate((i) => ({ ac: i.getAttribute('autocapitalize'), acr: i.getAttribute('autocorrect'), sp: i.getAttribute('spellcheck'), lang: i.lang, fs: parseFloat(getComputedStyle(i).fontSize), auto: i.getAttribute('autocomplete'), focus: document.activeElement === i }));
    ok(attrs.ac === 'off' && attrs.acr === 'off' && attrs.sp === 'false' && attrs.auto === 'off', 'fältet har autocapitalize, autocorrect, spellcheck och autocomplete av');
    ok(attrs.fs >= 16, `fältets teckenstorlek är minst 16 px (${attrs.fs})`);
    ok(attrs.lang === 'es' && attrs.focus, 'fältet är lang="es" och har fokus');
    ok(await p.getByLabel('Skriv formen').count() === 1, 'fältet har en synlig etikett');
    const keys = await p.locator('.accent-keys button').evaluateAll((bs) => bs.map((b) => ({ t: b.textContent, w: b.getBoundingClientRect().width, h: b.getBoundingClientRect().height, l: b.getAttribute('aria-label') })));
    ok(keys.map((k) => k.t).join('') === 'áéíóúñü', `accentknappar: ${keys.map((k) => k.t).join(' ')}`);
    ok(keys.every((k) => k.w >= 44 && k.h >= 44) && keys.every((k) => /^Infoga /.test(k.l)), 'accentknapparna är minst 44 px och har VoiceOver-etiketter');
    ok(await p.getByRole('group', { name: 'Specialtecken' }).isVisible(), 'accentknapparna är en grupp "Specialtecken"');
    await p.getByRole('button', { name: 'Infoga í' }).click();
    await p.getByRole('button', { name: 'Infoga ñ' }).click();
    ok(await input.inputValue() === 'íñ', 'en accentknapp infogar tecknet i fältet');
    // Töm fältet som en användare (riktiga tangenttryck): fill('') sätter värdet programmatiskt, och då avfyras inte alltid Reacts onChange.
    await input.click(); await p.keyboard.press('Control+A'); await p.keyboard.press('Backspace');
    // Vänta tills fältet är tomt och Reacts tillstånd hunnit följa med; under last skickade klicket annars det gamla värdet.
    await p.waitForFunction(() => document.querySelector('[data-testid=conj-input]')?.value === '');
    await sleep(200);
    const btns = await p.evaluate(() => [...document.querySelectorAll('[data-testid=conj-round] button')].filter((b) => b.getBoundingClientRect().height < 44).length);
    ok(btns === 0, 'alla knappar i frågan har tryckytor på minst 44 px');

    // Tomt svar ger ett besked, inte ett fel.
    await p.getByRole('button', { name: 'Svara' }).click();
    // Vänta in beskedet (React hinner efter klicket på en långsam körning); en omedelbar isVisible() flakade i kedjan.
    await p.getByText('Skriv en form först').waitFor({ timeout: 8000 }).catch(() => undefined);
    const emptyOk = await p.getByText('Skriv en form först').isVisible() && await p.locator('[data-testid=conj-feedback]').count() === 0;
    if (!emptyOk) console.log('DIAG fältvärde=' + JSON.stringify(await input.inputValue().catch(() => '?')) + ' sida=' + JSON.stringify((await p.locator('[data-testid=conj-round]').innerText().catch(() => '?')).slice(0, 300)));
    ok(emptyOk, 'ett tomt svar ber om en form i stället för att rätta');

    // Fråga 1: rätt (Enter skickar).
    await input.fill(items[0].answer);
    await input.press('Enter');
    await p.waitForSelector('[data-testid=conj-feedback]');
    ok(await verdict(p) === 'correct' && (await textOf(p.locator('[data-testid=conj-feedback] h2'))) === 'Rätt!', 'rätt form ger "Rätt!" (Enter skickar svaret)');
    ok(await p.locator('[data-testid=conj-message]').count() === 0, 'ingen förklaring vid rätt svar');
    ok(await p.evaluate(() => document.activeElement?.matches('[data-focus-target]')), 'fokus flyttas till rubriken i svaret (för skärmläsare)');
    await next(p);

    // Fråga 2: en annan känd form av verbet.
    const q2 = items[1];
    const other = q2.otherForms.find((f) => f.form !== q2.answer && stripAccents(f.form) !== stripAccents(q2.answer));
    await ask(p, other.form);
    ok(await verdict(p) === 'other-form', `en annan form av verbet (${other.form}) är "Fel form"`);
    const msg2 = await textOf(p.locator('[data-testid=conj-message]'));
    ok(msg2.startsWith(`${other.form} är `) && msg2.includes('Här ska det vara Pretérito indefinido') && msg2.endsWith(`: ${q2.answer}.`), `förklaringen säger vilken form det var och vad som söktes: ${msg2}`);
    ok((await textOf(p.locator('[data-testid=conj-answer-shown]'))) === q2.answer && (await textOf(p.locator('[data-testid=conj-given]'))) === `Du skrev ${other.form}.`, 'rätt form och det man skrev visas');
    ok((await p.locator('[data-testid=conj-feedback]').innerText()).includes('igen sist i rundan'), 'felet kommer igen sist i rundan');
    await next(p);

    // Fråga 3: saknad accent (eller ett tryckfel om formen saknar accent).
    const q3 = items[2];
    const plain = stripAccents(q3.answer);
    await ask(p, plain !== q3.answer ? plain : q3.answer + q3.answer.at(-1));
    ok(await verdict(p) === (plain !== q3.answer ? 'accent' : 'typo'), `${plain !== q3.answer ? 'saknad accent' : 'ett tryckfel'} är fel (${await verdict(p)})`);
    if (plain !== q3.answer) ok((await textOf(p.locator('[data-testid=conj-message]'))).startsWith('Accenten avgör formen.'), 'meddelandet säger att accenten avgör formen');
    await next(p);

    // Fråga 4: Visa svaret.
    await p.getByRole('button', { name: 'Visa svaret' }).click();
    await p.waitForSelector('[data-testid=conj-feedback]');
    ok(await verdict(p) === 'shown' && (await textOf(p.locator('[data-testid=conj-answer-shown]'))) === items[3].answer, '"Visa svaret" visar formen utan att räkna som rätt');
    await next(p);

    // Fråga 5–10 rätt.
    for (let i = 4; i < 10; i++) {
      const q = await prompt(p);
      ok(q.lemma === items[i].lemma, `fråga ${i + 1}: ${q.lemma} ${q.tense}`);
      await ask(p, items[i].answer);
      ok(await verdict(p) === 'correct', `fråga ${i + 1} rätt`);
      await next(p);
    }

    // ================================================================ 4) De tre felen kommer igen sist
    ok(await p.getByRole('progressbar', { name: 'Fråga 11 av 13' }).count() === 1, 'rundan har blivit 13 frågor (de tre felen igen)');
    ok(await p.locator('[data-testid=conj-again-note]').isVisible(), 'det står att det är ett försök till');
    for (const i of [1, 2, 3]) {
      const q = await prompt(p);
      ok(q.lemma === items[i].lemma, `omförsök: ${q.lemma}`);
      await ask(p, items[i].answer);
      ok(await verdict(p) === 'correct', 'omförsöket rätt');
      ok((await p.locator('[data-testid=conj-feedback]').innerText()).includes('igen sist') === false, 'ingen ny omgång efter ett omförsök');
      await next(p);
    }

    // ================================================================ 5) Sammanfattning
    await p.waitForSelector('[data-testid=conj-done]');
    ok((await textOf(p.locator('[data-testid=conj-score]'))) === '7 av 10 rätt', `resultatet räknar bara första försöken: ${await textOf(p.locator('[data-testid=conj-score]'))}`);
    const missed = await p.locator('[data-testid=conj-missed] li').allInnerTexts();
    ok(missed.length === 3 && [1, 2, 3].every((i) => missed.some((m) => m.includes(items[i].answer))), 'de tre missade formerna listas med rätt svar');
    ok(await p.getByRole('heading', { level: 2, name: 'Att repetera' }).isVisible(), 'listan har en h2 "Att repetera"');
    ok((await p.locator('body').innerText()).includes('räknas inte i dagens mål'), 'det står att övningen inte räknas i dagens mål eller streaken');
    ok(state.reviews === 0, 'ingen POST /reviews: inga kort och inga loggrader skapades');
    ok(await noScroll(p), 'sammanfattningen ryms på 390 px');

    // ================================================================ 6) Enheten minns: nästa runda tar det som gick fel först och det som gick bra sist
    await p.getByRole('button', { name: 'En runda till' }).click();
    await p.waitForSelector('[data-testid=conj-input]');
    const url = decodeURIComponent(state.urls.at(-1));
    ok(/retry=/.test(url) && /skip=/.test(url), `nästa begäran skickar vad enheten minns (${url.replace(/^.*conjugation/, '')})`);
    const skipped = (url.match(/skip=([^&]*)/)?.[1] ?? '').split(',');
    const retried = (url.match(/retry=([^&]*)/)?.[1] ?? '').split(',');
    ok(skipped.length === 7 && retried.length === 3, `7 klarade och 3 att ta om (${skipped.length} och ${retried.length})`);
    items = lastRound(state);
    ok(retried.every((id) => items.slice(0, 5).some((i) => i.id === id)), 'det som gick fel kommer först i nästa runda');
    ok(items.slice(0, 3).every((i) => retried.includes(i.id)), 'och de ligger först (högst hälften av rundan)');

    // Runda 2: de två första fel (inget gemensamt med svaret), resten rätt.
    await ask(p, 'xyz');
    ok(await verdict(p) === 'wrong' && (await textOf(p.locator('[data-testid=conj-message]'))) === `Rätt form: ${items[0].answer}.`, `en helt annan form: "${await textOf(p.locator('[data-testid=conj-message]'))}"`);
    await next(p);
    await ask(p, 'xyz');
    await next(p);
    for (let i = 2; i < 10; i++) { await ask(p, items[i].answer); await next(p); }
    for (const i of [0, 1]) { await ask(p, items[i].answer); await next(p); }
    await p.waitForSelector('[data-testid=conj-done]');
    ok((await textOf(p.locator('[data-testid=conj-score]'))) === '8 av 10 rätt', `8 av 10 rätt: ${await textOf(p.locator('[data-testid=conj-score]'))}`);

    // "Öva de felen igen": bara de två, utan nytt anrop till servern.
    const callsBefore = state.urls.length;
    await p.locator('[data-testid=conj-again]').click();
    await p.waitForSelector('[data-testid=conj-input]');
    ok(state.urls.length === callsBefore, 'att öva felen igen kräver inget nytt anrop');
    ok(await p.getByRole('progressbar', { name: 'Fråga 1 av 2' }).count() === 1, 'rundan har två frågor');
    for (let i = 0; i < 2; i++) { const q = await prompt(p); await ask(p, items.find((it) => it.lemma === q.lemma && it.tenseName === q.tense && PERSON_TEXT[it.person] === q.person).answer); await next(p); }
    await p.waitForSelector('[data-testid=conj-done]');
    ok((await textOf(p.locator('[data-testid=conj-score]'))) === '2 av 2 rätt' && await p.getByRole('heading', { name: 'Alla rätt!' }).isVisible(), 'två av två rätt ger "Alla rätt!"');
    ok(state.reviews === 0, 'fortfarande ingen POST /reviews efter alla rundor');
    await p.getByRole('button', { name: 'Välj tempus' }).click();
    await p.waitForSelector('[data-testid=conj-start]');
    ok(await p.getByRole('radio', { name: /^Pretérito indefinido/ }).isChecked(), '"Välj tempus" leder tillbaka till valet');

    // ================================================================ 7) Anpassat: svag punkt först, och participio utan person
    await p.getByRole('radio', { name: /^Anpassat/ }).check();
    await p.getByRole('button', { name: 'Starta runda' }).click();
    await p.waitForSelector('[data-testid=conj-input]');
    items = lastRound(state);
    ok(items[0].tense === 'futurum', `Anpassat börjar med det svaga tempuset (${items[0].tenseName})`);
    const per = {};
    for (const i of items) per[i.tense] = (per[i.tense] ?? 0) + 1;
    ok(Object.entries(per).every(([t, n]) => t === 'futurum' || n < per.futurum), `det svaga tempuset får dubbel vikt (${JSON.stringify(per)})`);
    await p.locator('button[aria-label="Avsluta rundan"]').click();
    await p.waitForSelector('[data-testid=conj-start]');
    await p.getByRole('radio', { name: /^Participio/ }).check();
    await p.getByRole('button', { name: 'Starta runda' }).click();
    await p.waitForSelector('[data-testid=conj-input]');
    ok(await p.locator('[data-testid=conj-person]').count() === 0, 'participio har ingen person i uppgiften');
    ok(await p.getByRole('group', { name: /^Uppgift: Participio$/ }).isVisible(), 'uppgiftens namn är bara tempuset');

    // ================================================================ 8) Tomt läge
    const empty = await register(await newContext(browser), 'Tom', 'tom@example.com', base2);
    await empty.p.goto(base2 + '/bojning');
    await empty.p.waitForSelector('[data-testid=conj-empty]');
    ok(await empty.p.getByRole('heading', { level: 2, name: 'Inga verbformer att öva än' }).isVisible(), 'tomt läge: rubrik som förklarar');
    ok((await textOf(empty.p.locator('[data-testid=conj-empty]'))).includes('bekräftade'), 'tomt läge: säger att bara bekräftade former visas');
    ok(await empty.p.getByRole('link', { name: 'Till samlingarna' }).isVisible() && await empty.p.getByRole('button', { name: 'Starta runda' }).count() === 0, 'tomt läge: en väg vidare och ingen startknapp');
    ok(await noScroll(empty.p), 'tomt läge ryms på 390 px');

    // ================================================================ 9) Smal skärm (320×568)
    const narrow = await newContext(browser, 320, 568);
    const nu = await register(narrow, 'Smal', 'smal-boj@example.com');
    await nu.p.goto(base + '/bojning');
    await nu.p.waitForSelector('[data-testid=conj-start]');
    ok(await noScroll(nu.p), 'valet av tempus ryms på 320 px');
    await nu.p.getByRole('radio', { name: /^Pretérito imperfecto/ }).check();
    await nu.p.getByRole('button', { name: 'Starta runda' }).click();
    await nu.p.waitForSelector('[data-testid=conj-input]');
    ok(await noScroll(nu.p), 'frågan ryms på 320 px');
    const fit = await nu.p.evaluate(() => {
      const bottom = (s) => document.querySelector(s).getBoundingClientRect().bottom;
      return { input: bottom('#conj-answer'), submit: bottom('[data-testid=conj-submit]'), keys: bottom('.accent-keys'), h: window.innerHeight, sw: document.documentElement.scrollHeight };
    });
    ok(fit.submit <= fit.h && fit.input <= fit.h && fit.keys <= fit.h, `fält, accentknappar och "Svara" ryms utan att rulla på 320×568 (svara ${Math.round(fit.submit)} av ${fit.h})`);
    const nitems = lastRound(nu.state);
    await ask(nu.p, nitems[0].answer + 'x');
    ok(await noScroll(nu.p), 'svaret med förklaring ryms på 320 px');
    const nextBottom = await nu.p.locator('[data-testid=conj-next]').evaluate((b) => b.getBoundingClientRect().bottom);
    ok(nextBottom <= 568, `"Fortsätt" syns utan att rulla på 320×568 (${Math.round(nextBottom)})`);
    ok(state.errors.length === 0 && nu.state.errors.length === 0 && empty.state.errors.length === 0, `inga sidfel (${[...state.errors, ...nu.state.errors, ...empty.state.errors].join('; ')})`);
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
