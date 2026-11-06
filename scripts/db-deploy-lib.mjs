/**
 * Pure classification logic for the database deployment wrapper.
 *
 * Fail-closed contract:
 *  - Decisions about migration state come from a STRUCTURED probe
 *    (`prisma db execute` DO-block that raises DBSTATE:* exceptions), never
 *    from free-text matching on Prisma output. The probe verifies ledger
 *    hygiene (no incomplete rows, no unknown rows) AND required objects:
 *    every table/column/CHECK/index created by a LEDGER-RECORDED migration
 *    must exist (so a schema-less database with a converged ledger is
 *    rejected), plus no public tables outside the Prisma schema.
 *  - `prisma migrate status` output is DISPLAY ONLY: its exit code and text
 *    must be recognizably one of the supported Prisma 7.9.0 shapes, otherwise
 *    the run is fatal. Recognized names are parsed centrally (this module)
 *    and only ever used to identify the *known* legacy-ledger condition.
 *  - Post-deploy, Prisma-visible parity is enforced via `migrate diff`
 *    ("No difference detected." required); CHECK constraints and indexes are
 *    additionally verified against PostgreSQL catalogs (pg_constraint /
 *    pg_indexes) because Prisma cannot represent them.
 *  - Required-object derivation comes from THIS REPO'S OWN schema.prisma and
 *    migration SQL files (parsePrismaSchema / parseMigrationObjects /
 *    attributeMigrationObjects) — never from a hand-written allowlist.
 *  - Every failure path returns the original (credential-redacted) output.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/** Mask credentials in connection strings: user:password@ → ***@ and password=… params. */
export function redact(text) {
  if (typeof text !== 'string') return String(text ?? '');
  return text
    .replace(/:\/\/[^@/\s]+@/g, '://***@')
    .replace(/([?&]password=)[^&\s]+/gi, '$1***');
}

/**
 * Names listed under a `prisma migrate status` heading. Supported Prisma
 * 7.9.0 headings (verbatim, including the CLI's hardcoded directory label):
 *   "The migration have not yet been applied:"   (pending)
 *   "The migrations from the database are not found locally in prisma/migrations:"
 * A migration name is `YYYYMMDDHHMMSS_name`. Parsing stops at the first
 * non-name line — anything else is (deliberately) not understood.
 */
const HEADINGS = {
  pending: 'have not yet been applied',
  notFound: 'not found locally',
};
const NAME_RE = /^\d{14}_\S+$/;

export function parseStatusNames(output) {
  const lines = String(output ?? '').split('\n');
  const result = { pending: [], notFound: [] };
  for (const [kind, heading] of Object.entries(HEADINGS)) {
    const start = lines.findIndex((l) => l.includes(heading));
    if (start < 0) continue;
    for (const line of lines.slice(start + 1)) {
      const m = line.trim().match(NAME_RE);
      if (!m) break;
      result[kind].push(m[0]);
    }
  }
  return result;
}

/** True when the status output is the recognized "clean" shape (exit 0). */
export function isCleanStatus(output) {
  return String(output ?? '').includes('Database schema is up to date!');
}

/**
 * Parse schema.prisma (no @map in this repo) into tables and their columns.
 * Only `model X { … }` blocks are read; @@ attribute lines and comments are
 * skipped. Used for the object-invariant probe (existence only, not types).
 */
export function parsePrismaSchema(text) {
  const tables = [];
  const columns = [];
  let current = null;
  for (const raw of String(text ?? '').split('\n')) {
    const line = raw.trimEnd();
    const model = line.match(/^model\s+([A-Za-z_]\w*)\s*\{/);
    if (model) {
      current = model[1];
      tables.push(current);
      continue;
    }
    if (current && /^\s*}\s*$/.test(line)) {
      current = null;
      continue;
    }
    if (!current) continue;
    const t = line.trim();
    if (!t || t.startsWith('@@') || t.startsWith('//')) continue;
    const field = t.match(/^([A-Za-z_]\w*)\s+[A-Za-z]/);
    if (field) columns.push([current, field[1]]);
  }
  return { tables, columns };
}

