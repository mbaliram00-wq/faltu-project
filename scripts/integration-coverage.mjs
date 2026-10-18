import { execSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync, readFileSync } from 'node:fs';

/**
 * Merge raw V8 coverage captured from the monolith child process
 * (NODE_V8_COVERAGE) into a c8 report. The integration tests exercise
 * server.ts over HTTP but run in a separate vitest process — only
 * process-level capture sees the server.
 *
 * Usage: NODE_V8_COVERAGE=coverage/integration-v8 pnpm test:integration
 *        then: node scripts/integration-coverage.mjs
 * Writes coverage/integration/{index.html,coverage-summary.json,text-summary.txt}.
 */
const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const rawDir = process.env['NODE_V8_COVERAGE'] ?? 'coverage/integration-v8';
const raw = resolve(ROOT, rawDir);
const out = resolve(ROOT, 'coverage/integration');

if (!existsSync(raw)) {
  console.error(`No raw V8 coverage at ${raw}. Run integration tests with NODE_V8_COVERAGE=${rawDir} first (the monolith must have been started by setup-integration, not a pre-existing server).`);
  process.exit(1);
}

execSync(
  `pnpm exec c8 report --temp-directory ${raw} --report-dir ${out} ` +
    `--include 'apps/backend/monolith/**' --include 'packages/**' ` +
    `--reporter json-summary --reporter text-summary --reporter html`,
  { stdio: 'inherit', cwd: ROOT },
);

const summary = JSON.parse(readFileSync(join(out, 'coverage-summary.json'), 'utf8'));
const mono = Object.entries(summary).filter(
  ([p]) => p.includes('/apps/backend/monolith/src/') && !p.endsWith('.d.ts'),
);
const t = mono.reduce(
  (a, [, v]) => {
    for (const k of ['lines', 'statements', 'functions', 'branches']) a[k].total += v[k].total;
    for (const k of ['lines', 'statements', 'functions', 'branches']) a[k].covered += v[k].covered;
    return a;
  },
  { lines: { total: 0, covered: 0 }, statements: { total: 0, covered: 0 }, functions: { total: 0, covered: 0 }, branches: { total: 0, covered: 0 } },
);
console.log('\n=== monolith (integration, HTTP) ===');
for (const k of ['lines', 'statements', 'functions', 'branches']) {
  const v = t[k];
  console.log(`${k.padEnd(12)} ${(100 * v.covered / v.total).toFixed(1)}% (${v.covered}/${v.total})`);
}