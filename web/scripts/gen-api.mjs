#!/usr/bin/env node
// Genererar src/api/schema.d.ts ur ../docs/openapi.json (E13-03).
//   node scripts/gen-api.mjs           skriver src/api/schema.d.ts            (npm run gen:api)
//   node scripts/gen-api.mjs --check   failar om den incheckade filen skiljer sig från generatorns utdata   (npm run check:api, för CI)
//
// Generatorn ligger i ett eget paket (tools/gen-api) med egen TypeScript 5, eftersom openapi-typescript kräver TypeScript 5
// och använder dess kompilator-API, som saknas i TypeScript 7 som appen byggs med. Beroendena installeras vid första körningen.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tool = join(web, 'tools/gen-api');
const cli = join(tool, 'node_modules/openapi-typescript/bin/cli.js');
const spec = resolve(web, '../docs/openapi.json');
const target = join(web, 'src/api/schema.d.ts');
// Servern skickar alla fält och markerar de som kan vara null med `nullable`, men listar inga `required`.
// Utan flaggan skulle varje fält bli valfritt (`x?: T`) i stället för `T` eller `T | null`.
const FLAGS = ['--properties-required-by-default'];

if (!existsSync(spec)) {
  console.error(`Hittar inte ${spec}. Generera den ur servern först (se docs/API.md).`);
  process.exit(2);
}
if (!existsSync(cli)) {
  console.log('Installerar generatorn (tools/gen-api)…');
  execFileSync('npm', ['ci', '--prefix', tool, '--no-audit', '--no-fund'], { stdio: 'inherit' });
}

function generate(out) {
  execFileSync(process.execPath, [cli, spec, '-o', out, ...FLAGS], { stdio: ['ignore', 'ignore', 'inherit'] });
}

if (process.argv.includes('--check')) {
  const dir = mkdtempSync(join(tmpdir(), 'hueco-gen-api-'));
  try {
    const fresh = join(dir, 'schema.d.ts');
    generate(fresh);
    const committed = existsSync(target) ? readFileSync(target, 'utf8') : null;
    const generated = readFileSync(fresh, 'utf8');
    if (committed === generated) {
      console.log('check:api: ok (src/api/schema.d.ts är aktuell mot docs/openapi.json)');
      process.exit(0);
    }
    console.error('check:api: src/api/schema.d.ts är INTE aktuell mot docs/openapi.json.');
    if (committed === null) console.error('  Filen saknas.');
    else {
      const a = committed.split('\n'), b = generated.split('\n');
      const i = a.findIndex((l, k) => l !== b[k]);
      console.error(`  Första skillnaden på rad ${i + 1}:\n    incheckad: ${a[i] ?? '(slut)'}\n    genererad: ${b[i] ?? '(slut)'}`);
    }
    console.error('  Kör `npm run gen:api` och checka in resultatet.');
    process.exit(1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
} else {
  generate(target);
  const lines = readFileSync(target, 'utf8').split('\n').length;
  console.log(`gen:api: src/api/schema.d.ts (${lines} rader) ur docs/openapi.json`);
}
