/**
 * Create a clean, baseline-managed development database and seed it.
 *
 * Creates the database (if missing) from the admin connection implied by
 * DATABASE_URL, initializes it through the documented baseline path
 * (scripts/init-database.mjs), and runs the repo seed. The result is a dev
 * database whose migration ledger matches the active baseline directory —
 * the only state where `pnpm db:dev` (guarded `migrate dev`) may run.
 *
 * Non-destructive by construction: an existing database is only reconciled,
 * never reset. Usage:
 *   DATABASE_URL=postgresql://.../faltudb_dev pnpm db:dev:new
 */
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const DB_DIR = join(ROOT, 'packages', 'db');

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
const dbname = decodeURIComponent(parsedDatabaseUrl.pathname.replace(/^\//, ''));
if (!dbname || !/^[A-Za-z0-9_]+$/.test(dbname)) {
  console.error('DATABASE_URL must include a plain database name (letters, digits, underscore).');
  process.exit(1);
}
if (process.env.NODE_ENV === 'production') {
  console.error('Refusing: db:dev:new is never allowed with NODE_ENV=production.');
  process.exit(1);
}

const adminUrl = new URL(databaseUrl);
adminUrl.pathname = '/postgres';

function dbExecute(url, sql) {
  return spawnSync('npx', ['prisma', 'db', 'execute', '--stdin'], {
    cwd: DB_DIR,
    encoding: 'utf8',
    input: sql,
    env: { ...process.env, DATABASE_URL: url },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

const probe = dbExecute(adminUrl.toString(), 'SELECT 1;');
if (probe.status !== 0) {
  console.error(`[db:dev:new] cannot reach the PostgreSQL admin database ("postgres").`);
  console.error(`${probe.stdout ?? ''}${probe.stderr ?? ''}`.slice(0, 500));
  process.exit(1);
}

const exists = dbExecute(
  adminUrl.toString(),
  `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = '${dbname}') THEN RAISE EXCEPTION 'missing'; END IF; END $$;`,
);
if (exists.status !== 0) {
  const created = dbExecute(adminUrl.toString(), `CREATE DATABASE "${dbname}";`);
  if (created.status !== 0) {
    console.error(`[db:dev:new] could not create database "${dbname}".`);
    console.error(`${created.stdout ?? ''}${created.stderr ?? ''}`.slice(0, 500));
    process.exit(1);
  }
  console.log(`[db:dev:new] created database "${dbname}"`);
} else {
  console.log(`[db:dev:new] database "${dbname}" already exists — reconciling, not resetting`);
}

console.log('[db:dev:new] initializing from the baseline migrations...');
const init = spawnSync('node', [join(ROOT, 'scripts', 'init-database.mjs')], {
  stdio: 'inherit',
  env: { ...process.env, DATABASE_URL: databaseUrl, DB_INIT_CONFIRM: 'yes' },
});
if (init.status !== 0) process.exit(init.status ?? 1);

console.log('[db:dev:new] seeding...');
const seed = spawnSync('pnpm', ['--filter', '@faltu/db', 'db:seed'], {
  stdio: 'inherit',
  env: { ...process.env, DATABASE_URL: databaseUrl, ALLOW_DEMO_SEED: 'yes' },
});
if (seed.status !== 0) process.exit(seed.status ?? 1);

console.log(`[db:dev:new] done. Database "${dbname}" on ${parsedDatabaseUrl.host} is baseline-managed.`);
console.log('[db:dev:new] point DATABASE_URL in .env at this database to use it for development.');
