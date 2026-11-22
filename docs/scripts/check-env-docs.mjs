#!/usr/bin/env node
/**
 * Stage 1 env surface check (behavior-surface rule).
 *
 * Every key declared in packages/utils/src/env.ts (getEnv Zod schema) must appear in:
 * 1. .env.example (KEY= or commented # KEY=)
 * 2. docs/ENV.md (backtick-wrapped KEY)
 *
 * Exit 0 on success, 1 on failure. No external deps.
 */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '../..');
const ENV_TS = join(ROOT, 'packages/utils/src/env.ts');
const ENV_EXAMPLE = join(ROOT, '.env.example');
const ENV_MD = join(ROOT, 'docs/ENV.md');

let failures = 0;

function fail(msg) {
  console.error(`  FAIL  ${msg}`);
  failures += 1;
}

function pass(msg) {
  console.log(`  PASS  ${msg}`);
}

function read(path) {
  if (!existsSync(path)) {
    fail(`Missing file: ${path}`);
    return '';
  }
  return readFileSync(path, 'utf8');
}

/** Keys from `const envSchema = z.object({ ... })` — top-level property names only. */
function parseSchemaKeys(src) {
  const start = src.indexOf('z.object({');
  if (start < 0) return [];
  let i = start + 'z.object({'.length;
  let depth = 1;
  let bodyStart = i;
  while (i < src.length && depth > 0) {
    const c = src[i];
    if (c === '{') depth += 1;
    else if (c === '}') depth -= 1;
    i += 1;
  }
  const body = src.slice(bodyStart, i - 1);
  const keys = [];
  for (const line of body.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z][A-Z0-9_]*)\s*:/);
    if (m) keys.push(m[1]);
  }
  return keys;
}

function exampleHasKey(exampleText, key) {
  const re = new RegExp(`^\\s*#?\\s*${key}\\s*=`, 'm');
  return re.test(exampleText);
}

function envMdHasKey(md, key) {
  // Stage 1 table and full inventory use `KEY` in backticks
  return md.includes('`' + key + '`');
}

function main() {
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('  Faltu Stage 1 Env Docs Check');
  console.log('  schema → .env.example + ENV.md');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('');

  const schemaSrc = read(ENV_TS);
  const example = read(ENV_EXAMPLE);
  const envMd = read(ENV_MD);

  if (!schemaSrc || !example || !envMd) {
    console.error('Critical files missing; aborting.');
    process.exit(1);
  }

  const keys = parseSchemaKeys(schemaSrc);
  if (keys.length === 0) {
    fail('No keys parsed from envSchema in packages/utils/src/env.ts');
    process.exit(1);
  }

  console.log(`▸ Schema keys (${keys.length}): ${keys.join(', ')}`);
  console.log('');
  console.log('▸ Checking .env.example...');
  for (const key of keys) {
    if (exampleHasKey(example, key)) pass(`.env.example has ${key}`);
    else fail(`.env.example missing ${key}`);
  }

  console.log('');
  console.log('▸ Checking docs/ENV.md...');
  for (const key of keys) {
    if (envMdHasKey(envMd, key)) pass(`ENV.md documents ${key}`);
    else fail(`ENV.md missing \`${key}\``);
  }

  console.log('');
  console.log('▸ Checking referenced example file paths in historical source inventory...');
  const begin = envMd.indexOf('<!-- AUTO-GENERATED:BEGIN env-vars -->');
  const end = envMd.indexOf('<!-- AUTO-GENERATED:END env-vars -->');
  if (begin < 0 || end <= begin) {
    fail('ENV.md historical inventory markers are missing or out of order');
  } else {
    const inventory = envMd.slice(begin, end);
    const paths = new Set(
      [...inventory.matchAll(/(?:apps|packages)\/[a-zA-Z0-9_./-]+\/\.env\.example/g)].map((m) => m[0]),
    );
    for (const relativePath of paths) {
      if (existsSync(join(ROOT, relativePath))) pass(`Environment source exists: ${relativePath}`);
      else fail(`ENV.md references deleted environment source: ${relativePath}`);
    }
  }

  console.log('');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log(`  Results:  FAIL=${failures}`);
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

  if (failures > 0) {
    console.error('');
    console.error(' ✗ Env docs out of sync — update .env.example and docs/ENV.md with schema keys.');
    process.exit(1);
  }
  console.log('');
  console.log(' ✓ Stage 1 env docs check passed.');
  process.exit(0);
}

main();
