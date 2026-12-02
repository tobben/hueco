// Varumärkets ritade delar (varv 4A): app-ikonen, favicon, ordmärket, startskärmen, laddningsbilden och OG-bilden som ren SVG/HTML.
// Allt ritas ur banorna i src/ui/brandGlyphs.json (Source Serif 4), alltså utan typsnitt och utan externa resurser.
// Används av scripts/make-brand-assets.cjs (rasterisering) och av src/ui/brand.test.ts (vakt för färgerna).
// Identitet: "papel y azafrán". Luckan (hueco) är signaturen: ett tomt fält i saffran med en understrykning som fylls.
const path = require('path');
const G = require(path.resolve(__dirname, '../src/ui/brandGlyphs.json'));

const C = {
  inkBg: '#111315',      // = --bg mörkt (theme-color)
  paperBg: '#FAF8F4',    // = --bg ljust
  text: '#EDEAE4',
  textLight: '#1A1C1F',
  saffron: '#F2B544',    // = --accent
  saffronLight: '#E3A12A', // saffranen på pappersbakgrund (en nyans djupare, 2:1 mot papper: räcker för en bild, inte för text)
  onSaffron: '#1A1408',  // = --on-accent
  warmInk: '#17120A',
  windowTint: 'rgba(255,247,226,0.62)'
};

// ------------------------------------------------------------------------------------------------ ordmärket
/** Ordmärket "hueco_" som SVG-element (utan <svg>-ram). `fg` = bokstäver, `gap` = understrecket, `gapOpacity` 0..1 (startskärmen ritar spåret ofyllt). */
function wordmarkInner({ fg, gap, gapOpacity = 1, gapClass = '', fgClass = '' }) {
  const b = G.mark.bar;
  return `<path${fgClass ? ` class="${fgClass}"` : ''} fill="${fg}" d="${G.mark.d}"/><rect${gapClass ? ` class="${gapClass}"` : ''} x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="${b.h / 2}" fill="${gap}"${gapOpacity < 1 ? ` fill-opacity="${gapOpacity}"` : ''}/>`;
}
const markView = () => G.mark.view.join(' ');
const markRatio = () => G.mark.view[2] / G.mark.view[3];
function wordmarkSvg(o, attrs = '') {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${markView()}" ${attrs}>${wordmarkInner(o)}</svg>`;
}

// ------------------------------------------------------------------------------------------------ ikonen
const VARIANTS = {
  // Primär: saffranfält, bläck-h, ett ljust "papper" där luckan är och en bläckstreck under. Syns på både ljus och mörk hemskärm.
  saffron: { bg: ['#F8C763', '#EAA42D'], h: C.warmInk, win: C.windowTint, bar: C.warmInk },
  // Mörk: bläck, krämvitt h, saffran i luckan.
  dark: { bg: ['#1E2125', '#0E1012'], h: C.text, win: 'rgba(242,181,68,0.26)', bar: C.saffron },
  // Ljus: papper, bläck-h, saffran i luckan.
  light: { bg: ['#FFFDF9', '#F2EEE6'], h: C.textLight, win: 'rgba(227,161,42,0.22)', bar: C.saffronLight },
  // Monokrom (Android 13 tematiserad ikon): enfärgad, resten alfa.
  mono: { bg: null, h: '#000', win: 'rgba(0,0,0,0.38)', bar: '#000' }
};

/**
 * App-ikonen på en 512 × 512-yta. `radius` 0 = heltäckande (apple-touch-icon och maskable: operativsystemet maskar själv).
 * `scale` krymper motivet runt mitten (maskable: allt viktigt inom den säkra cirkeln, 80 % av bredden).
 */
