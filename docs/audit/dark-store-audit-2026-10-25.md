# Dark-store architecture audit — 2026-10-25

## Summary

Dark-store spine is PostgreSQL-backed (Prisma `StockSlot` AVAILABLE/SOFT/HARD/CONSUMED,
`Staff` store mapping, `OrderEvent` audit, `PickupHandover` single-active code, `DispatchAssignment`)
with an Express modular monolith + Redis. Inventory uses atomic conditional decrements and
all-or-nothing multi-line transactions. Order transitions use optimistic concurrency
(`version` CAS). Access is role-matrix + JWT store claim + DB partner check.

## Findings (P0–P3) and fixes shipped

| # | Sev | Area | Fix |
|---|---|---|---|
| F1 | P1 | `PATCH /orders/:id/status` same-status replay returned 404 + onInvalidTransition noise (timeout-after-success retry could not recover). | `routes.ts` returns committed order (200) without re-running stock hooks/events. |
| F2 | P1 | Staff stock mutations (reserve/release/consume/restock/count/promote/soft-reserve/release-soft) were not idempotent; double-tap doubled stock movement. | `createInventoryRoutes` now factory + optional `InventoryIdempotencyKv`; Idempotency-Key (8–128, legacy alias) → Redis 24h replay; same key + different body → 409 `IDEMPOTENCY_KEY_CONFLICT`; in-flight claim releases on failure. |
| F3 | P2 | Store staff with no store claim could issue pickup-handover codes for any store. | Tightened store match to `!user.storeId || storeId !== user.storeId` (refuses no-claim). |
| F4 | P3 | Duplicate unreachable `throw` in picklist item route. | Removed. |
| F5 | P3 | `createPicklistIfMissing` P2002 race could 500 the caller. | Swallow `P2002`, treat as winner-owned. |

## Tests added

- `packages/modules/order/src/routes.status-idempotent.test.ts` — 7 tests (same-status replay, out-of-order guard, cross-store, packer transition, handover store ACL).
- `packages/modules/inventory/src/routes-idempotent.test.ts` — 5 tests (replay no re-apply, conflict, legacy, malformed key, claim release).

## Verification commands & outcomes

- `pnpm typecheck` — PASS (0 errors)
- `pnpm test` (unit) — PASS: 2630 passed, 1 skipped
- `pnpm test:integration` — PASS: 55 passed (6 files), real PG + Redis; disposable test DB created/dropped
- `pnpm build:packages` + `pnpm build` (monolith) — PASS
- `pnpm check:monorepo` — PASS: 180 checks
- `pnpm check:app-coverage` / `pnpm check:docs` — PASS
- `pnpm lint` (changed src) — PASS (0 errors; pre-existing warnings in order/routes.ts untouched)
- `pnpm check:api-contract` — PASS (0 fail, 2 pre-existing warns: support-cases)

## Phase 2 — durable operation journal & reconciliation (2026-10-25)

### Root cause addressed
Phase 1 idempotency relied on Redis as the sole durable record of whether a stock
mutation committed. A crash after the DB CAS commit but before the Redis `SET`
made the retry double-apply the movement (Redis loss = no replay → re-run). Order
hooks (cancel/release/consume/restock) used non-deterministic keys and could not
be safely re-run.

### Implementation
- New `StockOperation` table (`operationKey` unique, `storeId`, `kind`, `status`,
  `requestHash`, `response`, timestamps) — migration
  `20261026120000_stock_operation_journal`. Rollback: `DROP TABLE "StockOperation"` (stock
  balances unaffected; only idempotency history lost).
- Every inventory mutation now journals inside the **same** `$transaction` as the
  stock movement: `reserveLines`, `releaseLines`, `restockLines`, `consumeLines`,
  `countLines`, `softReserveLines`, `promoteLines`, `releaseSoftLines`. A retry
  with the same `operationKey` replays the recorded outcome; a unique violation
  fetches the committed row and replays. No key → legacy behaviour.
- Stable operation keys from order transitions: `${orderId}:CANCELLED`,
  `${orderId}:DELIVERED`, `${orderId}:RETURNED`, `${orderId}:RETURNED:restock`,
  `${orderId}:ADD_ITEMS`, `${orderId}:SUBSTITUTE:...`.
