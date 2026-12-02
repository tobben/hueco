// Egna tillgänglighetskontroller (ingen axe-core: inga nya paket). Körs i sidan via page.evaluate(auditDom) och returnerar en lista med fel.
// Täcker de vanligaste reglerna: bilder utan alt, knappar/länkar utan namn, fält utan etikett, dubbla id, rubriknivåhopp och antal h1,
// tabindex > 0, aria-hidden som innehåller fokuserbara element, landmärken, aria-referenser som pekar på inget, språk på html,
// samt tryckytor (minst 44 px för knappar och fristående länkar; löpande länkar i text undantas).
// Sidans trädmodell är inte VoiceOvers: detta fångar strukturfel, inte hur det låter.
function auditDom({ minTarget = 44 } = {}) {
  const out = [];
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
  };
  const desc = (el) => `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''}${el.getAttribute('data-testid') ? `[data-testid=${el.getAttribute('data-testid')}]` : ''}`;
  const text = (el) => (el.textContent || '').replace(/\s+/g, ' ').trim();
  const byId = (id) => document.getElementById(id);
  const nameOf = (el) => {
    const lb = el.getAttribute('aria-labelledby');
    if (lb) { const t = lb.split(/\s+/).map((i) => byId(i)).filter(Boolean).map((e) => text(e)).join(' ').trim(); if (t) return t; }
    const al = el.getAttribute('aria-label');
    if (al && al.trim()) return al.trim();
    if (el.tagName === 'INPUT' && ['button', 'submit', 'reset'].includes(el.type) && el.value) return el.value;
    if (el.labels && el.labels.length) { const t = [...el.labels].map(text).join(' ').trim(); if (t) return t; }
    const t = text(el);
    if (t) return t;
    const img = el.querySelector('img[alt]:not([alt=""]), [role=img][aria-label], svg[aria-label], svg title');
    if (img) return (img.getAttribute('alt') || img.getAttribute('aria-label') || text(img)).trim();
    return (el.getAttribute('title') || '').trim();
  };

  // 1) bilder utan alt, role=img utan namn
  document.querySelectorAll('img:not([alt])').forEach((e) => out.push(`img utan alt: ${desc(e)}`));
  document.querySelectorAll('[role=img]').forEach((e) => { if (!nameOf(e) && e.getAttribute('aria-hidden') !== 'true') out.push(`role=img utan namn: ${desc(e)}`); });
  document.querySelectorAll('svg').forEach((e) => {
    // Dekorativa svg ska vara aria-hidden (eller ligga i något som är det / har eget namn); svg som är ensam innehåll i en knapp utan namn fångas av regel 2.
    if (e.closest('[aria-hidden=true]') || e.getAttribute('role') === 'img' || e.getAttribute('aria-hidden') === 'true') return;
    const parent = e.closest('button, a, [role=button]');
    if (parent && text(parent)) return;                  // namnet kommer från texten; svg:n läses ändå inte upp (inga barn med text)
    if (parent) return;                                   // regel 2 granskar namnet
    if (e.getAttribute('aria-label') || e.querySelector('title')) return;
    out.push(`svg som varken är aria-hidden eller har namn: ${desc(e)}`);
  });

  // 2) knappar, länkar och roller utan namn
  document.querySelectorAll('button, a[href], [role=button], [role=link], [role=tab], [role=menuitem], [role=switch], [role=checkbox], [role=radio], summary').forEach((e) => {
    if (!vis(e) || e.closest('[aria-hidden=true]')) return;
    if (!nameOf(e)) out.push(`${e.tagName.toLowerCase()} utan tillgängligt namn: ${desc(e)}`);
  });

  // 3) fält utan etikett
  document.querySelectorAll('input, select, textarea').forEach((e) => {
    if (e.type === 'hidden' || !vis(e) || e.closest('[aria-hidden=true]')) return;
    if (!nameOf(e) && !e.getAttribute('title')) out.push(`fält utan etikett: ${desc(e)} (${e.type || e.tagName})`);
  });

  // 4) dubbla id
  const seen = new Map();
  document.querySelectorAll('[id]').forEach((e) => seen.set(e.id, (seen.get(e.id) ?? 0) + 1));
  for (const [id, n] of seen) if (n > 1) out.push(`dubbelt id "${id}" (${n} st)`);

  // 5) rubriker: exakt en h1 och inga nivåhopp nedåt (h1 -> h3)
  const hs = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6,[role=heading]')].filter((h) => vis(h) && !h.closest('[aria-hidden=true]'));
  const lv = (h) => (h.getAttribute('aria-level') ? +h.getAttribute('aria-level') : h.tagName.startsWith('H') ? +h.tagName[1] : 2);
  const h1s = hs.filter((h) => lv(h) === 1).length;
  if (h1s !== 1) out.push(`${h1s} h1 på sidan (ska vara exakt en)`);
  let prev = 0;
  for (const h of hs) { const l = lv(h); if (prev && l > prev + 1) out.push(`rubrikhopp h${prev} -> h${l}: "${text(h).slice(0, 40)}"`); if (!prev && l > 1 && h1s === 0) { /* rapporteras redan som saknad h1 */ } prev = l; }

  // 6) tabindex > 0
  document.querySelectorAll('[tabindex]').forEach((e) => { if (+e.getAttribute('tabindex') > 0) out.push(`tabindex>0: ${desc(e)}`); });

  // 7) aria-hidden med fokuserbart innehåll
  const FOC = 'a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"]), [contenteditable=true]';
  document.querySelectorAll('[aria-hidden=true]').forEach((h) => {
    if (h.hasAttribute('inert') || h.closest('[inert]')) return;
    const f = [h, ...h.querySelectorAll(FOC)].filter((e) => e.matches(FOC) && !e.disabled && vis(e));
    if (f.length) out.push(`aria-hidden med fokuserbart: ${desc(h)} innehåller ${desc(f[0])}`);
  });

  // 8) landmärken: exakt en main; nav och andra upprepade landmärken har etikett
  const mains = [...document.querySelectorAll('main, [role=main]')].filter(vis);
  if (mains.length !== 1) out.push(`${mains.length} main-landmärken (ska vara exakt ett)`);
  const navs = [...document.querySelectorAll('nav, [role=navigation]')].filter(vis);
  if (navs.length > 1) navs.forEach((n) => { if (!n.getAttribute('aria-label') && !n.getAttribute('aria-labelledby')) out.push(`nav utan etikett bland flera: ${desc(n)}`); });

  // 9) aria-referenser som pekar ut i intet
  document.querySelectorAll('[aria-labelledby],[aria-describedby],[aria-controls]').forEach((e) => {
    for (const a of ['aria-labelledby', 'aria-describedby', 'aria-controls']) {
      const v = e.getAttribute(a); if (!v) continue;
      for (const id of v.split(/\s+/)) if (!byId(id) && !(a === 'aria-controls' && e.getAttribute('aria-expanded') === 'false')) out.push(`${a}="${id}" pekar på inget element (${desc(e)})`);
    }
  });

  // 10) språk och titel
  if (!document.documentElement.getAttribute('lang')) out.push('html saknar lang');
  if (!document.title.trim()) out.push('sidan saknar titel');

  // 11) tryckytor: knappar och fristående länkar (inte länkar som ligger löpande i en text)
  document.querySelectorAll('button, [role=button], [role=tab], summary, a[href], input:not([type=hidden]), select').forEach((e) => {
    if (!vis(e) || e.closest('[aria-hidden=true]') || e.disabled) return;
    if (e.matches('a[href]')) { const inline = getComputedStyle(e).display === 'inline' && e.parentElement && text(e.parentElement).length > text(e).length + 8; if (inline) return; }
    if (e.type === 'checkbox' || e.type === 'radio') { const l = e.closest('label'); if (l) e = l; }
    const r = e.getBoundingClientRect();
    if (r.height < minTarget - 1 || r.width < minTarget - 1) out.push(`liten tryckyta ${Math.round(r.width)}×${Math.round(r.height)}: ${desc(e)} "${text(e).slice(0, 24)}"`);
  });

  // 12) horisontell scroll
  if (document.documentElement.scrollWidth > innerWidth + 1) out.push(`horisontell scroll (${document.documentElement.scrollWidth} > ${innerWidth})`);
  return out;
}
module.exports = { auditDom };
