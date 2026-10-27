/**
 * Regression tests for the fail-closed database deployment wrapper
 * (Phase 1.5.8). NO DATABASE ACCESS of any kind: every end-to-end case runs
 * scripts/db-deploy.mjs with a fake `npx` first on PATH; the fake records
 * every invocation (DB_DEPLOY_FAKE_LOG) so tests can assert that unsafe
 * states NEVER reach `prisma migrate deploy`, and that deploy runs at most
 * once per invocation. Behavior is driven per call via FAKE_* env vars;
 * multi-line status fixtures are passed through env values too.
 *
 * Lib unit tests pin the exact supported Prisma 7.9.0 `migrate status`
 * shapes (captured in Phase 1.5.5/1.5.6) — parsing is display-only and must
 * never widen to guesswork.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  buildProbeSql,
  decodeProbe,
  decidePostDeploy,
  decidePreDeploy,
  isCleanStatus,
  parseStatusNames,
  redact,
} from './db-deploy-lib.mjs';

const CLI = fileURLToPath(new URL('./db-deploy.mjs', import.meta.url));
// Fake target with credentials — used to assert output is redacted end to end.
const TEST_DB_URL = 'postgresql://faltu:werpassword@localhost:5434/db_deploy_fake?schema=public';

// --- Prisma 7.9.0 status fixtures. Clean, pending-only and mixed shapes are
// verbatim captures from real `prisma migrate status` runs against disposable
// PostgreSQL (Phase 1.5.9, 2026-10-26). The CLI hardcodes the "prisma/migrations"
// display label even when the configured path is prisma/migrations-baseline. ---
const CLEAN_STATUS = `Prisma schema loaded from prisma/schema.prisma.
Datasource "db": PostgreSQL database "db", schema "public" at "localhost:5434"

2 migrations found in prisma/migrations

Database schema is up to date!`;

const PENDING_STATUS = `Prisma schema loaded from prisma/schema.prisma.
Datasource "db": PostgreSQL database "db", schema "public" at "localhost:5434"

2 migrations found in prisma/migrations
Following migration have not yet been applied:
20261025150000_baseline_schema

To apply migrations in development run prisma migrate dev.
To apply migrations in production run prisma migrate deploy.`;

// Mixed pending+archived layout: Prisma switches to the history-diff header
// and the SINGULAR "The migration from the database are not found locally…"
// heading (captured verbatim); the pending heading reverts to the grammatical
// "The migration have not yet been applied:". The parser matches stable
// substrings of both headings.
const LEGACY_NAMES = [
  '20260822181858_payment_card_fingerprint',
  '20260911000000_order_item_allow_substitution',
  '20261007120000_product_veg',
  '20261024130000_proof_policy_and_pickup',
];

const PENDING_AND_LEGACY_STATUS = `Prisma schema loaded from prisma/schema.prisma.
Datasource "db": PostgreSQL database "db", schema "public" at "localhost:5434"

2 migrations found in prisma/migrations
Your local migration history and the migrations table from your database are different:

The last common migration is: 20261025150000_baseline_schema

The migration have not yet been applied:
20261025150000_baseline_schema

The migration from the database are not found locally in prisma/migrations:
${LEGACY_NAMES.join('\n')}

To apply migrations in development run prisma migrate dev.
To apply migrations in production run prisma migrate deploy.`;

// Alternate phrasing captured in Phase 1.5.5: PLURAL not-found heading. The
// parser must accept both singular and plural spellings (substring match).
const LEGACY_PLURAL_VARIANT = PENDING_AND_LEGACY_STATUS.replace(
  'The migration from the database are not found locally',
  'The migrations from the database are not found locally',
);

const UNKNOWN_NAME_STATUS = `Prisma schema loaded from prisma/schema.prisma.
Datasource "db": PostgreSQL database "db", schema "public" at "localhost:5434"

2 migrations found in prisma/migrations
Your local migration history and the migrations table from your database are different:

The migration from the database are not found locally in prisma/migrations:
20260101000000_mystery_ghost

To apply migrations in development run prisma migrate dev.
To apply migrations in production run prisma migrate deploy.`;

// A status shape where the ONLY pending name contains the word "failed" —
// must be treated as a migration name, never as a failure classification.
const NAME_WITH_FAILED = '20260101000000_rename_failed_jobs';
const NAME_WITH_FAILED_STATUS = `Prisma schema loaded from prisma/schema.prisma.
Datasource "db": PostgreSQL database "db", schema "public" at "localhost:5434"

1 migration found in prisma/migrations
Following migration have not yet been applied:
${NAME_WITH_FAILED}

To apply migrations in development run prisma migrate dev.`;

// --- Fake npx: records every invocation; behavior per call via env. Call
// order is deterministic (probe1, status1, [deploy], probe2, status2), so a
// per-kind counter file distinguishes call 1 from call 2. \${ is escaped so
// the shell's parameter expansions pass through the TS template literal. ---
const FAKE_NPX = `#!/bin/bash
set -u
LOG="\${DB_DEPLOY_FAKE_LOG:?DB_DEPLOY_FAKE_LOG required}"
CNT="\${DB_DEPLOY_FAKE_COUNT:?DB_DEPLOY_FAKE_COUNT required}"
cat > /dev/null
args="$*"
case "$args" in
  *"db execute"*) kind=db ;;
  *"migrate status") kind=status ;;
  *"migrate deploy") kind=deploy ;;
  *) kind=other ;;
esac
printf '%s\\n' "$args" >> "$LOG"
c=$(cat "$CNT.$kind" 2>/dev/null || echo 0)
c=$((c+1))
printf '%s' "$c" > "$CNT.$kind"

case "$kind" in
  db)
    if [ "$c" -eq 1 ]; then k="\${FAKE_PROBE1_KIND:-ok}"; else k="\${FAKE_PROBE2_KIND:-\${FAKE_PROBE1_KIND:-ok}}"; fi
    case "$k" in
      ok) exit 0 ;;
      no-ledger) echo "ERROR: DBSTATE:no-ledger" >&2; exit 1 ;;
      incomplete) echo "ERROR: DBSTATE:incomplete:2" >&2; exit 1 ;;
      orphan) echo "ERROR: DBSTATE:orphan:1" >&2; exit 1 ;;
      connerror)
        echo "Error: P1001: Can't reach database server at localhost:5434" >&2
        echo "Please make sure your database server is running at localhost:5434." >&2
        echo "DATABASE_URL=$DATABASE_URL" >&2
        exit 1 ;;
      *) echo "unknown probe kind $k" >&2; exit 3 ;;
    esac ;;
  status)
    if [ "$c" -eq 1 ]; then m="\${FAKE_STATUS1_MODE:-clean}"; x="\${FAKE_STATUS1_EXIT:-}"; else m="\${FAKE_STATUS2_MODE:-clean}"; x="\${FAKE_STATUS2_EXIT:-}"; fi
    case "$m" in
      clean) printf '%s\\n' "\${FAKE_CLEAN_TEXT:?}"; [ -n "$x" ] || x=0 ;;
      pending) printf '%s\\n' "\${FAKE_PENDING_TEXT:?}"; [ -n "$x" ] || x=1 ;;
      pendinglegacy) printf '%s\\n' "\${FAKE_LEGACY_TEXT:?}"; [ -n "$x" ] || x=1 ;;
      custom) printf '%s\\n' "\${FAKE_STATUS_TEXT:?}"; [ -n "$x" ] || x=1 ;;
      garbage)
        echo "Error: P1001: Can't reach database server at localhost:5434"
        [ -n "$x" ] || x=1 ;;
      empty)
        [ -n "$x" ] || x=1 ;;
      *) echo "unknown status mode $m" >&2; exit 3 ;;
    esac
    exit "$x" ;;
  deploy)
    echo "\${FAKE_DEPLOY_OUTPUT:-2 migrations applied.}"
    exit "\${FAKE_DEPLOY_EXIT:-0}" ;;
  *) exit 9 ;;
esac
`;

// Default fixture env shared by every e2e run (multi-line values are legal).
const FAKE_FIXTURES = {
  FAKE_CLEAN_TEXT: CLEAN_STATUS,
  FAKE_PENDING_TEXT: PENDING_STATUS,
  FAKE_LEGACY_TEXT: PENDING_AND_LEGACY_STATUS,
};

interface RunResult {
  status: number | null;
  stdout: string;
  stderr: string;
  /** Lines recorded by the fake npx: one per subprocess invocation. */
  log: string[];
}

