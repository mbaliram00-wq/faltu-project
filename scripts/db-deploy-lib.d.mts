/**
 * Type declarations for scripts/db-deploy-lib.mjs (pure classification logic
 * for the fail-closed database deployment wrapper). Consumed by
 * scripts/db-deploy.test.ts; the CLI itself imports the .mjs directly.
 */

export declare function redact(text: unknown): string;

export interface StatusNames {
  pending: string[];
  notFound: string[];
}

export declare function parseStatusNames(output: unknown): StatusNames;

/** True when status output is the recognized Prisma 7.9.0 "clean" shape. */
export declare function isCleanStatus(output: unknown): boolean;

export type ProbeState =
  | { kind: 'incomplete'; count: number }
  | { kind: 'orphan'; count: number }
  | { kind: 'no-ledger' }
  | { kind: 'unknown' };

export declare function decodeProbe(output: unknown): AnyProbeState;

export interface ProbeListState {
  kind: 'missing-table' | 'missing-column' | 'missing-check' | 'missing-index' | 'extra-table';
  count: number;
  /** Comma-separated object identifiers from the probe exception. */
  detail: string;
}

export type AnyProbeState = ProbeState | ProbeListState;

export interface ParsedSchema {
  tables: string[];
  columns: Array<[table: string, column: string]>;
}

/** Parse schema.prisma model blocks into tables + columns (existence only). */
export declare function parsePrismaSchema(text: unknown): ParsedSchema;

export interface MigrationObjects {
  tables: string[];
  columns: Array<[table: string, column: string]>;
  checks: string[];
  indexes: string[];
}

/** Parse this repo's own migration SQL into the objects it creates. */
export declare function parseMigrationObjects(sqlText: unknown): MigrationObjects;

export interface OwnedObjects {
  tables: Array<[owner: string, table: string]>;
  columns: Array<[owner: string, table: string, column: string]>;
  checks: Array<[owner: string, name: string]>;
  indexes: Array<[owner: string, name: string]>;
}

/**
 * Attribute every object to the first migration file (sorted by name across
 * active + archived dirs) that creates it.
 */
export declare function attributeMigrationObjects(activeDir: string, archiveDir: string): OwnedObjects;

/**
 * Full invariant probe SQL: ledger hygiene + required objects owned by
 * ledger-recorded migrations + unexplained-extra-table detection. Raises
 * DBSTATE:no-ledger / incomplete:N / orphan:N / missing-table:<list> /
 * missing-column:<list> / missing-check:<list> / missing-index:<list> /
 * extra-table:<list>.
 */
export declare function buildProbeSql(
  activeNames: Set<string>,
  archiveNames: Set<string>,
  objects?: OwnedObjects,
  schemaTables?: string[],
): string;

/** Human-readable fail-closed refusal reason for a decoded probe state. */
export declare function describeProbeState(state: AnyProbeState, phase: 'pre-deploy' | 'post-deploy'): string;

export interface PreDeployInput {
  /** Structured ledger probe exited 0 (all hygiene checks passed). */
  probeOk: boolean;
  /** Probe stdout+stderr (already credential-redacted by the caller). */
  probeOutput: string;
  /** `prisma migrate status` exit code (null when the spawn itself failed). */
  statusExit: number | null;
  /** Status stdout+stderr (already credential-redacted by the caller). */
  statusOutput: string;
  /** Migration directory names in the active path. */
  activeNames: Set<string>;
  /** Migration directory names in the archived path. */
  archiveNames: Set<string>;
  /** Object-invariant probe exit === 0 (defaults to true). */
  invariantOk?: boolean;
  /** Invariant probe output (already credential-redacted by the caller). */
  invariantOutput?: string;
}

export interface Decision {
  ok: boolean;
  /** Present (with ok: false) when the wrapper must refuse to proceed. */
  fatalReason?: string;
  /** Human-readable observations printed when the run proceeds. */
  notes?: string[];
  /** Present on post-deploy diff failure: the (redacted) diff output. */
  detail?: string;
}

export declare function decidePreDeploy(input: PreDeployInput): Decision;

export interface PostDeployInput {
  probeOk: boolean;
  probeOutput: string;
  statusExit: number | null;
  statusOutput: string;
  /** Object-invariant probe exit === 0 (defaults to true). */
  invariantOk?: boolean;
  /** Invariant probe output (already credential-redacted by the caller). */
  invariantOutput?: string;
  /** `migrate diff` reported "No difference detected." (defaults to true). */
  diffOk?: boolean;
  /** Diff output (already credential-redacted by the caller). */
  diffOutput?: string;
}

export declare function decidePostDeploy(input: PostDeployInput): Decision;
