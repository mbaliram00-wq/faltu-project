# Architecture execution audit — 2026-11-15

**Status:** Source-backed audit and documentation reconciliation completed; production/code remediation remains blocked by release-governance and execution-evidence gaps.
**Repository:** `mbaliram00-wq/faltu-project`
**Inspected branch:** `master`
**Inspected commit:** `ae5095742ae463eafc6415324387e48f7c082286`
**Audit mode:** GitHub source, repository metadata, branch metadata, workflow-run/job metadata, and issue/PR review. No local checkout, dependency install, test, build, migration, staging request, device run, production data access or runtime mutation was performed.

## Executive result

The modular-monolith-first direction remains appropriate. The repo should not add microservices or new infrastructure to solve the current problems. The highest-priority risks are:

1. GitHub Actions and Mobile CI jobs are failing before runner allocation, so exact-head release gates are not executing.
2. `master` is still unprotected. The private-repository ruleset endpoint returns HTTP 403 because this GitHub plan does not support that feature for private repos; a documented manual merge gate is now required.
3. Post-checkout add-item mutations reuse a fixed inventory operation key and lack request-scoped durable idempotency, creating a possible stock/order/payment divergence.
4. Inventory reconciliation does not yet prove that open-order demand and every add-item/substitution effect match stock journals.
5. Faltu has merged outlet-to-city association, but no durable admin-governed way to provision and publish a new Bihar city.
6. The Express composition root is large enough to increase change collisions, but must be refactored without changing domain boundaries.
7. Workspace and package counts must not be presented as proof that the buyer, partner, picker, rider and operations applications have passed end-to-end acceptance.

The 10-minute delivery objective remains a **target, not an achieved SLO**. No current telemetry evidence in this review establishes p95 delivery time, p99 API latency or 99.9% availability.

## 1. Verified as-is topology

| Layer | Source-backed fact | Interpretation |
|---|---|---|
| HTTP backend | `apps/backend/monolith`, Express, TypeScript, default port 3000 | Single HTTP composition root hosting domain routers |
| Realtime backend | `apps/backend/ws-gateway`, WebSocket, default port 3001 | Separate realtime process; entitlement checks are implemented in source |
| Durable business data | PostgreSQL via Prisma | Authoritative business persistence |
| Coordination/cache | Redis | Session, rate-limit, cache, idempotency and realtime coordination; ephemeral keys/pub-sub are not financial truth |
| Event integration | Optional Redpanda/Kafka integration | Current network documentation says the WebSocket mirror is best-effort and Redis/PostgreSQL remain authoritative; do not represent tiered event infrastructure as deployed |
| Module directories | 24 under `packages/modules/*` | Directory count, not live-service count |
| Monolith imports | 22 module namespaces | Import does not prove a route mount or complete feature |
| Router mounts | 19 imported domain packages | Mount does not prove authorization, operational completion or runtime acceptance |
| App workspaces | 20 direct `apps/*` manifests: 9 web, 9 mobile, 2 TypeScript domain shells | Workspace count is not app readiness |
| Client maturity | `docs/MONOREPO.md` identifies buyer-mobile as a real app and the other mobile workspaces as shells; buyer-app/delivery-app are domain shells | Each app needs its own workflow acceptance evidence |

### Backend composition-root observation

At the inspected source snapshot, `apps/backend/monolith/src/server.ts` is approximately 3,542 lines / 142,742 bytes. It composes HTTP middleware and routers, Redis clients, event consumers, dispatch-related behavior, periodic workers and process startup.

**Recommendation:** extract internal composition modules (bootstrap, infrastructure adapters, route registries and worker lifecycle) while retaining the current modular monolith and domain-module ownership. Do not convert this refactor into a microservice split.

## 2. Phase execution status

