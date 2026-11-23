# Faltu remaining architecture phases — execution 2026-11-23

**Status:** Partial. Source changes are on an unmerged, unverified draft branch.
**Base:** `master` 3356a310f8e7bfc46bbd8db6160c1d8516deafba.
**P1 branch:** `fix/p1-production-dispatch-no-demo-20261123`.
**P0 dependency:** PR #332 (`fix/p0-direct-order-gates-atomic-20261123`), including server-owned direct-order pricing, atomic idempotency and the recovered missing `assertStoreCityMatches` cart seam. Integrate/rebase carefully before any merge.

## Phase 1 — Runner and governance (external owner BLOCKER)

GitHub Actions on PR #332 CI run 45167757834, Security 45167758063 and Mobile CI 45167761016 all reported `runner_id:0` / `steps:[]`; none executed tests. See #54. `master.protected=false`, see #154. Do not bypass required checks, treat tests as passing, or change branch protection before restoring runners and observing real job context names.

## Phase 2 — Bihar delivery operations (code safety, NOT onboarding)

Source implemented:
- Production no longer exposes two fixture rider identities as the matching pool, default assigned rider or global demo anchor.
- Live manual assignment and offer acceptance both require an explicit persisted rider-role user, a current Redis online heartbeat, and real pickup + drop-off coordinates. Missing prerequisites fail before the assignment upsert or offer claim CAS.
- Live offers filter every candidate (including forced riders) through persisted identity and online presence, fail closed when pickup/drop-off coordinates are missing and send an Ops escalation without publishing offers.
- Production auto-dispatch is denied until approved store-to-rider membership, rider eligibility and true capacity data can be provisioned.
- Production customer fee path and dispatch path do not apply rule-based surge derived from a seed rider pool; neutral 1.0 multiplier is a safety hold, not an approved long-term pricing policy.
- Development retains demo behavior to avoid breaking local fixture flows.

Tests **authored, not run**: `packages/modules/dispatch/src/availability.test.ts` now covers empty production pool, missing/offline/unknown rider presence, forced rider refusal, coordinate refusal and valid explicit online assignment. Existing demo tests must continue to pass.

Residual launch requirements:
- Durable approved Bihar city registry, locality coverage, approved city fees, radii, operating hours, real outlet coordinates and per-outlet capacity; #228. Never copy Gurgaon defaults to Bihar.
- An approved rider/store membership and eligibility policy (including KYC/legal #98, privacy, insurance/ops requirements), actual online signals and GPS freshness; no fake pool.
- Offline/duplicate offers, reassignment, rider app process death, absence of GPS, store closure, no rider escalation, ETA and delivery-proof verification on a physical Android device.

## Phase 3 — Money and inventory (DO NOT AUTO-ENABLE)

- P0 order creation idempotency, direct-order fees and cart store-city callback are source-fixed in separate PR #332, not integration verified.
- The existing `packages/modules/inventory/src/service.ts::reconcileStore` on master already performs open-order aggregate HARD-demand shortfall checks, picklist gaps, substitution/add-item journal validation and read-only anomaly detection. Issue #172 is stale in some historical points; do not replace its implementation from issue text. The remaining keyed create-reservation orphan risk and crash recovery still require deterministic PostgreSQL fault injection and audit design. There is no safe automatic stock repair without physical verification.
- Live PSP is still disabled. YouPI sandbox receipts and webhooks are advisory; real capture/settlement, approved refund/payout policy and reconciliation proof are prerequisites for online tender. No live money action made.

## Phase 4 — Maintainability (LIMITED)

- Keep the modular monolith and domain ownership boundaries. PR #332 extracts the store-city authorization rule into `apps/backend/monolith/src/checkout-store-city.ts` and adds targeted unit tests.
- Large-scale `server.ts` extraction, workspace deletion, new infrastructure and rider fleet orchestration are deferred until P0 and exact-head verification are green; correctness first.

## Verification and review gates

Exact PR head, not historical reports:
1. `pnpm install --frozen-lockfile`
2. `pnpm check:monorepo`
3. `pnpm verify` (including app-aware build/typecheck)
4. `pnpm test:integration` only with a disposable, dedicated guarded `TEST_DATABASE_URL` validated by `scripts/test-db-guard.ts`
5. Focused inventory/order replay, post-stock pre-order-insert crash, same-key concurrency; web/cart/direct COD quote and order tests.
6. Dispatch positive and negative unit/integration tests with actual store, persisted riders and Redis TTL, and role + cross-tenant authorization.
7. Android APK + physical-device UAT of rider, buyer, partner and picker, including offline, process death, battery and accessibility.

Do not mark any gate passed until the command actually executes against the final reviewed SHA. No local commands, containers, device tests or PSP transactions were executed by this GitHub-only session.

## Specialist review contracts

| Owner | Review/acceptance |
| --- | --- |
| order-lifecycle-engineer | atomic claim, replay, events and crash-path stock ownership |
| serviceability-marketplace-engineer | store-city pricing, pin, capacity and Bihar enablement |
| commerce-fulfillment-engineer | HARD/SOFT reconciliation, journal and physical-count safety |
| dispatch-routing-engineer | no synthetic rider offer, live identity, GPS/heartbeat and assignment gates |
| payments-ledger-engineer | COD-only safety, bank reconciliation and refunds hold |
| backend-data-engineer | monolith wiring and schema/interface invariants |
| security-reviewer + qa-reliability + test-automation-engineer | independent negative/concurrent/fault tests and precise evidence |
| devops-observability + repository owner | GitHub runner fix, master protection and required checks |

The above agents are ownership contracts from AGENTS.md. No OpenCode specialist processes were actually launched; their review is outstanding.

**No merge, deployment, master push, live payment enablement, destructive data action, issue closure or GitHub settings mutation performed.**
