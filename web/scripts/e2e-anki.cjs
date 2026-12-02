// Helhetstest i riktig Chromium (mot mocken) för Export till Anki (E2-10): välj omfång, ladda ner (Playwright `download`), läs filen och
// kontrollera filhuvud, kortrader och attribution, samt felfallen (429 "Vänta en minut", tomt omfång) och tillgängligheten (rubrik,
// etiketter, tryckytor, ingen horisontell scroll på 320 px, mörkt och ljust). Startar själv ett mock-/preview-par (portar 5330/4330).
// Kräver ett byggt bundle:  npm run build  &&  node scripts/e2e-anki.cjs
// Kan inte visa att Anki läser filen: det bevisas i backendtestet AnkiCompatibilityTests (Ankis eget importbibliotek).
const { chromium } = require('playwright');
const { openSections } = require('./settings-helper.cjs');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MOCK = 5330, WEB = 4330;
const base = `http://127.0.0.1:${WEB}`;
const PW = 'ett-langt-losenord';

const children = [];
function start(args, env) { const c = spawn(process.execPath, args, { cwd: root, env: { ...process.env, ...env }, stdio: 'ignore' }); children.push(c); }
async function waitFor(url, ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { if ((await fetch(url)).status < 500) return; } catch { /* inte uppe än */ } await sleep(150); }
  throw new Error(`startade inte: ${url}`);
}
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'OK  ' : 'FEL '} ${msg}`); if (!cond) failures++; };
let uid = 0;

(async () => {
  start(['dev-mock/server.mjs'], { PORT: String(MOCK), MOCK_PUBLIC_URL: base });
  start(['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(WEB), '--strictPort', '--bypass-lock'], { API_TARGET: `http://127.0.0.1:${MOCK}` });
  await Promise.all([waitFor(`http://127.0.0.1:${MOCK}/healthz`), waitFor(base)]);

  const browser = await chromium.launch();
  const errors = [];
  const advance = (ms) => fetch(`http://127.0.0.1:${MOCK}/__mock/advance`, { method: 'POST', body: JSON.stringify({ ms }) });

  async function newPage({ w = 390, h = 844, theme = 'dark' } = {}) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, serviceWorkers: 'block', colorScheme: theme, acceptDownloads: true });
    await ctx.addInitScript(([t]) => { if (!localStorage.getItem('hueco.settings')) localStorage.setItem('hueco.settings', JSON.stringify({ theme: t, sound: false })); }, [theme]);
    ctx.setDefaultTimeout(8000);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    // 4xx är väntade här (429 och 404 är själva testfallen); 5xx och skriptfel är alltid fel.
    p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
    p.on('response', (r) => { if (r.status() >= 500) errors.push(`5xx: ${r.status()} ${r.url()}`); });
    return { ctx, p };
  }
  async function register(p) {
    const email = `anki${++uid}-${Date.now()}@example.com`;
    await p.goto(base + '/logga-in');
    await p.getByRole('tab', { name: 'Skapa konto' }).click();
    await p.getByLabel('Visningsnamn').fill('Anki');
    await p.getByLabel('E-postadress').fill(email);
    await p.getByLabel('Lösenord').fill(PW);
    await p.getByRole('button', { name: 'Skapa konto' }).click();
    await p.waitForSelector('text=Starta runda');
  }
  const section = (p) => p.getByTestId('anki-export');
  async function openSettings(p) {
    await p.goto(base + '/installningar');
    await openSections(p, 'data');
    await section(p).waitFor();
  }
  /** Klickar på nedladdningsknappen och ger det som hamnade i filen. */
  async function download(p) {
    const [dl] = await Promise.all([p.waitForEvent('download'), section(p).getByRole('button', { name: 'Ladda ner Anki-fil' }).click()]);
    const text = fs.readFileSync(await dl.path(), 'utf8');
    return { name: dl.suggestedFilename(), text, lines: text.split('\n').filter(Boolean) };
  }
  const alertText = async (p) => { await section(p).getByRole('alert').waitFor(); return (await section(p).getByRole('alert').innerText()).replace(/\s+/g, ' '); };
  const pick = (p, label) => section(p).getByRole('radio', { name: new RegExp(`^${label}`) }).check();

  // ================================================================ 1) flödet, 390 px mörkt
  {
    const { ctx, p } = await newPage();
    await register(p);
    await openSettings(p);

    ok(await p.getByRole('heading', { level: 3, name: 'Exportera till Anki', exact: true }).count() === 1, 'Avsnittet "Exportera till Anki" är en h3 under h2 Mina data');
    ok(/Anki planerar repetitionerna själv; det du lärt dig i Hueco räknas inte över/.test(await section(p).innerText()), 'Texten om att Anki planerar själv och att inlärningen inte räknas över finns');
    const steps = await section(p).innerText();
    ok(/Arkiv, Importera/.test(steps) && /Cloze/.test(steps) && /Hueco/.test(steps) && /Tatoeba, CC BY 2\.0 FR/.test(steps), 'Importstegen och källhänvisningen finns i avsnittet');
    const radios = await section(p).getByRole('radio').allInnerTexts();
    ok(radios.length === 4, `Fyra omfång som radioknappar med etikett (${radios.length})`);
    ok(await section(p).getByRole('group', { name: /Vilka kort\?/ }).count() === 1, 'Radioknapparna ligger i en grupp med rubriken "Vilka kort?"');
    ok(await section(p).getByRole('checkbox', { name: /Lägg till taggar/ }).isChecked(), 'Taggar är påslagna som standard');
    ok(await section(p).getByLabel('Samling', { exact: true }).count() === 0, 'Samlingsvalet visas inte förrän omfånget är samling');

    // seen: de sex korten i mockens startläge, med taggar
    await pick(p, 'Alla kort jag övat');
    const seen = await download(p);
    ok(/^hueco-anki-\d{4}-\d{2}-\d{2}\.txt$/.test(seen.name), `Filnamnet är hueco-anki-<datum>.txt (${seen.name})`);
    ok(seen.lines.slice(0, 6).join('|') === '#separator:tab|#html:true|#guid column:1|#notetype:Cloze|#deck:Hueco|#tags column:4', 'Filhuvudet följer Ankis format (separator, html, guid, notetyp, lek, taggkolumn)');
    const rows = seen.lines.slice(6);
    ok(rows.length === 6, `Sex kortrader för sex övade kort (${rows.length})`);
    ok(rows.every((r) => /^hueco:\d+\t[^\t]*\{\{c1::[^}]+\}\}[^\t]*\t/.test(r)), 'Varje rad har GUID, text med lucka {{c1::…}} och en andra kolumn');
    ok(rows.every((r) => r.includes('Tatoeba, <a href=""https://creativecommons.org/licenses/by/2.0/fr/"">CC BY 2.0 FR</a>') && /es: \S+ · en: \S+/.test(r)), 'Attributionen (källa, licens, båda författarna) finns på varje rad');
    ok(rows.every((r) => /\thueco::top-\d+ pos::\w+ mastery::\d+$/.test(r)), 'Taggarna (samling, ordklass, nivå) sitter sist på varje rad');
    ok(rows.some((r) => r.includes('{{c1::está}}') || r.includes('{{c1::quiero}}')), 'Ordet i luckan står exakt som i meningen');
    ok(await section(p).getByRole('status').innerText().then((t) => /Klart: 6 kort sparade som hueco-anki-/.test(t)), 'Bekräftelsen säger hur många kort och vilken fil');

    // direkt igen: exportgränsen ger 429 med begripligt fel
    await section(p).getByRole('button', { name: 'Ladda ner Anki-fil' }).click();
    const t429 = await alertText(p);
    ok(/Vänta/.test(t429) && /minut/.test(t429), `429 ger "Vänta en minut…" (${t429})`);
    ok(await section(p).getByRole('status').count() === 0, 'Ingen framgångsrad visas samtidigt som felet');

    // inlärda: ingen i mockens startläge (stabilitet < 60) -> tomt omfång
    await advance(61000);
    await pick(p, 'Inlärda ord');
    await section(p).getByRole('button', { name: 'Ladda ner Anki-fil' }).click();
    ok(await alertText(p) === 'Inga kort att exportera.', 'Tomt omfång ger "Inga kort att exportera."');

    // svåra ord
    await pick(p, 'Svåra ord');
    const hard = await download(p);
    ok(hard.lines.length > 6 && hard.lines[0] === '#separator:tab', `Svåra ord ger en fil (${hard.lines.length - 6} rader)`);

    // samling utan taggar
    await advance(61000);
    await pick(p, 'En hel samling');
    const sel = section(p).getByLabel('Samling', { exact: true });
    ok(await sel.count() === 1, 'Samlingsvalet visas när omfånget är samling');
    await sel.selectOption({ label: 'Topp 2 000 ord' });
    await section(p).getByRole('checkbox', { name: /Lägg till taggar/ }).uncheck();
    const coll = await download(p);
    ok(!coll.text.includes('#tags column') && coll.lines.length > 5, 'Utan taggar finns ingen taggkolumn i huvudet');
    ok(coll.lines.slice(5).every((r) => r.split('\t').length === 3), 'Samlingens rader har bara GUID, text och baksida (tre kolumner)');
    ok(coll.lines.slice(5).length >= 5 && !coll.lines.slice(5).some((r) => /^hueco:[1-6]\t/.test(r)), `Samlingen Topp 2 000 har alla sina meningar, även ej övade (${coll.lines.length - 5} rader)`);
    ok(coll.lines.slice(5).every((r) => r.includes('CC BY 2.0 FR')), 'Attribution på varje rad i samlingen också');
    await ctx.close();
  }

  // ================================================================ 2) tillgänglighet och layout: 320 px, mörkt och ljust
  for (const theme of ['dark', 'light']) {
    const { ctx, p } = await newPage({ w: 320, h: 640, theme });
    await register(p);
    await openSettings(p);
    await pick(p, 'En hel samling');
    await section(p).scrollIntoViewIfNeeded();
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `320 px ${theme}: ingen horisontell scroll`);
    const sizes = await section(p).evaluate((el) => {
      const h = (e) => Math.round(e.getBoundingClientRect().height);
      return {
        button: h([...el.querySelectorAll('button.sr-btn')].find((b) => /Ladda ner/.test(b.textContent))),
        rows: [...el.querySelectorAll('label.sr-choice')].map(h),
        select: h(el.querySelector('select'))
      };
    });
    ok(sizes.button >= 44, `320 px ${theme}: knappen är ${sizes.button} px hög (minst 44)`);
    ok(sizes.rows.every((x) => x >= 44), `320 px ${theme}: alla alternativrader är minst 44 px höga (${sizes.rows.join(', ')})`);
    ok(sizes.select >= 44, `320 px ${theme}: samlingsvalet är ${sizes.select} px högt`);
    const contrast = await section(p).evaluate((el) => {
      const parse = (c) => c.match(/[\d.]+/g).slice(0, 3).map(Number);
      const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const ratio = (x, y) => { const [hi, lo] = [lum(x), lum(y)].sort((u, v) => v - u); return (hi + 0.05) / (lo + 0.05); };
      const bg = parse(getComputedStyle(document.body).backgroundColor);
      const hint = el.querySelector('.muted, .hint, .sr-note');
      return { hint: ratio(parse(getComputedStyle(hint).color), bg), text: ratio(parse(getComputedStyle(el.querySelector('p, .sr-note')).color), bg) };
    });
    ok(contrast.hint >= 4.5 && contrast.text >= 4.5, `${theme}: texten har kontrast ${contrast.text.toFixed(1)}:1 och förklaringen ${contrast.hint.toFixed(1)}:1 (minst 4,5)`);

    // tangentbord: radioknappen går att nå och ändra med piltangent, och fokus syns
    await section(p).getByRole('radio', { name: /^Inlärda ord/ }).focus();
    await p.keyboard.press('ArrowDown');
    ok(await section(p).getByRole('radio', { name: /^Alla kort jag övat/ }).isChecked(), `${theme}: piltangent byter omfång`);
    const focus = await p.evaluate(() => { const s = getComputedStyle(document.activeElement); return { outline: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0, shadow: s.boxShadow !== 'none', onRadio: document.activeElement.type === 'radio' }; });
    ok(focus.onRadio && (focus.outline || focus.shadow), `${theme}: fokus på radioknappen syns (ram eller skugga)`);
    await ctx.close();
  }

  // ================================================================ 3) fel under nedladdningen blockerar inte sidan
  {
    const { ctx, p } = await newPage();
    await register(p);
    await openSettings(p);
    await pick(p, 'Alla kort jag övat');
    await ctx.setOffline(true);
    await section(p).getByRole('button', { name: 'Ladda ner Anki-fil' }).click();
    ok(/kräver nät/.test(await alertText(p)), 'Offline ger ett begripligt nätverksfel');
    ok(await section(p).getByRole('button', { name: 'Ladda ner Anki-fil' }).isEnabled(), 'Knappen är åter aktiv efter felet');
    await ctx.setOffline(false);
    await ctx.close();
  }

  ok(errors.length === 0, `Inga konsolfel eller 5xx (${errors.join(' | ')})`);
  await browser.close();
  for (const c of children) c.kill();
  console.log(failures ? `\n${failures} misslyckade kontroller` : '\nAlla kontroller gick bra');
  process.exit(failures ? 1 : 0);
})().catch(async (e) => {
  console.error('KRASCH:', e.message);
  for (const c of children) c.kill();
  process.exit(1);
});
