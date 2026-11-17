# Architecture execution programme — 2026-11-16

**Repository:** `mbaliram00-wq/faltu-project`  
**Baseline:** `master` at `ec5c9353dea4c11d916aa6ed7da28edbd0766dd7`  
**Execution branch:** `exec/architecture-phases-2026-11-16`  
**Scope:** Food delivery and grocery / quick commerce only.  
**Status:** Partial execution; release remains blocked.

This document records work performed, source-level findings, verification state and work that must remain gated. It is not a production-readiness certification.

## 1. Changes made on this branch

### Supplier mobile effect lifecycle

File: `apps/supplier-mobile/App.tsx`

- Replaced seven network/data-loading side effects incorrectly placed in `useMemo` with `useEffect` hooks whose dependencies include the memoized loader.
- Changed the authenticated `/me` and store lookup to an effect with cancellation protection, preventing state writes from a stale request after the token changes or the component unmounts.
- Kept `useMemo` for its intended pure derived values: API-client construction and styles.
- Extracted the supplier money/count/ID formatters into `src/lib/format.ts`, added four focused Vitest cases in `src/lib/format.test.ts`, and synchronized the generated `docs/TEST_CATALOG.md` entry.
- No API contract, business state, permissions, or database schema was changed.

**Verification:** Source diff reviewed. PR #249 triggered the existing Mobile CI path for `apps/supplier-mobile/**`, but its supplier-mobile typecheck job had zero steps and its log fetch returned `BlobNotFound`. No build/test command is confirmed to have executed. Only a run with recorded steps and passing results counts as verification.

## 2. Phase execution status

