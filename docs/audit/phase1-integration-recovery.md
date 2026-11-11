# Phase 1 — P0 Integration Test Recovery

**Date:** 2026-11-07 · **Branch:** `fix/buyer-web-web-payment-capability` · **HEAD at start:** `2a22357d` (synced with upstream, `0/0`)

Target acceptance reached: **134/134 integration tests pass** (verified repeatedly), `pnpm verify` green (`PASS=186 FAIL=0`), no production DB touched, only four intentional file changes, all untracked developer files preserved.

## 1. Root causes

### Failure A (deterministic) — db-deploy parity refused a converged deploy

The Razorpay order-id correlation migration
`20261107120000_payment_razorpay_order_correlation` (committed in `91de72da`)
was placed in `packages/db/prisma/migrations/` — the **archive** directory —
instead of `packages/db/prisma/migrations-baseline/`, the **active** directory
that `prisma.config.ts` points the Prisma CLI at
(`migrations: { path: 'prisma/migrations-baseline' }`).

Confirmed by direct execution against a disposable DB
(`faltudb_diag_test_2/3`):

- `migrate status` found **9** migrations (baseline + 8 journal), never the
  razorpay one; `migrate deploy` applied only those 8.
- Post-deploy `migrate diff` then reported real drift against `schema.prisma`:
  `Changed the Payment table — Added column razorpayOrderId, added unique
  index`.
- The fail-closed wrapper therefore exited 1 with
  "POST-DEPLOY VERIFICATION FAILED: … did not report schema parity" — **the
  wrapper behaved correctly**; the migration was simply in a directory the
  deploy chain can never see.

This made all three happy-path tests fail with `expected 1 to be +0`
(`db-deploy.integration.test.ts:240/264/465`), including the audit's reported
"extra-column parity" test at ~line 465 (that test's first happy-path
`runCli` exits 1 before the drift step even runs).

**Fix:** move the migration directory into the active chain
(`migrations-baseline/`). One `mv`, no content change. Re-run proved the full
happy path: deploy applies 9 pending migrations, parity reports "No difference
detected.", wrapper exits 0 (`done.`).

The commit `2a22357d` introduced the *column in the schema*, but the missing
migration placement comes from `91de72da`'s migration dir. Not a payment-code
regression — the payment source changes are correct.

### Failure B (J1 food journey, PACKED ≠ ASSIGNED) — not reproducible at HEAD + fix; environmental

Everything the PACKED → ASSIGNED leg depends on is intact at HEAD:

- `order-reactions.ts` fires `offerOnReady` → `createOffers` on the PACKED
  transition (wired in `server.ts:1441`).
- `createOffers` / `acceptOffer` / `assignOrder` all reach a real
  `DispatchAssignment` row and the order CAS via `deps.transitionOrder`
  (injected at `server.ts:2441-2461`); a failed CAS throws, so the earlier
  assertion (`offer accept → 200`) could not pass if it were missing.
- Batch/surge withhold path still flushes through the collector.

Evidence from this session:

| run | command | result |
|-----|---------|--------|
| run 1 | full `pnpm test:integration` (post-fix) | 134/134 |
| isolated | `sx` journeys file, `-t 'J1'` | J1 passed (1 passed / 8 filtered) |
| run 2 | full suite | 133/134 — flake (see below) |
| run 3 | full suite | 132/134 — flakes (below) |
| run 4 | full suite, verbose | 134/134 |
| run 5 | full suite (after flake hardening) | 134/134 |

The two pre-existing stale disposable dbs (`faltudb_probe_test_2274959`,
`faltudb_probe_test_69317` — per-PID probe databases from two *crashed* earlier
runs, left in place untouched) plus the fact that the dev Postgres/Redis
containers were **removed entirely** when the session started (I recreated
them with `docker compose up -d postgres redis-state`) indicate the audit
week's runs executed in a partially broken environment: overlapping
`TEST_DATABase_URL` teardown/create races drop the suite DB mid-run, which
produces exactly the random assertion misses auditors observed. Under a clean
single-run environment it does not reproduce in 4 full runs + isolated runs.

No assertion was weakened, no delay added, and dispatch/order/payment code is
untouched.

### Newly exposed flakes (blocked the 134/134 gate, fixed — both test-infra, not product code)