function countKind(log: string[], kind: string): number {
  return log.filter((l) => l === kind).length;
}

function runDeployCli(
  opts: { env?: Record<string, string>; databaseUrl?: string | null } = {},
): RunResult {
  const dir = mkdtempSync(join(tmpdir(), 'db-deploy-fake-'));
  const fake = join(dir, 'npx');
  writeFileSync(fake, FAKE_NPX);
  chmodSync(fake, 0o755);
  const logPath = join(dir, 'calls.log');
  const childEnv: NodeJS.ProcessEnv = {
    ...process.env,
    ...FAKE_FIXTURES,
    ...(opts.env ?? {}),
    DB_DEPLOY_FAKE_LOG: logPath,
    DB_DEPLOY_FAKE_COUNT: join(dir, 'count'),
    PATH: `${dir}${delimiter}${process.env.PATH ?? ''}`,
  };
  if (opts.databaseUrl === null) delete childEnv.DATABASE_URL;
  else childEnv.DATABASE_URL = opts.databaseUrl ?? TEST_DB_URL;
  const r = spawnSync(process.execPath, [CLI], { encoding: 'utf8', env: childEnv });
  return {
    status: r.status,
    stdout: r.stdout ?? '',
    stderr: r.stderr ?? '',
    log: existsSync(logPath) ? readFileSync(logPath, 'utf8').split('\n').filter(Boolean) : [],
  };
}

