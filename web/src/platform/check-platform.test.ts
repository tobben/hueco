import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const script = resolve(dirname(fileURLToPath(import.meta.url)), '../../scripts/check-platform.mjs');
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

function project(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'hueco-check-'));
  dirs.push(root);
  for (const [name, content] of Object.entries(files)) {
    const p = join(root, name);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, content);
  }
  return root;
}

function run(root: string): { code: number; out: string } {
  try {
    const out = execFileSync(process.execPath, [script, '--root', root], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { code: 0, out };
  } catch (e) {
    const x = e as { status: number; stderr: string; stdout: string };
    return { code: x.status, out: x.stderr + x.stdout };
  }
}

describe('check-platform', () => {
  it.each([
    ['localStorage', "const a = localStorage.getItem('x');"],
    ['sessionStorage', "sessionStorage.setItem('x', '1');"],
    ['indexedDB', "const r = indexedDB.open('db');"],
    ['idb-keyval', "import { get } from 'idb-keyval';"],
    ['new Audio', 'const a = new Audio();'],
    ['Notification', "Notification.requestPermission();"],
    ['SpeechRecognition', 'const r = new SpeechRecognition();'],
    ['SpeechRecognition', 'const r = new webkitSpeechRecognition();'],
    ['navigator.share', "await navigator.share({ title: 'x' });"],
    ['navigator.vibrate', 'navigator.vibrate(10);'],
    ['speechSynthesis', "window.speechSynthesis.speak(u);"],
    ['AudioContext', 'const c = new AudioContext();'],
    ['AudioContext', 'const c = new webkitAudioContext();'],
    ['navigator.storage', 'await navigator.storage.persist();'],
    ['PushManager', "if ('PushManager' in window) {}"],
    ['PushManager', 'reg.pushManager.subscribe({});'],
    ['visibilitychange/pageshow', "document.addEventListener('visibilitychange', f);"],
    ['visibilitychange/pageshow', 'window.addEventListener("pageshow", f);']
  ])('flaggar %s utanför platform', (_n, code) => {
    const r = run(project({ 'screens/A.tsx': `export const x = 1;\n${code}\n` }));
    expect(r.code).toBe(1);
    expect(r.out).toContain('screens/A.tsx:2');
  });

  it('tillåter allt inom src/platform/', () => {
    const r = run(project({ 'platform/storage.ts': "localStorage.getItem('x'); new Audio(); indexedDB.open('a');" }));
    expect(r.code).toBe(0);
    expect(r.out).toContain('ok');
  });

  it('tillåter livscykel, ljud, haptik och push inom src/platform/', () => {
    const r = run(project({ 'platform/x.ts': "document.addEventListener('visibilitychange', f); navigator.vibrate(1); new AudioContext(); speechSynthesis.cancel(); navigator.storage.persist(); reg.pushManager.getSubscription();" }));
    expect(r.code).toBe(0);
  });

  it('tillåter testfiler', () => {
    expect(run(project({ 'lib/q.test.ts': "localStorage.clear(); import 'idb-keyval';", 'lib/q.test.tsx': 'new Audio()' })).code).toBe(0);
  });

  it('ignorerar kommentarer', () => {
    const r = run(project({ 'lib/a.ts': "// localStorage används inte här\n/* new Audio()\n   indexedDB */\nexport const ok = 1; // Notification\n" }));
    expect(r.code).toBe(0);
  });

  it('pekar på rätt rad även efter flerradskommentarer', () => {
    const r = run(project({ 'lib/a.ts': '/*\n\n*/\nconst x = localStorage;\n' }));
    expect(r.out).toContain('lib/a.ts:4');
  });

  it('flaggar inte ord som bara innehåller ett förbjudet namn', () => {
    expect(run(project({ 'lib/a.ts': 'const myLocalStorageKey = 1; const NotificationsList = 2; const AudioPlayer = 3;' })).code).toBe(0);
  });

  it('listar alla överträdelser och föreslår adaptern', () => {
    const r = run(project({ 'a.ts': 'localStorage.x; sessionStorage.y;', 'b/c.tsx': 'new Audio()' }));
    expect(r.code).toBe(1);
    expect(r.out).toContain('a.ts:1  localStorage');
    expect(r.out).toContain('a.ts:1  sessionStorage');
    expect(r.out).toContain('b/c.tsx:1  new Audio');
    expect(r.out).toContain('3 överträdelse');
    expect(r.out).toContain("'../platform'");
  });

  it('projektets egen src följer regeln', () => {
    const r = run(resolve(dirname(script), '../src'));
    expect(r.out).toBe('check-platform: ok\n');
    expect(r.code).toBe(0);
  });
});
