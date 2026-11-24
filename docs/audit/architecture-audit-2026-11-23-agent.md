# Faltu architecture audit — 2026-11-23

**Status:** Partial — read-only source inspection, not a passing verification or production certification.  
**Repository:** `mbaliram00-wq/faltu-project` (private)  
**Inspected source:** `master` @ `3356a310f8e7bfc46bbd8db6160c1d8516deafba`  
**Audit method:** connected GitHub repository metadata, file readback, targeted code search and branch-protection read. **No local checkout, dependency install, code execution, CI run, database migration, real PSP call, browser run or Android/device test was performed in this audit.**  
**Scope:** Grocery/quick commerce and restaurant delivery only; backend and buyer checkout safety first. The architecture agent itself is `.opencode/agents/product-architect.md`, extended on this audit branch; this is an executable profile definition, **not evidence that OpenCode actually ran this subagent**.

## Current-master follow-up — 2026-11-24 (lead reconciliation, not an OpenCode runtime run)

**Status:** Partial — GitHub source and CI metadata rechecked; no verified production-mode HTTP, frozen install, integration, Android or OpenCode execution. The original 2026-11-23 findings below are preserved as a *historical snapshot* of `3356a310`; do not read their line numbers or release classifications as today's head.

**Current inspected `master`:** `047ffb02adeb9a75c930fd5476c0ae4ddfeb93e6` (GitHub branch API). `master.protected=false` remains confirmed. Preserve the modular monolith, canonical order transitions, integer-paisa money and inventory journaling.

**ARCH-P0-01 source status: fixed in current master, but runtime acceptance remains unverified.** Current `apps/backend/monolith/src/server.ts:3406-3430` includes both `resolveStoreCity` and `assertStoreCityMatches` in the mounted `cartDeps`, and `server.ts:3583` passes those dependencies to `createCartRoutes(cartDeps)`. `packages/modules/cart/src/service.ts:862-867` still fails closed if the guard is missing. The historical claim below that mounted `cartDeps` *lacks* the injection is therefore no longer true for current master. Before release, execute production-mode mounted `/cart/quote` and `/cart/checkout` positive and negative integration tests against a guarded disposable database. Do not remove the guard to make tests pass.