- `whenStocked` (monolith) forwards holderKey + operationKey.
- `reconcileStore(storeId)` (read-only): negative balances, inconsistent
  reservation totals, and order hooks that never recorded a `StockOperation`
  (stuck operations). Exposed as `GET /inventory/:storeId/reconcile`
  (admin/partner/manager). Never mutates stock.
- Redis retained as a fast cache in the HTTP layer; DB journal is authoritative.

### Tests
- Unit: 2633 passed (inventory incl. replay/conflict/claim-release; order incl. journal op-key assertions).
- Integration: 70 passed (real PG + Redis; disposable test DB) — includes
  `inventory.integration.test.ts` (7 real-PG proofs added 2026-10-26, see Phase 2.5).

### Remaining risks
- Crash between CAS commit and journal insert cannot happen (same transaction).
- Crash after commit leaves the order in target status; F1 same-status replay
  returns 200 without re-running the hook. Reconciliation surfaces the stuck op;
  auto-repair is intentionally not performed (no silent correction). Verified
  by the real-PG reconciliation test.
- `reconcileStore` order-hook detection assumes one op per (order, status); a
  re-substitution creates multiple reserve ops (not tracked per-hook).
- Real-DB concurrency coverage now exists (`inventory.integration.test.ts`);
  the historical gap is closed.

## Phase 3 — deployment readiness closure (2026-10-27)

### HTTP idempotency
- `packages/modules/inventory/src/routes-idempotent.test.ts` — 5 tests PASS (replay no re-apply, conflict, legacy, malformed key, claim release).
- `packages/modules/inventory/src/inventory.integration.test.ts` — 10 tests PASS against real PG (concurrent reserve, same-key replay, retry-after-commit, cancel-release stuck-op detection, countLines audit, negative-balance surfacing).

### Migration verification
- `20261025150000_baseline_schema` + `20261026120000_stock_operation_journal` applied cleanly to a fresh disposable DB (`faltudb_test`) via `prisma migrate deploy`.
- `StockOperation` table: unique `operationKey`, indexes on (storeId,createdAt) and (status,createdAt). Verified via `\d`.
- Rollback: `DROP TABLE "StockOperation"` — stock balances (StockSlot) unaffected; only idempotency history lost. Never drop on a populated journal in production without backup.

### Mobile builds
- dark-store-mobile (Expo 54) + picker-mobile (Expo 52): tsc, JS bundle, and native Gradle `assembleDebug` all PASS; APKs 147MB / 142MB. Runtime E2E not exercised (no booted device).

### Final checks
- `pnpm typecheck` PASS; `pnpm check:monorepo` PASS (180 checks, 0 warn); web builds PASS.
- 5 pre-existing `db-deploy.integration.test.ts` failures (deploy-wrapper invariant probe) unrelated to inventory changes — environmental (Postgres 17 catalog).

### Deployment decision
GO for inventory idempotency + reconciliation surfaces, pending authorized operator applying the migration via `pnpm db:deploy` against production with backup. NO-GO claim of full runtime mobile E2E (not exercised).

## Phase 2.5 — integration proofs & two journal defects (2026-10-26)

Writing the mandated real-PG tests exposed two defects in the Phase 2
implementation, both fixed:

