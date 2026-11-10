# Faltu Architecture Audit — 2026-11-09

**Status: Partial** — source review completed for repository governance, backend boundaries, order/inventory consistency, serviceability, payment safety and verification posture. Runtime, staging and device verification remain pending.

**Repository:** `mbaliram00-wq/faltu-project`  
**Audited ref:** `master`  
**Audited commit:** `4ce30684a2e97e25e3126f94eba7933768157b97`  
**Audit mode:** GitHub-only static source and metadata review  
**Change scope:** This report only. No application code, schema, workflow or business behavior changed.

> **Execution limitation:** The connected GitHub tools can inspect and update repository content and metadata, but do not provide a local shell, disposable PostgreSQL/Redis runtime, Android/iOS devices, or an OpenCode subagent-session launcher. The 16 repository agent profiles were used as scoped review lenses; independent subagents were not actually spawned. No local test, build, migration, staging or device command is claimed as executed.

## 1. Executive decision

**Keep the Express/TypeScript modular monolith. Do not split Faltu into microservices as an architecture-cleanup exercise.**

The repository has clear domain packages, PostgreSQL/Prisma durable business state, Redis for selected coordination/cache paths, a separate WebSocket gateway, and a composition root that injects cross-domain behavior. This is a reasonable early-stage architecture for a Bihar-first grocery and restaurant-delivery product. The highest current risks are not a lack of services; they are the inability to enforce and prove safe changes, the operational recovery gap between order-state commits and inventory effects, and the gap between basic serviceability checks and capacity-aware delivery promises.

### Highest-priority conclusions

1. **P0 — Master is unprotected.** The live branch API reports `protected=false`; classic protection and required checks are disabled. An unverified direct push can reach the default branch.
2. **P0 — Current CI provides no verification.** The latest master run failed before runner allocation: the gate, integration, Docker and aggregate jobs had zero steps and `runner_id=0`. This is an infrastructure/scheduler failure, not a source-test failure or pass.
3. **P1 — Order and inventory effects are separate commits.** The canonical order transition and `OrderEvent` are committed first; stock release/consume/restock is performed afterwards through an injected inventory operation. The durable `StockOperation` journal and read-only reconciliation are valuable safeguards, but do not automatically repair a missed effect.
4. **P1 — Serviceability is intentionally basic today.** The current serviceability implementation checks geographic radius and store open/intake status, returning a configured city SLA. It does not calculate live marketplace capacity, traffic-aware travel time or stage-level ETA. Avoid a universal 10-minute promise.
5. **P1 — Real payouts remain a no-go.** The repository's current mitigation keeps payout creation ledger-only/PENDING. A verified beneficiary registry bound to the settlement payee is still required before live money movement.
6. **P1 — High-risk integration tests remain unexecuted.** WebSocket entitlement revocation and Support refund concurrency have authored safeguards/tests, but current-head PostgreSQL/Redis CI evidence is missing.

