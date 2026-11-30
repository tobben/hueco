#!/usr/bin/env node
// Stoppar direkt användning av plattformsspecifika webbläsar-API:er utanför src/platform/ (E13-02).
// Använd: node scripts/check-platform.mjs [--root <katalog>]   (standard: <web>/src)
// Undantag: src/platform/ och testfiler (*.test.ts, *.test.tsx). Kommentarer ignoreras.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const RULES = [
  { name: 'localStorage', re: /\blocalStorage\b/, use: "kv från '../platform'" },
  { name: 'sessionStorage', re: /\bsessionStorage\b/, use: "kv från '../platform'" },
  { name: 'indexedDB', re: /\bindexedDB\b/, use: "asyncStore från '../platform'" },
  { name: 'idb-keyval', re: /\bidb-keyval\b/, use: "asyncStore från '../platform'" },
  { name: 'new Audio', re: /\bnew\s+Audio\b/, use: "player från '../platform'" },
  { name: 'Notification', re: /\bNotification\b/, use: "notifications från '../platform'" },
  { name: 'SpeechRecognition', re: /\b(?:webkit)?SpeechRecognition\b/, use: "speech från '../platform'" },
  { name: 'navigator.share', re: /\bnavigator\s*\.\s*share\b/, use: "share från '../platform'" },
  { name: 'navigator.vibrate', re: /\bnavigator\s*\.\s*vibrate\b/, use: "haptics från '../platform'" },
  { name: 'speechSynthesis', re: /\bspeechSynthesis\b/, use: "tts från '../platform'" },
  { name: 'AudioContext', re: /\b(?:webkit)?AudioContext\b/, use: "player/audioGate från '../platform'" },
  { name: 'navigator.storage', re: /\bnavigator\s*\.\s*storage\b/, use: "persistence från '../platform'" },
  { name: 'PushManager', re: /\bPushManager\b|\bpushManager\b/, use: "notifications från '../platform'" },
  { name: 'visibilitychange/pageshow', re: /['"`](?:visibilitychange|pageshow|pagehide)['"`]/, use: "lifecycle från '../platform'" }
];

/** Tar bort kommentarer men behåller radnumren, så att träffar pekar rätt. Strängar lämnas orörda. */
export function stripComments(src) {
  let out = '';
  let i = 0;
  let str = '';
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (str) {
      out += c;
      if (c === '\\') { out += n ?? ''; i += 2; continue; }
      if (c === str) str = '';
      i++;
    } else if (c === '"' || c === "'" || c === '`') {
      str = c; out += c; i++;
    } else if (c === '/' && n === '/') {
      while (i < src.length && src[i] !== '\n') i++;
    } else if (c === '/' && n === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) { if (src[i] === '\n') out += '\n'; i++; }
      i += 2;
    } else {
      out += c; i++;
    }
  }
  return out;
}

function walk(dir) {
  const files = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) files.push(...walk(p));
    else if (/\.(ts|tsx)$/.test(name)) files.push(p);
  }
  return files;
}

export function scan(root) {
  const base = resolve(root);
  const violations = [];
  for (const file of walk(base)) {
    const rel = relative(base, file).split(sep).join('/');
    if (rel.startsWith('platform/') || /\.test\.tsx?$/.test(rel)) continue;
    const lines = stripComments(readFileSync(file, 'utf8')).split('\n');
    lines.forEach((line, idx) => {
      for (const r of RULES) if (r.re.test(line)) violations.push({ file: rel, line: idx + 1, rule: r.name, use: r.use });
    });
  }
  return violations;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const i = process.argv.indexOf('--root');
  const root = i >= 0 ? process.argv[i + 1] : join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
  const v = scan(root);
  if (v.length) {
    console.error('Plattformsspecifika API:er används utanför src/platform/:\n');
    for (const x of v) console.error(`  ${x.file}:${x.line}  ${x.rule}  ->  använd ${x.use}`);
    console.error(`\n${v.length} överträdelse(r).`);
    process.exit(1);
  }
  console.log('check-platform: ok');
}
