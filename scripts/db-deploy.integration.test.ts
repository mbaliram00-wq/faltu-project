/**
 * REAL-PostgreSQL integration test for the fail-closed deployment wrapper
 * (Phases 1.5.9 + 1.5.10). Unlike scripts/db-deploy.test.ts (fake `npx`,
 * zero DB), this suite runs the actual `npx prisma db execute` /
 * `migrate status` / `migrate deploy` / `migrate diff` subprocess chain
 * against a DISPOSABLE PostgreSQL database that it creates and drops itself.
 *
 * Guardrails:
 *  - The target database name is per-process (`faltudb_probe_test_<pid>`),
 *    so two integration runs never collide on the same physical database
 *    (a hardcoded name made overlapping runs drop each other's database
 *    mid-flight — observed as random P1003 "database does not exist").
 *    The name is re-validated through assertIsolatedTestDatabase before ANY
 *    statement is sent — it must contain "test", live on the
 *    TEST_DATABASE_URL server, and differ from the development DATABASE_URL.
 *  - The suite NEVER touches faltudb or the TEST_DATABASE_URL database; only
 *    its own disposable database.
 *  - Runs under `pnpm test:integration` (vitest.integration.ts); the default
 *    unit suite excludes `*.integration.test.ts`.
 *  - Fakes nothing: DBSTATE decoding, SQLSTATE propagation, migrate status
 *    shapes, the real `migrate deploy` and the real `migrate diff` parity
 *    marker are all exercised for real.
 *
 * Phase 1.5.10 additions: the probe is the full object-invariant SQL built
 * from THIS repo's schema.prisma + migration SQL (no hand-written allowlist).
 * The suite proves the KEY regression: a schema-less database with a
 * converged ledger is now REFUSED before deploy (it passed with exit 0 in
 * 1.5.9), while legitimate known-pending states still deploy, and post-deploy
 * parity (diff + CHECK/index catalogs) is enforced.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  attributeMigrationObjects,
  buildProbeSql,
  decodeProbe,
  parsePrismaSchema,
} from './db-deploy-lib.mjs';
import { assertIsolatedTestDatabase, readRootEnv } from './test-db-guard.js';

const HERE = resolve(fileURLToPath(new URL('.', import.meta.url)));
const ROOT = resolve(HERE, '..');
const DB_DIR = join(ROOT, 'packages', 'db');
const CLI = join(HERE, 'db-deploy.mjs');
const INIT = join(HERE, 'init-database.mjs');
const ACTIVE_DIR = join(DB_DIR, 'prisma', 'migrations-baseline');
const ARCHIVE_DIR = join(DB_DIR, 'prisma', 'migrations');
const BASELINE = '20261025150000_baseline_schema';
const LEGACY_NAME = '20260822181858_payment_card_fingerprint';
const ORPHAN_NAME = '20260101000000_mystery_ghost';
// Per-process name: overlapping integration runs (or a developer running
// `pnpm test:integration` while this suite executes) each get their own
// disposable database instead of dropping a concurrent run's database.
const PROBE_DB = `faltudb_probe_test_${process.pid}`;

const suiteDbUrl = readRootEnv('TEST_DATABASE_URL');
const devDbUrl = readRootEnv('DATABASE_URL');

// Derive the disposable database's URL from TEST_DATABASE_URL (same server),
// then prove it passes the same isolation contract the suite enforces. All
// statements in this file go to `probeUrl` or `adminUrl` — nothing else.
const probeUrl = (() => {
  if (!suiteDbUrl) return '';
  const u = new URL(suiteDbUrl);
  u.pathname = `/${PROBE_DB}`;
  return u.toString();
})();
const adminUrl = (() => {
  if (!suiteDbUrl) return '';
  const u = new URL(suiteDbUrl);
  u.pathname = '/postgres';
  return u.toString();
})();

if (probeUrl) {
  assertIsolatedTestDatabase({ testUrl: probeUrl, devUrl: devDbUrl, nodeEnv: process.env.NODE_ENV });
  // Belt and braces beyond the shared guard:
  if (PROBE_DB === (devDbUrl ? new URL(devDbUrl).pathname.slice(1) : '')) {
    throw new Error(`refusing: ${PROBE_DB} is the development database`);
  }
}

function dirNames(dir: string): Set<string> {
  return new Set(readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name));
}

// The EXACT statement the CLI sends: ledger hygiene + required objects derived
// from the repo's own schema and migration SQL + extra-table drift detection.
const PROBE_SQL = probeUrl
  ? buildProbeSql(
      dirNames(ACTIVE_DIR),
      dirNames(ARCHIVE_DIR),
      attributeMigrationObjects(ACTIVE_DIR, ARCHIVE_DIR),
      parsePrismaSchema(readFileSync(join(DB_DIR, 'prisma', 'schema.prisma'), 'utf8')).tables,
    )
  : '';

interface CmdResult {
  exit: number | null;
  output: string;
}

function dbExec(url: string, sql: string): CmdResult {
  const r = spawnSync('npx', ['prisma', 'db', 'execute', '--stdin'], {
    cwd: DB_DIR,
    encoding: 'utf8',
    env: { ...process.env, DATABASE_URL: url },
    input: sql,
  });
  return { exit: r.status, output: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

function runCli(url: string): { exit: number | null; stdout: string; stderr: string } {
  const r = spawnSync(process.execPath, [CLI], {
    encoding: 'utf8',
    env: { ...process.env, DATABASE_URL: url },
  });
  return { exit: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

function recreateDb(): void {
  const dropped = dbExec(adminUrl, `DROP DATABASE IF EXISTS "${PROBE_DB}" WITH (FORCE);`);
  expect(dropped.exit).toBe(0);
  const created = dbExec(adminUrl, `CREATE DATABASE "${PROBE_DB}";`);
  expect(created.exit).toBe(0);
}

/** Fresh-initialized DB: baseline SQL + baseline ledger row; journal left PENDING. */
function initDb(): void {
  const init = spawnSync(process.execPath, [INIT], {
    encoding: 'utf8',
    env: { ...process.env, DATABASE_URL: probeUrl, DB_INIT_CONFIRM: 'yes' },
  });
  expect(init.status).toBe(0);
}

