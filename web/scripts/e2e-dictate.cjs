// Diktamen (E14-05) i riktig Chromium mot mocken, i mobilbredd (390 px), med låtsassyntes (som e2e-speech.cjs): läget syns bland fem segment,
// meningen läses upp automatiskt, texten finns INTE i DOM:en eller tillgänglighetsträdet före svar, rätt/fel/accent-fel/ett fel ord, ordvis diff
// med accentmarkering, ledtråd och poäng, "Visa text", ångra, återupptagen runda, ljud av och enhet utan talsyntes döljer läget.
// Mocken startas med MOCK_NO_AUDIO=1 (inga ljudfiler), så rundan måste begära tts=true och läsas upp av syntesen.
// Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-dictate.cjs
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const root = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MOCK = 5350, WEB = 4350;
const base = `http://127.0.0.1:${WEB}`;
const children = [];
function start(args, env) { const c = spawn(process.execPath, args, { cwd: root, env: { ...process.env, ...env }, stdio: 'ignore' }); children.push(c); }
async function waitFor(url, ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { if ((await fetch(url)).status < 500) return; } catch { /* inte uppe än */ } await sleep(150); }
  throw new Error(`startade inte: ${url}`);
}
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'OK  ' : 'FEL '} ${msg}`); if (!cond) failures++; };

/** Låtsassyntes: loggar uppläsningar i window.__spoken och startar/slutar direkt. */
const FAKE_SYNTH = () => {
  window.__spoken = [];
  const voices = [{ lang: 'es-ES', name: 'Monica', localService: true, default: true }];
  window.SpeechSynthesisUtterance = function (text) { this.text = text; this.lang = ''; this.rate = 1; this.voice = null; };
  Object.defineProperty(window, 'speechSynthesis', {
    value: {
      speak(u) { if (u.text.trim()) window.__spoken.push({ text: u.text, lang: u.lang, rate: u.rate }); setTimeout(() => { u.onstart?.(); setTimeout(() => u.onend?.(), 20); }, 5); },
      cancel() {}, getVoices: () => voices,
    },
  });
};

const words = (t) => t.normalize('NFC').match(/[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*/gu) ?? [];
const noAccents = (t) => t.normalize('NFD').replace(/[́̈]/g, '').normalize('NFC');

(async () => {
  start(['dev-mock/server.mjs'], { PORT: String(MOCK), MOCK_PUBLIC_URL: base, MOCK_NO_AUDIO: '1' });
  start(['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(WEB), '--strictPort', '--bypass-lock'], { API_TARGET: `http://127.0.0.1:${MOCK}` });
  await Promise.all([waitFor(`http://127.0.0.1:${MOCK}/healthz`), waitFor(base)]);
  const browser = await chromium.launch();
  const errors = [];

  async function newPage({ synth = true, sound = true, width = 390 } = {}) {
    const ctx = await browser.newContext({ viewport: { width, height: 844 }, serviceWorkers: 'block' });
    await ctx.addInitScript((s) => { if (!localStorage.getItem('hueco.settings')) localStorage.setItem('hueco.settings', JSON.stringify({ theme: 'dark', sound: s })); }, sound);
    if (synth) await ctx.addInitScript(FAKE_SYNTH);
    else await ctx.addInitScript(() => { Object.defineProperty(window, 'speechSynthesis', { value: undefined }); });   // enhet utan talsyntes
    ctx.setDefaultTimeout(8000);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    return { ctx, p };
  }
  let uid = 0;
  async function register(p) {
    await p.goto(base + '/logga-in');
    await p.getByRole('tab', { name: 'Skapa konto' }).click();
    await p.getByLabel('Visningsnamn').fill('Diktamen');
    await p.getByLabel('E-postadress').fill(`dictate${++uid}-${Date.now()}@example.com`);
    await p.getByLabel('Lösenord').fill('ett-langt-losenord');
    await p.getByRole('button', { name: 'Skapa konto' }).click();
    await p.waitForSelector('text=Starta runda');
  }

  try {
    // ================================================================ 1) läget syns bland fem segment, och en runda startar
    let { ctx, p } = await newPage();
    await register(p);
    const sessions = [], reviews = [], replies = [], undos = [];
    let cards = [];
    p.on('request', (r) => { if (/\/api\/v1\/reviews$/.test(r.url()) && r.method() === 'POST') reviews.push(JSON.parse(r.postData())); });
    p.on('response', async (r) => {
      const u = r.url();
      if (/\/api\/v1\/reviews$/.test(u) && r.request().method() === 'POST') replies.push(await r.json().catch(() => null));
      if (/\/undo$/.test(u)) undos.push(r.status());
      if (/\/api\/v1\/session\?/.test(u)) {
        sessions.push(u);
        if (/mode=dictate/.test(u) && r.status() === 200) { const j = await r.json().catch(() => null); if (j && j.cards.length) cards = j.cards; }
      }
    });
    /** Väntar på serverns svar nummer `n` (diffen visas direkt av klienten, men poäng och betyg kommer från servern). */
    const reply = async (n) => { for (let i = 0; i < 80 && replies.length < n; i++) await sleep(50); return replies[n - 1]; };
    const seg = p.getByRole('group', { name: 'Spelläge' });
    const labels = await seg.getByRole('button').allInnerTexts();
    ok(labels.join('|') === 'Flerval|Skriv|Lyssna|Diktamen|Översätt', `fem lägen på startsidan (Diktamen finns när talsyntes finns): ${labels.join(', ')}`);
    const fit = await seg.evaluate((el) => {
      const rows = new Set([...el.querySelectorAll('button')].map((b) => Math.round(b.getBoundingClientRect().top)));
      return {
        clipped: [...el.querySelectorAll('button')].some((b) => b.scrollWidth > b.clientWidth + 1),
        overflow: document.documentElement.scrollWidth > window.innerWidth,
        rows: rows.size,
        vw: window.innerWidth,
        small: [...el.querySelectorAll('button')].some((b) => b.getBoundingClientRect().height < 44 || b.getBoundingClientRect().width < 44),
      };
    });
    ok(!fit.clipped && !fit.overflow && !fit.small && fit.rows === (fit.vw >= 375 ? 1 : 2), `fem segment: en rad från 375 px bredd (varv 3A), annars två; oklippta, ≥ 44 px, ingen sidscroll (rader ${fit.rows} vid ${fit.vw} px)`);
    await seg.getByRole('button', { name: 'Diktamen' }).click();
    ok((await seg.getByRole('button', { name: 'Diktamen' }).getAttribute('aria-pressed')) === 'true', 'Diktamen blir valt');
    await p.getByRole('button', { name: /Starta runda/ }).click();
    await p.waitForSelector('#dictation');
    ok(new URL(p.url()).pathname === '/runda/dictate', 'rundan startar på /runda/dictate');
    ok(sessions.some((u) => /mode=dictate/.test(u) && /tts=true/.test(u)), 'sessionen hämtades med mode=dictate och tts=true');
    ok(cards.length >= 6, `rundan har kort (${cards.length})`);
    ok(cards.every((c) => c.audioUrl === null), 'inga ljudfiler: meningarna läses av talsyntesen');

    // ================================================================ 2) uppläsning och att texten inte läcker
    await sleep(400);
    const c0 = cards[0];
    const sentence0 = c0.before + c0.answer + c0.after;
    let spoken = await p.evaluate(() => window.__spoken);
    ok(spoken.length >= 1 && spoken[0].text === sentence0 && spoken[0].lang === 'es-ES', `meningen läses upp automatiskt på spanska: "${spoken[0]?.text}"`);
    const body = await p.locator('body').innerText();
    const aria = await p.locator('body').ariaSnapshot();
    const html = await p.evaluate(() => document.documentElement.outerHTML);
    const bigWords = words(sentence0).filter((w) => w.length >= 4);
    const leak = (t) => bigWords.filter((w) => new RegExp(`(^|[^\\p{L}])${w}([^\\p{L}]|$)`, 'iu').test(t));
    ok(leak(body).length === 0, `texten finns inte i sidans synliga text (sökte ${bigWords.join(', ')})`);
    ok(leak(aria).length === 0, 'texten finns inte i tillgänglighetsträdet');
    ok(!html.includes(c0.answer) && !html.includes(c0.before.trim()) && !html.includes(c0.after.trim()), 'texten finns inte i DOM:en (HTML) alls');
    ok(await p.locator('.sentence, .gap, .skel').count() === 0, 'ingen mening, lucka eller ordlängdsskelett i frågevyn');
    ok((await p.locator('#dictation').getAttribute('lang')) === 'es' && (await p.locator('#dictation').evaluate((e) => e.tagName)) === 'TEXTAREA', 'svarsfältet är en textarea med lang="es"');
    ok((await p.locator('#dictation').getAttribute('enterkeyhint')) === 'send', 'enterkeyhint="send"');
    ok((await p.evaluate(() => document.activeElement?.id)) === 'dictation', 'fokus ligger i textarean när kortet visas');
    ok(await p.getByRole('button', { name: 'Visa text' }).isVisible() && await p.getByRole('button', { name: 'Spela igen' }).isVisible() && await p.getByRole('button', { name: '0,75×' }).isVisible(), 'knapparna Spela igen, 0,75× och Visa text finns');

    // Spela igen och långsamt
    await p.getByRole('button', { name: 'Spela igen' }).click();
    await sleep(150);
    await p.getByRole('button', { name: '0,75×' }).click();
    await sleep(150);
    spoken = await p.evaluate(() => window.__spoken);
    ok(spoken.length >= 3 && spoken.at(-1).rate === 0.75 && spoken.at(-1).text === sentence0 && spoken.at(-2).rate === 1, '"Spela igen" läser om och 0,75× läser samma mening långsammare');

    // Tangenter: siffror, Shift+Enter, accenttangenter inkl. ¿ ¡
    await p.locator('#dictation').fill('');
    await p.keyboard.type('12');
    await p.keyboard.press('Shift+Enter');
    await p.keyboard.type('x');
    ok((await p.locator('#dictation').inputValue()) === '12\nx' && reviews.length === 0, 'Shift+Enter ger ny rad och skickar inget');
    await p.locator('#dictation').fill('');
    await p.getByRole('button', { name: 'Infoga ¡' }).click();
    await p.getByRole('button', { name: 'Infoga ñ' }).click();
    ok((await p.locator('#dictation').inputValue()) === '¡ñ', 'accenttangenterna (inklusive ¿ ¡) infogar tecken');

    // ================================================================ 3) kort 1: ledtråd + rätt (versaler, utan skiljetecken)
    await p.locator('#dictation').fill('');
    await p.getByRole('button', { name: 'Ledtråd' }).click();
    const hint = await p.getByTestId('dictate-hint').innerText();
    const initials = words(sentence0).map((w) => w[0]);
    ok(hint.includes(initials.join(' ')) && hint.includes(`${initials.length} ord`), `ledtråden är första bokstaven i varje ord: "${hint}"`);
    await p.locator('#dictation').fill(sentence0.toUpperCase().replace(/[¿?¡!.,]/g, ''));
    await p.keyboard.press('Enter');
    await p.waitForSelector('[data-testid=dictate-diff]');
    await p.waitForSelector('[data-testid=points-earned]');
    ok(reviews.length === 1 && reviews[0].mode === 'dictate' && reviews[0].hintUsed === true && reviews[0].clozeId === c0.clozeId, 'svaret skickades med mode=dictate och ledtråd');
    const pts = (reply, hintUsed) => { const full = 8 * Math.max(1, Math.floor(reply.masteryPct / 25)); return Math.max(1, hintUsed ? Math.floor(full / 2) : full); };
    ok(replies[0].verdict === 'correct' && replies[0].rating === 'hard' && replies[0].points === pts(replies[0], true), `servern: correct, hard (ledtråd) och halva poängen: ${JSON.stringify(replies[0])}`);
    ok((await p.locator('.banner .t').innerText()).includes('Rätt!') && (await p.getByTestId('points-earned').innerText()).includes(String(replies[0].points)), 'feedback: Rätt! med poäng');
    ok((await p.getByTestId('dictate-heading').innerText()).trim() === 'Så här lät meningen', 'rubriken "Så här lät meningen"');
    ok((await p.locator('.sentence').first().innerText()).replace(/\s+/g, ' ').trim() === sentence0, 'meningen visas först nu, med översättningen');
    ok(await p.locator('[data-testid=diff-given] .dw.hit').count() === words(sentence0).length, 'alla dina ord markeras som rätta i diffen');
    ok(await p.getByRole('heading', { level: 2, name: 'Så här lät meningen' }).count() === 1, 'rubriken är en h2');
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'feedbackvyn ger ingen sidscroll på 390 px');
    ok((await p.evaluate(() => document.activeElement?.getAttribute('role'))) === 'status', 'fokus ligger i svarsbanderollen efter svaret');

    // ================================================================ 4) kort 2: fel -> ångra -> rätt utan ledtråd (hela poängen)
    await sleep(400);
    await p.keyboard.press('Enter');
    await p.waitForSelector('#dictation');
    const c1 = cards[1];
    const sentence1 = c1.before + c1.answer + c1.after;
    await sleep(300);
    ok((await p.evaluate(() => window.__spoken.at(-1).text)) === sentence1, 'nästa kort läses upp automatiskt');
    await p.locator('#dictation').fill('Una frase completamente distinta de la oída');
    await p.keyboard.press('Enter');
    await p.waitForSelector('text=Inte riktigt');
    await p.waitForSelector('[data-testid=dictate-diff]');
    const r1 = await reply(2);
    ok(r1.verdict === 'wrong' && r1.rating === 'again' && r1.points === 0, 'servern: wrong, again, 0 poäng');
    ok(await p.getByTestId('points-earned').count() === 0, 'inga poäng visas för fel mening');
    ok(await p.locator('[data-testid=diff-reference] .dw.missing').count() > 0 && await p.locator('[data-testid=diff-given] .dw.extra').count() > 0, 'saknade och extra ord markeras');
    await p.getByRole('button', { name: 'Ångra', exact: true }).click();
    await p.waitForSelector('text=Svaret ångrades.');
    await p.waitForSelector('#dictation');
    ok(undos.length === 1 && undos[0] === 204, 'ångra: servern svarade 204');
    ok((await p.locator('#dictation').inputValue()) === '' && (await p.evaluate(() => document.activeElement?.id)) === 'dictation', 'efter ångra är fältet tomt och har fokus');
    await sleep(300);
    ok((await p.evaluate(() => window.__spoken.at(-1).text)) === sentence1, 'efter ångra läses samma mening upp igen');
    await p.locator('#dictation').fill(sentence1);
    await p.keyboard.press('Enter');
    await p.waitForSelector('[data-testid=points-earned]');
    ok(replies[2].verdict === 'correct' && replies[2].points === pts(replies[2], false) && replies[2].points > replies[0].points, `omförsök efter ångra: correct och hela poängen: ${JSON.stringify(replies[2])}`);

    // ================================================================ 5) avbruten runda: ladda om, fortsätt med samma läge
    await sleep(400);
    await p.keyboard.press('Enter');
    await p.waitForSelector('#dictation');
    const c2 = cards[2];
    await p.reload();
    await p.waitForSelector('#dictation');
    ok((await p.locator('body').innerText()).includes('fortsätter där du slutade') && new URL(p.url()).pathname === '/runda/dictate', 'omladdad runda återupptas i samma läge');
    await sleep(400);
    // Efter en omladdning har ingen gest skett (iOS tillåter då ingen uppläsning): kortet läses upp först när man trycker.
    ok((await p.evaluate(() => window.__spoken.length)) === 0 || (await p.evaluate(() => window.__spoken.at(-1)?.text)) !== c2.before + c2.answer + c2.after, 'det återupptagna kortet läses inte upp av sig självt före första trycket (iOS)');
    await p.getByRole('button', { name: /Spela (upp|igen)/ }).first().click();
    await sleep(300);
    ok((await p.evaluate(() => window.__spoken.at(-1)?.text)) === c2.before + c2.answer + c2.after, 'och det återupptagna kortet läses upp när man trycker spela');

    // ================================================================ 6) ett ord fel (almost), accent-fel och Visa text, på de kort som passar
    let idx = 2;
    const act = { almost: false, accent: false, shown: false };
    for (; idx < cards.length && !(act.almost && act.accent && act.shown); idx++) {
      const c = cards[idx];
      const s = c.before + c.answer + c.after;
      const ws = words(s);
      const hasAccent = noAccents(s) !== s && !/ñ/.test(s.replace(/[áéíóú]/g, ''));   // minst ett accenttecken som inte är ñ
      const wrongTarget = !act.almost && ws.length >= 5;
      if (wrongTarget) {
        // Byt ett ord som inte är kortets ord: 4 av 5 ord rätt är exakt 80 %: almost
        const tw = words(c.answer)[0];
        const i = ws.findIndex((w) => w !== tw);
        const typed = ws.map((w, k) => (k === i ? 'xxxxx' : w)).join(' ');
        await p.locator('#dictation').fill(typed);
        await p.keyboard.press('Enter');
        await p.waitForSelector('[data-testid=dictate-diff]');
        const r = await reply(reviews.length);
        ok(r.verdict === 'almost' && r.rating === 'hard' && r.points === 0, `ett fel ord av ${ws.length}: almost, hard, 0 poäng (${JSON.stringify(r)})`);
        ok((await p.locator('.banner .t').innerText()).includes('Nästan rätt') && (await p.locator('.banner .d').innerText()).includes(`${ws.length - 1} av ${ws.length} ord`), 'banderollen säger "N av M ord var rätt"');
        ok(await p.locator('[data-testid=diff-given] .dw.extra').allInnerTexts().then((t) => t.includes('xxxxx')) && await p.locator('[data-testid=diff-reference] .dw.missing').count() === 1, 'det felskrivna ordet markeras som extra och det saknade som saknat');
        act.almost = true;
      } else if (!act.accent && hasAccent) {
        await p.locator('#dictation').fill(noAccents(s).toLowerCase());
        await p.keyboard.press('Enter');
        await p.waitForSelector('[data-testid=dictate-diff]');
        const r = await reply(reviews.length);
        ok(r.verdict === 'accent' && r.rating === 'hard' && r.points > 0, `bara accenter saknas: accent, hard, poäng (${JSON.stringify(r)})`);
        ok((await p.locator('.banner .t').innerText()).includes('Nästan rätt') && /rätt accent/.test(await p.locator('.banner .d').innerText()), 'banderollen säger att accenten saknas');
        ok(await p.locator('[data-testid=diff-given] .dw.hit.accent').count() > 0 && await p.locator('[data-testid=diff-reference] .dw.hit.accent').count() > 0 && await p.locator('[data-testid=diff-given] [data-status=accent]').count() === await p.locator('[data-testid=diff-given] .dw.accent').count(), 'orden med fel accent markeras (fel accent) i båda raderna');
        act.accent = true;
      } else if (!act.shown) {
        await p.getByRole('button', { name: 'Visa text' }).click();
        await p.waitForSelector('text=Här är texten');
        const r = await reply(reviews.length);
        ok(reviews.at(-1).answer === null && r.verdict === 'shown' && r.rating === 'again' && r.points === 0, 'Visa text: skickas som tomt svar, shown, again, 0 poäng');
        ok(await p.locator('[data-testid=dictate-diff]').count() === 0, 'ingen jämförelse när man visar texten');
        ok((await p.locator('.sentence').first().innerText()).replace(/\s+/g, ' ').trim() === s, 'meningen visas när man ger upp');
        act.shown = true;
      } else {
        await p.getByRole('button', { name: 'Visa text' }).click();
        await p.waitForSelector('text=Här är texten');
      }
      if (idx + 1 < cards.length) { await sleep(400); await p.keyboard.press('Enter'); await p.waitForSelector('#dictation'); }
    }
    ok(act.almost && act.accent && act.shown, `ett fel ord, accent-fel och Visa text provades (${JSON.stringify(act)})`);
    await ctx.close();

    // ================================================================ 7) ljud av döljer läget; direktlänk faller tillbaka på Flerval
    ({ ctx, p } = await newPage({ sound: false }));
    await register(p);
    const l2 = await p.getByRole('group', { name: 'Spelläge' }).getByRole('button').allInnerTexts();
    ok(l2.join('|') === 'Flerval|Skriv|Översätt', `ljud av döljer Lyssna och Diktamen: ${l2.join(', ')}`);
    await p.goto(base + '/runda/dictate');
    await p.waitForSelector('.option');
    await sleep(300);
    ok((await p.evaluate(() => window.__spoken.length)) === 0 && await p.locator('#dictation').count() === 0, 'direktlänk till Diktamen med ljud av faller tillbaka på Flerval, inget läses upp');
    await ctx.close();

    // ================================================================ 8) enhet utan talsyntes (och utan ljudfiler): läget döljs, ett sparat val faller tillbaka
    ({ ctx, p } = await newPage({ synth: false }));
    await register(p);
    const l3 = await p.getByRole('group', { name: 'Spelläge' }).getByRole('button').allInnerTexts();
    ok(l3.join('|') === 'Flerval|Skriv|Lyssna|Översätt', `utan talsyntes finns inte Diktamen: ${l3.join(', ')}`);
    await p.evaluate(() => localStorage.setItem('hueco.settings', JSON.stringify({ theme: 'dark', sound: true, mode: 'dictate' })));
    await p.reload();
    await p.waitForSelector('text=Starta runda');
    ok((await p.getByRole('group', { name: 'Spelläge' }).getByRole('button', { name: 'Flerval' }).getAttribute('aria-pressed')) === 'true', 'ett sparat Diktamen-val faller tillbaka på Flerval');
    await ctx.close();
  } finally {
    ok(errors.length === 0, 'inga skriptfel i webbläsaren' + (errors.length ? ': ' + errors.join(' | ') : ''));
    await browser.close();
    children.forEach((c) => c.kill());
  }
  console.log(failures ? `\n${failures} fel` : '\nAlla kontroller gick bra');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); children.forEach((c) => c.kill()); process.exit(1); });
