# Faltu architecture review — 2026-11-15 (second pass)

**Reviewed ref:** `master`
**Reviewed SHA:** `ae5095742ae463eafc6415324387e48f7c082286`
**Repository visibility:** private
**Review type:** GitHub source, Git tree, PR diff/metadata/review state, workflow-run/job metadata and open-issue inventory.
**Execution limitation:** No local checkout or runnable environment was available. No tests, builds, migrations, staging/production requests or physical-device flows were executed.

## Executive summary

The architecture direction remains appropriate: keep the Express modular monolith and separate WebSocket gateway; do not migrate to microservices until measured load/ownership thresholds justify it.

This second pass finds no new evidence that `master` advanced beyond the previous baseline. It does find additional documentation and governance inconsistencies that the previous documentation PR has started to address, plus substantial open PR activity that must be reviewed separately from merged source.

Current release risk is still driven by:
1. GitHub Actions hosted-runner allocation failure.
2. `master` unprotected on the current private-repository plan.
3. Add-items request idempotency spanning inventory, payment and order persistence.
4. Missing complete reservation-versus-open-order reconciliation.
5. No durable admin-governed Bihar city registry/publish flow.
6. Large monolith composition root with worker/route/dependency composition concentrated in one file.
7. No independent review on architecture documentation PR #237 and no executable verification.

## 1. Repository state

- Default branch: `master`.
- Inspected HEAD: `ae5095742ae463eafc6415324387e48f7c082286`.
- Visibility: private.
- Branch metadata: `protected=false`; required status-check enforcement off.
- Source tree contains approximately 3,020 entries.
- Direct app manifests: 20 (9 web, 9 mobile, 2 TypeScript domain shells).
- Domain module package manifests: 24.

The root README and current implementation inventory correctly describe Bihar-first scope, grocery/quick-commerce and restaurant delivery only, and explicitly state that the 10-minute objective is a target rather than a measured SLO.

## 2. Verified topology and boundaries

| Layer | Current source fact | Review |
|---|---|---|
| HTTP | Express modular monolith, port 3000 | Keep |
| Realtime | Separate WebSocket gateway, port 3001 | Keep |
| Durable state | PostgreSQL/Prisma | Keep as business/financial truth |
| Coordination/cache | Redis | Keep; do not make ephemeral state financial truth |
| Events | Optional Redpanda/Kafka integration; best-effort mirror | Keep bounded/optional; Redis/Postgres remain authoritative |
| Backend composition | `apps/backend/monolith/src/server.ts`, 3,542 lines / 142,742 bytes | Refactor incrementally after verification restored |
| Module directories | 24 | Inventory only, not readiness |
| Monolith imports | 22 | Import is not feature proof |
| Router mounts | 19 | Mount is not role/security/operational proof |

**Boundary decisions to preserve**
- Catalog/serviceability owns pre-order discoverability and sellability.
- Restaurant menu 86/unlist is not a grocery StockSlot quantity.
- Grocery inventory, reservation, picking, substitution and physical restock belong to Commerce Fulfilment.
- Order Lifecycle owns commercial state and OrderEvent; payment and stock effects remain separate domain-owned effects with explicit recovery.
- Dispatch owns rider eligibility, supply, assignment, routing and delivery execution.
- Supplier receiving is an inventory operation, not vendor onboarding, KYC or commercial approval.
- Payment/payout services own monetary ledger truth. Live PSP payouts remain disabled until a verified beneficiary lifecycle is bound server-side.

## 3. New and reaffirmed findings

### P0 — CI runner allocation (reaffirmed)
Latest inspected PR #237 CI run [43712052977](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43712052977) failed before steps. Gate, integration, Docker and required aggregate had `runner_id=0`, empty runner name and zero steps. PR #236 Mobile CI run [43712744267](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43712744267) also failed before project execution; prior Mobile CI run [43690310548](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43690310548) showed all 18 jobs with no runner/steps.

