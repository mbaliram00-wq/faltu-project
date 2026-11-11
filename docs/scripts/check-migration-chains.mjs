#!/usr/bin/env node
/**
 * Migration-chain check (Phases 2C of the integration-recovery program).
 *
 * Phase 1 shipped a migration under the ARCHIVE directory
 * (`prisma/migrations`) while the Prisma CLI only discovers migrations in the
 * ACTIVE directory (`prisma/migrations-baseline`, see
 * packages/db/prisma/prisma.config.ts `migrations.path`). The production
 * consequence: `migrate deploy` skipped the migration, post-deploy
 * `migrate diff` reported unacceptable parity, and the db-deploy fail-closed
 * wrapper refused with exit 1. `pnpm verify` never caught it because the
 * integration suite builds the test schema with `db push`.
 *
 * Guarantees (zero I/O against databases — file system only):
 *  1. Every DEPLOYABLE migration lives inside the configured discovery path,
 *     i.e. no forward (post-baseline) history in the archive.
 *  2. Naming (`<14-digit UTC timestamp>_<snake_case>`), a non-empty
 *     migration.sql per directory, and the provider lock file.
 *  3. No duplicate migration identifiers within one chain.
 *  4. Baseline/active/archive boundaries are not confused:
 *     nothing pre-baseline in the active chain; only the frozen baseline
 *     copy (+ strictly older history) may sit in the archive; no post-
 *     baseline directory may exist in both directories at once.
 *
 * Exit 1 with file-path-specific messages on any violation, 0 when clean.
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(__dirname, '../..');

/** Active-chain config lives beside schema.prisma (package `@faltu/db`). */
export const dbDir = join(ROOT, 'packages', 'db', 'prisma');

/** `<14-digit UTC timestamp>_<snake_case identifier>` — the repo convention. */
export const MIG_NAME_RE = /^(\d{14})_[a-z0-9_]+$/;
const BASELINE_RE = /_baseline_schema$/;
const TS_PREFIX_RE = /^\d{14}/;

/**
 * Read the configured migrations path out of prisma.config.ts
 * (`migrations: { path: '...' }`) — canonical when the guard runs on the
 * real repo, overridable when running against test fixtures.
 */
