/**
 * Pure classification logic for the database deployment wrapper.
 *
 * Fail-closed contract:
 *  - Decisions about migration state come from a STRUCTURED ledger probe
 *    (`prisma db execute` DO-block that raises DBSTATE:* exceptions), never
 *    from free-text matching on Prisma output.
 *  - `prisma migrate status` output is DISPLAY ONLY: its exit code and text
 *    must be recognizably one of the supported Prisma 7.9.0 shapes, otherwise
 *    the run is fatal. Recognized names are parsed centrally (this module)
 *    and only ever used to identify the *known* legacy-ledger condition.
 *  - "Schema parity" is never claimed: the probe verifies ledger hygiene
 *    (no incomplete rows, no unknown rows) — CHECK constraints and
 *    non-Prisma objects are invisible to Prisma tooling.
 *  - Every failure path returns the original (credential-redacted) output.
 */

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
 * Decode a FAILED structured-probe (`prisma db execute`) result. The probe
 * DO-block raises exactly one DBSTATE:* exception; anything else (connection
 * refusal, auth failure, empty output) decodes to 'unknown'.
 */
export function decodeProbe(output) {
  const text = String(output ?? '');
  const m = text.match(/DBSTATE:(incomplete|orphan):(\d+)/);
  if (m) return { kind: m[1], count: Number(m[2]) };
  if (text.includes('DBSTATE:no-ledger')) return { kind: 'no-ledger' };
  return { kind: 'unknown' };
}

function knownOrAbort(names, knownSets) {
  return names.filter((n) => !knownSets.some((set) => set.has(n)));
}

/**
 * Build the exact read-only ledger probe SQL the CLI runs via
 * `prisma db execute --stdin`. Kept in the pure lib so tests execute the
 * same statement against real PostgreSQL. Raises DBSTATE:* exceptions:
 *  - DBSTATE:no-ledger      _prisma_migrations does not exist
 *  - DBSTATE:incomplete:N   N rows never finished and not rolled back
 *                           (rolled-back historical rows are excluded)
 *  - DBSTATE:orphan:N       N rows match no known active/archived file
 */
export function buildProbeSql(activeNames, archiveNames) {
  const known = [...activeNames, ...archiveNames]
    .map((n) => `'${String(n).replace(/'/g, "''")}'`)
    .join(',');
  return (
    `DO $$ DECLARE n int; BEGIN\n` +
    `IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='_prisma_migrations') THEN RAISE EXCEPTION 'DBSTATE:no-ledger'; END IF;\n` +
    `SELECT count(*) INTO n FROM _prisma_migrations WHERE "finished_at" IS NULL AND "rolled_back_at" IS NULL;\n` +
    `IF n > 0 THEN RAISE EXCEPTION 'DBSTATE:incomplete:%', n; END IF;\n` +
    `SELECT count(*) INTO n FROM _prisma_migrations WHERE "migration_name" <> ALL(ARRAY[${known}]);\n` +
    `IF n > 0 THEN RAISE EXCEPTION 'DBSTATE:orphan:%', n; END IF;\n` +
    `END $$;`
  );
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
 * @returns {{ok: boolean, fatalReason?: string, notes?: string[]}}
 */
export function decidePreDeploy({ probeOk, probeOutput, statusExit, statusOutput, activeNames, archiveNames }) {
  if (!probeOk) {
    const d = decodeProbe(probeOutput);
    const known = d.kind === 'incomplete'
      ? `${d.count} migration ledger row(s) never finished and not rolled back — a migration failed or is incomplete. Resolve or restore before deploying (docs/DATA_MIGRATION.md §10).`
      : d.kind === 'orphan'
        ? `${d.count} ledger row(s) match no known active or archived migration file — unknown drift. Investigate before deploying.`
        : d.kind === 'no-ledger'
          ? 'No `_prisma_migrations` table — database is not initialized. Run `pnpm db:init` first.'
          : 'Migration-state probe failed with an unrecognized error (connection, configuration or unknown state). Refusing to deploy.';
    return { ok: false, fatalReason: known };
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
 * converged. Any probe failure or non-clean status is fatal.
 */
export function decidePostDeploy({ probeOk, probeOutput, statusExit, statusOutput }) {
  if (!probeOk) {
    const d = decodeProbe(probeOutput);
    return {
      ok: false,
      fatalReason:
        d.kind === 'incomplete'
          ? `Post-deploy probe found ${d.count} unfinished ledger row(s) — the deployment did not fully apply. Inspect and recover (docs/DATA_MIGRATION.md §10).`
          : d.kind === 'orphan'
            ? `Post-deploy probe found ${d.count} ledger row(s) outside the known migration set.`
            : d.kind === 'no-ledger'
              ? 'Post-deploy probe found no `_prisma_migrations` table.'
              : 'Post-deploy migration-state probe failed with an unrecognized error.',
    };
  }
  if (statusExit !== 0 || !isCleanStatus(statusOutput)) {
    return { ok: false, fatalReason: 'Post-deployment `migrate status` did not report a converged state. Refusing to declare success.' };
  }
  return {
    ok: true,
    notes: [
      'Migration ledger converged: no pending and no unfinished rows.',
      'Archived legacy-ledger rows, if any, remain preserved and unvalidated by the active path.',
      'Schema parity is NOT asserted by this tool — CHECK constraints and non-Prisma objects are invisible to Prisma; verify separately (migrate diff + pg_constraint).',
    ],
  };
}