**Still unresolved:**
- **P0 release evidence:** Actions CI, Security, Mobile CI and APK Builds on current `master` failed before runner allocation. A retry of CI [PR #341 run 45211551237, attempt 2](https://github.com/mbaliram00-wq/faltu-project/actions/runs/45211551237) also shows `runner_id=0` and `steps=[]` for each failed job. The scheduler/account/root cause is unknown. [#54](https://github.com/mbaliram00-wq/faltu-project/issues/54) requires repository owner review of Actions policy, spending/billing limits and job annotations. No code/test failures are proved by these runs.
- **P0 reproducibility:** current master package manifests disagree with the committed pnpm lockfile. Draft [#341](https://github.com/mbaliram00-wq/faltu-project/pull/341) restores 16 specifiers. At its head `0d9b0a5671bd8449f17edbe3338cd9ff3576a0a9`, an independent GitHub-only comparison of 171 declared dependency specifiers across the 11 changed manifests found zero importer mismatches. This does **not** prove `pnpm install --frozen-lockfile` or tests pass.
- **Bihar serviceability:** `packages/modules/config/src/defaults.ts` still contains Gurgaon/Bengaluru, while `CityLaunchDraft` remains inactive proposal data, not a published city. Approved local store, delivery radius, fees, hours and operational capacity are prerequisites; see [#228](https://github.com/mbaliram00-wq/faltu-project/issues/228).
- **Mobile city fee:** current master buyer-mobile uses a Gurgaon default when city is unavailable. [PR #338](https://github.com/mbaliram00-wq/faltu-project/pull/338) proposes verified-city gating and stale-response masking; it was retargeted to master after parent #332/#334 merged, and still needs exact-head mobile/Android acceptance.
- **Rider eligibility:** role-scoped dispatch actions lack a verified reviewed-eligibility policy; see [#98](https://github.com/mbaliram00-wq/faltu-project/issues/98). Do not infer KYC approval from an existing rider role or historical delivery.
- **Financial trust:** YouPI remains non-production/sandbox-only and advisory; production prepaid stays disabled/COD only. Preserve historical Razorpay financial records and never treat a signed YouPI notification as settlement.

**Next safe gate:** fix runner allocation and branch governance, reconcile PR #341, run exact-head frozen installation, `pnpm check:monorepo`, `pnpm verify`, guarded PostgreSQL/Redis integration and retained-app builds, then commission the city/eligibility/mobile acceptance work. Do not merge or deploy based only on this GitHub source reconciliation.

---

## 1. Executive decision

**Release decision: BLOCKED.** Preserve the Express modular monolith. Fix the source-confirmed missing cart checkout store/city injection before integrating new checkout or payment functionality. Remove implicit Gurgaon defaults only after an approved Bihar launch-city and verified store-city mapping are in place. Restore executable exact-head CI and protect `master` before release. Avoid microservice decomposition, new databases or queues.

## 2. Actual architecture established by source

- Root `AGENTS.md` and `package.json`: pnpm/TypeScript workspace; Node >=24.3.0, pnpm 10.33.0. Root `pnpm verify` includes build, tests, lint, workspace/agent checks; root `pnpm typecheck` alone does not cover app workspaces.
- `apps/backend/monolith/src/server.ts`: Express composition root, 3,981 lines in inspected revision, imports domain packages and wires routes and cross-domain callbacks. `apps/backend/ws-gateway` is a separate realtime process; no evidence here of production deployment/reliability.
- `packages/modules/*`: package-separated domains (order, cart, payment, inventory, catalog, config, dispatch, etc.). `docs/scripts/check-module-boundaries.mjs` scans static TypeScript imports; `pnpm check:workspace` invokes this check. **Not run for this SHA**. Its scanning scope is not a proof of Prisma data ownership or absence of runtime cross-domain writes.
- `packages/db/prisma/schema.prisma`: durable Order/OrderEvent, Payment/Refund, and `OrderCreationIdempotency` (unique buyer+key) structures exist. `packages/modules/order/src/repository.ts:662-714` creates the order and links its idempotency record in one PostgreSQL transaction. This is a positive source control, not an executed concurrency guarantee.
- `packages/modules/order/src/state-machine.ts` defines canonical order transition rules. `packages/modules/order/src/service.ts:601-724` reserves stock before durable order creation and uses journalled request-scoped reservation keys when idempotency metadata exists. Failure-injection and reconcile behavior still need exact-head execution.
- `apps/backend/monolith/src/server.ts:1640-1775` disables production YouPI sandbox and does not initialize new Razorpay checkout; YouPI webhook `packages/modules/payment/src/routes.ts:73-131` records signed advisory events without confirming bank settlement. **Production prepaid remains disabled by inspected source.** Historical Razorpay records/refund liabilities must remain reconciled.

## 3. Findings, ranked by impact

### ARCH-P0-01 — Production cart quote/checkout injection is absent
**Severity:** P0 · **Classification:** source-confirmed wiring defect · **Owner:** Backend & Data + Serviceability, independently verified by QA.

**Evidence:**
- `packages/modules/cart/src/service.ts:827-855`: `prepareCheckout` checks `deps.assertStoreCityMatches`; when it is absent and `NODE_ENV=production`, it throws `STORE_CITY_GUARD_UNAVAILABLE`.
- `packages/modules/cart/src/service.ts:1000-1045`: both quote and checkout enter `prepareCheckout`.
- `packages/modules/cart/src/routes.ts:484-513,515-650`: mounted `POST /cart/quote` and `POST /cart/checkout` pass `deps` through to those service calls.
- `apps/backend/monolith/src/server.ts:3353-3521`: mounted `cartDeps` object passed to `createCartRoutes(cartDeps)` contains no `assertStoreCityMatches` entry. Whole-file search also found no symbol definition in that server file.

**Expected impact by source:** the live `/cart/quote` and `/cart/checkout` preparation path rejects the transaction in production, before pricing or order creation; a unit test with a separately injected mock does not validate production composition. **Not reproduced over HTTP in this audit.**

**Minimum fix contract:** Wire a real server-authoritative resolver for the cart's durable `storeId` and allowed `citySlug`, using existing Store/City configuration; fail closed on missing, stale, mismatched or ambiguous mapping. Do not convert missing configuration to a free price or an unscoped checkout. No client-controlled city, store or fee authority.

**Acceptance tests:** production-mode composition test for quote and checkout with a valid mapped store/city; wrong city, absent mapping, unknown store and inconsistent configured city must reject with a stable error; verify a passing case reaches pricing without creating a real charge; cover both restaurant and grocery stores. Verify mounted route, not only `cart/src/service.ts` with a fake dependency.

### ARCH-P1-02 — Legacy Gurgaon city default remains in Bihar-first paths
**Severity:** P1 · **Classification:** source-confirmed default / business-scope mismatch; precise launch impact unverified · **Owners:** Serviceability + Mobile UX/Platform + Backend & Data.

**Evidence:** `apps/backend/monolith/src/server.ts:3354` sets `defaultCitySlug: 'gurgaon'`; `packages/modules/cart/src/service.ts:827` falls back to `deps.defaultCitySlug || 'gurgaon'`; `apps/buyer-mobile/src/utils/deliveryFee.ts` mirrors `DEFAULT_CITY_SLUG = 'gurgaon'`; `packages/modules/config/src/defaults.ts:7-44` contains legacy Gurgaon/Bangalore demo city seeds.

**Risk:** When city is missing, the client/server may select an irrelevant legacy market or mislead users about fees/availability. Current production guard in ARCH-P0-01 fails closed first; this is not evidence of an incorrect completed order.

**Minimum fix contract:** require a verified serviceable location and store-linked city for checkout; use a single approved launch-city configuration from current authoritative data for discovery defaults only. Avoid a hardcoded Bihar city until Operations approves the launch and service area. Test no-location, saved-pin, location-denied, closed city, cross-city store, stale city config and Android offline/retry.

### ARCH-P1-03 — No verified exact-head CI release proof
**Severity:** P1 release blocker · **Classification:** documented + branch evidence gap, not a confirmed code-test failure · **Owners:** DevOps / repository owner + independent QA.

**Evidence:** `docs/qa/CI_RUNNER_EVIDENCE_REPORT.md:10-36` records historical zero-step GitHub Actions jobs and issue [#54](https://github.com/mbaliram00-wq/faltu-project/issues/54). The report also records **80 unit-test failures on a separately tested revision** at lines 38-57. Neither figure certifies the inspected `3356a310` head. Current HEAD test execution was **not** obtained.

**Minimum release gate:** restore one nonzero-runner, nonempty-step smoke job; then run full exact-head CI, Mobile CI, Security and guarded DB integration with recorded SHA, commands, exit codes and logs. Do not treat `steps: []` as a successful test. Fix actual unit-test failures before release; no blanket skips or weakened checks.

### ARCH-P1-04 — Default branch governance is not enforced
**Severity:** P1 release/process risk · **Classification:** verified GitHub branch metadata · **Owner:** repository owner + Security.

**Evidence:** GitHub `GET /branches/master` for this audit returned `protected: false` at `3356a310`; tracking issue [#154](https://github.com/mbaliram00-wq/faltu-project/issues/154). The checkout/financial PR overlap report `docs/audit/RELEASE_VERIFICATION_GATES_2026-11-23.md:27-50` documents unresolved integration risk (its cited PR SHAs are older snapshots).

**Minimum fix:** owner enables effective branch rules and required verified checks after runner recovery; require peer reviews on exact integration SHA. This audit does **not** change settings or merge any PR.

### ARCH-P1-05 — Cross-system recovery remains unproven
**Severity:** P1 verification gap (not a demonstrated data-loss defect) · **Owners:** Order Lifecycle, Commerce Fulfilment, Payments & Ledger, QA.

**Evidence:** `packages/modules/order/src/repository.ts:662-714` has an atomic order+idempotency pointer; `packages/modules/order/src/service.ts:640-724` performs stock reservation before that transaction and documents ambiguous-commit recovery, while `packages/modules/cart/src/routes.ts:515-660` adds Redis double-tap and quote markers. Those are multi-step paths with correctness depending on recovery behavior under crash, concurrency and cross-replica retries. `docs/audit/order-mutation-recovery-triage-2026-11-22.md` documents a related saga verification gap.

**Required proof:** separate disposable PostgreSQL and Redis; same-key replay and changed-payload refusal; concurrent identical and distinct intents; drop DB/Redis connection after stock reserve or COMMIT; crash after order COMMIT before HTTP reply; expired Redis markers; no duplicate order, stock effect, COD ledger or refund. Verify historical Razorpay liabilities remain reconcilable and YouPI advisory events never advance money/order state.

### ARCH-P2-06 — Composition-root complexity increases regression exposure
**Severity:** P2 · **Classification:** source-measured maintainability risk; performance impact unknown · **Owner:** Backend & Data with Product Architect review.

**Evidence:** `apps/backend/monolith/src/server.ts` has 3,981 lines and combines route assembly, providers, policy wiring, metrics, feature flags and workers. This size alone is **not** a defect or a reason for microservices.

**Minimum refactor (later):** isolate **typed wiring factories within the monolith** by bounded concern, preserve import-direction and explicit interfaces, add integration/composition tests for missing fail-closed dependencies. Defer until the P0 release path is fixed and passing.

## 4. Controls already visible; do not regress

- Server-side fail-closed checkout guard and unavailable-city-fee rejection exist in `cart/src/service.ts:840-889`; **the guard is not actually injected**, which is the P0.
- `OrderCreationIdempotency` and its PostgreSQL transaction preserve an intended single authoritative order pointer.
- YouPI callbacks persist advisory evidence but do not confirm customer payment; production gateway is disabled by inspected source.
- Static module-import guard plus tests are present and integrated into workspace scripts; **not executed on this head**.
- This audit does not prove code is running in production, has passed mobile UAT, or meets a ten-minute delivery SLO.

## 5. Bounded execution plan, specialist ownership

1. **P0 — Backend & Data (writer) + Serviceability (contract reviewer):** implement `assertStoreCityMatches` injection at monolith composition root, using existing Store/City truth. **Allowed files:** backend composition and focused backend/checkout tests; no money or schema changes without separate review. **Done:** mounted production quote + checkout both accept valid store-city and reject invalid mappings. QA independently verifies.
2. **P1 — Serviceability (domain writer) + Mobile UX (client writer):** eliminate Gurgaon implicit checkout default across backend and mobile; choose explicit verified city/pin behavior. **Done:** correct closed/unknown/other-city/permission-denied/offline flows; city fees server authoritative; no fake Bihar service footprint.
3. **P1 — Order + Inventory + Payments reviewers:** execute exact-head fault-injection and reconciliation suite. No live PSP/cash movements, and no two writers on shared files. Maintain idempotency and financial ledgers.
4. **P1 — DevOps + owner:** restore runner execution and enable effective protected-branch review gates. **Done:** nonempty logs and exact-head CI/Mobile/Security success.
5. **P2 — Backend:** reduce composition-root risk via typed in-process factories only after high-priority fixes and tests; no service extraction.

## 6. Verification commands and unverified items

Run on an isolated clean checkout of **the eventual integration SHA**, after confirming applicable nested instructions, package lock and Node/pnpm versions:

```bash
git rev-parse HEAD && git status --short
pnpm install --frozen-lockfile
pnpm check:agents
pnpm check:agent-instructions
pnpm check:module-boundaries
pnpm check:api-contract
pnpm check:migration-chains
pnpm build:packages
pnpm typecheck
pnpm test
pnpm build
pnpm verify
```

Use `pnpm test:integration` **only** with `TEST_DATABASE_URL` pointing to a validated dedicated disposable test database distinct from `DATABASE_URL`, following `scripts/test-db-guard.ts`; use disposable Redis. Run browser contract journeys and unlocked physical Android/Maestro low-bandwidth, process-death and accessibility tests after backend gates. Do not run destructive seeds or production payments.

**Audit agent verification:** profile and roster files can be reviewed on GitHub; the modified permissions/frontmatter must be checked with the commands above. Also execute `opencode --version`, `opencode debug agents`, and sandboxed permission probes in the actual connected OpenCode runtime. These are **not executed** in this GitHub-only audit.

## 7. Residual uncertainties

- No runtime trace proves the P0 error response, despite the deterministic source path; recreate under production-like config.
- Database contents, effective feature-flag overlays, current approved Bihar launch city/store settings and production topology were not accessed.
- Current integration PR heads, GitHub Actions at this exact SHA, vendor licensing/settlement, bank reconciliation, Android APK and role-app UAT were not verified here.
- Do not infer Swiggy's internal architecture, copy proprietary material, add REA access or broaden Faltu beyond grocery and restaurant delivery.

**Decision owner:** Faltu engineering lead. **Architecture agent:** product-architect (read-only audit contract). **Independent acceptance:** QA, Security and DevOps after actual execution. **No merge/deployment authorized.**
