#!/usr/bin/env node
/**
 * Buyer-mobile locale coverage gate.
 *
 * 1. Every non-test TypeScript file under apps/buyer-mobile/src must only call
 *    `t('…')` with a key present in every configured locale.
 * 2. All locales must carry the same key set with non-empty values.
 *
 * Dynamic calls (`t(variable)` or `t('help.q' + i)`) cannot be verified
 * statically; they are counted and reported, never silently treated as pass.
 * Run via `pnpm check:i18n`.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'apps/buyer-mobile/src');
const DICT_FILE = join(SRC, 'i18n/account.ts');
const LOCALES = ['en', 'hi', 'bho'];

const source = readFileSync(DICT_FILE, 'utf8');
const lines = source.split('\n');

function dictionary(startsWith, endsBefore) {
  const start = lines.findIndex((line) => line.startsWith(`const ${startsWith}:`));
  const end = lines.findIndex((line, index) => index > start && line.startsWith(endsBefore));
  if (start < 0 || end < 0) {
    throw new Error(`cannot locate dictionary ${startsWith}`);
  }
  const entries = new Map();
  for (const line of lines.slice(start + 1, end)) {
    const match = line.match(/^\s*['"]([^'"]+)['"]\s*:\s*(['"])(.*)\2,?\s*$/);
    if (match) entries.set(match[1], match[3]);
  }
  if (entries.size < 100) {
    throw new Error(`dictionary ${startsWith} parsed only ${entries.size} keys`);
  }
  return entries;
}

const dicts = {
  en: dictionary('EN', 'const HI:'),
  hi: dictionary('HI', 'const BHO:'),
  bho: dictionary('BHO', 'export const DICTS'),
};
const enKeys = [...dicts.en.keys()];
const failures = [];

for (const locale of LOCALES) {
  for (const key of enKeys) {
    if (!dicts[locale].has(key)) failures.push(`missing ${locale} key: ${key}`);
    else if (dicts[locale].get(key).trim() === '') failures.push(`empty ${locale} value: ${key}`);
  }
  for (const key of dicts[locale].keys()) {
    if (!dicts.en.has(key)) failures.push(`orphan ${locale} key: ${key}`);
  }
}

function walk(dir) {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return walk(path);
    return /\.(ts|tsx)$/.test(entry) &&
      !/\.test\.(ts|tsx)$/.test(entry) &&
      entry !== 'account.ts'
      ? [path]
      : [];
  });
}

const report = [];
let literalCalls = 0;
let dynamicCalls = 0;

for (const file of walk(SRC).sort()) {
  const text = readFileSync(file, 'utf8');
  const used = [...text.matchAll(/\bt\(\s*['"]([^'"]+)['"]\s*\)/g)].map((match) => match[1]);
  const allCalls = [...text.matchAll(/\bt\(/g)].length;
  const dynamic = Math.max(0, allCalls - used.length);
  literalCalls += used.length;
  dynamicCalls += dynamic;
  const missing = [...new Set(used.filter((key) => !dicts.en.has(key)))];
  for (const key of missing) failures.push(`unknown key ${key} used in ${relative(SRC, file)}`);
  report.push({
    file: relative(join(SRC, 'screens'), file),
    keys: used.length,
    dynamic,
    missing: missing.length,
  });
}

report
  .filter((entry) => entry.keys > 0)
  .sort((a, b) => b.keys - a.keys || a.file.localeCompare(b.file))
  .forEach((entry) => {
    console.log(
      `${entry.missing ? 'FAIL' : 'PASS'} ${entry.file}: ${entry.keys} literal key(s)` +
        (entry.dynamic ? `, ${entry.dynamic} dynamic call(s) skipped` : ''),
    );
  });

if (failures.length) {
  console.error(`\nlocale coverage failed (${failures.length}):`);
  for (const failure of failures.slice(0, 50)) console.error(`  ${failure}`);
  if (failures.length > 50) console.error(`  … ${failures.length - 50} more`);
  process.exit(1);
}

console.log(
  `\nlocale coverage passed: ${enKeys.length} keys in ${LOCALES.join('/')}, ` +
    `${literalCalls} literal call(s), ${dynamicCalls} dynamic call(s) skipped`,
);
