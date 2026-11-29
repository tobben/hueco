const { chromium } = require('playwright');
const path = require('path');
const out = path.resolve(__dirname, '../docs/screens');
const BASE = 'http://127.0.0.1:4173';
(async () => {
  const b = await chromium.launch();
  async function ctx(theme) {
    const c = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block', colorScheme: 'dark' });
    await c.addInitScript((t) => localStorage.setItem('hueco.settings', JSON.stringify({ name: 'Tobias', theme: t, accent: '#F2B544', mode: 'choice' })), theme);
    return c;
  }
  const shot = (p, n) => p.screenshot({ path: `${out}/${n}.png` });
  for (const theme of ['dark', 'light']) {
    const suffix = theme === 'dark' ? '' : '-ljus';
    const c = await ctx(theme);
    const p = await c.newPage();
    p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
    p.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text()); });
    await p.goto(BASE + '/'); await p.waitForSelector('text=Inlärda ord'); await p.waitForTimeout(500);
    await shot(p, `01-hem${suffix}`);
    if (theme === 'dark') {
      await p.goto(BASE + '/runda/choice'); await p.waitForSelector('.option'); await shot(p, '02-flerval');
      await p.goto(BASE + '/runda/type'); await p.waitForSelector('#answer'); await p.fill('#answer', 'esta'); await shot(p, '03-skriv');
      await p.goto(BASE + '/runda/listen'); await p.waitForSelector('#heard'); await shot(p, '04-lyssna');
    }
    // feedback via skriv med nästan-rätt svar
    await p.goto(BASE + '/runda/type'); await p.waitForSelector('#answer');
    await p.fill('#answer', 'vive'); await p.press('#answer', 'Enter');
    await p.waitForSelector('.banner'); await p.waitForTimeout(500);
    await shot(p, `05-efter-svaret${suffix}`);
    if (theme === 'dark') {
      await p.goto(BASE + '/statistik'); await p.waitForSelector('.bars'); await shot(p, '06-statistik');
      await p.goto(BASE + '/samlingar'); await p.waitForSelector('.card'); await shot(p, '07-samlingar');
      await p.goto(BASE + '/installningar'); await p.waitForSelector('#base'); await p.waitForTimeout(400); await shot(p, '08-installningar');
    }
    await c.close();
  }
  await b.close();
})();