/**
 * Parse OUR OWN migration SQL (controlled files, not CLI output) into the
 * objects it creates. Centralized + fixture-tested; the only text parsing in
 * this module besides `prisma migrate status` display parsing.
 */
export function parseMigrationObjects(sqlText) {
  const sql = String(sqlText ?? '');
  const flat = sql.replace(/\s+/g, ' ');
  const tables = [...sql.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?"(\w+)"/g)].map((m) => m[1]);
  const columns = [];
  for (const m of sql.matchAll(/ALTER TABLE (?:IF EXISTS )?"(\w+)"\s+ADD COLUMN (?:IF NOT EXISTS )?"(\w+)"/g)) {
    columns.push([m[1], m[2]]);
  }
  // Columns inside CREATE TABLE blocks: `"col" TYPE …` lines.
  const blocks = sql.split(/CREATE TABLE (?:IF NOT EXISTS )?"(\w+)"\s*\(/);
  for (let i = 1; i + 1 < blocks.length; i += 2) {
    const table = blocks[i];
    const body = blocks[i + 1].split(');')[0];
    for (const line of body.split('\n')) {
      const t = line.trim();
      if (!t.startsWith('"')) continue;
      const col = t.match(/^"(\w+)"\s+\S/);
      if (col) columns.push([table, col[1]]);
    }
  }
  const checks = [...flat.matchAll(/ADD CONSTRAINT\s+"?(\w+)"?\s+CHECK/gi)].map((m) => m[1]);
  const indexes = [...flat.matchAll(/CREATE (?:UNIQUE )?INDEX (?:IF NOT EXISTS )?"(\w+)"/g)].map((m) => m[1]);
  const droppedIndexes = [...flat.matchAll(/DROP INDEX (?:IF EXISTS )?"(\w+)"/gi)].map((m) => m[1]);
  return { tables, columns, checks, indexes, droppedIndexes };
}

/**
 * Attribute every object to its owning migration file. Precedence: the
 * ACTIVE directory first (name-sorted), then the ARCHIVED directory
 * (name-sorted) — an object created by both prefers the active definition
 * (the baseline dump names the final schema, so e.g. the P0 CHECKs — also
 * re-added by an archived migration — are owned by the baseline and required
 * even on fresh-initialized databases). An object is REQUIRED by the
 * invariant probe iff its owning migration is recorded in the ledger —
 * pending migrations therefore never cause false rejections.
 */
export function attributeMigrationObjects(activeDir, archiveDir) {
  const files = [];
  for (const dir of [activeDir, archiveDir]) {
    for (const name of readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
      const p = join(dir, name, 'migration.sql');
      if (existsSync(p)) files.push({ name, path: p });
    }
  }
  const owned = { tables: [], columns: [], checks: [], indexes: [] };
  // Indexes dropped or replaced by a later migration are no longer required —
  // the invariant probe must not demand removed objects (e.g. the token
  // migration replaces DeviceToken_userId_token_key with a global index).
  const dropped = new Set();
  const seen = new Set();
  for (const f of files) {
    const o = parseMigrationObjects(readFileSync(f.path, 'utf8'));
    for (const t of o.tables) {
      if (!seen.has(`t:${t}`)) { seen.add(`t:${t}`); owned.tables.push([f.name, t]); }
    }
    for (const [t, c] of o.columns) {
      const k = `c:${t}.${c}`;
      if (!seen.has(k)) { seen.add(k); owned.columns.push([f.name, t, c]); }
    }
    for (const c of o.checks) {
      if (!seen.has(`k:${c}`)) { seen.add(`k:${c}`); owned.checks.push([f.name, c]); }
    }
    for (const i of o.indexes) {
      if (!seen.has(`i:${i}`)) { seen.add(`i:${i}`); owned.indexes.push([f.name, i]); }
    }
    for (const i of o.droppedIndexes ?? []) dropped.add(i);
  }
  owned.indexes = owned.indexes.filter(([, i]) => !dropped.has(i));
  return owned;
}