function iconSvg(variant = 'saffron', { radius = 112, scale = 1, size, id = 'hg' } = {}) {
  const v = VARIANTS[variant];
  const h = G.h;
  const s = 0.465, gap = 22, slotW = 140, bar = 42;
  const hw = (h.bounds[2] - h.bounds[0]) * s;
  const total = hw + gap + slotW;
  const x0 = (512 - total) / 2;
  const base = 256 + (736 * s) / 2 - 20;
  const hx = x0 - h.bounds[0] * s;
  const sx = x0 + hw + gap;
  const xh = h.xHeight * s;
  const r = 26;
  const win = `M${sx} ${base - 4}V${base - xh + r}Q${sx} ${base - xh} ${sx + r} ${base - xh}H${sx + slotW - r}Q${sx + slotW} ${base - xh} ${sx + slotW} ${base - xh + r}V${base - 4}Z`;
  const content = `<path d="${win}" fill="${v.win}"/><path transform="translate(${hx.toFixed(1)} ${base}) scale(${s})" d="${h.d}" fill="${v.h}"/><rect x="${sx}" y="${base - bar + 10}" width="${slotW}" height="${bar}" rx="${bar / 2}" fill="${v.bar}"/>`;
  const sz = size ? ` width="${size}" height="${size}"` : '';
  const bgRect = v.bg
    ? `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${v.bg[0]}"/><stop offset="1" stop-color="${v.bg[1]}"/></linearGradient></defs><rect width="512" height="512"${radius ? ` rx="${radius}"` : ''} fill="url(#${id})"/>`
    : '';
  const g = scale === 1 ? content : `<g transform="translate(256 256) scale(${scale}) translate(-256 -256)">${content}</g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"${sz}>${bgRect}${g}</svg>`;
}

/**
 * Favicon (SVG): motivet förenklat för 16 px, utan "papper" i luckan: h och understreck, större. Följer webbläsarens färgschema:
 * mörkt flikfält får den mörka varianten med saffran, ljust den primära saffransytan.
 */