const KNOWN_ACTIVE = new Set(['20261025150000_baseline_schema']);
const KNOWN_ARCHIVE = new Set([...LEGACY_NAMES, NAME_WITH_FAILED]);
const OK_PROBE = { probeOk: true, probeOutput: '' };

describe('redact', () => {
  it('masks user:password@ and password= query params', () => {
    expect(redact('postgresql://user:secret@h:5432/db')).toBe('postgresql://***@h:5432/db');
    expect(redact('connect failed: host=h db=x?password=topsecret&ssl=1')).toBe(
      'connect failed: host=h db=x?password=***&ssl=1',
    );
  });

  it('leaves plain text untouched and stringifies non-strings', () => {
    expect(redact('plain P1001 error')).toBe('plain P1001 error');
    expect(redact(undefined)).toBe('');
  });
});

describe('parseStatusNames (Prisma 7.9.0 shapes, centralized display parsing)', () => {
  it('parses the exact pending heading and stops at the trailer line', () => {
    const r = parseStatusNames(PENDING_STATUS);
    expect(r.pending).toEqual(['20261025150000_baseline_schema']);
    expect(r.notFound).toEqual([]);
  });

  it('parses the exact not-found heading with one name per line', () => {
    const r = parseStatusNames(PENDING_AND_LEGACY_STATUS);
    expect(r.notFound).toEqual(LEGACY_NAMES);
    expect(r.pending).toEqual(['20261025150000_baseline_schema']);
  });

  it('returns empty sets for empty, garbage or unrecognized output', () => {
    expect(parseStatusNames('')).toEqual({ pending: [], notFound: [] });
    expect(parseStatusNames("Error: P1001: Can't reach database server")).toEqual({
      pending: [],
      notFound: [],
    });
    expect(parseStatusNames(undefined)).toEqual({ pending: [], notFound: [] });
  });

  it('parses a migration name containing the word "failed" as a NAME only', () => {
    const r = parseStatusNames(NAME_WITH_FAILED_STATUS);
    expect(r.pending).toEqual([NAME_WITH_FAILED]);
  });

  it('accepts the plural not-found heading variant (Phase 1.5.5 phrasing)', () => {
    const r = parseStatusNames(LEGACY_PLURAL_VARIANT);
    expect(r.notFound).toEqual(LEGACY_NAMES);
    expect(r.pending).toEqual(['20261025150000_baseline_schema']);
  });
});