/**
 * Build the full invariant probe: the ledger hygiene checks PLUS required
 * objects (tables, columns, CHECK constraints, indexes) owned by
 * ledger-recorded migrations, PLUS detection of public tables outside the
 * Prisma schema (unexplained drift). Raises DBSTATE:* exceptions.
 */
export function buildProbeSql(activeNames, archiveNames, objects = { tables: [], columns: [], checks: [], indexes: [] }, schemaTables = []) {
  const known = [...activeNames, ...archiveNames]
    .map((n) => `'${String(n).replace(/'/g, "''")}'`)
    .join(',');
  const pairs = (rows) => rows.map((r) => `(${r.map((v) => `'${String(v).replace(/'/g, "''")}'`).join(',')})`).join(',');
  const tablePairs = pairs(objects.tables);
  const columnTriples = pairs(objects.columns);
  const checkPairs = pairs(objects.checks);
  const indexPairs = pairs(objects.indexes);
  const expectedTables = [...schemaTables, '_prisma_migrations'].map((n) => `'${String(n).replace(/'/g, "''")}'`).join(',');
  const inLedger = (owner) => `EXISTS (SELECT 1 FROM _prisma_migrations m WHERE m.migration_name = p.owner)`;
  return (
    `DO $$ DECLARE n int; missing text; BEGIN\n` +
    `IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='_prisma_migrations') THEN RAISE EXCEPTION 'DBSTATE:no-ledger'; END IF;\n` +
    `SELECT count(*) INTO n FROM _prisma_migrations WHERE "finished_at" IS NULL AND "rolled_back_at" IS NULL;\n` +
    `IF n > 0 THEN RAISE EXCEPTION 'DBSTATE:incomplete:%', n; END IF;\n` +
    `SELECT count(*) INTO n FROM _prisma_migrations WHERE "migration_name" <> ALL(ARRAY[${known}]);\n` +
    `IF n > 0 THEN RAISE EXCEPTION 'DBSTATE:orphan:%', n; END IF;\n` +
    (tablePairs
      ? `SELECT string_agg(p.t, ',') INTO missing FROM (VALUES ${tablePairs}) AS p(owner,t) WHERE ${inLedger()} AND NOT EXISTS (SELECT 1 FROM information_schema.tables tb WHERE tb.table_schema='public' AND tb.table_name=p.t);\n` +
        `IF missing IS NOT NULL THEN RAISE EXCEPTION 'DBSTATE:missing-table:%', missing; END IF;\n`
      : '') +
    (columnTriples
      ? `SELECT string_agg(p.t || '.' || p.c, ',') INTO missing FROM (VALUES ${columnTriples}) AS p(owner,t,c) WHERE ${inLedger()} AND NOT EXISTS (SELECT 1 FROM information_schema.columns col WHERE col.table_schema='public' AND col.table_name=p.t AND col.column_name=p.c);\n` +
        `IF missing IS NOT NULL THEN RAISE EXCEPTION 'DBSTATE:missing-column:%', missing; END IF;\n`
      : '') +
    (checkPairs
      ? `SELECT string_agg(p.c, ',') INTO missing FROM (VALUES ${checkPairs}) AS p(owner,c) WHERE ${inLedger()} AND NOT EXISTS (SELECT 1 FROM pg_constraint pc JOIN pg_class rel ON rel.oid=pc.conrelid JOIN pg_namespace ns ON ns.oid=rel.relnamespace WHERE ns.nspname='public' AND pc.contype='c' AND pc.conname=p.c);\n` +
        `IF missing IS NOT NULL THEN RAISE EXCEPTION 'DBSTATE:missing-check:%', missing; END IF;\n`
      : '') +
    (indexPairs
      ? `SELECT string_agg(p.i, ',') INTO missing FROM (VALUES ${indexPairs}) AS p(owner,i) WHERE ${inLedger()} AND NOT EXISTS (SELECT 1 FROM pg_indexes ix WHERE ix.schemaname='public' AND ix.indexname=p.i);\n` +
        `IF missing IS NOT NULL THEN RAISE EXCEPTION 'DBSTATE:missing-index:%', missing; END IF;\n`
      : '') +
    `SELECT string_agg(table_name, ',') INTO missing FROM information_schema.tables WHERE table_schema='public' AND table_name <> ALL(ARRAY[${expectedTables}]);\n` +
    `IF missing IS NOT NULL THEN RAISE EXCEPTION 'DBSTATE:extra-table:%', missing; END IF;\n` +
    `END $$;`
  );
}

