#!/usr/bin/env node
/**
 * Per-app coverage gate. Reads coverage/coverage-summary.json (written by
 * `pnpm test --coverage`) and asserts every enforced app meets its declared
 * line floor. Baseline exemptions are listed and warned on every run.
 *
 * Run via `pnpm verify` (after `pnpm test --coverage`). No external deps.
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  APP_COVERAGE_EXEMPTIONS,
  APP_COVERAGE_FLOORS,
  aggregateLineCoverage,
  getCoveragePolicyGaps,
  getLineCoverage,
} from './app-coverage-policy.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const APPS_ROOT = join(ROOT, 'apps');
const SUMMARY = join(ROOT, 'coverage/coverage-summary.json');

if (!existsSync(SUMMARY)) {
  console.error('check-app-coverage: coverage/coverage-summary.json missing — run `pnpm test --coverage` first');
  process.exit(1);
}

const summary = JSON.parse(readFileSync(SUMMARY, 'utf8'));
const coverageByApp = aggregateLineCoverage(summary);
const appWorkspaces = readdirSync(APPS_ROOT, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && existsSync(join(APPS_ROOT, entry.name, 'package.json')))
  .map((entry) => entry.name)
  .sort();

const failures = [];
const warnings = [];
const policyGaps = getCoveragePolicyGaps(appWorkspaces);

for (const app of policyGaps.unclassified) {
  failures.push(`  FAIL ${app}: app workspace has no coverage floor or documented exemption`);
}
for (const app of policyGaps.stale) {
  failures.push(`  FAIL ${app}: coverage policy remains after its app workspace was removed`);
}

for (const [app, floor] of Object.entries(APP_COVERAGE_FLOORS)) {
  const pct = getLineCoverage(coverageByApp, app) ?? 0;
  const label = `${app}: ${pct.toFixed(1)}% (floor ${floor}%)`;
  if (pct < floor) failures.push(`  FAIL ${label}`);
  else console.log(`  PASS ${label}`);
}

for (const [app, reason] of Object.entries(APP_COVERAGE_EXEMPTIONS)) {
  const pct = getLineCoverage(coverageByApp, app);
  const observed = pct === null ? 'no instrumented TypeScript coverage data' : `${pct.toFixed(1)}% observed (non-gating)`;
  warnings.push(`  WARN ${app}: ${observed}; no enforced floor — ${reason}`);
}

for (const warning of warnings) console.warn(warning);

if (failures.length) {
  console.error('Per-app coverage policy failed:');
  for (const failure of failures) console.error(failure);
  console.error('Add a measured floor or a documented temporary exemption; do not silently omit an app.');
  process.exit(1);
}

console.log(
  `app coverage gate passed (${Object.keys(APP_COVERAGE_FLOORS).length} enforced scopes; ${Object.keys(APP_COVERAGE_EXEMPTIONS).length} explicit baseline exemptions)`,
);
