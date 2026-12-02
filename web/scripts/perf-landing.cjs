// Mäter landningssidans laddning: CDP med 4x CPU-strypning och Slow 4G (1,6 Mbit/s ned, 150 ms), kall cache, median av 5.
// Mått: FCP, LCP, CLS (till och med lastning + 1 s), antal begäranden och överförda bytes (okomprimerade; vite preview gzippar inte).
// Kräver ett byggt bundle:  npm run build  &&  node scripts/perf-landing.cjs [sökväg=/] [bredd=390]
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const root = path.resolve(__dirname, '..');
const PORT = 4531;
const route = process.argv[2] || '/';
const width = Number(process.argv[3] || 390);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

(async () => {
  const srv = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort', '--bypass-lock'], { cwd: root, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/`)).ok) break; } catch { /* ej uppe */ } await sleep(150); }
  const browser = await chromium.launch();
  const runs = [];
  for (let i = 0; i < 5; i++) {
    const ctx = await browser.newContext({ ...(width < 500 ? devices['iPhone 15'] : { viewport: { width, height: 900 } }), serviceWorkers: 'block', colorScheme: 'dark' });
    const p = await ctx.newPage();
    const cdp = await ctx.newCDPSession(p);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    let bytes = 0, n = 0, js = 0, css = 0, font = 0;
    cdp.on('Network.loadingFinished', (e) => { bytes += e.encodedDataLength; n++; });
    cdp.on('Network.responseReceived', (e) => { e.response.url; });
    await p.addInitScript(() => {
      window.__m = { lcp: 0, fcp: 0, cls: 0 };
      new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__m.lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
      new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name === 'first-contentful-paint') window.__m.fcp = e.startTime; }).observe({ type: 'paint', buffered: true });
      new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__m.cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
    });
    await p.goto(`http://127.0.0.1:${PORT}${route}`, { waitUntil: 'load' });
    await p.waitForSelector(route === '/' ? '[data-testid=landing]' : 'form', { timeout: 60000 });
    await sleep(1500);
    const m = await p.evaluate(() => window.__m);
    runs.push({ ...m, bytes, n });
    await ctx.close();
  }
  await browser.close();
  srv.kill();
  const f = (k) => median(runs.map((r) => r[k]));
  console.log(JSON.stringify({ route, width, runs: runs.map((r) => ({ fcp: Math.round(r.fcp), lcp: Math.round(r.lcp), cls: +r.cls.toFixed(4) })), median: { fcp_ms: Math.round(f('fcp')), lcp_ms: Math.round(f('lcp')), cls: +f('cls').toFixed(4), kB: Math.round(f('bytes') / 1024), requests: f('n') } }));
})();