/**
 * Decode a FAILED structured-probe (`prisma db execute`) result. The probe
 * DO-block raises exactly one DBSTATE:* exception; anything else (connection
 * refusal, auth failure, empty output) decodes to 'unknown'.
 */
export function decodeProbe(output) {
  const text = String(output ?? '');
  const m = text.match(/DBSTATE:(incomplete|orphan):(\d+)/);
  if (m) return { kind: m[1], count: Number(m[2]) };
  const list = text.match(/DBSTATE:(missing-table|missing-column|missing-check|missing-index|extra-table):(.+)/);
  if (list) {
    const detail = list[2].trim().split('\n')[0];
    return { kind: list[1], count: detail.split(',').length, detail };
  }
  if (text.includes('DBSTATE:no-ledger')) return { kind: 'no-ledger' };
  return { kind: 'unknown' };
}

/**
 * Human-readable, fail-closed refusal reason for a decoded probe state.
 * `phase` is 'pre-deploy' or 'post-deploy' for message context.
 */
export function describeProbeState(d, phase) {
  const p = phase === 'post-deploy' ? 'Post-deploy' : 'Pre-deploy';
  switch (d.kind) {
    case 'incomplete':
      return `${d.count} migration ledger row(s) never finished and not rolled back — a migration failed or is incomplete. Resolve or restore before deploying (docs/DATA_MIGRATION.md §10).`;
    case 'orphan':
      return `${d.count} ledger row(s) match no known active or archived migration file — unknown drift. Investigate before deploying.`;
    case 'no-ledger':
      return 'No `_prisma_migrations` table — database is not initialized. Run `pnpm db:init` first.';
    case 'missing-table':
      return `${p} invariant violation: required table(s) missing: ${d.detail}. Refusing to deploy.`;
    case 'missing-column':
      return `${p} invariant violation: required column(s) missing: ${d.detail}. Refusing to deploy.`;
    case 'missing-check':
      return `${p} invariant violation: required CHECK constraint(s) missing: ${d.detail}. Refusing to deploy.`;
    case 'missing-index':
      return `${p} invariant violation: required index(es) missing: ${d.detail}. Refusing to deploy.`;
    case 'extra-table':
      return `${p} invariant violation: unexplained table(s) outside the Prisma schema: ${d.detail}. Refusing to deploy.`;
    default:
      return `${p} invariant probe failed with an unrecognized error (connection, configuration or unknown state). Refusing to deploy.`;
  }
}

function knownOrAbort(names, knownSets) {
  return names.filter((n) => !knownSets.some((set) => set.has(n)));
}