| Phase | Status | Evidence / remaining work |
|---|---|---|
| 0 — CI and repository governance | **BLOCKED** | Retried master CI run `43756713229` (attempt 2). Gate, integration, Docker and aggregate jobs still have no recorded steps; log fetch returns `BlobNotFound`. PR #249 also triggered CI run `43772834283` and Mobile CI run `43772834294` on head `710b13c6dbd5efb57ea36c2b2e32d9c19db622d3`; gate, integration, Docker and supplier-mobile typecheck jobs have empty step arrays. Earlier PR attempts also returned `BlobNotFound` for job logs. Master reports `protected=false`. Branch-protection endpoint access returned HTTP 403 for the connected integration. Owner must restore Actions runner availability and configure/verify a master ruleset. |
| 1 — Rider and financial safety | **PARTIAL / GO-LIVE BLOCKED** | Rider-onboarding package is a lifecycle helper only; no persisted approval is wired into dispatch. Issues #98/#99 remain open. Payout service rejects caller-supplied `razorpayFundAccountId` and keeps creation ledger-only; live PSP payouts must remain disabled pending verified beneficiary registry (#31). Support refund PostgreSQL concurrency suite remains unexecuted (#145). Post-checkout add-items flag defaults disabled; request-scoped idempotency remains incomplete (#229). |
| 2 — Commerce correctness | **PARTIAL** | Supplier routes now require store-scoped authorization; receipt claims use PostgreSQL locks, cumulative pending/committed quantities and receipt-scoped inventory operation keys. Dispatch target-order ownership and WebSocket periodic entitlement revalidation are present in source (#129/#53). These fixes still require exact-head PostgreSQL/Redis verification. Inventory reconciliation remains read-only and does not yet cover all open-order demand, add-item/substitution effects or full journal validation (#172). |
| 3 — Bihar city provisioning | **BLOCKED ON OPERATING INPUTS / IMPLEMENTATION OPEN** | `Store.citySlug` exists, but city registry is still code-defined with Gurgaon/Bengaluru defaults and Redis overlays. No durable city create/review/publish/disable lifecycle exists (#228). Do not activate a Bihar city or reuse Gurgaon pricing, radius, hours, capacity or SLA. |
| 4 — Operational reliability and ETA | **PARTIAL** | WebSocket gateway performs live periodic entitlement revalidation with fail-closed behavior; webhook delivery has lease/heartbeat/finalization protections. Their PostgreSQL integration scenarios have not run (#53/#121). ETA supports Valhalla plus straight-line fallback, but prediction snapshots, calibrated city/vertical metrics and measured promise performance are missing (#173). |
| 5 — Maintainability and role-app coverage | **IN PROGRESS** | Supplier mobile render-time side effects fixed in this branch. Supplier mobile had no test files at the audited baseline; this branch now authors four focused formatter cases. They still need an executed test result. Root ESLint still excludes multiple mobile/web apps and critical high-change backend modules (#208). Composition-root extraction should remain incremental and follow the CI/governance gates (#174). |

## 3. Verified safety controls to preserve

1. Keep `add_items_after_checkout` disabled until request-scoped mutation identity and crash recovery are implemented and proven.
2. Keep actual PSP payout transfers disabled. A payout ledger row is not a verified payment destination.
3. Do not create or publish a city from placeholder coordinates, guessed fees, assumed operating hours, assumed rider capacity or a universal 10-minute promise.
4. Do not enable rider dispatch eligibility based only on a `User.role === 'rider'` claim. Define and persist the review policy first; do not abruptly block active riders without an operational transition plan.
5. Do not automatically repair stock discrepancies from inferred order intent. Keep reconciliation read-only until a separate audited repair workflow is designed.
6. Keep the modular monolith. Do not add microservices or new infrastructure to solve these correctness and governance gaps.

## 4. Required owner actions

### GitHub Actions and branch governance

- Inspect Repository Settings → Actions → General and hosted-runner availability, concurrency, billing/spending limits and allowed-action policy.
- Restore runner allocation; the recorded jobs failing before step execution do not indicate source/test failure or success.
- Protect `master` against direct pushes and force pushes. Require pull requests and conversation resolution.
- After a healthy run, inspect the exact aggregate check name and make that observed check required. Do not guess the status context.
- The connected GitHub integration could not read the branch-protection endpoint (HTTP 403); no protection setting was changed by this execution.

### Bihar launch inputs

Operations must provide the approved first launch city, outlet/store IDs, real coordinates, hours, service radius, restaurant and grocery capacity, fees/free-delivery threshold, SLA targets, rider supply and support coverage. Product/operations must approve those values before publish.

### Rider policy

Legal/operations must approve the minimal evidence, reviewer authority, retention/deletion policy, existing-rider reconciliation, suspension/reactivation and active-assignment transition policy. Do not collect raw Aadhaar by default or send identity documents through the public image pipeline.

## 5. Exact verification sequence

Once GitHub runners are healthy, execute these checks on the PR's exact head SHA:

1. `pnpm install --frozen-lockfile`
2. `pnpm --filter @faltu/supplier-mobile build`
3. `pnpm --filter @faltu/supplier-mobile test`
4. Root `pnpm verify` (the existing CI gate).
5. Initialize an isolated PostgreSQL 17 / Redis 7 integration environment using the existing `.github/workflows/ci.yml` steps: baseline migration initialization, migration-chain validation, Prisma migrate deploy, isolated seed and `pnpm vitest run --config vitest.integration.ts`.
6. Build and smoke-test the monolith and WebSocket gateway, then run the existing demo E2E and WebSocket smoke jobs.
7. Build both Docker images and run the Mobile CI typecheck/test/Android-or-Expo-export jobs that apply to changed apps.
8. Record exact run URLs, commit SHA, steps, test totals and artifacts. Keep the PR draft until these checks actually execute and pass.

## 6. Recommended implementation order after verification recovers

1. Close Phase 0 first: runner allocation, exact-head checks and master protection.
2. Complete rider eligibility and private evidence storage only after Legal/Operations approval; separately complete payout beneficiary verification.
3. Implement request-scoped order-mutation idempotency across stock, payment and order append; retain the feature flag disabled until fault-injection tests pass.
4. Expand inventory reconciliation and create a separately reviewed repair workflow.
5. Implement PostgreSQL-backed city configuration and store-to-city consistency. Publish no city until actual operational inputs are approved.
6. Add ETA prediction snapshots and report p50/p90/p95, ETA error, fallback share and GPS freshness by city and vertical before changing customer promises.
7. Add moderation regex time-bounds and provider-backed OTP spend controls.
8. Expand lint and E2E coverage package-by-package; extract monolith composition code only when a concrete task justifies it.

## 7. Release decision

**Not release-ready.** The source contains several good safety mechanisms, but the critical current-head CI evidence is still zero-step and the core rider, city, inventory reconciliation, add-items idempotency and ETA measurement gates remain open. This branch contains one bounded supplier-mobile lifecycle fix and this execution record; it does not claim that all six phases are complete.


---

## 8. Follow-up execution update — 2026-11-16

This section supersedes the earlier CI run IDs and records the latest execution attempt. The preceding sections are retained as the historical first execution pass.

**Current baseline:** `master` at `821450aee4172e3632481516a6185d3270388ef6`  
**Follow-up branch:** `fix/moderation-worker-admission-2026-11-16`  
**Follow-up PR:** [#254 — separate regex capacity from policy blocks](https://github.com/mbaliram00-wq/faltu-project/pull/254)  
**PR state:** Draft; not merged.

### Work executed in this follow-up

The moderation capacity gap from issue [#252](https://github.com/mbaliram00-wq/faltu-project/issues/252) has a source-level implementation on PR #254:

- Four active regex workers remain the process limit. A FIFO queue admits at most eight more passes and each queued pass expires after 2.5 seconds.
- Queue saturation or queue expiry returns HTTP 503 `MODERATION_CAPACITY` with `Retry-After: 3`, before a moderation result or review is persisted.
- Actual regex timeout, worker failure, invalid legacy patterns and the 128-pattern configuration limit remain fail-closed.
- Low-cardinality worker/queue counters, gauges and duration histograms are wired without content or PII labels.
- Worker and service tests were updated in-place; test declarations were not added. Moderation docs, API docs, contract matrix and OpenAPI now describe the response.

**Verification boundary:** source and API diffs were inspected through GitHub. The tests are authored, not executed. No local `pnpm` command, typecheck, build, database integration test, Docker build or physical-device test was run.

### Current CI evidence

| Ref | Workflow run | Latest observed result |
|---|---:|---|
| Master | [CI 43868986721](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43868986721) | Attempt 2 failed; jobs have no step records |
| Master | [Mobile CI 43868986480](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43868986480) | Attempt 2 failed; all jobs have no step records |
| PR #254 | [CI 43877274551](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43877274551) | Failed before any project steps; no job step records |
| PR #254 | [Mobile CI 43877274164](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43877274164) | Failed before any project steps; all jobs have no step records |

These results prove that the workflows did not run repository commands. They do not identify the account/platform cause and do not prove that source tests pass or fail. The owner must restore runner allocation and then rerun the exact PR head.

### Updated phase ledger

| Phase | Current status | Exit gate |
|---|---|---|
| 0 — CI and repository governance | **BLOCKED** | Restore runner allocation, execute exact-head CI/integration/Mobile CI, and technically protect `master`. |
| 1 — Rider and financial safety | **PARTIAL / GO-LIVE BLOCKED** | Legal/Operations-approved rider eligibility lifecycle and safe existing-rider transition (#98/#99); verified payout beneficiary lifecycle before live transfers (#31); request-scoped add-items idempotency and recovery (#229). |
| 2 — Commerce correctness | **PARTIAL** | Complete read-only stock-effect and open-demand reconciliation, then separately approve any audited physical-count repair process (#172). Existing supplier/dispatch/WebSocket source still needs runner-backed PostgreSQL/Redis verification. |
| 3 — Bihar city provisioning | **BLOCKED ON OPERATING INPUTS** | Approved first-city/outlet coordinates, hours, service boundaries, fees, capacity, rider supply and SLA; then durable PostgreSQL draft/review/publish/disable lifecycle (#228). No values are guessed or published. |
| 4 — Operational reliability and ETA | **PARTIAL** | Execute WebSocket/webhook integration suites (#53/#121); build mode-separated ETA snapshots and representative p50/p90/p95, error, fallback and GPS-freshness evidence (#173). Moderation worker admission is implemented only on draft PR #254 and remains unverified. |
| 5 — Maintainability and role-app coverage | **IN PROGRESS / UNVERIFIED** | Verify the supplier-mobile effect lifecycle fix (#249), moderation worker changes (#254), then expand lint/E2E coverage package-by-package (#208). Do not perform broad composition refactors before CI recovers. |

### Required next actions

1. Repository/account owner: inspect Actions enablement, hosted-runner availability, concurrency/billing limits and runner restrictions. Do not raise spend or introduce untrusted self-hosted runners as a shortcut.
2. After runner allocation recovers: run the exact PR #254 head through moderation tests, root `pnpm verify`, API/docs checks and applicable integration suites. Keep #254 draft until every required job has a real runner, readable logs and passing results.
3. Keep the existing order-add-items kill switch disabled, live PSP payouts disabled, rider eligibility gated, inventory reconciliation read-only and all unapproved city configuration unpublished.
4. Resume the remaining domain phases only with their documented Legal/Operations inputs and runner-backed verification.

**Release decision remains: NOT RELEASE-READY.** Only the moderation capacity phase received new source changes in this follow-up. No other architecture phase is represented as complete.
