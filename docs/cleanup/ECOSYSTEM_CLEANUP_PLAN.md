# Faltu ecosystem cleanup plan

**Created:** 2026-11-04  
**Baseline:** `master` commit `2d91edca5577db9f40a3914d9ff44b25ba86872e`  
**Execution branch:** `chore/ponytail-ecosystem-cleanup-phase-0`  
**Scope:** restaurant delivery and grocery / quick commerce only.

## Objective

Reduce maintenance and operational cost without weakening money integrity, inventory correctness, delivery reliability, access control, or staff workflows.

The reference model is Swiggy's observable operating pattern: distinct buyer, restaurant-partner, delivery-partner and store-operations workflows connected by shared commerce and fulfilment capabilities. This plan does not claim knowledge of Swiggy's private backend or reproduce its proprietary implementation.

## Baseline facts

- The repository tree contains 2,742 entries at the baseline commit.
- There are 20 non-backend application workspaces: 9 mobile, 9 web, and 2 additional app workspaces (`buyer-app`, `delivery-app`).
- There are 23 package directories under `packages/modules/*`.
- `apps/backend/monolith/src/server.ts` imports 22 `@faltu/modules/*` packages.
- The monolith mounts operational routes for order, payment, inventory, supplier receiving, ads, notification, compliance, payout, map matching, dark-store operations, returns, support, dispatch, catalogue, config, webhooks and moderation.
- `eta`, `event-bus`, `risk-engine` and `images` are also imported as capabilities; import does not imply an independently mounted HTTP service.
- `web-tokens` is not a backend domain import; code search confirms active frontend use by buyer-web, buyer-mobile and delivery-mobile, plus Metro package-export configuration. Keep it as shared UI infrastructure.
- There are 16 open pull requests on the baseline. Cleanup must not overwrite, close or duplicate their work. In particular, existing restaurant partner, rider reliability, rider onboarding, picker/support Expo and CI PRs must be considered before touching those areas.

## Guardrails

1. No direct writes to `master`; work on a focused branch and use pull requests.
2. Do not delete an application or package based on file count, directory name, or historical documentation alone.
3. Preserve existing PR work and check branch/PR overlap before each implementation slice.
4. Preserve role separation: shared UI or APIs must not weaken server-side authorization.
5. Preserve food and grocery order lifecycles, payment/refund idempotency, inventory reservation, dispatch recovery, auditability and support escalation.
6. Do not split the modular monolith into microservices as a cleanup exercise.
7. Do not add dependencies or abstraction layers unless an existing measured need requires them.
8. Do not remove supplier receiving, ads, compliance, payout, support or store operations until route consumers, data ownership, scheduled jobs, migrations and real business use are checked.
9. Every behavior-changing slice requires tests and repository verification. Do not merge without green required CI.

## Phase 0 — Repository truth (started)

**Goal:** Make the source-of-truth inventory accurate before deletion.

- [x] Verify GitHub repository access and default branch.
- [x] Capture baseline commit and repository tree.
- [x] Inventory app workspaces and domain package directories.
- [x] Compare monolith module imports with package directories.
- [x] Identify contradictory module documentation.
- [x] Update `docs/modules/README.md` to reflect current source imports and route composition.
- [x] Confirm `web-tokens` is actively consumed by buyer-web, buyer-mobile and delivery-mobile; do not delete it.
- [x] Reconcile the most direct active contradictions in `AGENTS.md`, `PROTOTYPES.md`, `STAGE1_CHECKLIST.md`, `.env.production.example`, `API.md` and `IMPLEMENTATION_STATUS.md`.
- [ ] Run `pnpm check:workspace`, `pnpm check:api-contract`, `pnpm check:docs` and `pnpm verify` from a real checkout.
- [x] Open PR #114 for review; do not merge before successful checks.

**Exit:** each workspace, module, route, scheduled job and data owner has a current status and evidence link. Documentation checks pass.

## Phase 1 — Application portfolio

**Proposed dispositions; not approved deletions:**

