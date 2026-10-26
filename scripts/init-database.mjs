import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const DB_DIR = join(ROOT, 'packages', 'db');
const MIGRATIONS_DIR = join(DB_DIR, 'prisma', 'migrations-baseline');
const BASELINE = '20261025150000_baseline_schema';


import { openSync, closeSync, unlinkSync, writeFileSync } from 'node:fs';
const lockPath = join(ROOT, '.init-database.lock');
function acquireLock() {
  try {
    const fd = openSync(lockPath, 'wx');
    writeFileSync(fd, String(process.pid));
    const release = () => { try { closeSync(fd); } catch {} try { unlinkSync(lockPath); } catch {} };
    process.on('exit', release);
    process.on('SIGINT', () => { release(); process.exit(130); });
    process.on('SIGTERM', () => { release(); process.exit(143); });
    return fd;
  } catch {
    let stale = false;
    try {
      const pid = Number(readFileSync(lockPath, 'utf8').trim());
      if (Number.isInteger(pid) && pid > 0) {
        try { process.kill(pid, 0); } catch { stale = true; }
      } else {
        stale = true;
      }
    } catch {
      stale = true;
    }
    if (stale) {
      try { unlinkSync(lockPath); } catch {}
      return acquireLock();
    }
    console.error('Another init-database process is running (lock: .init-database.lock).');
    process.exit(1);
  }
}
acquireLock();

if (process.env.DB_INIT_CONFIRM !== 'yes') {
  console.error('Refusing to run: set DB_INIT_CONFIRM=yes to acknowledge this database operation.');
  process.exit(1);
}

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

if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PRODUCTION_DB_INIT !== 'yes') {
  console.error('Refusing to initialize a production database without ALLOW_PRODUCTION_DB_INIT=yes.');
  process.exit(1);
}

function prisma(args, input) {
  return execFileSync('npx', ['prisma', ...args.split(' ')], {
    cwd: DB_DIR,
    encoding: 'utf8',
    env: { ...process.env, DATABASE_URL: databaseUrl },
    input,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

function tryPrisma(args, input) {
  try {
    return { ok: true, output: prisma(args, input) };
  } catch (err) {
    const e = err;
    const out = [e.stdout, e.stderr].filter(Boolean).map(String).join('');
    return { ok: false, output: out || String(e.message ?? err) };
  }
}

const probe = tryPrisma('db execute --stdin', "DO $$ BEGIN IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='User') THEN RAISE EXCEPTION 'INITIALIZED'; END IF; END $$;");
const initialized = !probe.ok && probe.output.includes('INITIALIZED');
if (!probe.ok && !initialized) {
  console.error('Database probe failed:', probe.output.slice(0, 500));
  process.exit(1);
}

const migrationDirs = readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();
const historicalMigrationDirs = migrationDirs.filter((name) => name <= BASELINE);

function bulkMigrationInsertSql() {
  const values = historicalMigrationDirs.map((name) => {
    const sql = readFileSync(join(MIGRATIONS_DIR, name, 'migration.sql'), 'utf8');
    const checksum = createHash('sha256').update(sql).digest('hex');
    const safeName = name.replace(/'/g, "''");
    return `INSERT INTO "_prisma_migrations" ("id","checksum","finished_at","migration_name","logs","rolled_back_at","started_at","applied_steps_count")
SELECT gen_random_uuid(),'${checksum}',now(),'${safeName}',NULL,NULL,now(),1
WHERE NOT EXISTS (SELECT 1 FROM "_prisma_migrations" WHERE "migration_name"='${safeName}');`;
  }).join('\n');
  return `CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
  "id" VARCHAR(36) NOT NULL,
  "checksum" VARCHAR(64) NOT NULL,
  "finished_at" TIMESTAMPTZ,
  "migration_name" VARCHAR(255) NOT NULL,
  "logs" TEXT,
  "rolled_back_at" TIMESTAMPTZ,
  "started_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "applied_steps_count" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "_prisma_migrations_pkey" PRIMARY KEY ("id")
);
${values}`;
}

if (!initialized) {
  console.log('[init-db] empty database detected; applying baseline schema');
  const baselineSql = readFileSync(join(MIGRATIONS_DIR, BASELINE, 'migration.sql'), 'utf8');
  const applied = tryPrisma('db execute --stdin', baselineSql);
  if (!applied.ok) {
    console.error('Baseline application failed:', applied.output.slice(0, 1000));
    process.exit(1);
  }
  const reconciled = tryPrisma('db execute --stdin', bulkMigrationInsertSql());
  if (!reconciled.ok) {
    console.error('Migration history reconciliation failed:', reconciled.output.slice(0, 1000));
    process.exit(1);
  }
  console.log('[init-db] baseline applied and migration history reconciled');
} else {
  console.log('[init-db] existing database detected; reconciling baseline migration record');
  const reconciled = tryPrisma('db execute --stdin', bulkMigrationInsertSql());
  if (!reconciled.ok) {
    console.error('Migration history reconciliation failed:', reconciled.output.slice(0, 1000));
    process.exit(1);
  }
  console.log('[init-db] applying pending migrations');
  const deployed = tryPrisma('migrate deploy');
  if (!deployed.ok) {
    console.error('Migration deploy failed:', deployed.output.slice(0, 1000));
    process.exit(1);
  }
}

console.log('[init-db] migration status:');
// Informational only — a non-clean status (e.g. stray uncommitted migration
// files on a dev machine) must not crash the script after init succeeded.
const statusResult = tryPrisma('migrate status');
console.log(statusResult.output || statusResult);
if (!statusResult.ok || !statusResult.output.includes('Database schema is up to date!')) {
  console.log('[init-db] note: migration status is not clean (see above). Initialization steps completed; investigate before deploying (pnpm db:deploy).');
}
