/**
 * Deterministic file-system tests for the migration-chain guard
 * (docs/scripts/check-migration-chains.mjs). Builds disposable fixture trees
 * in tmp — no database, no repo mutation.
 */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { validateChain, MIG_NAME_RE } from '../docs/scripts/check-migration-chains.mjs';

const BASELINE = '20261025150000_baseline_schema';
const FORWARD = '20261107120000_payment_razorpay_order_correlation';
const HISTORY = '20260921120000_delivery_proof_cod';
const SQL = 'CREATE TABLE "T" (id int primary key);';

const roots: string[] = [];

const tmpRoot = () => {
  const root = mkdtempSync(join(tmpdir(), 'migchain-'));
  roots.push(root);
  return root;
};

function writeChain(
  root: string,
  {
    active = [BASELINE, FORWARD],
    archive = [HISTORY],
    sqlless = [],
    nameless = [],
    dupeTs = false,
    config = "export default { migrations: { path: 'prisma/migrations-baseline' } };",
    writeConfig = true,
  }: {
    active?: string[];
    archive?: string[];
    sqlless?: string[];
    nameless?: string[];
    dupeTs?: boolean;
    config?: string;
    writeConfig?: boolean;
  } = {},
) {
  const pkgDb = join(root, 'packages', 'db', 'prisma');
  const activeDir = join(pkgDb, 'migrations-baseline');
  if (writeConfig) {
    mkdirSync(pkgDb, { recursive: true });
    writeFileSync(join(root, 'packages', 'db', 'prisma.config.ts'), config);
  }
  const names = dupeTs ? [...active, '20261107120000_also_forward'] : active;
  for (const name of [...names, ...sqlless, ...nameless]) {
    mkdirSync(join(activeDir, name), { recursive: true });
  }
  for (const name of names) writeFileSync(join(activeDir, name, 'migration.sql'), SQL);
  if (writeConfig) writeFileSync(join(activeDir, 'migration_lock.toml'), 'provider = "postgresql"\n');
  const archiveDir = join(pkgDb, 'migrations');
  for (const name of archive) {
    mkdirSync(join(archiveDir, name), { recursive: true });
    writeFileSync(join(archiveDir, name, 'migration.sql'), SQL);
  }
  return { activeDir, archiveDir };
}

afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

describe('migration-chain guard (file fixtures, no DB)', () => {
  it('accepts the canonical layout: active baseline+forward, pre-baseline history archived', () => {
    const root = tmpRoot();
    writeChain(root);
    const r = validateChain(root);
    expect(r.errors).toEqual([]);
    expect(r.checked).toBe(2);
  });

  it('rejects forward (post-baseline) migrations left in the archive — the Phase-1 failure shape', () => {
    const root = tmpRoot();
    writeChain(root, { active: [BASELINE], archive: [HISTORY, FORWARD] });
    const r = validateChain(root);
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]!.file).toContain(join('migrations', FORWARD));
    expect(r.errors[0]!.problem).toMatch(/outside the configured discovery path/);
  });

  it('flags a post-baseline directory duplicated into both chains', () => {
    const root = tmpRoot();
    writeChain(root, { active: [BASELINE, FORWARD], archive: [HISTORY, FORWARD] });
    const r = validateChain(root);
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]!.problem).toMatch(/BOTH the archive and the active chain/);
  });

  it('requires a non-empty migration.sql per directory', () => {
    const root = tmpRoot();
    writeChain(root, { sqlless: ['20261029110000_missing_sql'] });
    const r = validateChain(root);
    const file = r.errors.find((e) => e.file.endsWith(join('20261029110000_missing_sql', 'migration.sql')));
    expect(file?.problem).toMatch(/missing migration\.sql/);
  });

  it('rejects directories that are not migration identifiers', () => {
    const root = tmpRoot();
    writeChain(root, { nameless: ['legacy-thing'] });
    const r = validateChain(root);
    expect(r.errors[0]!.problem).toMatch(/bad migration directory name/);
  });

  it('rejects duplicate timestamps inside the active chain', () => {
    const root = tmpRoot();
    writeChain(root, { dupeTs: true });
    const r = validateChain(root);
    expect(r.errors.some((e) => e.problem.includes('duplicate migration timestamp 20261107120000'))).toBe(true);
  });

  it('keeps the frozen baseline copy in the archive legal', () => {
    const root = tmpRoot();
    writeChain(root, { archive: [HISTORY, BASELINE] });
    expect(validateChain(root).errors).toEqual([]);
  });

  it('rejects pre-baseline directories inside the active chain', () => {
    const root = tmpRoot();
    writeChain(root, { active: [HISTORY, BASELINE, FORWARD], archive: [] });
    const r = validateChain(root);
    expect(r.errors.some((e) => e.problem.includes('pre-baseline directory inside the active chain'))).toBe(true);
  });

  it('fails closed when prisma.config.ts cannot name a discovery path', () => {
    const root = tmpRoot();
    writeChain(root, { writeConfig: false });
    const r = validateChain(root);
    expect(r.errors[0]!.file).toContain('prisma.config.ts');
  });

  it('name regex matches the repo convention and nothing else', () => {
    expect(MIG_NAME_RE.test(BASELINE)).toBe(true);
    expect(MIG_NAME_RE.test(FORWARD)).toBe(true);
    expect(MIG_NAME_RE.test('2026110712000_short')).toBe(false);
    expect(MIG_NAME_RE.test('20261107120000_CamelCase')).toBe(false);
    expect(MIG_NAME_RE.test('not_timestamped')).toBe(false);
  });
});