export function resolveActivePath(root) {
  const pkgDbDir = join(root, 'packages', 'db', 'prisma');
  const configPath = join(root, 'packages', 'db', 'prisma.config.ts');
  if (!existsSync(configPath)) {
    return { error: `missing configuration: ${configPath}` };
  }
  const m = readFileSync(configPath, 'utf8').match(/migrations\s*:\s*\{[\s\S]{0,400}?path\s*:\s*(['"])([^'"]+)\1/);
  if (!m || !m[2]) {
    return { error: `${configPath}: no migrations.path configured — cannot check deployment chain` };
  }
  return { configPath, activeDir: resolve(join(root, 'packages', 'db'), m[2]), raw: m[2] };
}

function listMigDirs(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
  } catch {
    return [];
  }
}

/** sql must exist and contain at least one non-whitespace line. */
function hasMigrationSql(dirPath) {
  const p = join(dirPath, 'migration.sql');
  if (!existsSync(p)) return { p, ok: false, reason: 'missing migration.sql' };
  const trimmed = readFileSync(p, 'utf8').trim();
  if (!trimmed) return { p, ok: false, reason: 'migration.sql exists but is empty' };
  return { p, ok: true };
}

/**
 * Validate one migration chain.
 * `errors` collects `{ file, problem }` with actionable file paths.
 */
export function validateChain(root, opts = {}) {
  const errors = [];
  const notes = [];
  const push = (file, problem) => errors.push({ file, problem });

  const found = opts.activeDir
    ? { configPath: join(root, 'packages', 'db', 'prisma.config.ts'), activeDir: opts.activeDir }
    : resolveActivePath(root);
  if (found.error) {
    push(found.error, 'cannot determine the Prisma migrations discovery path');
    return { errors, notes, checked: 0 };
  }
  const { configPath, activeDir } = found;
  if (!existsSync(activeDir)) {
    push(activeDir, 'configured migrations.path does not exist (see prisma.config.ts)');
    return { errors, notes, checked: 0 };
  }

  // Active chain: naming, sql, lock file.
  const lock = join(activeDir, 'migration_lock.toml');
  if (!existsSync(lock)) {
    push(lock, 'missing migration_lock.toml — Prisma CLI needs the provider lock in the active chain');
  }
  const activeNames = listMigDirs(activeDir);
  for (const name of activeNames) {
    const dirPath = join(activeDir, name);
    if (!MIG_NAME_RE.test(name)) {
      push(dirPath, `bad migration directory name (expected <14-digit timestamp>_${'{snake_case}'}): ${name}`);
      continue;
    }
    const sql = hasMigrationSql(dirPath);
    if (!sql.ok) {
      push(sql.p, sql.reason);
    }
  }
  // Duplicate timestamps inside the active chain.
  const activeTs = new Map();
  for (const name of activeNames) {
    const ts = name.match(TS_PREFIX_RE)?.[0];
    if (!ts) continue;
    const prev = activeTs.get(ts);
    if (prev) {
      push(join(activeDir, name), `duplicate migration timestamp ${ts} (already claimed by ${prev})`);
    } else activeTs.set(ts, name);
  }

  // Archive chain (sibling of the active dir, no `-baseline` suffix).
  const base = dirname(activeDir);
  const baseName = activeDir.split('/').pop() ?? '';
  const archiveDir = join(base, baseName.replace(/-baseline$/, ''));
  const hasArchive = existsSync(archiveDir) && archiveDir !== activeDir;

  // Baseline anchor — required when the archive mechanism is in use.
  const baselineDirName = activeNames.find((n) => BASELINE_RE.test(n));
  const anchorTs = baselineDirName ? baselineDirName.match(TS_PREFIX_RE)?.[0] : undefined;
  if (hasArchive && !baselineDirName) {
    push(activeDir, 'no *_baseline_schema in the active chain — can it archive correctly?');
  }

  // Pre-baseline directories never belong in the active chain (pure active
  // rule — independent of whether an archive exists).
  for (const name of activeNames) {
    const ts = name.match(TS_PREFIX_RE)?.[0];
    if (anchorTs && ts && Number(ts) < Number(anchorTs)) {
      push(join(activeDir, name), `pre-baseline directory inside the active chain (${anchorTs} is the baseline) — belongs in the archive`);
    }
  }

  if (hasArchive && anchorTs) {
    const archiveNames = listMigDirs(archiveDir);
    const archiveTs = new Map();
    for (const name of archiveNames) {
      const dirPath = join(archiveDir, name);
      if (!MIG_NAME_RE.test(name)) {
        push(dirPath, `bad archive directory name: ${name}`);
        continue;
      }
      const sql = hasMigrationSql(dirPath);
      if (!sql.ok) push(sql.p, sql.reason);
      const ts = name.match(TS_PREFIX_RE)?.[0];
      if (!ts) continue;
      const prev = archiveTs.get(ts);
      if (prev) push(dirPath, `duplicate archive timestamp ${ts} (already claimed by ${prev})`);
      else archiveTs.set(ts, name);

      const activeCopy = activeNames.includes(name);
      if (ts === anchorTs) continue; // frozen baseline copy is the intentional overlap
      if (Number(ts) > Number(anchorTs)) {
        if (activeCopy) {
          push(join(archiveDir, name), `post-baseline migration exists in BOTH the archive and the active chain (${join(activeDir, name)}) — delete the archive copy`);
        } else {
          push(dirPath, `post-baseline (deployable) history outside the configured discovery path — the Prisma CLI never sees it; move to ${activeDir} or squash into a new baseline`);
        }
      } else if (activeCopy) {
        push(join(archiveDir, name), `pre-baseline migration also in the active chain (${join(activeDir, name)}) — keep pre-baseline history archived only`);
      }
    }
  }

  return { errors, notes, checked: activeNames.length };
}

function main() {
  const result = validateChain(ROOT);
  for (const e of result.errors) {
    console.error(`  ✗ ${e.file}`);
    console.error(`      ${e.problem}`);
  }
  console.log(`━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
  console.log(`  Migration chains: checked=${result.checked} dirs  problems=${result.errors.length}`);
  console.log(`━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
  if (result.errors.length > 0) {
    console.error(' ✗ Migration-chain check failed — fix placement before deploying (docs/DATA_MIGRATION.md).');
    process.exit(1);
  }
  console.log(' ✓ Migration-chain check passed.');
}

// Run directly (pnpm check:migration-chains); imported by tests otherwise.
if (process.argv[1] === fileURLToPath(import.meta.url)) main();
