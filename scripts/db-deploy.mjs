/**
 * Forward-only deployment wrapper: structured fail-closed state + invariant
 * check → `prisma migrate deploy` → structured post-verification + parity.
 *
 * Classification contract (scripts/db-deploy-lib.mjs): migration-state and
 * schema-invariant decisions come from a structured probe (DBSTATE:*,
 * read-only DO-block), never from free-text matching. The probe verifies
 * ledger hygiene AND required objects (tables, columns, CHECK constraints,
 * indexes) owned by LEDGER-RECORDED migrations — a schema-less database with
 * a converged ledger is rejected, while legitimate pending migrations never
 * cause false rejections (their objects are only required once recorded).
 * `migrate status` output is display/diagnostics only and must match a
 * supported Prisma 7.9.0 shape. Unknown output, connection failures, empty
 * results, unfinished or unknown ledger rows, missing required objects and
 * unexplained extra tables are all FATAL — before any migration is applied.
 * Post-deploy: probe + status + invariant + `migrate diff` ("No difference
 * detected.") must all pass — parity is ENFORCED for Prisma-visible objects,
 * and CHECK/index objects are verified against PostgreSQL catalogs directly.
 * All captured output is printed credential-redacted.
 */
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  attributeMigrationObjects,
  buildProbeSql,
  decodeProbe,
  decidePostDeploy,
  decidePreDeploy,
  describeProbeState,
  parsePrismaSchema,
  redact,
} from './db-deploy-lib.mjs';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const DB_DIR = join(ROOT, 'packages', 'db');
const ACTIVE_DIR = join(DB_DIR, 'prisma', 'migrations-baseline');
const ARCHIVE_DIR = join(DB_DIR, 'prisma', 'migrations');
const SCHEMA_FILE = join(DB_DIR, 'prisma', 'schema.prisma');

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

// Required-object derivation: from THIS repo's own schema + migration SQL
// (evidence-derived, never a hand-written allowlist). Ownership is the first
// migration file (sorted) that creates an object; required iff recorded.
const schema = parsePrismaSchema(readFileSync(SCHEMA_FILE, 'utf8'));
const owned = attributeMigrationObjects(ACTIVE_DIR, ARCHIVE_DIR);

// Exact read-only probe (ledger hygiene + required objects + extra-table
// drift), built by the pure lib so integration tests execute the same SQL.
const probeSql = buildProbeSql(activeNames, archiveNames, owned, schema.tables);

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

// 1. Structured ledger + invariant probe — read-only; raises DBSTATE:* on
//    unsafe states (missing ledger rows, unfinished rows, unknown rows,
//    missing required tables/columns/CHECKs/indexes, unexplained tables).
const preProbe = run(['prisma', 'db', 'execute', '--stdin'], probeSql);
if (preProbe.exit !== 0) {
  show('pre-deploy probe output', preProbe);
  console.error(`[db:deploy] REFUSED before deploy: ${describeProbeState(decodeProbe(preProbe.output), 'pre-deploy')}`);
  process.exit(1);
}

// 2. Recognizable status (display/diagnostics; decisions come from the probe
//    plus the parsed, known-name condition).
const preStatus = run(['prisma', 'migrate', 'status']);
show('pre-deploy migration status', preStatus);

// 3. Stop on unknown or unsafe states BEFORE applying anything. The probe
//    already passed, so its decision contribution here is the recognized
//    status shape; the probe's own verdict is fatal above.
const pre = decidePreDeploy({
  probeOk: true,
  probeOutput: '',
  statusExit: preStatus.exit,
  statusOutput: preStatus.output,
  activeNames,
  archiveNames,
});
for (const note of pre.notes ?? []) console.log(`[db:deploy] ${note}`);
if (!pre.ok) {
  console.error(`[db:deploy] REFUSED before deploy: ${pre.fatalReason}`);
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

// 5. Post-deployment verification: the SAME probe (ledger grew → all objects
//    of newly recorded migrations are now required), status convergence, and
//    Prisma-visible parity via `migrate diff`.
const postProbe = run(['prisma', 'db', 'execute', '--stdin'], probeSql);
const postStatus = run(['prisma', 'migrate', 'status']);
show('post-deploy migration status', postStatus);
const postDiff = run(['prisma', 'migrate', 'diff', '--from-config-datasource', '--to-schema=prisma/schema.prisma']);
const postDiffOk = postDiff.exit === 0 && postDiff.output.includes('No difference detected.');
show('post-deploy schema diff', postDiff);
const post = decidePostDeploy({
  probeOk: postProbe.exit === 0,
  probeOutput: postProbe.output,
  statusExit: postStatus.exit,
  statusOutput: postStatus.output,
  diffOk: postDiffOk,
  diffOutput: redact(postDiff.output),
});
for (const note of post.notes ?? []) console.log(`[db:deploy] ${note}`);
if (!post.ok) {
  console.error(`[db:deploy] POST-DEPLOY VERIFICATION FAILED: ${post.fatalReason}`);
  if (postProbe.exit !== 0) show('post-deploy probe output', postProbe);
  process.exit(1);
}
console.log('[db:deploy] done.');