| Phase | Status | Evidence / remaining action |
|---|---|---|
| P0 — CI runner recovery | **Blocked: account/repository owner action** | PR #237 run [43689716832](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43689716832): gate, integration and Docker jobs each had `runner_id=0`, empty runner name and zero steps; required result also had zero steps. PR #236 Mobile CI run [43690310548](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43690310548) had 18 applicable jobs, all with `runner_id=0` and zero steps. No repository command ran. Issue [#54](https://github.com/mbaliram00-wq/faltu-project/issues/54) updated with exact-head evidence. |
| P0 — protect `master` | **Plan-blocked; interim manual gate documented** | Branch metadata reports `protected=false`; required-check enforcement is off. Ruleset read returned HTTP 403 with GitHub's message that private-repository rulesets require GitHub Pro or a public repository. Keep the repo private. The connector also cannot write protection. [RELEASE_PROCESS.md §14](../RELEASE_PROCESS.md) and [CI_CD_ARCHITECTURE.md §7](../CI_CD_ARCHITECTURE.md) now document an interim manual gate; this is not technical enforcement. Issue [#154](https://github.com/mbaliram00-wq/faltu-project/issues/154) updated. |
| P1 — outlet city ownership | **Merged; runtime unverified** | PR [#230](https://github.com/mbaliram00-wq/faltu-project/pull/230) merged to master (merge commit `d696cd8fb33eac89e74db1942fea29636a2b286c`). Adds nullable indexed `Store.citySlug`, admin geo mapping, outlet-specific serviceability/SLA resolution and fail-closed invalid mappings. Its PR notes say migration, tests, integration and device verification were not executed. |
| P1 — durable Bihar city provisioning | **Open** | Issue [#228](https://github.com/mbaliram00-wq/faltu-project/issues/228). The current city defaults contain Gurgaon and Bengaluru. Store.citySlug associates an outlet with a configured city; it does not create a new Bihar city or publish its operating settings. Require PostgreSQL-backed city lifecycle, admin review/publish and fail-closed draft/disabled/incomplete states. |
| P1 — post-checkout add-items idempotency | **Open; high-risk correctness gap** | Issue [#229](https://github.com/mbaliram00-wq/faltu-project/issues/229). Route `POST /orders/:id/items` has no caller request key. Service reuses `${orderId}:ADD_ITEMS` for every call. Inventory replays a committed stock operation for the same hash, but order/payment mutations can still execute again. Add a durable buyer/order/request-key mutation record and request-scoped stock-effect identities. |
| P1 — inventory reconciliation | **Open; read-only limits** | Issue [#172](https://github.com/mbaliram00-wq/faltu-project/issues/172). Current reconciliation does not compare open-order demand to HARD/SOFT reservations and does not fully inspect add-item/substitution operation identity, kind, hash and quantity. Keep it read-only; no automatic stock correction. |
| P1 — capacity-aware ETA | **Open** | Issue [#173](https://github.com/mbaliram00-wq/faltu-project/issues/173). Need city/vertical calibrated measurements for prep queue, rider supply, assignment, first mile and last mile. Never turn a theoretical 10-minute target into a universal customer promise. |
| P2 — composition-root decomposition | **Deferred until P0/P1 safety** | Start with characterization tests and an import/side-effect map; then extract one composition seam at a time. Preserve HTTP contracts and module ownership. |
| P2 — app acceptance | **Not established** | Workspace presence and test catalog do not prove complete actor workflows. Require exact-head web/mobile build and E2E/device evidence for buyer, restaurant partner, grocery/dark-store, rider, support and admin. |

## 3. Priority architecture decisions

| Decision | Direction | Reason |
|---|---|---|
| Modular monolith | Keep | Best balance of cost, deployability and consistency at current scale |
| PostgreSQL/Prisma | Keep as durable business truth | Financial/order/inventory records need transactional integrity |
| Redis | Keep for bounded coordination and cache | Do not make ephemeral cache/pub-sub a source of financial truth |
| WebSocket gateway | Keep separate | Realtime fan-out can scale independently without splitting core business domains |
| Redpanda | Keep optional / bounded until consumers are durable | Current optional integration is best-effort; do not pay for tiered streaming/DLQ/CDC before operational need |
| City registry | Implement in PostgreSQL | Code defaults + Redis overlay do not provide durable self-service Bihar city provisioning |
| Add-item mutations | Implement durable request idempotency and recovery | One caller action must map to one stock effect, one payment-total effect and one order-line effect |
| Inventory repair | Keep manual / audited | Physical stock truth must come from verified count and operator review |
| Microservices, Temporal, ScyllaDB, Kubernetes mesh | Defer | No demonstrated current threshold or operating capacity justifies their cost |

## 4. Required verification before release

1. Restore GitHub runner allocation and obtain a full exact-head `pnpm verify`, PostgreSQL/Redis integration, Docker and required aggregate result.
2. Protect `master` with a PR-required ruleset. Add exact required checks only after successful job contexts are observed.
3. For #229, prove same-key/same-payload replay, same-key/different-payload conflict, distinct-key repeated intentional addition, concurrent requests, and crash recovery after stock reservation, payment amount synchronization and order append.
4. For #172, use disposable PostgreSQL to cover create, add, substitution, cancellation, delivery, return and partial-return effects. Keep reconciliation read-only until a separate reviewed repair workflow exists.
5. For #228, provision a new Bihar city in a disposable database, approve/publish it, bind multiple real outlets, test timezone boundaries and disabled/incomplete states, then verify quote and checkout revalidation. No guessed fees, coordinates, hours, radius, SLA or capacity.
6. Run the backend composition refactor only after characterization tests and current-head gates are green.
7. Require physical Android and browser acceptance for the role-specific workflows; include offline, reconnect, stale data, permission denial, retry, payment failure and recovery.

## 5. Owner actions and connector limitations

- Repository/account owner: inspect GitHub Actions policy, hosted-runner entitlement, billing/spending cap and repository Actions settings. For branch governance, upgrade to a plan that supports private-repository branch protection or adopt a supported external enforcement system; do not make the repo public. Follow the interim manual gate in [RELEASE_PROCESS.md §14](../RELEASE_PROCESS.md) until machine enforcement is available.
- Engineering: implement #229 and #172 without changing the order state machine or inventing a generic cross-domain transaction abstraction.
- Product/operations: confirm Bihar launch city, actual outlets and coordinates, fees, free-delivery threshold, hours, timezone, radius, SLA, support coverage and fulfillment capacity before enabling serviceability.
- This audit session had GitHub source/metadata tools only. It could not execute local tests/builds/migrations, change account-level runner settings, write branch protections, access staging/production, or run a phone/browser acceptance suite. PR #237 itself also failed before runner allocation; the documentation changes are source-reviewed only and remain unverified by executable checks.

## 6. Source references

- [Implementation status](../IMPLEMENTATION_STATUS.md)
- [Backend canonical layout](../BACKEND_CANONICAL.md)
- [Monorepo map](../MONOREPO.md)
- [Architecture overview](../ARCHITECTURE.md)
- [Release process and interim manual merge gate](../RELEASE_PROCESS.md)
- [CI/CD workflow map and runner incident](../CI_CD_ARCHITECTURE.md)
- [City provisioning issue #228](https://github.com/mbaliram00-wq/faltu-project/issues/228)
- [Add-items idempotency issue #229](https://github.com/mbaliram00-wq/faltu-project/issues/229)
- [Inventory reconciliation issue #172](https://github.com/mbaliram00-wq/faltu-project/issues/172)
- [CI runner issue #54](https://github.com/mbaliram00-wq/faltu-project/issues/54)
- [Master protection issue #154](https://github.com/mbaliram00-wq/faltu-project/issues/154)

## Verification honesty

This is a GitHub-only static audit and documentation change. No tests, builds, migrations, staging requests, production changes, inventory changes, payment changes or physical-device runs were performed. The latest CI failure happened before runner allocation and therefore provides no evidence of a passing or failing source test.


## 7. Release governance update — 2026-11-15

The initial audit described master protection as an owner/admin settings action. A subsequent platform check narrowed the blocker: GitHub's ruleset endpoint returned HTTP 403 with the explicit requirement "Upgrade to GitHub Pro or make this repository public." The project must remain private, so public visibility is not an acceptable workaround. Repository branch metadata confirms `master.protected=false`.

An interim human-controlled merge gate was added to:
- [RELEASE_PROCESS.md §14](../RELEASE_PROCESS.md)
- [CI_CD_ARCHITECTURE.md §7](../CI_CD_ARCHITECTURE.md)

This requires feature branches/PRs, exact-head verification records and review, while openly acknowledging that it cannot technically block direct pushes or force pushes. Machine-enforced branch protection remains open under #154.

The latest CI proof for this documentation PR is run [43689716832](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43689716832): all required jobs failed before any project step. The latest Mobile CI proof for PR #236 is run [43690310548](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43690310548): all 18 matrix jobs failed before runner assignment. See #54.

The composition-root refactor in #174 remains deliberately deferred. Its issue acceptance criteria explicitly require working exact-head CI/integration verification, and no production defect currently justifies bypassing that safety prerequisite.
