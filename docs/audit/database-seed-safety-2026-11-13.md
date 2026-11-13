# Database seed safety execution — 2026-11-13

**Status:** Partial — source guard, unit tests and documentation added on a dedicated branch; tests and runtime seed execution still require CI/local verification.
**Branch:** `fix/database-seed-safety-20261113`
**Base:** current GitHub `master` at `414b763c76c0cb26f60a92d9f6b92fa45bd6e382`

## Scope

This change addresses the P0 seed-safety finding from the database/mock-data audit. It does not modify live data, migrations, the Bihar city model, compliance rates, catalogue prices or stable demo IDs.

## Changes made

| File | Change |
|---|---|
| `packages/db/src/seed-safety.ts` | New fail-closed validator for environment, explicit opt-in, PostgreSQL URL/host/database-name and optional Redis URL/host. |
| `packages/db/prisma/seed.ts` | Runs validation before creating the pool or writing data; prints only the validated host/database target. |
| `packages/db/prisma/seed.ts` | Wraps payout-clawback, payout, payout-settlement and financial-settlement deletes in one PostgreSQL transaction. |
| `packages/db/seed-safety.test.ts` | Adds allow/refuse tests, including production, unset opt-in, remote hosts, invalid DB names and credential redaction. |
| `.env.example`, `docs/ENV.md`, `docs/modules/db.md` | Documents the explicit opt-in and supported local targets. |
| `AGENTS.md` | Makes destructive-seed safeguards a repository-wide engineering invariant. |

## Seed invocation contract

The user must explicitly set:

```bash
NODE_ENV=development FALTU_ALLOW_DEMO_SEED=1 pnpm db:seed
```

PowerShell:

```powershell
$env:NODE_ENV = "development"
$env:FALTU_ALLOW_DEMO_SEED = "1"
pnpm db:seed
```

The guard accepts only local PostgreSQL hosts (`localhost`, loopback, or Compose `postgres`) and the repository's `faltudb` / named dev, demo or test database families. If Redis is configured, it must use a local Redis host (`localhost`, loopback, `redis`, or Compose `redis-state`). It rejects missing/other `NODE_ENV`, production, missing opt-in, remote hosts and unapproved database names; `NODE_ENV=test` additionally requires the database name to contain a `_test` segment. Credentials are not included in guard error messages or its returned target.

## Verification status

- GitHub repository access and write permission: confirmed.
- Dedicated branch created from the inspected current `master`: confirmed.
- Unit tests authored: yes; not yet executed in a local checkout.
- Prisma seed execution: not run; no database was connected or modified.
- Production data: not accessed.
- GitHub Actions: repeated PR CI runs failed before executing any steps. On the latest PR head (`55c1876e`), CI run `43396182799` has zero steps in `gate`, `integration` and `docker`; Mobile CI run `43396182803` has zero steps across all 18 jobs. The SDK58 Android job was skipped. Earlier attempts (run #1777 and subsequent sync runs) show the same immediate failure pattern. This is runner/infrastructure-blocked evidence, not a source/test pass or an observed code failure.
- Automated PR review: unavailable because the connected code-review service reported its usage limit was reached; no completed independent automated review was obtained.

## Deferred audit items

1. Centralize copied fixture IDs across `seed-ids.ts`, E2E scripts, app dev login and integration harness.
2. Build Bihar-specific grocery and restaurant fixture profiles only after the owner approves city/serviceability defaults and compliance-state treatment.
3. Add broader real-PostgreSQL cross-store, payment/refund replay and lifecycle fault-injection coverage where it is not already present.
4. Review existing schema CHECK constraints and migration-ledger parity; do not add speculative indexes or alter financial invariants without evidence.
5. Complete an isolated backup/restore drill; do not use production data as demo fixtures.

## Rollback

Revert the branch commits to restore the previous seed behavior. This does not change database schema or production rows. Existing demo data may remain as it was; rerunning the new seed requires the explicit local opt-in and approved local target.
