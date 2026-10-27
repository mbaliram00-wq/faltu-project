/**
 * Forward-only deployment wrapper: structured fail-closed state check →
 * `prisma migrate deploy` → structured post-verification.
 *
 * Classification contract (scripts/db-deploy-lib.mjs): migration-state
 * decisions come from a structured ledger probe (DBSTATE:* exceptions raised
 * by a read-only DO-block), never from free-text matching. `migrate status`
 * output is display/diagnostics only and must match a supported Prisma 7.9.0
 * shape. Unknown output, connection failures, empty results, unfinished or
 * unknown ledger rows are all FATAL — before any migration is applied.
 * Schema parity is never claimed (see lib). All captured output is printed
 * credential-redacted.
 */
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decidePostDeploy, decidePreDeploy, buildProbeSql, redact } from './db-deploy-lib.mjs';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const DB_DIR = join(ROOT, 'packages', 'db');
const ACTIVE_DIR = join(DB_DIR, 'prisma', 'migrations-baseline');
const ARCHIVE_DIR = join(DB_DIR, 'prisma', 'migrations');

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error('DATABASE_URL is required.');
  process.exit(1);
}
let parsedDatabaseUrl;
try {
  parsedDatabaseUrl = new URL(databaseUrl);
} catch {
  console.error('DATABASE_URL is not a valid URL.');
  process.exit(1);
}
if (!['postgres:', 'postgresql:'].includes(parsedDatabaseUrl.protocol)) {
  console.error('DATABASE_URL must use the PostgreSQL protocol.');
  process.exit(1);
}
if (!parsedDatabaseUrl.pathname || parsedDatabaseUrl.pathname === '/') {
  console.error('DATABASE_URL must include a database name.');
  process.exit(1);
}

const activeNames = new Set(readdirSync(ACTIVE_DIR, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name));
const archiveNames = new Set(readdirSync(ARCHIVE_DIR, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name));

function run(args, input) {
  const r = spawnSync('npx', args, {
    cwd: DB_DIR,
    encoding: 'utf8',
    env: { ...process.env, DATABASE_URL: databaseUrl },
    input,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  return { exit: r.status, output: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

function show(label, result) {
  console.log(`[db:deploy] ${label}:`);
  console.log(redact(result.output).trim() || '(no output)');
}

// 1. Structured ledger probe — read-only; raises DBSTATE:* on unsafe states.
// SQL built by the pure lib (scripts/db-deploy-lib.mjs buildProbeSql) so the
// integration tests execute the exact same statement against real PostgreSQL.
const probeSql = buildProbeSql(activeNames, archiveNames);
const preProbe = run(['prisma', 'db', 'execute', '--stdin'], probeSql);

// 2. Recognizable status (display/diagnostics; decisions come from the probe
//    plus the parsed, known-name condition).
const preStatus = run(['prisma', 'migrate', 'status']);
show('pre-deploy migration status', preStatus);

// 3. Stop on unknown or unsafe states BEFORE applying anything.
const pre = decidePreDeploy({
  probeOk: preProbe.exit === 0,
  probeOutput: preProbe.output,
  statusExit: preStatus.exit,
  statusOutput: preStatus.output,
  activeNames,
  archiveNames,
});
for (const note of pre.notes ?? []) console.log(`[db:deploy] ${note}`);
if (!pre.ok) {
  console.error(`[db:deploy] REFUSED before deploy: ${pre.fatalReason}`);
  if (preProbe.exit !== 0) show('probe output', preProbe);
  process.exit(1);
}

// 4. Approved forward migrations only (deploy applies the pending active
//    directory entries; it never rewrites, resets or re-applies history).
console.log('[db:deploy] running prisma migrate deploy...');
const deploy = run(['prisma', 'migrate', 'deploy']);
show('deploy output', deploy);
if (deploy.exit !== 0) {
  console.error('[db:deploy] deploy FAILED — inspect the output above and docs/DATA_MIGRATION.md recovery steps.');
  process.exit(1);
}

// 5. Post-deployment verification: probe + status must both converge.
const postProbe = run(['prisma', 'db', 'execute', '--stdin'], probeSql);
const postStatus = run(['prisma', 'migrate', 'status']);
show('post-deploy migration status', postStatus);
const post = decidePostDeploy({
  probeOk: postProbe.exit === 0,
  probeOutput: postProbe.output,
  statusExit: postStatus.exit,
  statusOutput: postStatus.output,
});
for (const note of post.notes ?? []) console.log(`[db:deploy] ${note}`);
if (!post.ok) {
  console.error(`[db:deploy] POST-DEPLOY VERIFICATION FAILED: ${post.fatalReason}`);
  if (postProbe.exit !== 0) show('post-deploy probe output', postProbe);
  process.exit(1);
}
console.log('[db:deploy] done.');
