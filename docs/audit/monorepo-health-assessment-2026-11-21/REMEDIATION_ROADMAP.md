# Remediation Roadmap

## Phase 0 — Stabilize verification (1-2 days)

1. Exclude `.worktrees` from Vitest and ESLint.
2. Run the full gate on Node 24.
3. Capture clean lint/test/build evidence.
4. Remove or relocate stale worktrees.

## Phase 1 — Restore CI evidence (1-3 days)

1. Resolve GitHub Actions runner allocation.
2. Run exact-head `gate`, `integration`, and `docker` jobs.
3. Verify branch protection and required checks.
4. Publish CI evidence in the audit trail.

## Phase 2 — Security dependency triage (2-5 days)

1. Run `pnpm audit --prod`.
2. Assess reachability of high-severity advisories.
3. Upgrade or override affected transitive dependencies.
4. Re-run security workflow.

## Phase 3 — Test quality (1-2 weeks)

1. Raise coverage thresholds incrementally.
2. Add integration execution in disposable PostgreSQL/Redis.
3. Add contract tests for support-case routes.
4. Add device/emulator smoke for thin operational apps.

## Phase 4 — Architecture decomposition (2-4 weeks)

1. Extract domain router factories from `server.ts`.
2. Preserve composition-root ownership.
3. Remove ESLint exemption for `server.ts`.
4. Add circular-dependency checks.

## Phase 5 — Application completion (2-6 weeks)

1. Complete or formally scope thin operational mobile apps.
2. Align web/mobile capability sets.
3. Run accessibility and low-end Android checks.
4. Document partial surfaces explicitly.

## Phase 6 — Contract and documentation cleanup (2-4 days)

1. Add missing support-case routes to OpenAPI and matrix.
2. Fix trailing whitespace.
3. Refresh implementation status.
4. Keep docs synchronized with source.