describe('buildProbeSql (exact SQL executed against real PostgreSQL)', () => {
  it('contains the DBSTATE markers and quotes known names safely', () => {
    const sql = buildProbeSql(new Set(['20261025150000_baseline_schema']), new Set(['20261007120000_product_veg']));
    expect(sql).toContain('DBSTATE:no-ledger');
    expect(sql).toContain('DBSTATE:incomplete:%');
    expect(sql).toContain('DBSTATE:orphan:%');
    expect(sql).toContain("'20261025150000_baseline_schema'");
    expect(sql).toContain("'20261007120000_product_veg'");
    expect(sql).toContain(`"finished_at" IS NULL AND "rolled_back_at" IS NULL`);
  });

  it('escapes embedded single quotes (belt-and-braces; names are \\d{14}_\\S+)', () => {
    const sql = buildProbeSql(new Set(["weird'name"]), new Set([]));
    expect(sql).toContain("'weird''name'");
  });
});

describe('isCleanStatus', () => {
  it('recognizes the exact clean marker only', () => {
    expect(isCleanStatus(CLEAN_STATUS)).toBe(true);
    expect(isCleanStatus(PENDING_STATUS)).toBe(false);
    expect(isCleanStatus('Database schema is up to date! (plus more lines)')).toBe(true);
    expect(isCleanStatus('')).toBe(false);
  });
});

describe('decodeProbe (structured DBSTATE exceptions)', () => {
  it('decodes incomplete with count', () => {
    expect(decodeProbe('ERROR: DBSTATE:incomplete:2')).toEqual({ kind: 'incomplete', count: 2 });
  });

  it('decodes orphan with count (amid other stderr context)', () => {
    expect(decodeProbe('context line\nERROR:  DBSTATE:orphan:1\nmore')).toEqual({
      kind: 'orphan',
      count: 1,
    });
  });

  it('decodes no-ledger', () => {
    expect(decodeProbe('ERROR: DBSTATE:no-ledger')).toEqual({ kind: 'no-ledger' });
  });

  it('decodes connection refusal to unknown', () => {
    expect(decodeProbe("Error: P1001: Can't reach database server")).toEqual({ kind: 'unknown' });
  });

  it('decodes empty output to unknown', () => {
    expect(decodeProbe('')).toEqual({ kind: 'unknown' });
  });
});

