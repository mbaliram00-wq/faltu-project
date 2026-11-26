#!/usr/bin/env node
/**
 * Guard against accidentally committing generated outputs, private local
 * settings and ad-hoc screenshots in the Faltu repository.
 *
 * Scans tracked paths only. Ignored local node_modules, build outputs and
 * developer screenshots are never removed or treated as CI failures.
 */
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const LOCAL_OUTPUT = /(?:^|\/)(?:node_modules|dist|coverage|\.expo|\.gradle|\.next|\.turbo|__pycache__)(?:\/|$)/;
const ANDROID_OUTPUT = /(?:^|\/)android\/(?:app\/)?(?:build|\.cxx|\.kotlin)(?:\/|$)/;
const GENERATED_FILE = /(?:^|\/)(?:\.DS_Store|Thumbs\.db|desktop\.ini|test-results\.xml|npm-debug\.log|pnpm-debug\.log)(?:$|\/)/i;
const TEMP_EXTENSION = /\.(?:tsbuildinfo|apk|aab|pyc|swp|swo|orig|rej|bak|tmp|log)$/i;
const ROOT_IMAGE = /^[^/]+\.(?:png|jpe?g|webp|gif)$/i;

/** Pure classifier: passed tracked paths only, never delete on disk. */
export function findTrackedHygieneViolations(paths) {
  const violations = [];
  for (const input of paths) {
    const path = String(input).replaceAll('\\', '/').replace(/^\.\//, '');
    if (!path) continue;
    const reasons = [];
    if (ROOT_IMAGE.test(path)) {
      reasons.push('root-level raster image (place curated evidence under docs/assets/)');
    }
    if (LOCAL_OUTPUT.test(path) || ANDROID_OUTPUT.test(path)) {
      reasons.push('generated build or dependency directory');
    }
    if (GENERATED_FILE.test(path) || TEMP_EXTENSION.test(path) ||
        /^pr\d+\.patch$/i.test(path) || /^apps\/[^/]+\/tsx-matrix\.txt$/i.test(path)) {
      reasons.push('generated, temporary or diagnostic output');
    }
    const filename = path.split('/').at(-1);
    if (filename === '.env' || (filename?.startsWith('.env.') && !filename.endsWith('.example'))) {
      reasons.push('private runtime environment file');
    }
    if (reasons.length) violations.push({ path, reason: reasons.join('; ') });
  }
  return violations.sort((a, b) => a.path.localeCompare(b.path));
}

const isMain = Boolean(process.argv[1]) &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  try {
    const paths = execFileSync('git', ['ls-files', '--cached', '--full-name', '-z'], {
      cwd: ROOT, encoding: 'utf8', maxBuffer: 25 * 1024 * 1024,
    }).split('\0').filter(Boolean);
    const violations = findTrackedHygieneViolations(paths);
    for (const { path, reason } of violations) {
      console.error(`FAIL  ${path}: ${reason}`);
    }
    if (violations.length) {
      console.error(`Repository hygiene failed: ${violations.length} tracked artifact(s).`);
      process.exitCode = 1;
    } else {
      console.log(`Repository hygiene OK (${paths.length} tracked files scanned).`);
    }
  } catch (error) {
    console.error(`Repository hygiene scan could not read tracked files: ${String(error)}`);
    process.exitCode = 1;
  }
}