This is not evidence of source-code test failure; no repository command ran. #54 remains open. Owner must inspect Actions settings, account/organization policy, hosted-runner entitlement, billing/spending caps and scheduler annotations.

### P0 — Master governance (reaffirmed and narrowed)
Classic branch metadata reports `master.protected=false`. A repository ruleset call returned HTTP 403 with GitHub stating that rulesets require GitHub Pro or a public repository. Faltu should remain private. The manual merge gate documented in PR #237 reduces risk but cannot technically block direct or force pushes. #154 remains open.

### P1 — Add-items idempotency
Current call path:
- `packages/modules/order/src/routes.ts`: `POST /:id/items` validates body but does not read an idempotency request key.
- `packages/modules/order/src/service.ts::addItemsToPaidOrder`: uses fixed `${orderId}:ADD_ITEMS` for inventory reservation.
- `packages/modules/inventory/src/service.ts::reserveLines`: journal replay returns the earlier committed result for same key/hash.
- After reservation, order service calls payment total synchronization and appends order items through a separate transaction.

Potential outcome: retry/concurrency can replay stock reservation but repeat the payment/order side effects. This is a cross-domain consistency risk, not solved by a header-only patch.

**Required design:** durable order-scoped mutation record, caller request identity, payload hash conflict, single atomic claim, deterministic stock effect identity, recoverable payment sync and append states, explicit compensation/outbox, and PostgreSQL fault-injection tests. Update mobile and web callers only with backwards-compatible rollout. #229 remains open.

### P1 — Inventory reconciliation
`reconcileStore` checks stock-slot negative quantities and selected terminal grocery order hooks. It does not yet prove all open-order demand, reservation status and every add-item/substitution journal effect reconcile. Keep it read-only; never auto-adjust physical stock. #172 remains open.

### P1 — Bihar city provisioning
`packages/modules/config/src/defaults.ts` still defines Gurgaon and Bengaluru as built-in cities. `getCity` resolves only code defaults, with Redis as optional overlay. Merged PR #230 adds explicit outlet-to-existing-city association; it does not provide durable city creation, lifecycle, approval and publish.

Do not insert invented Bihar fees, operating hours, coordinates, service radius or SLA. Implement a PostgreSQL city registry and DRAFT → REVIEW → PUBLISHED → DISABLED lifecycle only after product/operations approve exact inputs. #228 remains open.

### P1 — ETA/customer promise
Current serviceability is primarily coordinate/radius, outlet open/intake and configured SLA. Current ETA may use rider fix only when fresh and route provider is wired; otherwise SLA fallback. It is not a calibrated prediction or capacity-aware marketplace promise. Do not market universal 10-minute delivery. #173 remains open.

### P2 — Composition root
`server.ts` is still 3,542 lines. It combines middleware, 19 router mounts, Redis/event setup, and multiple timers/workers. This increases review and merge-collision risk, but broad refactor before CI and characterization tests would increase outage risk. #174 explicitly defers extraction until P0s are addressed except for a narrow production defect.

### P2 — Deep documentation consistency
Root README and `IMPLEMENTATION_STATUS.md` correctly label counts and readiness. Several older documents (for example `docs/SECURITY.md`, `docs/MULTI_CITY_CONFIG.md`, and `docs/NETWORK_ARCHITECTURE.md`) contain dated snapshots, target-state diagrams and sample numbers that can be mistaken for current live behavior. Reconcile incrementally; do not bulk rewrite target design without checking source and current ADRs.

## 4. Open pull-request review

At this pass, five PRs are open:

| PR | Title | State | Review note |
|---|---|---|---|
| #233 | Engineering agent ownership | Draft | Agent responsibility clarifications. Source-level policy tests authored; runtime discovery not verified. |
| #234 | Admin-web focus-safe render | Draft | Requires browser keyboard/focus and stale-write regression. |
| #235 | OpenCode agent discovery | Draft | Keep agent roster separate from runtime discovery; verify actual OpenCode runtime. |
| #236 | Buyer-mobile network UX | Ready for review | Requires Android build, API reachability/error/retry/offline/device checks. |
| #237 | Architecture docs | Draft | No submitted reviews or inline review threads. CI is zero-step failure. |