/**
 * Pre-deploy decision. Inputs are raw subprocess facts; output is a decision,
 * never a side effect.
 *
 * @param {object} p
 * @param {boolean} p.probeOk          probe subprocess exit === 0
 * @param {string}  p.probeOutput      probe stdout+stderr (redacted by caller)
 * @param {number|null} p.statusExit   `migrate status` exit code
 * @param {string}  p.statusOutput     status stdout+stderr (redacted by caller)
 * @param {Set<string>} p.activeNames  migrations in the active directory
 * @param {Set<string>} p.archiveNames migrations in the archived directory
 * @param {boolean} [p.invariantOk]    object-invariant probe exit === 0
 * @param {string}  [p.invariantOutput] invariant probe output (redacted)
 * @returns {{ok: boolean, fatalReason?: string, notes?: string[]}}
 */
export function decidePreDeploy({ probeOk, probeOutput, statusExit, statusOutput, activeNames, archiveNames, invariantOk = true, invariantOutput = '' }) {
  if (!probeOk) {
    const d = decodeProbe(probeOutput);
    return { ok: false, fatalReason: describeProbeState(d, 'pre-deploy') };
  }
  if (invariantOk === false) {
    return { ok: false, fatalReason: describeProbeState(decodeProbe(invariantOutput), 'pre-deploy') };
  }
  if (statusExit === 0 && isCleanStatus(statusOutput)) return { ok: true, notes: [] };
  // Non-clean (or non-zero) status: it must be recognizable as pending
  // migrations and/or the known archived-ledger condition — nothing else.
  const { pending, notFound } = parseStatusNames(statusOutput);
  const unknown = knownOrAbort([...pending, ...notFound], [activeNames, archiveNames]);
  if (unknown.length > 0) {
    return { ok: false, fatalReason: `migrate status reported unrecognized state (unknown names: ${unknown.join(', ')}). Refusing to deploy.` };
  }
  if (pending.length === 0 && notFound.length === 0) {
    return { ok: false, fatalReason: 'migrate status output is empty or does not match any supported Prisma 7.9.0 shape. Refusing to deploy.' };
  }
  const notes = [];
  if (notFound.length > 0) {
    notes.push(
      `${notFound.length} ledger row(s) reference archived (non-active) migrations — the documented ` +
        'legacy-ledger condition (docs/DATA_MIGRATION.md §15). They are preserved, NOT validated by the active path.',
    );
  }
  if (pending.length > 0) notes.push(`${pending.length} pending migration(s) will be applied.`);
  return { ok: true, notes };
}

/**
 * Post-deploy decision: stricter than pre-deploy — the ledger must have
 * converged, Prisma-visible parity must hold (`migrate diff` reports "No
 * difference detected.") and the object-invariant probe must pass (CHECK
 * constraints and indexes, which `migrate diff` cannot see, are part of it).
 */
export function decidePostDeploy({ probeOk, probeOutput, statusExit, statusOutput, invariantOk = true, invariantOutput = '', diffOk = true, diffOutput = '' }) {
  if (!probeOk) {
    const d = decodeProbe(probeOutput);
    return { ok: false, fatalReason: describeProbeState(d, 'post-deploy') };
  }
  if (statusExit !== 0 || !isCleanStatus(statusOutput)) {
    return { ok: false, fatalReason: 'Post-deployment `migrate status` did not report a converged state. Refusing to declare success.' };
  }
  if (invariantOk === false) {
    return { ok: false, fatalReason: describeProbeState(decodeProbe(invariantOutput), 'post-deploy') };
  }
  if (diffOk === false) {
    return {
      ok: false,
      fatalReason: 'Post-deployment `migrate diff` did not report schema parity (Prisma-visible drift remains). Refusing to declare success.',
      detail: diffOutput,
    };
  }
  return {
    ok: true,
    notes: [
      'Migration ledger converged: no pending and no unfinished rows.',
      'Prisma-visible parity verified: `migrate diff` reported "No difference detected."; CHECK constraints and indexes were verified against PostgreSQL catalogs (pg_constraint / pg_indexes).',
      'Archived legacy-ledger rows, if any, remain preserved; their historical SQL has NOT been revalidated by the active directory.',
    ],
  };
}
