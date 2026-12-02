// Hittar oanvända CSS-regler genom att korsreferera klassnamn i src/**/*.css mot src/**/*.{ts,tsx} och index.html.
//   node scripts/css-unused.mjs            skriver rapport (ingen ändring)
//   node scripts/css-unused.mjs --write    tar bort döda regler ur css-filerna (en regel tas bara bort när ALLA dess selektorer är döda)
// Konservativt: en klass räknas som använd om dess namn förekommer som ord någonstans i källkoden (även i strängar och mallar), och
// dynamiska klassnamn (`chip-${x}`, 'tone-' + x) skyddar alla klasser med samma prefix. @keyframes tas bort bara om inget annat nämner namnet.
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('../', import.meta.url).pathname;
const src = join(root, 'src');
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
const files = walk(src);
const cssFiles = files.filter((f) => f.endsWith('.css'));
const codeFiles = files.filter((f) => /\.(tsx?|json)$/.test(f) && !/\.test\.ts$/.test(f));
// Kommentarer räknas inte som användning (annars skyddar en kommentar om en gammal klass klassen för alltid).
const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[\s;{}),])\/\/[^\n]*/g, '$1');
const code = codeFiles.map((f) => stripJs(readFileSync(f, 'utf8'))).join('\n') + '\n' + readFileSync(join(root, 'index.html'), 'utf8').replace(/<!--[\s\S]*?-->/g, ' ');
// Testfilerna räknas inte som användning (de kan nämna gamla klasser i negativa prov), men e2e-skripten gör det inte heller.
const words = new Set(code.match(/[A-Za-z_][\w-]*/g));
// Dynamiska prefix: allt som slutar med '-' eller '_' direkt före ${ eller ' + eller citattecken-slut.
const prefixes = new Set();
for (const m of code.matchAll(/([A-Za-z][\w-]*[-_])(?:\$\{|['"`]\s*\+)/g)) prefixes.add(m[1]);
// Mallar i className-rader: `keyrow k${n}` skyddar alla klasser som börjar på "k" (grovt men säkert).
for (const line of code.split('\n')) if (/className|\bcls\b|classList/.test(line)) for (const m of line.matchAll(/([A-Za-z][\w-]*)\$\{/g)) prefixes.add(m[1]);
// Klasser som byggs av ord som delas upp (join, split) skyddas via ordlistan ovan. Utöver det: klassnamn som sätts via classList/className i css-in-ts.

const isLive = (cls) => words.has(cls) || [...prefixes].some((p) => cls.startsWith(p));

/** Delar en css-text i toppnivåblock: { head, body|null, text }. Hanterar kommentarer, strängar och nästlade { }. */
function parse(text) {
  const out = [];
  let i = 0;
  const n = text.length;
  while (i < n) {
    const start = i;
    let depth = 0, head = '', bodyStart = -1;
    // läs fram till { eller ; på toppnivå
    while (i < n) {
      const c = text[i];
      if (c === '/' && text[i + 1] === '*') { const e = text.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
      if (c === '"' || c === "'") { const q = c; i++; while (i < n && text[i] !== q) { if (text[i] === '\\') i++; i++; } i++; continue; }
      if (c === '{') { bodyStart = i; break; }
      if (c === ';') { i++; break; }
      i++;
    }
    if (bodyStart < 0) { out.push({ text: text.slice(start, i), head: text.slice(start, i), body: null }); continue; }
    head = text.slice(start, bodyStart);
    depth = 0;
    let j = bodyStart;
    while (j < n) {
      const c = text[j];
      if (c === '/' && text[j + 1] === '*') { const e = text.indexOf('*/', j + 2); j = e < 0 ? n : e + 2; continue; }
      if (c === '"' || c === "'") { const q = c; j++; while (j < n && text[j] !== q) { if (text[j] === '\\') j++; j++; } j++; continue; }
      if (c === '{') depth++;
      if (c === '}') { depth--; if (depth === 0) { j++; break; } }
      j++;
    }
    out.push({ text: text.slice(start, j), head, body: text.slice(bodyStart + 1, j - 1) });
    i = j;
  }
  return out;
}

const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
function splitSelectors(head) {
  const h = stripComments(head).trim();
  const parts = []; let depth = 0, cur = '';
  for (const c of h) { if (c === '(' || c === '[') depth++; if (c === ')' || c === ']') depth--; if (c === ',' && depth === 0) { parts.push(cur.trim()); cur = ''; } else cur += c; }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}
const classesOf = (sel) => [...sel.replace(/\[[^\]]*\]/g, '').replace(/::?[\w-]+(\([^)]*\))?/g, (m) => (m.startsWith(':not(') || m.startsWith(':is(') || m.startsWith(':where(') || m.startsWith(':has(') ? m : '')).matchAll(/\.(-?[A-Za-z_][\w-]*)/g)].map((m) => m[1]);

const dead = [];
let removedBytes = 0;
const keyframesUsed = (name, allCss) => new RegExp(`animation(-name)?\\s*:[^;}]*\\b${name}\\b`).test(allCss);
const allCssText = cssFiles.map((f) => readFileSync(f, 'utf8')).join('\n');

function process(text, file, ctx) {
  const blocks = parse(text);
  let out = '';
  for (const b of blocks) {
    if (b.body === null) { out += b.text; continue; }
    const head = stripComments(b.head).trim();
    if (head.startsWith('@media') || head.startsWith('@supports') || head.startsWith('@layer') || head.startsWith('@container')) {
      const inner = process(b.body, file, head);
      if (!stripComments(inner).trim()) { dead.push({ file, sel: head + ' { … }', why: 'tomt block' }); removedBytes += b.text.length; continue; }
      out += b.text.slice(0, b.text.indexOf('{') + 1) + inner + '}';
    } else if (head.startsWith('@keyframes')) {
      const name = head.split(/\s+/)[1];
      if (!keyframesUsed(name, allCssText) && !words.has(name)) { dead.push({ file, sel: head, why: 'keyframes utan användning' }); removedBytes += b.text.length; continue; }
      out += b.text;
    } else if (head.startsWith('@')) {
      out += b.text;
    } else {
      const sels = splitSelectors(b.head);
      const verdicts = sels.map((s) => { const cs = classesOf(s); const d = cs.filter((c) => !isLive(c)); return { s, dead: d.length > 0, d }; });
      if (verdicts.length && verdicts.every((v) => v.dead)) {
        dead.push({ file, sel: sels.join(', ').slice(0, 140), why: 'död klass: ' + [...new Set(verdicts.flatMap((v) => v.d))].join(' '), ctx });
        removedBytes += b.text.length;
        continue;
      }
      if (verdicts.some((v) => v.dead)) {
        // Blandad lista: ta bara bort de döda selektorerna ur listan.
        const keep = verdicts.filter((v) => !v.dead).map((v) => v.s);
        dead.push({ file, sel: verdicts.filter((v) => v.dead).map((v) => v.s).join(', ').slice(0, 140), why: 'död selektor i lista (resten behålls)' });
        const lead = b.text.match(/^\s*/)[0];
        out += `${lead}${keep.join(',\n')} {${b.body}}`;
        removedBytes += b.text.length - (lead.length + keep.join(',\n').length + b.body.length + 3);
        continue;
      }
      out += b.text;
    }
  }
  return out;
}

const write = process_argv_has('--write');
function process_argv_has(f) { return globalThis.process.argv.includes(f); }
for (const f of cssFiles) {
  const text = readFileSync(f, 'utf8');
  const before = dead.length;
  const next = process(text, relative(root, f), '');
  const cleaned = next.replace(/\n{3,}/g, '\n\n');
  if (write && cleaned !== text) writeFileSync(f, cleaned);
  console.log(`${relative(root, f)}: ${dead.length - before} döda regler, ${text.length} -> ${cleaned.length} byte`);
}
if (!write || globalThis.process.argv.includes('--list')) for (const d of dead) console.log(`  ${d.file}: ${d.sel}   [${d.why}]`);
console.log(`Totalt ${dead.length} regler, ca ${(removedBytes / 1024).toFixed(1)} kB${write ? ' (borttaget)' : ' (rapport, inget ändrat)'}`);