PR #237 contains five documentation files and seven commits at the prior snapshot. Its branch is based on the inspected master SHA and does not change runtime code. It must remain draft until reviewed and checked on an actual runner or supported local environment.

## 5. Security / financial safeguards to preserve

- WebSocket entitlement revocation has source implementation and Postgres/Redis integration tests; exact-head integration has not run.
- Supplier receipt idempotency is a useful design precedent: receipt claim, PostgreSQL locks and stable receipt-derived stock-operation key. Add-items still needs multi-effect recovery beyond this pattern.
- Webhook delivery has bounded batch, DB leases/heartbeat, DNS/HTTP timeouts and at-least-once semantics. Receivers must deduplicate by delivery ID.
- Payout service rejects caller-supplied fund-account identifiers; payout routes are ledger-only/PENDING and provider disbursement path is disabled. Do not enable live PSP payouts without verified beneficiary binding and Finance/Compliance approval.
- Public image pipeline rejects private delivery-proof images; separate private KYC/evidence storage, access and retention policy remains incomplete.
- Dispatch/store ownership and supplier receiving routes rely on server-side store authorization; regression integration must execute before release.

## 6. Execution priorities

1. Resolve #54 at account/repository Actions layer and obtain real runner-backed job steps.
2. Keep private-repo governance issue #154 open; use exact-SHA manual merge controls until eligible machine enforcement exists.
3. Design and implement #229 as a recoverable cross-domain mutation, with integration fault injection.
4. Complete #172 using canonical order effect identities, with read-only reporting.
5. Implement #228 only after approved city/outlet operating inputs.
6. Re-run #173 measurement-first baseline and keep 10-minute target unpromised.
7. Only then take #174 composition-root extraction in a narrow slice with worker lifecycle tests.
8. Review PRs #233–#237 independently; merge only with source ownership and exact-head verification evidence.

## 7. Verification and limitations

- Repository metadata/tree/source files, open PR metadata and selected PR patches were inspected.
- No submitted review or inline review thread was found for PR #237.
- Latest exact-head CI evidence is a pre-runner failure, not a successful or failed source test.
- No local checkout, install, test, build, database migration, Docker build, staging/production request, or Android physical-device test was performed.
- No changes were made to `master`, production data, inventory or payments as part of this second audit.

## Source links

- [Repository](https://github.com/mbaliram00-wq/faltu-project)
- [Master HEAD](https://github.com/mbaliram00-wq/faltu-project/commit/ae5095742ae463eafc6415324387e48f7c082286)
- [PR #233](https://github.com/mbaliram00-wq/faltu-project/pull/233)
- [PR #234](https://github.com/mbaliram00-wq/faltu-project/pull/234)
- [PR #235](https://github.com/mbaliram00-wq/faltu-project/pull/235)
- [PR #236](https://github.com/mbaliram00-wq/faltu-project/pull/236)
- [PR #237](https://github.com/mbaliram00-wq/faltu-project/pull/237)
- [CI runner issue #54](https://github.com/mbaliram00-wq/faltu-project/issues/54)
- [Master governance issue #154](https://github.com/mbaliram00-wq/faltu-project/issues/154)
- [Add-items idempotency #229](https://github.com/mbaliram00-wq/faltu-project/issues/229)
- [Inventory reconciliation #172](https://github.com/mbaliram00-wq/faltu-project/issues/172)
- [Bihar city registry #228](https://github.com/mbaliram00-wq/faltu-project/issues/228)
- [ETA measurement #173](https://github.com/mbaliram00-wq/faltu-project/issues/173)
- [Composition root #174](https://github.com/mbaliram00-wq/faltu-project/issues/174)