describe('decidePreDeploy (fail-closed contract)', () => {
  it('FATAL: probe reports unfinished (failed) migrations', () => {
    const d = decidePreDeploy({
      ...OK_PROBE,
      probeOk: false,
      probeOutput: 'ERROR: DBSTATE:incomplete:2',
      statusExit: 1,
      statusOutput: 'whatever',
      activeNames: KNOWN_ACTIVE,
      archiveNames: KNOWN_ARCHIVE,
    });
    expect(d.ok).toBe(false);
    expect(d.fatalReason).toMatch(/never finished/);
  });

  it('FATAL: probe reports orphan ledger rows', () => {
    const d = decidePreDeploy({
      ...OK_PROBE,
      probeOk: false,
      probeOutput: 'ERROR: DBSTATE:orphan:1',
      statusExit: 1,
      statusOutput: 'x',
      activeNames: KNOWN_ACTIVE,
      archiveNames: KNOWN_ARCHIVE,
    });
    expect(d.ok).toBe(false);
    expect(d.fatalReason).toMatch(/unknown drift/);
  });

  it('FATAL: probe reports no ledger (uninitialized database)', () => {
    const d = decidePreDeploy({
      ...OK_PROBE,
      probeOk: false,
      probeOutput: 'ERROR: DBSTATE:no-ledger',
      statusExit: 1,
      statusOutput: 'x',
      activeNames: KNOWN_ACTIVE,
      archiveNames: KNOWN_ARCHIVE,
    });
    expect(d.ok).toBe(false);
    expect(d.fatalReason).toMatch(/db:init/);
  });

  it('FATAL: probe failed with unrecognized error (connection/config/empty)', () => {
    for (const output of [
      "Error: P1001: Can't reach database server",
      '',
      'Authentication failed for user',
    ]) {
      const d = decidePreDeploy({
        ...OK_PROBE,
        probeOk: false,
        probeOutput: output,
        statusExit: 1,
        statusOutput: 'x',
        activeNames: KNOWN_ACTIVE,
        archiveNames: KNOWN_ARCHIVE,
      });
      expect(d.ok).toBe(false);
      expect(d.fatalReason).toMatch(/unrecognized error/);
    }
  });

  it('OK: clean status (exit 0, exact marker)', () => {
    const d = decidePreDeploy({
      ...OK_PROBE,
      statusExit: 0,
      statusOutput: CLEAN_STATUS,
      activeNames: KNOWN_ACTIVE,
      archiveNames: KNOWN_ARCHIVE,
    });
    expect(d.ok).toBe(true);
  });

  it('OK: pending known migrations, with a note', () => {
    const d = decidePreDeploy({
      ...OK_PROBE,
      statusExit: 1,
      statusOutput: PENDING_STATUS,
      activeNames: KNOWN_ACTIVE,
      archiveNames: KNOWN_ARCHIVE,
    });
    expect(d.ok).toBe(true);
    expect(d.notes?.join(' ')).toMatch(/pending migration/);
  });

  it('OK: the exact known legacy-ledger condition (verified names only)', () => {
    const d = decidePreDeploy({
      ...OK_PROBE,
      statusExit: 1,
      statusOutput: PENDING_AND_LEGACY_STATUS,
      activeNames: KNOWN_ACTIVE,
      archiveNames: KNOWN_ARCHIVE,
    });
    expect(d.ok).toBe(true);
    expect(d.notes?.join(' ')).toMatch(/archived/);
  });

  it('FATAL: a reported name outside active∪archive sets', () => {
    const d = decidePreDeploy({
      ...OK_PROBE,
      statusExit: 1,
      statusOutput: UNKNOWN_NAME_STATUS,
      activeNames: KNOWN_ACTIVE,
      archiveNames: KNOWN_ARCHIVE,
    });
    expect(d.ok).toBe(false);
    expect(d.fatalReason).toMatch(/unrecognized state/);
    expect(d.fatalReason).toMatch(/mystery_ghost/);
  });

  it('FATAL: exit 0 without the clean marker (malformed)', () => {
    const d = decidePreDeploy({
      ...OK_PROBE,
      statusExit: 0,
      statusOutput: 'random success-looking text',
      activeNames: KNOWN_ACTIVE,
      archiveNames: KNOWN_ARCHIVE,
    });
    expect(d.ok).toBe(false);
    expect(d.fatalReason).toMatch(/does not match any supported Prisma 7\.9\.0 shape/);
  });

  it('FATAL: empty status output (exit 0 or 1)', () => {
    for (const statusExit of [0, 1]) {
      const d = decidePreDeploy({
        ...OK_PROBE,
        statusExit,
        statusOutput: '',
        activeNames: KNOWN_ACTIVE,
        archiveNames: KNOWN_ARCHIVE,
      });
      expect(d.ok).toBe(false);
    }
  });

  it('FATAL: status spawn failed (null exit, no output)', () => {
    const d = decidePreDeploy({
      ...OK_PROBE,
      statusExit: null,
      statusOutput: '',
      activeNames: KNOWN_ACTIVE,
      archiveNames: KNOWN_ARCHIVE,
    });
    expect(d.ok).toBe(false);
  });

  it('does NOT misclassify a migration NAME containing "failed" as a failure', () => {
    const d = decidePreDeploy({
      ...OK_PROBE,
      statusExit: 1,
      statusOutput: NAME_WITH_FAILED_STATUS,
      activeNames: KNOWN_ACTIVE,
      archiveNames: KNOWN_ARCHIVE,
    });
    expect(d.ok).toBe(true);
  });
});

