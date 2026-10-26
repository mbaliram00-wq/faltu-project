/**
 * Guarded `prisma migrate dev` wrapper — the ONLY supported way to generate
 * migrations against a shared development database.
 *
 * `migrate dev` offers a DESTRUCTIVE schema reset when the target database's
 * `_prisma_migrations` ledger contains rows for migrations that are not in
 * the active directory (our archived legacy history). Accepting that prompt
 * destroys all business data. This wrapper refuses to start when the target
 * database carries such rows, so generation can only ever target a
 * baseline-managed database (create one with `pnpm db:dev:new`).
 *
 * Also refuses to run with NODE_ENV=production and requires `--name` so an
 * interactive prompt can never swallow piped stdin as a migration name.
 */
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const DB_DIR = join(ROOT, 'packages', 'db');
const ACTIVE_DIR = join(DB_DIR, 'prisma', 'migrations-baseline');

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

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing: `migrate dev` is never allowed with NODE_ENV=production.');
  process.exit(1);
}

const userArgs = process.argv.slice(2);
if (!userArgs.some((a) => a === '--name' || a.startsWith('--name='))) {
  console.error('[db:dev] pass --name <migration-name> — an unnamed dev run can consume piped stdin as a migration name.');
  process.exit(1);
}

const activeNames = readdirSync(ACTIVE_DIR, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
const safeNames = activeNames.map((n) => `'${n.replace(/'/g, "''")}'`).join(',');

// Fail closed: any ledger row outside the active directory means a legacy
// (or drifted) database — exactly the state where `migrate dev` offers a
// destructive reset.
const probe = spawnSync('npx', ['prisma', 'db', 'execute', '--stdin'], {
  cwd: DB_DIR,
  encoding: 'utf8',
  input:
    `DO $$ DECLARE n int; BEGIN\n` +
    `SELECT count(*) INTO n FROM "_prisma_migrations" WHERE "migration_name" <> ALL(ARRAY[${safeNames}]);\n` +
    `IF n > 0 THEN RAISE EXCEPTION 'LEGACY_LEDGER:%', n; END IF;\n` +
    `END $$;`,
  env: { ...process.env, DATABASE_URL: databaseUrl },
  stdio: ['pipe', 'pipe', 'pipe'],
});
const probeOutput = `${probe.stdout ?? ''}${probe.stderr ?? ''}`;
if (probe.status !== 0) {
  if (probeOutput.includes('LEGACY_LEDGER')) {
    console.error(
      `[db:dev] REFUSED: database "${decodeURIComponent(parsedDatabaseUrl.pathname.slice(1))}" carries ` +
        `${probeOutput.match(/LEGACY_LEDGER:(\d+)/)?.[1] ?? 'unknown'} migration ledger row(s) outside the active ` +
        'migrations directory. `migrate dev` would offer a destructive reset here. ' +
        'Create a baseline-managed database with `pnpm db:dev:new` (docs/DATA_MIGRATION.md).',
    );
    process.exit(1);
  }
  if (!probeOutput.includes('does not exist')) {
    // Ambiguous state (unreachable, permissions, ...) — never guess.
    console.error('[db:dev] REFUSED: could not verify the migration ledger.');
    console.error(probeOutput.slice(0, 500));
    process.exit(1);
  }
  // No `_prisma_migrations` table: an unmanaged/fresh database — `migrate dev`
  // can initialize it by replaying the active directory (baseline only).
  console.log('[db:dev] no migration ledger found — dev may initialize it from the active baseline.');
}

console.log('[db:dev] ledger check passed; running prisma migrate dev...');
const dev = spawnSync('npx', ['prisma', 'migrate', 'dev', ...userArgs], {
  cwd: DB_DIR,
  stdio: 'inherit',
  env: { ...process.env, DATABASE_URL: databaseUrl },
});
process.exit(dev.status ?? 1);