function faviconSvg() {
  const h = G.h;
  const s = 0.56;
  const hw = (h.bounds[2] - h.bounds[0]) * s;
  const slotW = 130, gap = 22, bar = 56;
  const total = hw + gap + slotW;
  const x0 = (512 - total) / 2;
  const base = 256 + (736 * s) / 2 - 20;
  const hx = x0 - h.bounds[0] * s;
  const sx = x0 + hw + gap;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><style>.f{fill:#17120A}.b{fill:#F8C763}@media (prefers-color-scheme:dark){.b{fill:#F2B544}}</style><rect class="b" width="512" height="512" rx="120"/><path class="f" transform="translate(${hx.toFixed(1)} ${base}) scale(${s})" d="${h.d}"/><rect class="f" x="${sx}" y="${base - bar + 12}" width="${slotW}" height="${bar}" rx="${bar / 2}"/></svg>`;
}

// ------------------------------------------------------------------------------------------------ startskärm och laddningsbild
const THEMES = {
  dark: { bg: C.inkBg, fg: C.text, gap: C.saffron, groove: 0.16 },
  light: { bg: C.paperBg, fg: C.textLight, gap: C.saffronLight, groove: 0.22 }
};
/** Ordmärkets bredd i CSS-px på startskärm och laddningsbild: samma regel på båda, så att övergången inte hoppar. */
const bootWidth = (cssW) => Math.min(Math.round(cssW * 0.52), 232);
/** Hur långt över skärmens mitt (i CSS-px) ordmärket ligger: optisk mitt är något ovanför geometrins. */
const bootLift = (cssH) => Math.round(cssH * 0.035);

/** Startskärmens HTML (rasteriseras av Chromium): ordmärket med ofyllt spår där luckan ska fyllas. */
function splashHtml(cssW, cssH, theme) {
  const t = THEMES[theme];
  const w = bootWidth(cssW);
  const h = Math.round(w / markRatio());
  return `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:${t.bg}}body{width:${cssW}px;height:${cssH}px;overflow:hidden;display:flex;align-items:center;justify-content:center}svg{display:block;width:${w}px;height:${h}px;margin-top:-${bootLift(cssH) * 2}px}</style>${wordmarkSvg({ fg: t.fg, gap: t.gap, gapOpacity: t.groove })}`;
}

/** Laddningsbilden i index.html (mellan markörerna boot:start/boot:end): HTML + CSS, inget skript. Matchar startskärmen pixel för pixel i viloläge. */
function bootBlock() {
  const dk = THEMES.dark, lt = THEMES.light;
  const b = G.mark.bar;
  const css = `html,body{margin:0;background:${dk.bg}}
.boot{position:fixed;inset:0;z-index:1;background:${dk.bg};display:flex;align-items:center;justify-content:center;pointer-events:none}
@media (prefers-color-scheme:light){html,body,.boot{background:${lt.bg}}}
.boot svg{display:block;width:min(52vw,232px);height:auto;aspect-ratio:${G.mark.view[2]}/${G.mark.view[3]};margin-top:-7vh;overflow:visible}
.boot .ink{fill:${dk.fg}}.boot .groove{fill:${dk.gap};fill-opacity:${dk.groove}}.boot .fill{fill:${dk.gap}}
@media (prefers-color-scheme:light){.boot .ink{fill:${lt.fg}}.boot .groove{fill:${lt.gap};fill-opacity:${lt.groove}}.boot .fill{fill:${lt.gap}}}
@media (prefers-reduced-motion:no-preference){
.boot .fill{transform-box:fill-box;transform-origin:left center;animation:boot-fill .8s cubic-bezier(.22,1,.36,1) .18s both,boot-breathe 2.4s ease-in-out 1.4s infinite}
@keyframes boot-fill{from{transform:scaleX(0)}to{transform:scaleX(1)}}
@keyframes boot-breathe{50%{opacity:.55}}}`;
  const svg = `<svg viewBox="${markView()}" aria-hidden="true" focusable="false"><path class="ink" d="${G.mark.d}"/><rect class="groove" x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="${b.h / 2}"/><rect class="fill" x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="${b.h / 2}"/></svg>`;
  return { css, svg };
}

// ------------------------------------------------------------------------------------------------ OG-bilden 1200 × 630
/** Delningsbilden: bläckfält, en spansk mening med luckan ifylld, ordmärket och en rad text. `fontCss` = @font-face för Source Serif 4 (fil-URL). */
function ogHtml(fontCss) {
  const w = 1200, h = 630;
  const mark = wordmarkSvg({ fg: C.text, gap: C.saffron }, 'width="208" style="display:block"');
  return `<!doctype html><meta charset="utf-8"><style>${fontCss}
html,body{margin:0}body{width:${w}px;height:${h}px;background:radial-gradient(900px 520px at 78% 8%, rgba(242,181,68,0.10), transparent 70%), ${C.inkBg};position:relative;overflow:hidden;font-family:'Source Serif 4',Georgia,serif;color:${C.text}}
.mark{position:absolute;left:84px;top:72px}
.s{position:absolute;left:84px;top:236px;font-size:112px;line-height:1.1;font-weight:440;letter-spacing:-0.015em;white-space:nowrap;font-optical-sizing:auto}
.gap{display:inline-block;position:relative;padding:0 22px 6px;margin:0 6px;border-radius:22px 22px 6px 6px;background:rgba(242,181,68,0.16);color:${C.saffron};font-weight:520}
.gap::after{content:'';position:absolute;left:0;right:0;bottom:0;height:11px;border-radius:6px;background:${C.saffron}}
.t{position:absolute;left:88px;top:442px;font-family:'Inter Variable',Inter,system-ui,sans-serif;font-size:34px;line-height:1.35;color:#B9BCC2;font-weight:450;letter-spacing:-0.005em}
.t b{color:${C.text};font-weight:600}
.rule{position:absolute;left:84px;right:84px;bottom:68px;height:2px;background:#23272C}
</style><div class="mark">${mark}</div><div class="s">Yo <span class="gap">hablo</span> español.</div><div class="t"><b>Träna spanska med luckmeningar.</b><br>Fyll i luckan, få svar direkt, repetera i rätt tid.</div><div class="rule"></div>`;
}

module.exports = { C, G, VARIANTS, THEMES, wordmarkInner, wordmarkSvg, markView, markRatio, iconSvg, faviconSvg, splashHtml, bootBlock, bootWidth, bootLift, ogHtml };