describe('decidePostDeploy (stricter: converged ledger required)', () => {
  const base = { probeOk: true, probeOutput: '' };

  it('OK: clean status after deploy, with honest limitations noted', () => {
    const d = decidePostDeploy({ ...base, statusExit: 0, statusOutput: CLEAN_STATUS });
    expect(d.ok).toBe(true);
    const notes = d.notes?.join(' ') ?? '';
    expect(notes).toMatch(/parity is NOT asserted/);
    expect(notes).toMatch(/unvalidated/);
  });

  it('FATAL: post probe finds unfinished rows (deploy did not fully apply)', () => {
    const d = decidePostDeploy({
      probeOk: false,
      probeOutput: 'ERROR: DBSTATE:incomplete:1',
      statusExit: 0,
      statusOutput: CLEAN_STATUS,
    });
    expect(d.ok).toBe(false);
    expect(d.fatalReason).toMatch(/did not fully apply/);
  });

  it('FATAL: post probe finds orphan rows', () => {
    const d = decidePostDeploy({
      probeOk: false,
      probeOutput: 'ERROR: DBSTATE:orphan:2',
      statusExit: 0,
      statusOutput: CLEAN_STATUS,
    });
    expect(d.ok).toBe(false);
  });

  it('FATAL: post probe unrecognized error (empty output)', () => {
    const d = decidePostDeploy({
      probeOk: false,
      probeOutput: '',
      statusExit: 0,
      statusOutput: CLEAN_STATUS,
    });
    expect(d.ok).toBe(false);
    expect(d.fatalReason).toMatch(/unrecognized/);
  });

  it('FATAL: post status nonzero or non-clean even when probe passes', () => {
    for (const s of [
      { statusExit: 1, statusOutput: CLEAN_STATUS },
      { statusExit: 0, statusOutput: 'garbage' },
    ]) {
      const d = decidePostDeploy({ ...base, ...s });
      expect(d.ok).toBe(false);
      expect(d.fatalReason).toMatch(/did not report a converged state/);
    }
  });
});