/** Fresh DB with ONLY a minimal, converged-looking ledger (no application schema). */
function initLedgerOnly(): void {
  recreateDb();
  const ddl = dbExec(probeUrl, LEDGER_DDL);
  expect(ddl.exit).toBe(0);
  const row = dbExec(probeUrl, appliedRow(BASELINE));
  expect(row.exit).toBe(0);
}

const LEDGER_DDL = `CREATE TABLE "_prisma_migrations" (
  id VARCHAR(36) PRIMARY KEY,
  checksum VARCHAR(64) NOT NULL,
  finished_at TIMESTAMPTZ,
  migration_name VARCHAR(255) NOT NULL,
  logs TEXT,
  rolled_back_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ NOT NULL DEFAULT current_timestamp,
  applied_steps_count INTEGER NOT NULL DEFAULT 0
);`;

const appliedRow = (name: string, checksum = 'integration-test') =>
  `INSERT INTO _prisma_migrations (id, checksum, finished_at, migration_name, started_at, applied_steps_count)
   VALUES (gen_random_uuid()::text, '${checksum}', now(), '${name}', now(), 1);`;

const skip = !probeUrl;
const d = skip ? describe.skip : describe;

d('db-deploy wrapper against real disposable PostgreSQL (Phases 1.5.9 + 1.5.10)', () => {
  beforeAll(() => {
    recreateDb();
  });

  afterAll(() => {
    dbExec(adminUrl, `DROP DATABASE IF EXISTS "${PROBE_DB}" WITH (FORCE);`);
  });

  it(
    'probe SQLSTATE evidence: no-ledger raises the DBSTATE marker verbatim',
    () => {
      const r = dbExec(probeUrl, PROBE_SQL);
      expect(r.exit).not.toBe(0);
      expect(r.output).toContain('DBSTATE:no-ledger');
      expect(decodeProbe(r.output)).toEqual({ kind: 'no-ledger' });
    },
    60_000,
  );

  it(
    'wrapper refuses BEFORE deploy when the ledger is missing',
    () => {
      const r = runCli(probeUrl);
      const all = `${r.stdout}\n${r.stderr}`;
      expect(r.exit).toBe(1);
      expect(all).toMatch(/REFUSED before deploy/);
      expect(all).toMatch(/db:init/);
      expect(all).not.toMatch(/running prisma migrate deploy/);
      expect(all).not.toMatch(/is up to date/);
    },
    60_000,
  );

  it(
    'KEY regression (1.5.10): schema-less DB with a converged-looking ledger is REFUSED before deploy',
    () => {
      // In 1.5.9 this state passed the wrapper with exit 0. The object
      // invariants (baseline ∈ ledger ⇒ all 47 baseline tables required)
      // now reject it before `migrate deploy` is ever invoked.
      initLedgerOnly();
      const probe = dbExec(probeUrl, PROBE_SQL);
      expect(probe.exit).not.toBe(0);
      const dec = decodeProbe(probe.output);
      expect(dec.kind).toBe('missing-table');
      if (dec.kind !== 'missing-table') return;
      expect(dec.count).toBeGreaterThanOrEqual(40); // 47 baseline tables missing
      const r = runCli(probeUrl);
      const all = `${r.stdout}\n${r.stderr}`;
      expect(r.exit).toBe(1);
      expect(all).toMatch(/REFUSED before deploy/);
      expect(all).toMatch(/required table/);
      expect(all).toMatch(/Payment/);
      expect(all).not.toMatch(/running prisma migrate deploy/);
      expect(all).not.toMatch(/is up to date/);
    },
    120_000,
  );

  it(
    'fresh install with known pending migration: init + legacy row → wrapper applies the journal and converges with verified parity',
    () => {
      recreateDb();
      initDb();
      // Pre state: journal pending — its objects are NOT yet required, so the
      // probe passes (legitimate known-pending state stays deployable).
      const probe = dbExec(probeUrl, PROBE_SQL);
      expect(probe.exit).toBe(0);
      // Inject the known legacy row BEFORE the first wrapper run so the
      // mixed-state (pending + archived) path is exercised for real.
      const ins = dbExec(probeUrl, appliedRow(LEGACY_NAME));
      expect(ins.exit).toBe(0);
      const r = runCli(probeUrl);
      expect(r.exit).toBe(0);
      expect(r.stdout).toMatch(/pending migration\(s\) will be applied/);
      expect(r.stdout).toMatch(/archived \(non-active\)/);
      expect(r.stdout).toMatch(/preserved, NOT validated/);
      expect(r.stdout).toMatch(/Applying migration/);
      expect(r.stdout).toMatch(/All migrations have been successfully applied/);
      expect(r.stdout).toMatch(/Migration ledger converged/);
      // Post parity notes (1.5.10): diff marker + independent CHECK/index
      // verification + honest legacy-row reporting.
      expect(r.stdout).toMatch(/No difference detected/);
      expect(r.stdout).toMatch(/pg_constraint/);
      expect(r.stdout).toMatch(/NOT been revalidated/);
      expect(dbExec(probeUrl, PROBE_SQL).exit).toBe(0);
    },
    240_000,
  );

  it(
    'the exact known legacy-ledger condition is accepted and parity-verified (clean path)',
    () => {
      // Journal already applied in the previous test, so status is clean even
      // with the archived row present — archived rows must never wedge a
      // future deploy once nothing is pending.
      const r = runCli(probeUrl);
      expect(r.exit).toBe(0);
      expect(r.stdout).toMatch(/is up to date/);
      expect(r.stdout).toMatch(/No difference detected/);
      expect(r.stdout).not.toMatch(/REFUSED/);
      expect(dbExec(probeUrl, PROBE_SQL).exit).toBe(0);
    },
    90_000,
  );

  it(
    'failed/incomplete ledger row: probe reports count from PostgreSQL, wrapper refuses pre-deploy',
    () => {
      const upd = dbExec(
        probeUrl,
        `UPDATE _prisma_migrations SET finished_at = NULL WHERE migration_name = '${BASELINE}';`,
      );
      expect(upd.exit).toBe(0);
      const probe = dbExec(probeUrl, PROBE_SQL);
      expect(probe.exit).not.toBe(0);
      expect(probe.output).toContain('DBSTATE:incomplete:1'); // PG counted the row
      expect(decodeProbe(probe.output)).toEqual({ kind: 'incomplete', count: 1 });
      const r = runCli(probeUrl);
      const all = `${r.stdout}\n${r.stderr}`;
      expect(r.exit).toBe(1);
      expect(all).toMatch(/REFUSED before deploy/);
      expect(all).toMatch(/never finished/);
      expect(all).not.toMatch(/running prisma migrate deploy/);
      expect(all).not.toMatch(/is up to date/);
      const restore = dbExec(
        probeUrl,
        `UPDATE _prisma_migrations SET finished_at = now() WHERE migration_name = '${BASELINE}' AND finished_at IS NULL AND rolled_back_at IS NULL;`,
      );
      expect(restore.exit).toBe(0);
    },
    120_000,
  );

  it(
    'rolled-back historical rows are excluded by the probe (documented design)',
    () => {
      const ins = dbExec(
        probeUrl,
        `INSERT INTO _prisma_migrations (id, checksum, finished_at, migration_name, started_at, rolled_back_at, applied_steps_count)
         VALUES (gen_random_uuid()::text, 'x', NULL, '${LEGACY_NAME}', now(), now(), 0);`,
      );
      expect(ins.exit).toBe(0);
      const probe = dbExec(probeUrl, PROBE_SQL);
      expect(probe.exit).toBe(0);
      const del = dbExec(
        probeUrl,
        `DELETE FROM _prisma_migrations WHERE migration_name = '${LEGACY_NAME}' AND rolled_back_at IS NOT NULL;`,
      );
      expect(del.exit).toBe(0);
    },
    60_000,
  );

  it(
    'orphan ledger rows: probe reports count, wrapper refuses before deploy',
    () => {
      const ins = dbExec(probeUrl, appliedRow(ORPHAN_NAME));
      expect(ins.exit).toBe(0);
      const probe = dbExec(probeUrl, PROBE_SQL);
      expect(probe.exit).not.toBe(0);
      expect(probe.output).toContain('DBSTATE:orphan:1');
      expect(decodeProbe(probe.output)).toEqual({ kind: 'orphan', count: 1 });
      const r = runCli(probeUrl);
      const all = `${r.stdout}\n${r.stderr}`;
      expect(r.exit).toBe(1);
      expect(all).toMatch(/REFUSED before deploy/);
      expect(all).toMatch(/unknown drift/);
      expect(all).not.toMatch(/running prisma migrate deploy/);
      const del = dbExec(probeUrl, `DELETE FROM _prisma_migrations WHERE migration_name = '${ORPHAN_NAME}';`);
      expect(del.exit).toBe(0);
    },
    120_000,
  );

  it(
    'missing core table (Payment dropped): invariant probe refuses before deploy',
    () => {
      recreateDb();
      initDb();
      const drop = dbExec(probeUrl, `DROP TABLE IF EXISTS "Payment" CASCADE;`);
      expect(drop.exit).toBe(0);
      const probe = dbExec(probeUrl, PROBE_SQL);
      expect(probe.exit).not.toBe(0);
      expect(decodeProbe(probe.output)).toEqual({ kind: 'missing-table', count: 1, detail: 'Payment' });
      const r = runCli(probeUrl);
      const all = `${r.stdout}\n${r.stderr}`;
      expect(r.exit).toBe(1);
      expect(all).toMatch(/REFUSED before deploy/);
      expect(all).toMatch(/required table/);
      expect(all).not.toMatch(/running prisma migrate deploy/);
    },
    180_000,
  );

  it(
    'missing critical column (Order.totalPaisa dropped): invariant probe refuses before deploy',
    () => {
      recreateDb();
      initDb();
      const drop = dbExec(probeUrl, `ALTER TABLE "Order" DROP COLUMN "totalPaisa";`);
      expect(drop.exit).toBe(0);
      const probe = dbExec(probeUrl, PROBE_SQL);
      expect(probe.exit).not.toBe(0);
      expect(decodeProbe(probe.output)).toEqual({
        kind: 'missing-column',
        count: 1,
        detail: 'Order.totalPaisa',
      });
      const r = runCli(probeUrl);
      const all = `${r.stdout}\n${r.stderr}`;
      expect(r.exit).toBe(1);
      expect(all).toMatch(/REFUSED before deploy/);
      expect(all).toMatch(/required column/);
      expect(all).not.toMatch(/running prisma migrate deploy/);
    },
    180_000,
  );

  it(
    'unexplained extra table (outside the Prisma schema): invariant probe refuses before deploy',
    () => {
      recreateDb();
      initDb();
      const junk = dbExec(probeUrl, `CREATE TABLE "ZzzJunkTable" (id integer PRIMARY KEY);`);
      expect(junk.exit).toBe(0);
      const probe = dbExec(probeUrl, PROBE_SQL);
      expect(probe.exit).not.toBe(0);
      expect(decodeProbe(probe.output)).toEqual({ kind: 'extra-table', count: 1, detail: 'ZzzJunkTable' });
      const r = runCli(probeUrl);
      const all = `${r.stdout}\n${r.stderr}`;
      expect(r.exit).toBe(1);
      expect(all).toMatch(/REFUSED before deploy/);
      expect(all).toMatch(/unexplained table/);
      expect(all).not.toMatch(/running prisma migrate deploy/);
    },
    180_000,
  );

  it(
    'missing required index (DeliveryProof_expiresAt_idx dropped): invariant probe refuses before deploy',
    () => {
      recreateDb();
      initDb();
      const drop = dbExec(probeUrl, `DROP INDEX IF EXISTS "DeliveryProof_expiresAt_idx";`);
      expect(drop.exit).toBe(0);
      const probe = dbExec(probeUrl, PROBE_SQL);
      expect(probe.exit).not.toBe(0);
      expect(decodeProbe(probe.output)).toEqual({
        kind: 'missing-index',
        count: 1,
        detail: 'DeliveryProof_expiresAt_idx',
      });
      const r = runCli(probeUrl);
      const all = `${r.stdout}\n${r.stderr}`;
      expect(r.exit).toBe(1);
      expect(all).toMatch(/REFUSED before deploy/);
      expect(all).toMatch(/required index/);
      expect(all).not.toMatch(/running prisma migrate deploy/);
    },
    180_000,
  );

  it(
    'missing required CHECK constraint (payment_status_check dropped): invariant probe refuses before deploy',
    () => {
      recreateDb();
      initDb();
      // The baseline (in the ledger after init) owns payment_status_check —
      // no p0 ledger row needed; ownership is derived from the sorted
      // active∪archive attribution.
      const drop = dbExec(probeUrl, `ALTER TABLE "Payment" DROP CONSTRAINT payment_status_check;`);
      expect(drop.exit).toBe(0);
      const probe = dbExec(probeUrl, PROBE_SQL);
      expect(probe.exit).not.toBe(0);
      expect(decodeProbe(probe.output)).toEqual({
        kind: 'missing-check',
        count: 1,
        detail: 'payment_status_check',
      });
      const r = runCli(probeUrl);
      const all = `${r.stdout}\n${r.stderr}`;
      expect(r.exit).toBe(1);
      expect(all).toMatch(/REFUSED before deploy/);
      expect(all).toMatch(/required CHECK/);
      expect(all).not.toMatch(/running prisma migrate deploy/);
    },
    180_000,
  );

  it(
    'post-deploy: Prisma-invisible drift (extra column) passes pre-probe and deploy but FAILS parity — no success claim',
    () => {
      // Proves both required behaviors at once: a successful migration does
      // NOT automatically imply parity, and unexplained drift is rejected
      // (post-deploy `migrate diff` must report "No difference detected.").
      recreateDb();
      initDb();
      expect(runCli(probeUrl).exit).toBe(0); // full happy path incl. parity
      const add = dbExec(probeUrl, `ALTER TABLE "Order" ADD COLUMN "zzzDriftCol" TEXT;`);
      expect(add.exit).toBe(0);
      // Pre-probe intentionally passes: extra COLUMNS are not invariant-checked
      // (only extra TABLES are); the POST diff is the parity gate for these.
      expect(dbExec(probeUrl, PROBE_SQL).exit).toBe(0);
      const r = runCli(probeUrl);
      const all = `${r.stdout}\n${r.stderr}`;
      expect(r.exit).toBe(1);
      expect(all).toMatch(/POST-DEPLOY VERIFICATION FAILED/);
      expect(all).toMatch(/did not report schema parity/);
      expect(r.stdout).not.toMatch(/done\./);
    },
    240_000,
  );

  it(
    'connection failure decodes to unknown; wrapper refuses and never leaks the password',
    () => {
      const bad = new URL(probeUrl);
      bad.port = '5433'; // nothing listens here
      const badUrl = bad.toString();
      const probe = dbExec(badUrl, PROBE_SQL);
      expect(probe.exit).not.toBe(0);
      expect(decodeProbe(probe.output).kind).toBe('unknown');
      const r = runCli(badUrl);
      const all = `${r.stdout}\n${r.stderr}`;
      expect(r.exit).toBe(1);
      expect(all).toMatch(/REFUSED before deploy/);
      expect(all).toMatch(/unrecognized error/);
      expect(all).not.toMatch(/running prisma migrate deploy/);
      const pass = new URL(badUrl).password;
      if (pass) expect(all).not.toContain(pass);
    },
    90_000,
  );

  it(
    'ledger table missing required columns is fatal (inconsistent ledger schema)',
    () => {
      recreateDb();
      const ddl = dbExec(probeUrl, `CREATE TABLE "_prisma_migrations" (id VARCHAR(36) PRIMARY KEY);`);
      expect(ddl.exit).toBe(0);
      const probe = dbExec(probeUrl, PROBE_SQL);
      expect(probe.exit).not.toBe(0);
      expect(decodeProbe(probe.output).kind).toBe('unknown'); // 42703 → unrecognized
      const r = runCli(probeUrl);
      const all = `${r.stdout}\n${r.stderr}`;
      expect(r.exit).toBe(1);
      expect(all).toMatch(/REFUSED before deploy/);
      expect(all).not.toMatch(/running prisma migrate deploy/);
    },
    120_000,
  );
});