| Surface | Initial disposition | Evidence required before change |
| --- | --- | --- |
| Buyer mobile/web | Keep | Checkout and support journeys |
| Restaurant partner mobile/web | Keep | Existing open PRs, partner permissions, menu/order/payout flows |
| Delivery mobile + delivery-app | Keep; establish canonical relationship | Package dependencies, build/release ownership, rider E2E |
| Picker mobile/web | Keep operational capability; assess one canonical surface | Picklist, scan, substitution, pack, handover and offline flows |
| Dark-store mobile/web | Consolidate only after picker workflow parity | Unique capabilities, app store IDs, active users, release channels |
| Manager mobile/web | Merge manager functions into role-based Store Ops only if all workflows survive | Manager screens, staffing, stock, exception workflows and permissions |
| Supplier mobile/web | Defer new UI work; keep receiving backend | Active users, receiving records, purchase orders, reconciliation and integrations |
| Admin mobile/web | Keep web as primary; freeze mobile expansion pending usage | Admin actions, emergency workflows, device use and role controls |
| Support mobile/web | Keep web as primary; freeze mobile expansion pending usage | Agent workflows, case timeline, evidence and escalation |
| Rider web | Candidate for retirement only after proving no required user/build/CI consumer | Deployment usage, deep links, support usage and release dependencies |

**Rule:** consolidate interfaces, not authorization domains. Picker, packer and manager permissions remain distinct and server-enforced.

## Phase 2 — Backend and dependency simplification

Audit each package and runtime dependency for:
- Actual importers and public exports.
- Route and worker consumers.
- Prisma models, migrations and persisted data.
- Redis keys, event topics and scheduled jobs.
- Test coverage and contract consumers.
- Whether an abstraction has more than one real implementation.

Likely review targets, not pre-approved removals:
- `web-tokens`: retain as shared UI infrastructure; consumer search confirms buyer-web, buyer-mobile and delivery-mobile use it. Do not fold it into the backend domain module layer.
- `event-bus` and Kafka/Flink: trace all producers, consumers, retries, DLQs and dashboards before removal.
- `ads`: freeze expansion; quantify campaign use and Flink counter pipeline cost before retirement.
- `eta`, `map-match`: retain the cheapest reliable route/ETA path; remove duplicate providers only after comparing fallback and accuracy behavior.
- `risk-engine`: retain concrete fraud controls; remove speculative scoring only with evidence.
- `images`: preserve private proof-image access boundaries and product image fallbacks.

No dependency is removed until package-manager graph, source imports, build scripts and runtime image are checked.

## Phase 3 — Shared frontend foundations

- Reuse existing API client, auth/session, role guard, design tokens and error/loading patterns.
- Remove duplicate components only where behavior and accessibility are equivalent.
- Keep role-specific navigation and permissions explicit.
- Cover offline, retry, stale data, empty/error states and low-end Android behavior.
- Do not create a new cross-app design system package if the existing shared packages already cover the need.

## Phase 4 — Infrastructure and CI cost

Inspect actual deployment manifests and CI workflows before changing:
- Redis and Postgres topology.
- Kafka and Flink runtime footprint.
- Typesense optional search.
- Image/object storage.
- Worker schedules and queues.
- Duplicate per-app CI jobs and unused build targets.

Measure monthly cost, idle resource use, failure recovery and deployment coupling. A service is not removable just because local development can run without it.

## Phase 5 — Release gates

For each focused PR:
1. Frozen-lockfile install.
2. Targeted unit and integration tests.
3. Typecheck, lint and build for affected workspaces.
4. API and OpenAPI contract checks.
5. Permission/IDOR tests for affected roles.
6. Buyer food and grocery E2E if commerce paths change.
7. Partner, rider and store-device smoke journeys if operational apps change.
8. Full `pnpm verify` where a real checkout is available.
9. CI green and PR review before merge.

## Execution status at Phase 0 baseline (2026-11-04)

