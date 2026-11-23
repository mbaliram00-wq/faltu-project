# Faltu — Release verification and checkout integration gates

**Status:** Partial — GitHub source/CI readback; not a passing execution report.
**Evidence date:** 2026-11-23 (UTC).
**Scope:** Grocery/quick commerce and restaurant delivery only. No live-payment changes or app rollout.

## 1. Exact revisions inspected

| Item | Revision | Disposition |
| --- | --- | --- |
| Base `master` | `196661a3d361af8202dbc3f424e7d0b3ba93ff65` | Source baseline, not a live release |
| [#304](https://github.com/mbaliram00-wq/faltu-project/pull/304) | `7dd36da8373e9f89100af77d2f2ee27db3f2aa66` | Draft; city fees, pins, add-ons, buyer retry |
| [#319](https://github.com/mbaliram00-wq/faltu-project/pull/319) | `cf66f0f91e302ed1b9ec449c39e51a9c32dd0544` | Draft; atomic order/checkout idempotency |
| [#307](https://github.com/mbaliram00-wq/faltu-project/pull/307) | `dd12a1196754e640872867ac6ec08bd70590ac97` | Draft; COD-only production, YouPI sandbox |
| [#320](https://github.com/mbaliram00-wq/faltu-project/pull/320) | `fd1864b1b29bd0fcffe8d620fa368c6b321283a1` | Draft; ESLint worktree isolation and no-step Actions guard |

An earlier local YouPI verification report contains some executed tests but covers older worktree revisions. Its results are not evidence that `dd12a119` passes. The historic 2026-11-21 monorepo assessment likewise refers to a different revision and earlier app inventory.

## 2. Verification status and runner root-cause boundary

- PR #319 retry of [CI 45121908893](https://github.com/mbaliram00-wq/faltu-project/actions/runs/45121908893) was accepted. Retried gate job `137521118458` failed with no steps. Log request returned `BlobNotFound`.
- New PR #320 triggered [CI 45123300179](https://github.com/mbaliram00-wq/faltu-project/actions/runs/45123300179) and [Security 45123300326](https://github.com/mbaliram00-wq/faltu-project/actions/runs/45123300326); gate `137521812287` and security audit `137521812657` both yielded `steps: []`. This reproduces the issue across unrelated changed files.
- PR #320 follow-up also wires the existing read-only Actions diagnostic Node:test suite into root `pnpm verify`, and changes its classifier to reject all-skipped / successful-looking zero-step jobs. Latest head `fd1864b1` [CI 45124711497](https://github.com/mbaliram00-wq/faltu-project/actions/runs/45124711497), [Mobile 45124711509](https://github.com/mbaliram00-wq/faltu-project/actions/runs/45124711509) and [Security 45124711517](https://github.com/mbaliram00-wq/faltu-project/actions/runs/45124711517) are failed; sampled gate/mobile/security job step queries return `[]`. New source fix and tests are **not executed** in a supported toolchain.
- [Runner issue #54](https://github.com/mbaliram00-wq/faltu-project/issues/54) remains open. The job metadata supports a **pre-execution / runner or Actions-policy failure symptom** only, not an identified billing/permissions cause and not any result for TypeScript, lint, Vitest, Docker or security scanning.
- `master` protection is tracked by [#154](https://github.com/mbaliram00-wq/faltu-project/issues/154). Never infer enforceability from an open issue or disable required checks to merge.

## 3. Actual checkout source overlap

The changed-file inventories of #304, #307 and #319 have **18 paths changed by at least two PRs**, including:
- All three: `apps/backend/monolith/src/server.ts`, `packages/modules/order/src/{repository,routes}.ts`, `packages/modules/order/src/order.test.ts`, `docs/{API.md,API_CONTRACT_MATRIX.md,openapi.yml,openapi.json}`.
- #304 + #307: `apps/buyer-mobile/src/{domain/checkout.ts,screens/CheckoutScreen.tsx}`, `apps/buyer-web/src/main.ts` and checkout tests.
- #304 + #319: `packages/modules/cart/src/service.ts`, `packages/modules/order/src/service.ts`, `packages/modules/cart/src/cart.test.ts`.
- #307 + #319: `packages/modules/cart/src/{routes.ts,routes-checkout-replay.test.ts}`, `docs/TEST_CATALOG.md`.

These are changed-file overlaps, **not** a claim that every path has an unresolved Git merge conflict. Do not approve independent merges. The integration candidate must preserve all three feature contracts and review the combined diff as a new revision.

**Observed policy collision requiring a deliberate decision:** #304's draft and tests still reference initiating Razorpay for new quick-buy payments, while #307 retires Razorpay **new checkout** and explicitly disables production prepaid. In the integrated candidate, preserve #304's per-intent key, server-priced fees, pin and safe retry behavior, but do **not** revive the Razorpay new-checkout/native path. Update tests to assert production COD-only and sandbox YouPI-only new prepaid checkout. Historic Razorpay charge/refund reconciliation remains a separate liability and must not be erased or silently marked paid.

**Integration dependency ordering (planning only):** establish #304 serviceability/pricing and #319 atomic idempotency as the order-side baseline, then reconcile #307 payment-tender and webhook semantics in a single isolated integration branch. Resolve individual hunks against domain ownership, not by taking an entire file from the newest branch. Do not write a merge commit before exact-head build/integration capability and independent review are available.

## 4. Reconciliation protocol — one writer, multiple independent reviewers

**Owner:** `faltu-lead` integrates only after domain-owner approval; available repository agent profiles are delegation contracts, **not processes executed** in this audit.

1. **Order + Backend & Data:** reconcile `createOrder` and `OrderCreationIdempotency` so order insertion and claim linkage commit in one PostgreSQL transaction. Same-key/same-payload replay returns the same order; changed intent fails closed. Never use Redis as durable authority.
2. **Serviceability + Backend & Data:** retain server-owned city fees/surge, store-city match, real open/radius/pin rules, and explicit missing city-price denial for both direct and quoted checkout. No buyer-supplied total may be authoritative.
3. **Inventory/Fulfilment + QA:** verify a single reserved/consumed/released stock effect per order under concurrent requests, timeout after commit, orphan holds, and process-death retry. Separate restaurant menu availability from grocery stock.
4. **Payments/Ledger + Security:** production remains COD-only; experimental YouPI may run only against approved isolated sandbox. Do not use observer webhook, signed payload, claimed UTR or browser success to mark bank settlement or confirm/advance orders. Preserve historical Razorpay rows/refund liabilities.
5. **Mobile/Web + QA:** retain original buyer-scoped idempotency keys across offline/timeout/restart and prevent second-intent replay. Distinguish COD, pending prepaid, canceled payment and unresolved gateway status; test confirmed retry, serviceability rejection and low-end Android accessibility.
6. **Independent reviewer:** reconcile HTTP/OpenAPI/contract matrix, migration chain and all changed test assertions. Do not change a test merely to hide a genuine money/stock failure.

## 5. Mandatory exact-integration-head verification

Start with readback of `git rev-parse HEAD`, `git status --short`, Node/pnpm versions, applicable nested `AGENTS.md`, Prisma schema/migrations and changed files. Require a clean isolated checkout; all results must record **commit SHA, command, working directory, exit code and sanitized log/artifact**.

```bash
pnpm install --frozen-lockfile
pnpm build:packages
pnpm typecheck
pnpm --filter @faltu/modules/order test
pnpm --filter @faltu/modules/payment test
pnpm --filter @faltu/buyer-mobile build
pnpm --filter @faltu/buyer-mobile test:tsx
pnpm --filter @faltu/buyer-web build
pnpm check:migration-chains
pnpm check:api-contract
pnpm check:monorepo
pnpm verify
```

Then, and **only after** satisfying `scripts/test-db-guard.ts` against an owner-approved dedicated disposable PostgreSQL test database distinct from `DATABASE_URL` and disposable Redis, run `pnpm test:integration`. Run separate browser critical journeys and unlocked physical low-end Android/Maestro tests. No live payments, demo seed on working DB, production changes or fake payout proofs.

**Required negative-case acceptance:** same key with same/different payload; two intentional same-SKU purchases; simultaneous checkout on different replicas; crash after database commit but before HTTP response; Redis loss; price change, bad/absent PIN, wrong store-city and closed outlet; out-of-stock/orphan reservation; cancellation/refund race; signed forged/replayed YouPI callbacks; historic Razorpay refund reconciliation; buyer/account/store isolation. Every scenario needs executed evidence.

## 6. Owners and immutable stop conditions

| Gate | Owner | Done when |
| --- | --- | --- |
| Runner recovery | GitHub owner + DevOps | Exact-head jobs actually run with nonempty steps/logs and green independent CI/Security/Mobile results |
| Financial controls | Payments/Ledger + Finance/Legal | Gateway licensing/bank model approved; real refund and bank-verified settlement process demonstrated before enabling any prepaid production flow |
| Checkout correctness | Backend/Order + Inventory + QA | Exact integrated-commit money, idempotency, stock, tenant and serviceability suites pass |
| Branch governance | Repository owner + Security | Active protection and review checks verified against `master`; issue #154 resolved by evidence |
| Product acceptance | Buyer Web/Mobile + QA | COD and sandbox-only browser/Android retries, error/offline, accessibility and process death pass |
| App portfolio | Product Architect + role owners | Retained seven web/five mobile clients have critical workflow/role-parity acceptance; supplier receipts and rider/picker flows not lost |
| Operations | DevOps + Operations | Staging deployment, rollback, encrypted backup/restore, current approved Bihar serviceability and observed SLA recorded |

**Decision:** BLOCKED for merge or production deployment. Documented source changes, authored tests, prior worktree runs and zero-step workflow failures cannot be called exact-head executable passes.

## 7. Verification-tooling follow-up — same audit date

- [Draft PR #320](https://github.com/mbaliram00-wq/faltu-project/pull/320) at `fd1864b1b29bd0fcffe8d620fa368c6b321283a1`: isolates local lint worktrees, adds a worktree regression test, and makes the read-only Actions classifier return `NO_EXECUTED_STEPS` instead of a clean verdict for all-skipped or successful-looking zero-step jobs. Its built-in Node tests are included in root `pnpm verify`. Authored **only**, not passed.
- [Draft PR #322](https://github.com/mbaliram00-wq/faltu-project/pull/322) at `49110256031a94d9784d0793762d822d9ecbceab`: limits happy-dom buyer TSX workers to two and inlines AsyncStorage's ESM package in Vitest. This is test-configuration-only, intended to address earlier extensionless ESM/worker OOM failure evidence; it **must be reproduced and retested** on Node 24 before being called fixed.
- [Security issue #321](https://github.com/mbaliram00-wq/faltu-project/issues/321): tracks refreshing the historical dependency advisory count on the **current** lockfile; do not claim 2026-11-21's 74 advisories persist unchanged.
- PR #322 [CI 45125080948](https://github.com/mbaliram00-wq/faltu-project/actions/runs/45125080948), [Mobile CI 45125081017](https://github.com/mbaliram00-wq/faltu-project/actions/runs/45125081017) and [Security 45125080822](https://github.com/mbaliram00-wq/faltu-project/actions/runs/45125080822) failed. Explicit step queries for buyer-mobile `137527459282`, gate `137527458731` and dependency audit `137527458319` all returned `[]`; no executable acceptance is evidenced.

No feature branches were merged and no production payment or GitHub repository governance settings were changed.