The first two findings are already tracked by [#154](https://github.com/mbaliram00-wq/faltu-project/issues/154) and [#54](https://github.com/mbaliram00-wq/faltu-project/issues/54). This report does not create duplicate issues.

## 2. Scope and evidence method

### Components inspected

- Root architecture contract: `AGENTS.md`, `README.md`, `docs/IMPLEMENTATION_STATUS.md`, `docs/BACKEND_CANONICAL.md`, `docs/API_CONTRACT_MATRIX.md`.
- Agent operating model: `.opencode/agents/README.md`, `.opencode/agents/faltu-lead.md`, `.opencode/agents/product-architect.md`.
- Runtime composition: `apps/backend/monolith/src/server.ts`.
- Order lifecycle: `packages/modules/order/src/state-machine.ts`, `service.ts`, `repository.ts`, `routes.ts`.
- Inventory: `packages/modules/inventory/src/service.ts`, Prisma `StockOperation` model and inventory reconciliation route.
- Payment and eventing: `packages/modules/payment/src/service.ts`, `packages/modules/event-bus/src/index.ts`, `apps/backend/monolith/src/refund-order-outbox-worker.ts`.
- WebSocket entitlement: `apps/backend/ws-gateway/src/gateway.ts`.
- Serviceability and checkout: `packages/modules/config/src/service.ts`, `packages/modules/cart/src/routes.ts`, `packages/modules/cart/src/service.ts`.
- Workspace and release gates: root `package.json`, `pnpm-workspace.yaml`, `.github/workflows/ci.yml`, current branch and Actions metadata.
- Prior audit records were reviewed for known residuals, including `docs/audit/dark-store-audit-2026-10-25.md` and `docs/audit/rea-database-hardening-2026-10-28.md`. Older audit reports were treated as history, not current proof.

### Evidence labels

- **Verified fact:** directly supported by current-head source or live GitHub metadata.
- **Documented status:** stated by a current repository status/audit document, but not independently verified through a running deployment.
- **Inference / risk:** a consequence of the observed architecture that requires operational measurement or an explicit product decision.
- **Unknown:** cannot be established with the available repository-only access.

## 3. Architecture baseline

### Verified facts

- The root `AGENTS.md` mandates an Express/TypeScript modular monolith; PostgreSQL/Prisma is durable business truth, Redis is not a durable ledger, and domain packages do not import sibling domain packages.
- `apps/backend/monolith/src/server.ts` is the composition root. It wires order, payment, inventory, notification, dispatch, catalog, cart, config, webhooks, returns, support and other modules through explicit imports and injected callbacks.
- `apps/backend/ws-gateway` is a separate realtime fan-out process. Redis Pub/Sub is the immediate WebSocket broadcast path; the Kafka/Redpanda event-bus integration is optional and best-effort.
- The canonical order graph is in `packages/modules/order/src/state-machine.ts`. The repository transition path uses optimistic version compare-and-set and writes the `OrderEvent` in the same PostgreSQL transaction.
- The package scripts define a substantial `pnpm verify` gate, including package/app builds, typecheck, unit tests/coverage, lint, workspace checks, API contract checks and documentation checks.
- Workspace packages are declared through `apps/*`, `apps/backend/*` and `packages/**/*`.

### Architecture decision

Retain the modular monolith and current persistence ownership. Do not introduce a service broker, Temporal, additional database, microservice split or ML platform without a Faltu-specific correctness, scale, latency or cost case. The current composition root is an integration seam, not evidence that every domain should become a separate deployment.

## 4. Findings

### F-01 — P0 — Default branch is not protected

**Evidence — verified fact**

- Live GitHub branch metadata for `master` reports `protected=false`.
- Classic branch protection is disabled; required status-check enforcement is off and the required-check list is empty.
- The repository has existing governance issue [#154](https://github.com/mbaliram00-wq/faltu-project/issues/154), still open.

**Impact — inference**

A direct push or merge that bypasses review can alter the default branch without a verified gate. This undermines every other quality control and makes architecture changes harder to audit.

**Required action**

- Enable PR-only changes for `master`; disable force pushes and branch deletion.
- Require resolved review conversations and appropriate approval.
- Do not guess required-check names. Add them only after a real runner has produced the correct check contexts on a successful current-head workflow.
- Verify the rule is active against `master` after configuration.

**Owner:** repository owner / DevOps.  
**Tracking:** existing issue #154.  
**Disposition:** release blocker; no source-code patch can substitute for this repository setting.

### F-02 — P0 — Current CI cannot produce trustworthy verification

**Evidence — verified fact**

- Latest master workflow run: [42532866309](https://github.com/mbaliram00-wq/faltu-project/actions/runs/42532866309), head `4ce30684a2e97e25e3126f94eba7933768157b97`.
- Jobs API reports `gate (24)`, `integration`, `docker` and `Required CI result` as failed within seconds, each with `runner_id=0`, an empty runner name and `steps=[]`.
- Expo SDK58 Android was skipped.
- Current `.github/workflows/ci.yml` defines `integration` and `docker` as jobs independent of `gate`; the `required` aggregate waits for gate, integration, Docker and the conditionally applicable Expo matrix. This is the intended diagnostic decoupling, but has not been proven by successful runner execution (related #122).
- Existing issue [#54](https://github.com/mbaliram00-wq/faltu-project/issues/54) documents the recurring pre-runner failure.

**Interpretation**

This run does **not** show that TypeScript, tests or Docker failed. They did not execute. Equally, it cannot be treated as a pass.

**Required action**

1. Inspect repository Actions settings and account/organization hosted-runner eligibility, billing/spending limits, policy and concurrency. Note: the workflow already declares Integration and Docker independently of Gate; retain the aggregate required result.
2. Run a minimal diagnostic workflow and confirm runner assignment plus step logs.
3. Re-run the complete gate on the exact current SHA.
4. Execute the guarded PostgreSQL/Redis integration suite against a dedicated disposable test database.
5. Re-establish build evidence for Docker and affected Expo Android workspaces.

Do not disable checks, weaken frozen-lockfile installs or mark zero-step jobs green to make the repository appear healthy.

**Owner:** repository owner / DevOps.  
**Tracking:** existing issue #54.  
**Disposition:** release blocker until current-head evidence exists.

### F-03 — P1 — Order transition and inventory mutation are not one atomic commit

**Evidence — verified fact**

- `packages/modules/order/src/repository.ts` performs the versioned order status update and appends `OrderEvent` within a PostgreSQL transaction.
- `packages/modules/order/src/service.ts` calls that transition first, then invokes injected stock hooks for `CANCELLED` release, `RETURNED` release/restock and `DELIVERED` consumption.
- Inventory operations in `packages/modules/inventory/src/service.ts` are independently journaled in `StockOperation` in the same transaction as the stock movement, with request-hash replay protection.
- The status route has same-status replay behavior; it returns the committed order and deliberately does not rerun the stock hook.
- `reconcileStore` is read-only. In the current source it reports negative aggregate slot quantities and missing expected journal rows for selected terminal grocery-order hooks; it does not mutate stock. It is not a reservation-versus-order ledger reconciliation.
- The existing dark-store audit explicitly records this as a deliberate recovery boundary: after an order-state commit followed by a missed inventory effect, reconciliation surfaces the stuck operation and automatic correction is intentionally withheld.

**Risk — inference**

The design protects against silent duplicate stock movements, but it permits a durable order state to temporarily or persistently disagree with stock state until an operator resolves the discrepancy. A request retry alone is not the repair mechanism. The risk is operationally acceptable only if discrepancies are monitored, assigned and resolved with a safe idempotent procedure.

**Required action**

- Keep `reconcileStore` read-only; do not auto-correct stock based on guessed intent.
- Document an operator resolution runbook that inspects the order, stock slots and exact `StockOperation` key before choosing a replay or manual adjustment.
- Ensure discrepancies create an actionable alert/work queue with owner, age and resolution audit.
- Add fault-injection integration scenarios for process failure after order commit, inventory failure, retry and operator resolution.
- Consider a durable fulfillment-effect intent/outbox only if measured discrepancy frequency or operational delay justifies it. Keep ownership explicit and preserve the current modular-monolith boundary.

**Owner:** Order Lifecycle + Commerce Fulfillment; QA verifies.  
**Disposition:** architecture risk with existing mitigation; runbook and current-head integration evidence needed before scale-up.

### F-04 — P1 — Reconciliation cardinality needs an explicit contract for repeated substitutions

**Evidence — verified current-source fact**

- `packages/modules/inventory/src/service.ts::reconcileStore` scans only grocery/dark-store orders in `CANCELLED`, `DELIVERED` and `RETURNED` states, then checks for the expected deterministic terminal-hook key (with either the release or restock key accepted for `RETURNED`).
- Its slot scan aggregates AVAILABLE, SOFT, HARD and CONSUMED quantities and flags only negative aggregates. It does not compare HARD/SOFT totals with open order-item demand or physically counted stock.
- It does not scan add-item or substitution operation keys, and after finding a matching key it does not verify the journal row's kind, status, request hash or expected quantity.
- The `createdAt` attached to a `stuckOperations` result is generated at report time, not read from a missing operation row or the originating order event.
- The check is skipped for menu/restaurant stores. It is a narrow missing-terminal-hook detector, not a complete inventory ledger reconciliation.

**Risk — inference**

A clean result from this endpoint does not prove that every stock mutation associated with an order has been reconciled. Operators may mistake a focused terminal-hook check for full stock/order accounting.

**Required action**

- State the endpoint's exact limited coverage in its API/UI label and operator procedure.
- Define how repeated substitutions and add-item operations are represented in any future reconciliation; enumerate their durable operation keys rather than inferring one operation per order/status.
- Add regression cases for open-order reservation variance, zero/one/multiple substitutions/additions, wrong journal kind/hash, report timestamp semantics and deliberately missing terminal-hook journal rows.
- Keep reconciliation read-only until its coverage and repair semantics are verified.

**Owner:** Commerce Fulfillment + Data Migration Reviewer; QA verifies.  
**Disposition:** P1 correctness/observability gap; narrow before expanding operational reliance on the endpoint. Implementation tracked in [issue #172](https://github.com/mbaliram00-wq/faltu-project/issues/172); read-only investigation procedure is proposed in [PR #175](https://github.com/mbaliram00-wq/faltu-project/pull/175).

### F-05 — P1 — Serviceability is not a live delivery-capacity promise

**Evidence — verified fact**

- `packages/modules/config/src/service.ts` implements pre-order `checkServiceability` using store/city coordinates, haversine distance, configured radius, operating hours or store `isOpen` + `intakeMode`; the result carries a configured city `slaMinutes`.
- A separate customer ETA exists: `GET /orders/:id/eta` uses a rider fix only in ASSIGNED/PICKED_UP/IN_TRANSIT and only when the fix is at most 10 minutes old. It uses `createDetailedEtaProvider`: Valhalla road duration when configured and successful, otherwise a labelled straight-line estimate; when no fresh fix/drop-off/provider is available it returns a status-derived SLA window.
- The order timeline is backed by `OrderEvent` transition timestamps, so several fulfilment stage durations can already be derived. There is no explicit rider-arrived-at-store event, so rider approach and pickup wait cannot currently be separated from ASSIGNED to PICKED_UP.
- Neither the pre-order decision nor current live ETA establishes live kitchen/picker capacity prediction, traffic-aware routing, calibrated probabilistic stage ETA or a universal 10-minute promise.

**Risk — inference**

A store can be geographically eligible and open while its real fulfilment or rider capacity is constrained. A fresh rider-position estimate is useful after assignment, but the straight-line fallback is not a road ETA and the SLA fallback is not a live forecast. Treating either the configured SLA or 10-minute product target as a guaranteed ETA risks late orders, poor customer trust and avoidable operational load.

**Required action**

- Treat 10 minutes as a measured target, not a universal promise.
- Keep pre-order serviceability (store eligibility) separate from post-order Dispatch (rider supply/route/ETA).
- Display an honest serviceability estimate with a clear fallback when live signals are unavailable.
- Derive initial stage baselines from OrderEvent: PAYMENT_CONFIRMED→STORE_ACCEPTED, STORE_ACCEPTED→PACKED, PACKED→ASSIGNED, ASSIGNED→PICKED_UP, PICKED_UP→DELIVERED, with separate restaurant/grocery and retry cohorts. Add an explicit, privacy-minimized rider-arrival signal before claiming first-mile and pickup-wait are independently measured.
- Measure ETA error by basis/mode, fix freshness, city and vertical. Add deterministic capacity rules only from observed Bihar launch data.
- Do not introduce ML or another maps vendor until a measurable baseline demonstrates value.

**Owner:** Serviceability & Marketplace + Dispatch & Routing + Analytics.  
**Disposition:** product/architecture gate before advertising a guaranteed 10-minute promise. Measurement work is tracked in [issue #173](https://github.com/mbaliram00-wq/faltu-project/issues/173) and documented in [PR #175](https://github.com/mbaliram00-wq/faltu-project/pull/175).

### F-06 — P1 — Live payouts must remain disabled until beneficiary ownership is verifiable

**Evidence — documented status**

- Current `docs/IMPLEMENTATION_STATUS.md` states that payout creation is ledger-only and new payout rows remain `PENDING`; live PSP payout is disabled.
- Existing issue [#31](https://github.com/mbaliram00-wq/faltu-project/issues/31) specifies the missing server-managed verified beneficiary mapping bound to `payeeId + payeeType`, with account-change lifecycle and audit trail.

**Risk**

Admin authorization and settlement/payee matching do not, by themselves, prove that a provider fund-account ID belongs to the intended rider or partner.

**Required action**

Keep live PSP payout disabled until a server-managed verified beneficiary record exists, the payout destination is derived from settlement ownership, destination changes are reviewed, and negative tests plus sandbox/integration evidence pass.

**Owner:** Payments & Ledger + Security + QA.  
**Tracking:** existing issue #31.  
**Disposition:** hard no-go for real money-out until closed.

### F-07 — P1 — Security and financial integration tests are authored but not proven on this head

**Evidence — documented status**

- WebSocket gateway code requires live `authorizeConnection` checks and periodically revalidates the session/entitlement, failing closed. The repository reports corresponding PostgreSQL/Redis integration coverage, but that suite has not executed on the current head; issue [#53](https://github.com/mbaliram00-wq/faltu-project/issues/53) remains open.
- Support refund authorization has a durable pending claim and PostgreSQL advisory-lock concurrency scenario (J9) in source/test documentation. Migration application and J9 execution remain outstanding; issue [#145](https://github.com/mbaliram00-wq/faltu-project/issues/145) remains open.

**Risk**

Source presence and authored tests are not runtime proof. Cross-store WebSocket isolation, entitlement revocation latency, refund concurrency and migration behavior remain unverified for release.

**Required action**

Run the exact-head integration tests only after CI runners recover, using the isolated test database guard. Capture authorization-denial, cross-store, revocation and Support refund interleaving results. Keep fail-closed gates and production payout/refund restrictions intact meanwhile.

**Owners:** Security, Payments & Ledger, QA, DevOps.  
**Disposition:** release verification blocker for affected high-risk paths.

### F-08 — P2 — Monolith composition root is a maintainability hotspot

**Evidence — verified fact**

- `apps/backend/monolith/src/server.ts` is a very large composition root that imports/wires the major domain packages, HTTP routes, workers and runtime adapters.
- This central wiring follows the explicit `AGENTS.md` rule: cross-domain behavior is composed at the root, not through sibling domain imports.

**Risk — inference**

The composition root is an integration hotspot. Unrelated edits can collide there, and dependency wiring is harder to review as the file grows.

**Required action**

Do not split deployments. Incrementally extract cohesive route registration and worker-startup functions into monolith-owned composition files when those areas are next changed. Keep a single visible composition root, injected dependencies, startup/shutdown ownership and one writer per overlapping file set. Add no abstraction layer without reducing real coupling.

**Owner:** Product Architect + Backend & Data.  
**Disposition:** P2 maintainability; incremental refactor, not a release blocker. Track only when a concrete change makes it worthwhile: [issue #174](https://github.com/mbaliram00-wq/faltu-project/issues/174).

## 5. What is working architecturally and should be preserved

- **One canonical order state graph:** keep all transitions routed through `packages/modules/order/src/state-machine.ts` and the repository CAS/OrderEvent path.
- **Database-backed inventory operation journal:** preserve atomic stock mutation + `StockOperation` recording and request-hash idempotency.
- **Separate fulfillment modes:** restaurant/kitchen human acceptance and preparation must remain distinct from grocery/dark-store auto-accept and picking.
- **Explicit cross-domain injection:** Order should not import Inventory, Payment or Dispatch packages directly; the composition root remains the integration seam.
- **Payout fail-closed mitigation:** keeping payout rows pending/ledger-only is safer than wiring an unverified destination.
- **WebSocket reauthorization:** preserve periodic live entitlement checks and fail-closed behavior; do not regress to connection-time-only checks.
- **Redis/event-bus separation:** keep Redis ephemeral coordination/realtime distinct from PostgreSQL durable business truth; keep Kafka/Redpanda as an optional projection until operationally justified.
- **Role-web implementation diversity:** do not force all role consoles into React merely for visual uniformity. Existing audits identify the vanilla-TypeScript consoles as intentional; standardize API contracts and shared behavior where it pays off, not framework choice alone.

## 6. Agent review matrix and boundaries

The repository defines 16 profiles in `.opencode/agents/`. Their responsibilities were used to structure this audit. The current connected environment did not expose an OpenCode session/subagent launcher, so this matrix is **scope assignment**, not evidence of 16 independent executions or approvals.

| Role | Audit focus in this report | Next verification owner |
|---|---|---|
| `faltu-lead` | Scope, risk ordering, no duplicate issues, final evidence | Lead / maintainer |
| `product-architect` | Modular-monolith decision, service boundaries, promise model | Architecture review |
| `backend-data-engineer` | Composition root, persistence and injected seams | Backend source review |
| `order-lifecycle-engineer` | State machine, OrderEvent and post-commit hooks | Lifecycle integration tests |
| `commerce-fulfillment-engineer` | Stock movement, journal and reconciliation scope | Inventory integration tests |
| `payments-ledger-engineer` | Refund/payout state and beneficiary safety | Payment integration + sandbox |
| `dispatch-routing-engineer` | Post-order rider capacity and ETA boundary | Dispatch metrics and failure tests |
| `serviceability-marketplace-engineer` | Pre-order store eligibility and configured SLA | Serviceability contract tests |
| `security-reviewer` | Tenant entitlements and money-out safety | Security negative/integration tests |
| `qa-reliability` | Failure injection, concurrency and recovery | Exact-head full/targeted suites |
| `devops-observability` | Runner recovery, protection and runtime evidence | GitHub Actions / repository settings |
| `data-migration-reviewer` | Migration safety for Support refund and future fixes | Disposable PostgreSQL migration run |
| `mobile-ux-engineer` | Honest delivery promise and role-client behavior | App build and journey checks |
| `localization-accessibility-reviewer` | Bihar-language and low-end device acceptance | Device/manual accessibility pass |
| `analytics-experimentation-engineer` | Stage timestamps, capacity and SLA calibration | Instrumentation/metric review |
| `rea-researcher` | Public/observable Swiggy pattern boundary | Dated source research; not used to infer private internals |

## 7. Prioritized execution plan

### Gate 0 — Restore trustworthy repository verification (P0)

1. Protect `master` from direct and force pushes using a PR-only rule.
2. Diagnose Actions runner eligibility and scheduler failure under #54.
3. Observe actual successful job/check names before requiring status contexts.
4. Run exact-head `pnpm verify`, guarded PostgreSQL/Redis integration, Docker and relevant Expo Android checks.
5. Preserve artifacts/logs with commit SHA and command/job outcomes.

**Exit:** current-head verification has real assigned runners, real steps and green required gates. Zero-step jobs are neither pass nor source failure.

### Gate 1 — Prove money and authorization controls (P1)

1. Keep live payouts disabled until #31's beneficiary ownership requirements pass.
2. Execute WebSocket entitlement revocation/cross-store integration tests under #53.
3. Execute Support refund J9, migration and related package suites under #145.
4. Confirm private KYC/evidence storage, retention, access audit and deletion policy before treating identity/delivery evidence as a production feature.

**Exit:** exact-head tests and required operational controls are verified; no production money movement is tested with real funds.

### Gate 2 — Close stock/order recovery semantics (P1)

1. Define and document reconciliation coverage and the operator repair procedure.
2. Cover repeated substitutions/add-items with stable operation identities and real-PostgreSQL tests.
3. Add fault-injection scenarios for each order transition that has a post-commit stock effect.
4. Add actionable discrepancy age/owner/resolution telemetry.

**Exit:** every stock/order discrepancy is detectable, assigned and safely resolvable without blind automatic adjustment.

### Gate 3 — Calibrate serviceability and ETA (P1/P2)

1. Instrument restaurant prep, grocery picking/packing, rider assignment, pickup wait and last-mile timestamps.
2. Establish per-city and per-vertical baselines before changing customer promises.
3. Add deterministic capacity-aware promise adjustments only after the necessary signals exist.
4. Validate on low-end Android and weak networks; make degraded/stale-signal behavior explicit.

**Exit:** the displayed promise is honest, measured and distinct from the aspirational 10-minute target.

### Gate 4 — Reduce integration friction (P2)

Incrementally split route registration and worker wiring into cohesive monolith composition modules when touched. Keep the modular monolith and a single explicit dependency graph.

## 8. Not verified / unknown

- No local `pnpm install`, `pnpm verify`, package test, lint or build was run.
- No disposable PostgreSQL/Redis migration or integration test was run in this audit.
- No Android emulator, physical Android device, iOS build or low-network UX session was run.
- No staging or production environment, secrets, customer records or live payment/payout systems were accessed.
- The full route-role-resource-tenant matrix was not regenerated from every mounted handler.
- No independent OpenCode subagents were launched in this environment.
- Public Swiggy disclosures or observable flows do not establish Swiggy's private/current architecture; this audit does not claim otherwise.

## 9. Source references

- [Root engineering and architecture contract](../../AGENTS.md)
- [Implementation status (2026-11-06)](../IMPLEMENTATION_STATUS.md)
- [Canonical backend layout](../BACKEND_CANONICAL.md)
- [Order state machine](../../packages/modules/order/src/state-machine.ts)
- [Order transition service](../../packages/modules/order/src/service.ts)
- [Order repository / transactional CAS](../../packages/modules/order/src/repository.ts)
- [Inventory operation journal and reconciliation](../../packages/modules/inventory/src/service.ts)
- [Serviceability implementation](../../packages/modules/config/src/service.ts)
- [Cart checkout hooks](../../packages/modules/cart/src/service.ts)
- [Monolith composition root](../../apps/backend/monolith/src/server.ts)
- [WebSocket entitlement gateway](../../apps/backend/ws-gateway/src/gateway.ts)
- [Previous dark-store audit](./dark-store-audit-2026-10-25.md)
- [Database hardening review](./rea-database-hardening-2026-10-28.md)
- [Agent responsibilities and invocation rules](../../.opencode/agents/README.md)
- [Open issue #54 — CI runner allocation](https://github.com/mbaliram00-wq/faltu-project/issues/54)
- [Open issue #154 — branch governance](https://github.com/mbaliram00-wq/faltu-project/issues/154)
- [Open issue #31 — payout beneficiary](https://github.com/mbaliram00-wq/faltu-project/issues/31)
- [Open issue #53 — WebSocket entitlement revocation](https://github.com/mbaliram00-wq/faltu-project/issues/53)
- [Open issue #145 — Support refund concurrency verification](https://github.com/mbaliram00-wq/faltu-project/issues/145)
