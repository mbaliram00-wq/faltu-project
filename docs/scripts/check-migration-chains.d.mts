/**
 * Type declarations for docs/scripts/check-migration-chains.mjs (file-level
 * Prisma migration-chain validation). Consumed by
 * scripts/check-migration-chains.test.ts; the CLI itself imports the .mjs
 * directly.
 */

export declare const ROOT: string;

/** `<14-digit UTC timestamp>_<snake_case identifier>` — the repo convention. */
export declare const MIG_NAME_RE: RegExp;

export interface ChainError {
  file: string;
  problem: string;
}

export interface ChainResult {
  errors: ChainError[];
  notes: unknown[];
  /** Number of active-chain migration dirs validated. */
  checked: number;
}

export interface ActivePath {
  error?: string;
  configPath?: string;
  /** Absolute path of the configured discovery directory. */
  activeDir?: string;
  raw?: string;
}

export declare function resolveActivePath(root: string): ActivePath;

export declare function validateChain(
  root: string,
  opts?: { activeDir?: string; seenErrors?: unknown },
): ChainResult;
