#!/usr/bin/env node
/**
 * Per-app coverage gate. Reads coverage/coverage-summary.json (written by
 * `pnpm test --coverage`) and asserts every app meets its declared line floor.
 *
 * Floors live in this file, ratchet-up only (see TESTING_STRATEGY.md ratchet
 * policy). An app at 0% with floor 0 warns — it has no tests at all.
 *
 * Run via `pnpm verify` (after `pnpm test --coverage`). No external deps.
 */
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SUMMARY = join(ROOT, 'coverage/coverage-summary.json');

/** Per-app line-coverage floors (%). Raise at milestones, never lower. */
const FLOORS = {
  'buyer-app': 85,
  'delivery-app': 90,
  'ws-gateway': 65,
  monolith: 17,
  'admin-web': 10,
  'buyer-web': 10,
  'kitchen-web': 10,
  'manager-web': 10,
  'partner-web': 10,
  'picker-web': 10,
  'rider-web': 10,
  'supplier-web': 10,
  'support-web': 10,
};

if (!existsSync(SUMMARY)) {
  console.error('check-app-coverage: coverage/coverage-summary.json missing — run `pnpm test --coverage` first');
  process.exit(1);
}

const summary = JSON.parse(readFileSync(SUMMARY, 'utf8'));
const lines = new Map();
for (const [file, v] of Object.entries(summary)) {
  if (!file.includes('/apps/')) continue;
  const rel = file.split('/apps/')[1];
  if (rel.endsWith('.d.ts')) continue;
  const app = rel.startsWith('backend/') ? rel.split('/')[1] : rel.split('/')[0];
  const cur = lines.get(app) ?? { total: 0, covered: 0 };
  cur.total += v.lines.total;
  cur.covered += v.lines.covered;
  lines.set(app, cur);
}

const failures = [];
const warnings = [];
for (const [app, floor] of Object.entries(FLOORS)) {
  const { total, covered } = lines.get(app) ?? { total: 0, covered: 0 };
  const pct = total ? (100 * covered) / total : 0;
  const label = `${app}: ${pct.toFixed(1)}% (floor ${floor}%)`;
  if (pct < floor) failures.push(`  FAIL ${label}`);
  else if (pct === 0 && floor === 0) warnings.push(`  WARN ${label} — no tests`);
  else console.log(`  PASS ${label}`);
}
for (const w of warnings) console.log(w);
if (failures.length) {
  console.error('Per-app coverage below floor:');
  for (const f of failures) console.error(f);
  console.error('Raise coverage or (never) lower the floor in check-app-coverage.mjs');
  process.exit(1);
}
console.log(`app coverage gate passed (${Object.keys(FLOORS).length} apps)`);