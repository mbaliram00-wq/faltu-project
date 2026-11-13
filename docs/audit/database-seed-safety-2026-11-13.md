# Database seed safety execution — 2026-11-13

**Status:** Historical — superseded on merge by PR #204's `seed-guard`; payout-cleanup proposal rejected.
**Branch:** `fix/database-seed-safety-20261113`
**Base:** current GitHub `master` at `414b763c76c0cb26f60a92d9f6b92fa45bd6e382`

## Outcome (2026-11-13 merge)

This branch ran in parallel with PR #204, which merged a fail-closed `packages/db/src/seed-guard.ts`
first. On merge the two implementations overlapped, so the branch resolved in favor of the
already-integrated guard:

- `packages/db/src/seed-safety.ts` and `packages/db/seed-safety.test.ts` were **removed** — they
  duplicated `seed-guard.ts` with a different opt-in variable (`FALTU_ALLOW_DEMO_SEED`), which would
  have broken `make setup` and `scripts/db-dev-new.mjs` that pass `ALLOW_DEMO_SEED=yes`.
- The proposed payout/payout-settlement/financial-settlement `deleteMany` was **not merged**. Financial
  ledgers are operational records (see the merged fail-closed payout design), not demo fixture state;
  the seed never clears payout, clawback, or financial-settlement tables.
- The repository-wide destructive-seed invariant in `AGENTS.md` (both branches added the same line) is in force.

The operative seed contract is documented in `docs/modules/db.md` and `docs/ENV.md`:
`ALLOW_DEMO_SEED=yes` (plus `ALLOW_REMOTE_DEMO_SEED=yes` for remote `*_demo/*_dev/*_test` targets),
`NODE_ENV=production` always rejected, enforced by `assertDemoSeedAllowed` before any connection.

## Original scope

This change addressed the P0 seed-safety finding from the database/mock-data audit. It did not modify live data, migrations, the Bihar city model, compliance rates, catalogue prices or stable demo IDs.

## Verification status

- Local verification: full `pnpm verify` run on the merge resolution; see PR #216 evidence logs.
- Prisma seed execution: not run; no database was connected or modified.
- Production data: not accessed.
- GitHub Actions: repeated PR CI runs failed before executing any steps (zero steps across jobs). This is runner/infrastructure-blocked evidence, not a source/test pass or an observed code failure.

## Deferred audit items

1. Centralize copied fixture IDs across `seed-ids.ts`, E2E scripts, app dev login and integration harness.
2. Build Bihar-specific grocery and restaurant fixture profiles only after the owner approves city/serviceability defaults and compliance-state treatment.
3. Add broader real-PostgreSQL cross-store, payment/refund replay and lifecycle fault-injection coverage where it is not already present.
4. Review existing schema CHECK constraints and migration-ledger parity; do not add speculative indexes or alter financial invariants without evidence.
5. Complete an isolated backup/restore drill; do not use production data as demo fixtures.

## Rollback

Revert the branch commits to restore the previous seed behavior. This does not change database schema or production rows.
