/**
 * REAL-PostgreSQL integration test for the fail-closed deployment wrapper
 * (Phase 1.5.9). Unlike scripts/db-deploy.test.ts (fake `npx`, zero DB), this
 * suite runs the actual `npx prisma db execute` / `migrate status` /
 * `migrate deploy` subprocess chain against a DISPOSABLE PostgreSQL database
 * that it creates and drops itself.
 *
 * Guardrails:
 *  - The target database name is hardcoded (`faltudb_probe_test`) and is
 *    re-validated through assertIsolatedTestDatabase before ANY statement is
 *    sent — it must contain "test", live on the TEST_DATABASE_URL server, and
 *    differ from the development DATABASE_URL.
 *  - The suite NEVER touches faltudb or the TEST_DATABASE_URL database; only
 *    its own disposable database.
 *  - Runs under `pnpm test:integration` (vitest.integration.ts); the default
 *    unit suite excludes `*.integration.test.ts`.
 *  - Fakes nothing: DBSTATE decoding, SQLSTATE propagation, migrate status
 *    shapes and the real `migrate deploy` are all exercised for real.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildProbeSql, decodeProbe } from './db-deploy-lib.mjs';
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
const PROBE_DB = 'faltudb_probe_test';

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

// The EXACT statement the CLI sends (same builder, same known-name inputs).
const PROBE_SQL = probeUrl ? buildProbeSql(dirNames(ACTIVE_DIR), dirNames(ARCHIVE_DIR)) : '';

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

d('db-deploy wrapper against real disposable PostgreSQL (Phase 1.5.9)', () => {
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
    'fresh install: init records the baseline; wrapper really applies the pending migration and converges',
    () => {
      const init = spawnSync(process.execPath, [INIT], {
        encoding: 'utf8',
        env: { ...process.env, DATABASE_URL: probeUrl, DB_INIT_CONFIRM: 'yes' },
      });
      expect(init.status).toBe(0);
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
      expect(r.stdout).toMatch(/parity is NOT asserted/);
      expect(dbExec(probeUrl, PROBE_SQL).exit).toBe(0);
    },
    180_000,
  );

  it(
    'the exact known legacy-ledger condition is accepted only after structural checks (clean path)',
    () => {
      // Journal already applied in the previous test, so status is clean even
      // with the archived row present — archived rows must never wedge a
      // future deploy once nothing is pending.
      const r = runCli(probeUrl);
      expect(r.exit).toBe(0);
      expect(r.stdout).toMatch(/is up to date/);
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

  it(
    'documented limitation: ledger-converged but schema-less database still exits 0 — parity is NOT asserted',
    () => {
      // Rebuild a healthy state (init + deploy), then drop every application
      // table while keeping the ledger intact.
      recreateDb();
      const init = spawnSync(process.execPath, [INIT], {
        encoding: 'utf8',
        env: { ...process.env, DATABASE_URL: probeUrl, DB_INIT_CONFIRM: 'yes' },
      });
      expect(init.status).toBe(0);
      expect(runCli(probeUrl).exit).toBe(0);
      const drop = dbExec(
        probeUrl,
        `DO $$ DECLARE t record; BEGIN
           FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename <> '_prisma_migrations'
           LOOP EXECUTE format('DROP TABLE IF EXISTS %I CASCADE', t.tablename); END LOOP;
         END $$;`,
      );
      expect(drop.exit).toBe(0);
      const r = runCli(probeUrl);
      // The wrapper's contract: ledger hygiene + recognizable status. It does
      // NOT claim schema parity — that is why the disclaimer note exists.
      expect(r.exit).toBe(0);
      expect(r.stdout).toMatch(/is up to date/);
      expect(r.stdout).toMatch(/parity is NOT asserted/);
    },
    240_000,
  );
});