- Phase 0 documentation correction is committed to this branch.
- No app, package, route, dependency, database table, or infrastructure component has been deleted.
- No local install, test, Android build or CI run has been executed in this remote-only session.
- PR [#114](https://github.com/mbaliram00-wq/faltu-project/pull/114) is open for review.
- GitHub Actions runs 845 and 846 both failed in `gate (24)` within seconds, with `runner_id: 0` and no step details; dependent integration, Docker and Android jobs were skipped. The connector could not retrieve job logs. This points to a runner/provisioning-level failure before steps executed, not a diagnosed code failure; re-check CI on the next push.

## Decision

Proceed in this order: repository truth → app ownership and workflow evidence → smallest safe app consolidation → package consumer audit → infrastructure cost review. Avoid a broad refactor or mass deletion.

## Latest execution ledger (2026-11-05)

This ledger supersedes the Phase 0 baseline snapshot above.

- **Phase 0 — repository truth:** inventory and documentation reconciliation merged through PR #114. The baseline contained 20 direct app workspaces and 22 backend module packages imported by the monolith.
- **Phase 1 — app portfolio:** evidence-based recommendations recorded in [APP_PORTFOLIO_PHASE_1.md](./APP_PORTFOLIO_PHASE_1.md). No app retirement was approved because install/adoption, release ownership and operational usage data were unavailable. Manager-mobile, supplier-mobile and support-mobile remain freeze/review candidates, not approved deletions.
- **Phase 2 — backend/dependencies:** PR #116 merged. The unused `@faltu/buyer-app` dependency was removed from the monolith; three backend packages gained explicit package test commands. No backend domain module was deleted.
- **Phase 3 — shared frontend foundations:** PR #117 merged. Existing `@faltu/api-client` and `@faltu/web-tokens` were retained; package-level test commands were added. No blanket auth/fetch rewrite or new design-system package was introduced.
- **Phase 4 — infrastructure/CI audit:** findings recorded in [INFRASTRUCTURE_CI_AUDIT_PHASE_4.md](./INFRASTRUCTURE_CI_AUDIT_PHASE_4.md). PR #119 removed dormant Temporal Compose services and corrected Flink/ads infrastructure documentation. PostgreSQL, Redis, optional Redpanda, Valhalla, Typesense and monitoring were retained. Runtime cost savings remain unmeasured.
- **Phase 5 — infrastructure follow-through:** Flink SQL deployment artifacts and `infra/flink/` are absent; the runbook reflects deployed Compose services. Local Compose and runtime smoke validation remain pending.
- **Phase 6 — quality-gate hardening:** implementation is tracked in [PHASE_6_COVERAGE_POLICY.md](./PHASE_6_COVERAGE_POLICY.md). All 20 direct app workspaces now have either an enforced line floor or an explicit, reasoned baseline exemption. The nine mobile apps and `restaurant-web` are not assigned arbitrary thresholds. No app or runtime dependency was deleted in this slice.

**Outstanding verification:** GitHub Actions still reports jobs failing before runner assignment (`runner_id: 0`, no recorded steps). No local frozen install, full `pnpm verify`, complete integration run or full Android device matrix is claimed as passed. Keep Phase 6 changes unmerged until a runner executes the focused tests and required gates successfully.


## Latest execution ledger (2026-11-06)

This section supersedes the 2026-11-05 Phase 6 merge/verification wording above. It records source and GitHub state as observed on 2026-11-06; it does not convert authored tests into passing tests.

- **Repository head:** `master` is at `59fee7de883b0624474ebd1c015012299c849e01`. Compared with the previous audited master `dd8f786b35f10fc998280927886905b069fa264f`, the current head is 31 commits ahead and zero behind.
- **Phase 6 — explicit app coverage policy:** merged via [PR #141](https://github.com/mbaliram00-wq/faltu-project/pull/141). All 20 direct app workspaces have an explicit floor or reasoned exemption. The exemptions are not evidence of adequate mobile UI coverage; React Native TSX instrumentation and mobile behavioral/device evidence remain outstanding.
- **Phase 6 — mobile dependency trim:** merged via [PR #142](https://github.com/mbaliram00-wq/faltu-project/pull/142). Eight mobile app manifests dropped unused direct navigation dependencies; buyer-mobile retains its actively consumed packages. Frozen-lockfile install and affected app builds remain unverified; no bundle/install savings are claimed.
- **Phase 6 — duplicate implementation audit:** [PR #143](https://github.com/mbaliram00-wq/faltu-project/pull/143) merged the source audit. It intentionally did not extract role-specific Admin, Support and Picker action descriptors or add a package for the trivial `shortTarget` helper. Treat this as an audit/recommendation, not duplicate-code removal.
- **Webhook reliability:** [PRs #138–140](https://github.com/mbaliram00-wq/faltu-project/pull/140) merged the outbox lease and finalization changes. PostgreSQL concurrency scenarios are present in source; they still need execution against isolated Postgres.
- **Phase 7 — manager mobile action safety:** [PR #146](https://github.com/mbaliram00-wq/faltu-project/pull/146) merged the state-gated cancellation/return confirmation changes. Manager app tests, builds and device checks remain outstanding.
- **Security follow-through:** [PR #151](https://github.com/mbaliram00-wq/faltu-project/pull/151) merged single-owner push-token/logout cleanup; [PR #152](https://github.com/mbaliram00-wq/faltu-project/pull/152) merged raster-only public image validation/read hardening; [PR #153](https://github.com/mbaliram00-wq/faltu-project/pull/153) merged mandatory live WebSocket entitlement authorization. The image route received a later master follow-up at `59fee7de` to preserve the no-record/no-object placeholder path while continuing to deny stored bytes without metadata. These are source integrations, not runtime verification.
- **Closed without formal PR merge:** [#144](https://github.com/mbaliram00-wq/faltu-project/pull/144) and [#149](https://github.com/mbaliram00-wq/faltu-project/pull/149) are closed with `merged_at = null`. Source reconciliation records their principal refund-authorization and dispatch target-store protections on master; do not describe either PR as merged. Their linked issues remain open for verification.
- **Runner blocker:** latest master push [CI run #1203](https://github.com/mbaliram00-wq/faltu-project/actions/runs/42173951463) failed before runner allocation. Gate, integration, Docker and required-result jobs report `runner_id: 0`, empty runner name and zero steps; Expo Android was skipped. No source test, typecheck, build, Docker or migration command ran in that attempt. See [Issue #54](https://github.com/mbaliram00-wq/faltu-project/issues/54).
- **Branch governance:** the GitHub branch API reports `master.protected = false` and protection disabled. The private repository's rulesets API returns an upgrade-required 403. Keep Faltu private; an eligible GitHub plan is needed before configuring classic branch protection/rulesets. Track this in [Issue #154](https://github.com/mbaliram00-wq/faltu-project/issues/154). Do not guess required-check names until the runner is healthy and check contexts have executed.
- **Scope/retirement decision:** no application, backend domain module or database table is approved for retirement by this cleanup. The already-reviewed dormant Temporal Compose entries and unused Flink deployment artifacts were removed in the infrastructure phases; PostgreSQL, Redis, optional Redpanda, Valhalla, Typesense and monitoring remain. App adoption/release evidence and runtime cost metrics are still missing.

### Current exit gates

1. Restore GitHub Actions hosted-runner allocation and record a real runner execution on current master.
2. Keep the repository private and enable an eligible plan; then protect `master` with PR review, no force-push/deletion, and verified required check contexts.
3. Run frozen-lockfile install, targeted module suites, generated-doc checks, `pnpm verify`, isolated PostgreSQL/Redis integration suites and affected workspace builds.
4. Run Android device checks for buyer, partner, manager, picker, supplier, support and rider workflows where changed; record device/build and offline/background outcomes.
5. Refresh issue evidence and close release gates only after the exact current commit has passing execution evidence.

**Status:** implementation cleanup is substantially integrated, but the cleanup programme is **not verification-complete or production-ready**. No local checkout, local test run or physical-device test was performed by this GitHub-only execution.


## Post-merge cleanup ledger — 2026-11-06 (master re-check)

**Current source baseline:** `master` at `b5a898132e1d1bf712ffc6de2be5156b396746a3`. This section supersedes the earlier #1203 / pre-merge execution snapshot above.

- [PR #155](https://github.com/mbaliram00-wq/faltu-project/pull/155) merged the cleanup/status reconciliation documentation.
- [PR #156](https://github.com/mbaliram00-wq/faltu-project/pull/156) merged payout release hardening. The payout route no longer accepts a PSP provider, the shared Razorpay payment adapter exposes no payout operation, and payout creation is ledger-only with status `PENDING`. The verified beneficiary lifecycle is not implemented; issue #31 remains open and production transfers must stay disabled.
- [PR #158](https://github.com/mbaliram00-wq/faltu-project/pull/158) merged database-backed target-store filtering and authorization for dispatch escalation list/read and resolve/reassign operations. Issue #157 is closed. Route regression tests were added, but have not executed.
- [PR #149](https://github.com/mbaliram00-wq/faltu-project/pull/149) and [PR #144](https://github.com/mbaliram00-wq/faltu-project/pull/144) remain closed without formal merge. Their relevant source is present in master by independent reconciliation; do not describe those PRs as merged. Issues #129 and #145 remain open pending executable verification.
- **Master CI:** [run #1211](https://github.com/mbaliram00-wq/faltu-project/actions/runs/42186605079) at this exact head failed before runner allocation. Gate, integration, Docker and required aggregate show `runner_id: 0`, empty runner name and zero steps; Expo Android was skipped. No source command ran.
- **Governance:** keep the repository private. Branch protection and the private-repository ruleset entitlement still require owner-side plan/settings action under issue #154; the current GitHub connection cannot confirm or configure those controls.
- **No additional cleanup deletion approved:** no application, backend domain module or database table is approved for retirement. Cost savings remain unmeasured, and app-adoption/release evidence is still missing.

**Current programme status:** source cleanup is substantially integrated, but the programme remains **not verification-complete and not production-ready**. Next priority is restoring executable CI, then running the exact-head focused tests, typechecks/builds, PostgreSQL/Redis integration suites, `pnpm verify` and relevant Android device journeys. Do not merge any further behavior change based only on source inspection.


## Open-issue execution reconciliation — 2026-11-06

Current master baseline: `113c4cc7e90b7dba6e96075973580a024983f667`. Refer to [IMPLEMENTATION_STATUS.md](../IMPLEMENTATION_STATUS.md#open-issue-remediation-re-check--2026-11-06-current-master) for the issue-by-issue source matrix, policy/owner blockers and release gates.

- PR #160 is merged: payout settlement claim and ledger insert are atomic, with real-Postgres race/rollback tests authored. Payout rows remain `PENDING`; the PSP disbursement path remains removed pending beneficiary verification and Finance/Compliance approval.
- Source-level remediation is present for the tracked supplier, compliance, dispatch, business-report, push-token, webhook and WebSocket issues. Their tests/integration suites remain execution gates, not passed checks.
- The nine mobile app manifests share Expo `~58.0.22`, React `19.3.0`, React Native `0.88.1`, TypeScript `~6.0.3`; actual native builds and device journeys remain unverified.
- Latest master run #1218 retry attempt 2 still failed before runner allocation with zero steps. Keep #54 and #154 open; owner-side Actions/billing/branch-governance configuration is required.
- Rider eligibility, identity-evidence retention and the rider rate card remain policy gates. Do not infer approvals or invent compensation.

No implementation change should be merged or declared verified until a functioning runner executes the exact-head checks and required isolated database/device evidence is recorded.


## Post-merge verification update — 2026-11-06

Current master baseline: `b099ba9f9619b07954f7323439939218b55e24d6`. PRs [#161](https://github.com/mbaliram00-wq/faltu-project/pull/161), [#162](https://github.com/mbaliram00-wq/faltu-project/pull/162) and [#163](https://github.com/mbaliram00-wq/faltu-project/pull/163) are merged; there are no open PRs at this check.

- #162 adds two real Postgres/Redis WebSocket integration cases: cross-store order-event isolation and a production-config revocation-latency assertion. The integration suite now catalogs 11 tests.
- #163 extracts the persisted target-order store authorization helper and adds a one-case PostgreSQL integration proof; route-level tests remain separate.
- #161 reconciles the status ledger; the current test catalog was regenerated on master after the additions.
- Master CI [run #1222](https://github.com/mbaliram00-wq/faltu-project/actions/runs/42224824839) failed before runner allocation. The required gate, integration, Docker and aggregate jobs report runner ID 0 and zero steps; Expo Android was skipped. No test, docs check, migration, build or device journey executed.
- Owner action remains required for Actions runner policy/entitlement/billing diagnosis (#54). `master` is still unprotected; retain #154. Keep #53 and #129 open until the merged security integration tests and full verification actually run and pass.

See [IMPLEMENTATION_STATUS.md](../IMPLEMENTATION_STATUS.md#post-merge-verification-update--2026-11-06) for the exact job evidence and execution order. This is a documentation-only reconciliation; no new cleanup deletion or application behavior is approved.


## Master reconciliation update — 2026-11-06 (local run)

Divergence between local and origin master (merge-base `59fee7de`, 37 differing files) reconciled on branch `chore/reconcile-master-20261107`: origin `b099ba9f…` + 6 cherry-picked local fix commits, applied without conflicts, full local gates rerun on the result (evidence in IMPLEMENTATION_STATUS "Master reconciliation update — 2026-11-06"). Local-only landlocked fixes now ride the same tree as #160–#163; backup at `backup/pre-reconcile-20261107`.

PR #164 (docs-only reconciliation to `b099ba9f`) is folded into this branch and is superseded by the reconcile PR.

No cleanup deletion approved; no behavior change beyond the 6 cherry-picked fixes. Local runtime evidence is recorded only — GitHub CI evidence remains pending (#54, #154).
