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

export declare function decodeProbe(output: unknown): ProbeState;

/**
 * Exact read-only ledger probe SQL executed via `prisma db execute --stdin`.
 * Raises DBSTATE:no-ledger / DBSTATE:incomplete:N / DBSTATE:orphan:N.
 */
export declare function buildProbeSql(activeNames: Set<string>, archiveNames: Set<string>): string;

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
}

export interface Decision {
  ok: boolean;
  /** Present (with ok: false) when the wrapper must refuse to proceed. */
  fatalReason?: string;
  /** Human-readable observations printed when the run proceeds. */
  notes?: string[];
}

export declare function decidePreDeploy(input: PreDeployInput): Decision;

export interface PostDeployInput {
  probeOk: boolean;
  probeOutput: string;
  statusExit: number | null;
  statusOutput: string;
}

export declare function decidePostDeploy(input: PostDeployInput): Decision;