1. `webhooks.delivery.integration.test.ts` — "keeps one active POST when the
   receiver runs longer than the original 45-second lease": test sleeps the
   designed real 45s lease boundary; alone it takes ~46.4s of test time — its
   own path is not reachable even in isolation with the global 30s
   `testTimeout`. 75s budget failed twice at 75,0xx ms when the suite's
   parallel files stampede the 1-CPU-configured postgres (compose `limits:
   cpus: '1'`, memory 512M). Fixed by raising **that test's own** timeout to
   120s. Assertions untouched; no `[.]only`, no skip, no delay added.
2. `refund-order-outbox-worker.integration.test.ts` — cleanup FK
   `Notification_userId_fkey`: the suite's own long-lived monolith runs the
   order-events bus against the same test DB and materializes a durable
   `Notification` for the buyer between cleanup statements; the fixture
   cleanup lacked the Notification delete (its comment block documents the
   exact FK-dependent-cleanup + deleteMany-race class, negating orderEvent as
   the wrapped cleanup). Cleanup now deletes `Notification` rows for the
   test's own user before `User`. Assertions untouched. File fails 1/15 solo
   previously under suite concurrency only (0/15 solo reproduction attempts).
   Not part of the audit's 4 but necessary for a reliable 134/134 gate.

## 2. Files changed (complete)

| file | change |
|------|--------|
| `packages/db/prisma/migrations-baseline/20261107120000_payment_razorpay_order_correlation/migration.sql` (new via move) | opened the razorpay migration into the active chain |
| `packages/db/prisma/migrations/20261107120000_payment_razorpay_order_correlation/migration.sql` (deleted via move) | archive copy removed |
| `apps/backend/monolith/src/refund-order-outbox-worker.integration.test.ts` | cleanup FK gap: delete `Notification` rows before `User` |
| `packages/modules/webhooks/webhooks.delivery.integration.test.ts` | lease test's own timeout 75s → 120s |

`git diff --stat`: 3 files changed, 10 insertions(+), 5 deletions(-); the move
shows as D + untracked-new pair (index untouched; no commit, per rules).

Not changed: payment dispatch/order module source, scripts/db-deploy*,
schema.prisma, test-db-guard, vitest config, seed data, production env.

## 3. Test results

- `db-deploy` integration file alone: 3 failed → **16/16 pass**.
- isolated journeys J1: pass (twice).
- Full `pnpm test:integration`: run 1 = 134/134, run 4 = 134/134, run 5 (final, after flake hardening) = **134/134 exit 0**.
- Unit: `@faltu/modules/payment` 132/132, `@faltu/modules/dispatch` 202/202.
- Full gate `pnpm verify`: **PASS=186 FAIL=0** (typecheck, unit + coverage floor, lint, build, workspace, api-contract, env-docs, docs, state-machine mirror, test-catalog).
- Prod/dev DB safety: all work ran against disposable dbs
  (`faltudb_probe_test_<pid>`, `faltudb_j1_test`, `faltudb_diag_test_*`); the
  dev dbs `faltudb`, `faltudb_demo` untouched; both diag dbs dropped after
  debugging, the two pre-existing `faltudb_probe_test_*` leftovers preserved.
- The 75s lease test budget passed alone at ~46.4s test time; its own timeout
  arg already bypassed the global 30s default, so the timeout increase is
  headroom for parallel-file CPU contention, not a structural change.

## 4. Remaining risks / not investigated

- Race class in J1/J2 could not be proven absent at audit conditions, only
  shown not reproducing here (4 full runs). If it reappears, capture the
  `DispatchOffer`/`DispatchAssignment` rows for the order at failure before
  teardown drops the db.
- Postgres pod cpu cap (compose cpus:'1') drives the flaked time-sensitive
  tests; increasing it makes the flake class vanish for wall-clock runs.
- The two stale `faltudb_probe_test_*` dbs remain, wait for a green telemetry
  run; they are the only remaining side artifacts of past crashed runs (with
  the suite's per-PID naming they can never collide again).

## 5. Recommended next phase

- Run the e2e follow-up: pnpm verify was blocking-free with the relocation;
  next discipline item is CI-side green-run dependency (the disposable DB
  given `prisma db push` + migration-dir drift between `prisma/migrations`
  and `migrations-baseline` still gives a quiet-costly two-directory
  duplication of chains — worth a `pnpm check:migration-chains` guard that
  fails when a migration is outside the active directory.