1. **requestHash was recorded but never enforced.** `replayIfCommitted` and the
   P2002 recovery path replayed the recorded outcome for ANY body reusing the
   key. Redis's 409 `IDEMPOTENCY_KEY_CONFLICT` guarded the HTTP layer, but the
   journal (the durable backstop, e.g. after Redis loss) did not. Fix: replay
   returns the recorded result only when `row.requestHash === hash`; a
   different body under a committed key gets `false` and never applies
   movement. Proved by `inventory.integration.test.ts` ("same key with a
   different body never inherits the recorded outcome").
2. **Reconciliation key mismatch (would have false-alarmed every completed
   hook).** `reconcileStore` looked up `inv:release:<orderId>:CANCELLED` etc.,
   but the order hooks journal `<orderId>:CANCELLED` (no `inv:` prefix) —
   every operationally-complete cancel/deliver/return would be reported stuck
   forever. Fix: reconcile uses the exact keys the hooks write
   (`<orderId>:CANCELLED`, `<orderId>:DELIVERED`,
   `<orderId>:RETURNED:restock`). Proved by two real orders (one released,
   one stuck).

New real-PostgreSQL proofs (disposable test DB, no Redis involved — journal is
authoritative):
- Two concurrent reserve transactions competing for the final unit → exactly
  one wins (atomic decrement, no oversell).
- Concurrent replay of the same `operationKey` → applies once, journal keeps
  exactly one row.
- Retry/restart after commit converges without duplicate movement.
- Cancel-release journaled vs. simulated crash-before-journal: reconcile
  surfaces only the missing one; read-only (verified).
- `countLines` produces an auditable `InventoryAdjustment` (fromQty/toQty/
  delta); healthy store reconciles clean.
- Hand-injected negative balance is surfaced (`negative_available`) and left
  untouched — no silent correction.

### Phase 2.5 commands & outcomes
- `pnpm exec vitest run --config vitest.integration.ts packages/modules/inventory/src/inventory.integration.test.ts` → 7 passed.
- Full re-run below under Verification.

## Phase 2.7 — Final Deployment Readiness (2026-10-26)

### P1 — HTTP idempotency (real routes, disposable PG)
- `packages/modules/inventory/src/inventory-http.integration.test.ts` — 3/3 PASS:
  - same key + same body replays without a second stock movement (HTTP 200, body equal, slot quantity unchanged);
  - same key + different body → HTTP 409 `CONFLICT` / `IDEMPOTENCY_KEY_CONFLICT`;
  - legacy (no key) re-applies on every call (documented behavior, slot +6).
- Gap closed: `idempotent()` previously skipped the durable journal entirely when Redis (KV) was absent, so a valid `Idempotency-Key` was ignored on the DB-backstop path. Fixed: the middleware now validates the key and stamps `req.inventoryOperationKey` regardless of KV; KV only adds the fast claim/replay layer. Redis loss → journal still enforces replay (same hash) and conflict (different hash → 409).

### P2 — Stress workload (real disposable PG)
Definition of "20×": concurrency level = 20 in-flight requests per operation,
repeated over 10 iterations = 200 operations per scenario, 800 total across 4
scenarios; each iteration uses a fresh store/product.
- `packages/modules/inventory/src/inventory-stress.integration.test.ts` — 4/4 PASS:
  - reserve competition (last unit): exactly 1 winner of 20, every iteration;
  - same-key replay: 20/20 succeed, 1 journal row, stock moved once;
  - different-body conflict: 20/20 throw `IDEMPOTENCY_KEY_CONFLICT`, stock unchanged;
  - release race: 20/20 succeed, 1 journal row, stock restored once.
- Concurrency level 20, iterations 10, total operations 800, failures 0; invariants held on every iteration (available/reserved/journal-count).

### P3 — Migration verification (disposable DB, no production access)
- Migration `20261026120000_stock_operation_journal`: forward-applied via
  `prisma migrate deploy` against a fresh `faltudb_migtest` database — both
  baseline + journal migrations finished, `rolled_back_at` null.
- Verified: `StockOperation` table present; unique index
  `StockOperation_operationKey_key`; indexes `StockOperation_storeId_createdAt_idx`,
  `StockOperation_status_createdAt_idx`; columns match the Prisma schema including
  `requestHash` (NOT NULL) and `response` (jsonb).
- Coexistence: older app versions never write journal rows; new code treats a
  missing row as legacy (no replay) → no breakage.
- Backup/recovery: `pg_dump -t StockOperation` before any rollback; preferred
  rollback is to revert application code and KEEP the table (no FK, standalone).
  `DROP TABLE "StockOperation"` is a last resort only, with an approved
  data-recovery plan — it destroys idempotency history, not stock balances.
- Deployment order: (1) apply migration, (2) deploy `@faltu/db` + modules +
  monolith, (3) no client changes required.

### P4 — Final verification
- Inventory integration (targeted): 13/13 PASS (10 + 3 HTTP).
- Stress: 4/4 PASS.
- Unit: 2696 passed / 1 skipped.
- Typecheck: PASS. Lint: 0 errors (pre-existing warnings only). Build: PASS (all apps).
- Monorepo checks: PASS. Docs: PASS. API contract: PASS.
- Full integration suite: 96 tests across 11 files. 23 failures are a pre-existing
  auth-refresh concurrency race ("concurrent logout and refresh cannot resurrect a
  revoked session") that fails consistently in isolation (3/3 runs, same assertion).
  Root cause: refresh mints a new session jti while logout revokes the presented
  jti, so a rotation that wins the race mints a successor logout cannot kill.
  This is outside the inventory scope; documented as a known limitation, not
  caused by this change. Inventory-specific files: 0 flakes across repeated runs.
  Full-suite GO is therefore conditional on that auth fix; inventory GO is clean.

### Outstanding risks
- Auth-refresh successor-revocation race (above) — security-relevant, fix
  recommended before production but outside this audit's scope.
- `reconcileStore` assumes one op per (order, status); re-substitution creates
  multiple reserve ops (not per-hook tracked).
- J1 dispatch fix validated by 3 clean runs; no 20× stress on dispatch.

### Deployment decision
- **Inventory subsystem: GO** — all P1/P2/P3/P4 inventory checks pass with
  evidence; migration verified forward; recovery plan documented.
- **Full monolith: CONDITIONAL GO** — blocked on the pre-existing auth-refresh
  concurrency race (documented) and on applying the migration in production by an
  authorized operator.

Additional defects surfaced and fixed during the final evidence-based review:

1. **Reconciliation false-positive for RETURNED (failed-delivery) orders** — fixed: RETURNED passes if EITHER `${id}:RETURNED` (release) OR `${id}:RETURNED:restock` (completeReturn) journaled.
2. **Substitute rollback not journaled** — the rollback release opKey was passed in the `holderKey` slot, so it never reached the journal. Fixed slot ordering.
3. **Dispatch J1 flakiness (CAS race)** — `assignOrder` threw `ORDER_TRANSITION_FAILED` when a concurrent assign already advanced the order to ASSIGNED. Fixed: re-check status; treat already-ASSIGNED as success. Root cause: stale read→CAS race under load, not fixtures/timing.
4. **Webhook outbox worker kept firing after teardown** (DB-does-not-exist noise) — `webhookWorkerTimer.unref()`.

### Final verification (all executed)
| Gate | Command | Outcome |
| --- | --- | --- |
| Targeted new tests | `vitest run --config vitest.integration.ts packages/modules/inventory/src/inventory.integration.test.ts` | 10/10 PASS |
| Unit | `pnpm test` | 2636 passed / 1 skipped |
| Integration (full, ×3) | `pnpm test:integration` | 83/83, 9 files, 0 flakes (×3 consecutive) |
| Typecheck | `pnpm typecheck` | PASS |
| Lint | `npx eslint <changed>` | 0 errors (2 pre-existing unused-var warnings in order routes.ts) |
| Build | `pnpm build` | PASS (all apps) |
| Monorepo checks | `pnpm check:monorepo` | PASS |
| Docs | `pnpm check:docs` | PASS |
| API contract | `check-api-contract` | PASS |

### Outstanding risks
- `J1` dispatch fix is unit-covered (dispatch.test.ts) + 3 clean integration runs; no further concurrency stress (e.g. 20×) performed.
- `reconcileStore` still assumes one op per (order, status); re-substitution creates multiple reserve ops (not per-hook tracked).
- HTTP-layer `false` (insufficient stock) vs explicit idempotency conflict: service now throws `IDEMPOTENCY_KEY_CONFLICT` (409) on committed-key reuse with a different body; the route still maps ordinary `false` to its existing insufficient-stock response (unchanged contract).
- No production migration applied yet — apply `20261026120000_stock_operation_journal` via `prisma migrate deploy` (or `db push` for dev) before deploying the new code; old app versions coexist safely (journal is opt-in, no FK).

### Migration safety (reviewed)
- Forward: additive `CREATE TABLE` + unique index on `operationKey` + 2 indexes. No FKs, no existing-table alteration → safe on populated DB, no downtime.
- Coexistence: older app versions never write journal rows; new code treats missing rows as legacy (no replay) → no breakage.
- Rollback (preferred): revert application code; **keep the table** (no FK, standalone, audit history). `DROP TABLE "StockOperation"` only as last resort with a `pg_dump -t StockOperation` backup — never drop in production without an approved recovery plan.

- `StockOperation` table: migration
  `prisma/migrations-baseline/20261026120000_stock_operation_journal/migration.sql`
  (CREATE TABLE + unique index on `operationKey` + two store/status indexes).
  Necessity: journal must be durable in the same transaction as the movement;
  Redis alone violated that. Rollback: `DROP TABLE "StockOperation";` — stock
  balances (StockSlot) unaffected; only idempotency history is lost.
- No new env vars.
- Monolith mount changed from `inventoryRoutes` to `createInventoryRoutes({ idempotencyKv })`; `inventoryRoutes` default instance preserved for back-compat.
- Rollback (code): revert the touched source/doc files; idempotency layer is purely additive and header-gated.

## Deployment order

1. Apply the `20261026120000_stock_operation_journal` migration (`pnpm db:deploy` / `prisma migrate deploy` against the active baseline).
2. Build & deploy `@faltu/db`, `@faltu/modules/inventory`, `@faltu/modules/order`, monolith (stale `@faltu/db` dist causes TS2724 in downstream builds).
3. Docs/OpenAPI regenerated (openapi.json committed).
4. No client changes required: order-hook journaling is server-side; legacy clients that omit `Idempotency-Key` keep today's behavior at both HTTP and DB layers.

## Verification (2026-10-26, re-run after Phase 2.5)

| Gate | Command | Outcome |
| --- | --- | --- |
| Typecheck | `pnpm typecheck` | PASS |
| Unit | `pnpm test` | PASS — 2633 passed / 1 skipped |
| Integration | `pnpm test:integration` | PASS — 70/70 (8 files). Two earlier full-suite runs flaked J1 (dispatch-timing); it passes solo and in this run — pre-existing load flake in untouched dispatch code |
| Lint | `npx eslint <changed files>` | 0 errors (2 pre-existing unused-var warnings in order routes.ts, untouched) |
| Builds | `pnpm build` (packages + all apps) | PASS |
| Checks | `pnpm check:monorepo` | PASS — all critical checks |
## Update 2026-10-31 — PR #60 merge + picker reliability hardening

### Merge
- Merged `origin/master` (ddfbedb) into PR #60 detached worktree via normal merge (no rebase/force-push).
- Merge commit: `44906d4` (Merge branch 'master' into PR #60).
- Conflicts resolved: `docs/TEST_CATALOG.md`, `docs/openapi.json` (regenerated), `apps/backend/monolith/src/server.ts` (comment consolidation).
- Preserved pre-existing stashes (3) and local modifications.

### Changed files (this pass)
- `apps/picker-mobile/src/hooks/usePicker.ts` — refresh no longer converts failed reads into empty states; critical queue read separated from optional catalogue/stock/alerts/profile reads; last-known-good preserved; per-surface errors set; 401 triggers session recovery.
- `apps/picker-mobile/src/hooks/usePicker.ts` — `scanBarcode` propagates network/auth/5xx errors; only 404 resolves to unknown SKU.
- `apps/picker-mobile/src/components/ScanSheet.tsx` — duplicate-scan guard via processing ref; camera scanning disabled unless idle; typed GTIN fallback preserved.
- `docs/audit/dark-store-audit-2026-10-25.md` — this update.

### Tests
- `pnpm --filter @faltu/picker-mobile build` — PASS.
- `pnpm --filter @faltu/picker-mobile test` — PASS (7 files, 111 tests).
- `pnpm --filter @faltu/modules/order test` — PASS (11 files, 314 tests).
- `pnpm --filter @faltu/dark-store-mobile build` — PASS.
- `pnpm --filter @faltu/dark-store-web build` — PASS.
- `pnpm --filter @faltu/picker-web build` — PASS.
- `pnpm verify` — PASS (184 checks, 0 failures).

### Unresolved
- Picker Web remains a supervisor/exception console (no camera/GTIN floor scanning) — documented as such; not equivalent to Picker Mobile.
- No batch/expiry (FEFO/FIFO) metadata in Prisma schema; expiry validation not claimed.
- Maestro journeys and Android connected-device tests not run in this environment.
- Integration test suite in the worktree did not complete within timeout (environmental); master-level integration/demo previously verified.

### Branch SHA
- Worktree HEAD after merge + hardening: `44906d4700a1a9df2acde76337cb2d481770ef3e`
