// Lyssning med enhetens talsyntes när meningarna saknar ljudfil (E14-05-förarbete), i riktig Chromium.
// Mocken startas med MOCK_NO_AUDIO=1. Talsyntesen ersätts med en låtsas som loggar vad som läses upp (headless Chromium har inga röster).
// Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-speech.cjs
const { chromium } = require('playwright');
const { openMore, closeMore } = require('./round-helper.cjs');
const { spawn } = require('child_process');
const path = require('path');
const root = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MOCK = 5298, WEB = 4298;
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

(async () => {
  start(['dev-mock/server.mjs'], { PORT: String(MOCK), MOCK_PUBLIC_URL: base, MOCK_NO_AUDIO: '1' });
  start(['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(WEB), '--strictPort', '--bypass-lock'], { API_TARGET: `http://127.0.0.1:${MOCK}` });
  await Promise.all([waitFor(`http://127.0.0.1:${MOCK}/healthz`), waitFor(base)]);
  const browser = await chromium.launch();
  const errors = [];

  async function newPage(withSynth, sound = true) {
    const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 420, height: 900 } });
    await ctx.addInitScript((s) => { if (!localStorage.getItem('hueco.settings')) localStorage.setItem('hueco.settings', JSON.stringify({ theme: 'dark', sound: s })); }, sound);
    if (withSynth) await ctx.addInitScript(FAKE_SYNTH);
    else await ctx.addInitScript(() => { Object.defineProperty(window, 'speechSynthesis', { value: undefined }); });   // enhet utan talsyntes
    ctx.setDefaultTimeout(8000);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    return { ctx, p };
  }
  async function register(p, n) {
    await p.goto(base + '/logga-in');
    await p.getByRole('tab', { name: 'Skapa konto' }).click();
    await p.getByLabel('Visningsnamn').fill('Tal');
    await p.getByLabel('E-postadress').fill(`speech${n}@example.com`);
    await p.getByLabel('Lösenord').fill('ett-langt-losenord');
    await p.getByRole('button', { name: 'Skapa konto' }).click();
    await p.waitForSelector('text=Starta runda');
  }

  try {
    // 1) Med talsyntes: Lyssna-rundan fylls trots att inga meningar har ljudfil, och meningen läses upp på spanska
    let { ctx, p } = await newPage(true);
    await register(p, 1);
    const reqs = []; p.on('request', (r) => { if (/\/session\?/.test(r.url())) reqs.push(r.url()); });
    // Ingen autouppspelning utan gest (iOS): en sida som öppnas direkt läser inte upp något förrän användaren tryckt.
    await p.goto(base + '/runda/listen');
    await p.getByRole('button', { name: /Spela upp/ }).first().waitFor();
    ok(reqs.some((u) => /mode=listen/.test(u) && /tts=true/.test(u)), 'Lyssna-rundan begär meningar med tts=true när enheten kan läsa upp');
    await sleep(400);
    ok((await p.evaluate(() => window.__spoken)).length === 0, 'ingen uppläsning före första trycket (iOS kräver gest)');
    // Efter ett tryck (här på Hem) och en navigering inne i appen läses meningen upp av sig själv, som innan.
    await p.goto(base + '/');
    await p.waitForSelector('text=Starta runda');
    await p.mouse.click(5, 5);
    await p.evaluate(() => { history.pushState({}, '', '/runda/listen'); dispatchEvent(new PopStateEvent('popstate')); });
    await p.getByRole('button', { name: /Spela upp/ }).first().waitFor();
    await sleep(400);
    const spoken = await p.evaluate(() => window.__spoken);
    ok(spoken.length >= 1 && /\S+ \S+/.test(spoken[0].text), 'meningen läses upp automatiskt när kortet visas');
    ok(spoken[0].lang === 'es-ES', 'på spanska (es-ES)');
    const sentence = spoken[0].text;
    ok(!/____/.test(sentence) && sentence.length > 10, 'hela meningen läses (inklusive det dolda ordet), utan lucka');
    await p.getByRole('button', { name: '0,75×' }).click();
    await sleep(200);
    const slow = await p.evaluate(() => window.__spoken.at(-1));
    ok(slow.rate === 0.75 && slow.text === sentence, '0,75× läser samma mening långsammare');
    ok(!(await p.locator('body').innerText()).includes('saknar ljud'), 'ingen text om att kortet saknar ljud');
    await ctx.close();

    // 2) Utan talsyntes och utan ljudfiler: ingen lyssningsrunda att få (tom runda), inget kraschar
    ({ ctx, p } = await newPage(false));
    await register(p, 2);
    const reqs2 = []; p.on('request', (r) => { if (/\/session\?/.test(r.url())) reqs2.push(r.url()); });
    await p.goto(base + '/runda/listen');
    await p.waitForSelector('text=/Klart för idag|Inga meningar med ljud/');
    ok(!reqs2.some((u) => /tts=true/.test(u)), 'utan talsyntes skickas inte tts=true');
    await ctx.close();

    // 3) Ljud av: Lyssna döljs och faller tillbaka på Flerval, och inget läses upp
    ({ ctx, p } = await newPage(true, false));
    await register(p, 3);
    await p.goto(base + '/runda/listen');
    await p.waitForSelector('.option');
    await sleep(300);
    ok((await p.evaluate(() => window.__spoken.length)) === 0, 'ljud av: inget läses upp');
    await ctx.close();

    // 4) Flervalsrunda med talsyntes: inget läses upp automatiskt efter svaret (bara på begäran), men Lyssna-knappen läser
    ({ ctx, p } = await newPage(true));
    await register(p, 4);
    await p.goto(base + '/runda/choice');
    await p.waitForSelector('.option');
    await p.keyboard.press('1');
    await p.getByRole('button', { name: /Fortsätt|Avsluta/ }).waitFor();
    await sleep(400);
    ok((await p.evaluate(() => window.__spoken.length)) === 0, 'efter svaret läses inget upp automatiskt när meningen saknar ljudfil');
    await openMore(p);   // Spela igen ligger i Mer-arket utom i lyssnarlägen
    await p.getByRole('button', { name: 'Spela igen' }).click();
    await sleep(200);
    ok((await p.evaluate(() => window.__spoken.length)) === 1, '"Spela igen" läser meningen på begäran');
    await ctx.close();
  } finally {
    ok(errors.length === 0, 'inga skriptfel i webbläsaren' + (errors.length ? ': ' + errors.join(' | ') : ''));
    await browser.close();
    children.forEach((c) => c.kill());
  }
  console.log(failures ? `\n${failures} fel` : '\nAlla kontroller gick bra');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); children.forEach((c) => c.kill()); process.exit(1); });