// --- End-to-end: scripts/db-deploy.mjs with a fake npx. No database. ---
describe('db-deploy CLI end-to-end (fake npx, zero database access)', () => {
  it('clean state: deploys once and exits 0', () => {
    const r = runDeployCli();
    expect(r.status).toBe(0);
    expect(countKind(r.log, 'prisma migrate deploy')).toBe(1);
    expect(countKind(r.log, 'prisma db execute --stdin')).toBe(2);
  });

  it('pending known migrations: proceeds, deploys once, exits 0', () => {
    const r = runDeployCli({ env: { FAKE_STATUS1_MODE: 'pending' } });
    expect(r.status).toBe(0);
    expect(countKind(r.log, 'prisma migrate deploy')).toBe(1);
  });

  it('exact known legacy-ledger condition: proceeds with explicit archived note', () => {
    const r = runDeployCli({ env: { FAKE_STATUS1_MODE: 'pendinglegacy' } });
    expect(r.status).toBe(0);
    expect(countKind(r.log, 'prisma migrate deploy')).toBe(1);
    expect(r.stdout).toMatch(/archived/);
  });

  it('no ledger: refuses before deploy', () => {
    const r = runDeployCli({ env: { FAKE_PROBE1_KIND: 'no-ledger' } });
    expect(r.status).toBe(1);
    expect(countKind(r.log, 'prisma migrate deploy')).toBe(0);
    expect(r.stderr).toMatch(/REFUSED before deploy/);
  });

  it('failed/incomplete migration ledger: refuses before deploy', () => {
    const r = runDeployCli({ env: { FAKE_PROBE1_KIND: 'incomplete' } });
    expect(r.status).toBe(1);
    expect(countKind(r.log, 'prisma migrate deploy')).toBe(0);
    expect(r.stderr).toMatch(/never finished/);
  });

  it('orphan ledger rows: refuses before deploy', () => {
    const r = runDeployCli({ env: { FAKE_PROBE1_KIND: 'orphan' } });
    expect(r.status).toBe(1);
    expect(countKind(r.log, 'prisma migrate deploy')).toBe(0);
    expect(r.stderr).toMatch(/unknown drift/);
  });

  it('connection refusal: refuses, and output is credential-redacted', () => {
    const r = runDeployCli({ env: { FAKE_PROBE1_KIND: 'connerror' } });
    expect(r.status).toBe(1);
    expect(countKind(r.log, 'prisma migrate deploy')).toBe(0);
    const all = `${r.stdout}\n${r.stderr}`;
    expect(all).not.toContain('werpassword');
    expect(all).toContain('://***@');
  });

  it('unrecognized nonzero status output: refuses before deploy', () => {
    const r = runDeployCli({ env: { FAKE_STATUS1_MODE: 'garbage' } });
    expect(r.status).toBe(1);
    expect(countKind(r.log, 'prisma migrate deploy')).toBe(0);
  });

  it('empty status output with exit 0: refuses (malformed)', () => {
    const r = runDeployCli({ env: { FAKE_STATUS1_MODE: 'empty', FAKE_STATUS1_EXIT: '0' } });
    expect(r.status).toBe(1);
    expect(countKind(r.log, 'prisma migrate deploy')).toBe(0);
  });

  it('unknown reported name (unknown future output): refuses before deploy', () => {
    const r = runDeployCli({
      env: { FAKE_STATUS1_MODE: 'custom', FAKE_STATUS_TEXT: UNKNOWN_NAME_STATUS },
    });
    expect(r.status).toBe(1);
    expect(countKind(r.log, 'prisma migrate deploy')).toBe(0);
    expect(r.stderr).toMatch(/mystery_ghost/);
  });

  it('genuine deploy failure: exits 1, exactly one deploy, no post verification', () => {
    const r = runDeployCli({
      env: { FAKE_STATUS1_MODE: 'pending', FAKE_DEPLOY_EXIT: '1', FAKE_DEPLOY_OUTPUT: 'migration failed' },
    });
    expect(r.status).toBe(1);
    expect(countKind(r.log, 'prisma migrate deploy')).toBe(1);
    expect(countKind(r.log, 'prisma db execute --stdin')).toBe(1);
  });

  it('post-deploy status verification failure: exits 1, deploy ran exactly once', () => {
    const r = runDeployCli({
      env: { FAKE_STATUS1_MODE: 'pending', FAKE_STATUS2_MODE: 'garbage' },
    });
    expect(r.status).toBe(1);
    expect(countKind(r.log, 'prisma migrate deploy')).toBe(1);
    expect(r.stderr).toMatch(/POST-DEPLOY VERIFICATION FAILED/);
  });

  it('post-deploy probe finds unfinished rows: exits 1, deploy ran exactly once', () => {
    const r = runDeployCli({
      env: { FAKE_STATUS1_MODE: 'pending', FAKE_PROBE1_KIND: 'ok', FAKE_PROBE2_KIND: 'incomplete' },
    });
    expect(r.status).toBe(1);
    expect(countKind(r.log, 'prisma migrate deploy')).toBe(1);
    expect(r.stderr).toMatch(/POST-DEPLOY VERIFICATION FAILED/);
  });

  it('repeated execution is safe: each run deploys exactly once and exits 0', () => {
    const first = runDeployCli();
    expect(first.status).toBe(0);
    const second = runDeployCli();
    expect(second.status).toBe(0);
    expect(countKind(second.log, 'prisma migrate deploy')).toBe(1);
  });

  it('missing DATABASE_URL: exits 1, npx never invoked', () => {
    const r = runDeployCli({ databaseUrl: null });
    expect(r.status).toBe(1);
    expect(r.log).toEqual([]);
  });

  it('malformed DATABASE_URL: exits 1, npx never invoked', () => {
    const r = runDeployCli({ databaseUrl: 'not a url' });
    expect(r.status).toBe(1);
    expect(r.log).toEqual([]);
  });

  it('non-postgres DATABASE_URL: exits 1, npx never invoked', () => {
    const r = runDeployCli({ databaseUrl: 'mysql://u:p@host:3306/db' });
    expect(r.status).toBe(1);
    expect(r.log).toEqual([]);
  });

  it('DATABASE_URL without a database name: exits 1, npx never invoked', () => {
    const r = runDeployCli({ databaseUrl: 'postgresql://u:p@localhost:5434/' });
    expect(r.status).toBe(1);
    expect(r.log).toEqual([]);
  });
});
