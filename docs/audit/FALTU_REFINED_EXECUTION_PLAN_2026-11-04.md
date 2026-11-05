# Faltu — Refined Execution Plan (reviewed 2026-11-04)

**Repository:** https://github.com/mbaliram00-wq/faltu-project  
**Scope:** Bihar-first grocery/quick commerce and restaurant delivery only. No dine-in, table booking, events, travel or unrelated verticals.

## Executive decision

Do not broaden feature scope until verification, authorization, money safety and operational recovery are proven. Preserve the modular monolith. PostgreSQL remains the durable system of record for orders, money, inventory, approvals and evidence; Redis is coordination/cache, not sole durable evidence.

The GitHub connector can inspect and mutate repository files/metadata, but it cannot run local pnpm commands or Android/iOS device tests. Record these as pending external verification rather than claiming success.

## Current evidence and known limitations

- GitHub Actions run for the 2026-11-04 plan commit `64adab8da4ad3d677c6d28ba0eac02337d1f8e79` failed in roughly three seconds.
- The `gate (24)` job had no runner assignment/steps in the Jobs API; Docker, PostgreSQL/Redis integration and Expo Android matrix jobs were skipped because they depend on gate. This is consistent with issue #54's runner-provisioning evidence; it does not establish a test failure or a pass.
- `master` workflow couples `integration` and `docker` to `gate`; the Android SDK58 matrix also depends on `gate`. Draft PR #123 removes the gate dependency for integration/Docker and adds an aggregate result. Its current head is `2a35c58e55117984eeb4a9bfb9c2994ec707f78b`; latest run `41786167775` failed for gate, integration, Docker and aggregate without step records. It is not merged or verified.
- `docs/IMPLEMENTATION_STATUS.md` reports last updated 2026-10-20. Treat its claims as historical until reconciled against current code, tests and builds.
- Current open PR inventory includes rider PRs #74, #76–#80 and #91 as well as partner, CI, security and infrastructure PRs. Re-fetch current PR metadata and compare every head to master before action.
- Current CI workflow contains SDK58 checks and nine Android workspaces, but workflow definitions are not proof that app manifests/native projects are compatible or device workflows pass.

## Execution rules

1. Source code and current PR diffs outrank stale docs and historical roadmap claims.
2. Separate verified fact, inference and unknown in every review.
3. Every task must include exact branch/commit SHA, changed paths, tests executed, test result, CI URL and residual risks.
4. No merge on mergeability alone. Require current-head green relevant CI, reviewed diff, no unresolved blocking review, migration/rollback review and device evidence where applicable.
5. Do not weaken `pnpm install --frozen-lockfile`, test coverage, authorization or feature-flag defaults to force a green build.
6. Never state local tests or physical-device checks ran unless execution evidence is supplied.
7. Keep production payouts, SMS OTP traffic, rider dispatch eligibility rollout and private photo proof disabled until their own gates pass.

## Gate 0 — Restore trustworthy verification

### 0.1 Diagnose Actions runner allocation
Owner: repository owner / DevOps. Track under issue #54.
- Inspect Repository Settings → Actions → General; permitted actions and workflow permissions.
- Check account/organization Actions policy, hosted runner availability, billing/spending limits and concurrency.
- Inspect GitHub UI annotations for failed jobs.
- Run a minimal diagnostic workflow after settings are verified, then re-run full CI on an exact current commit SHA.
- Do not interpret `runner_id=0` or empty steps as source-code pass/fail.

### 0.2 Decouple diagnostic jobs
Owner: DevOps.
- Consider allowing integration and Docker diagnostics to run independently of the monorepo quality gate, while retaining an overall required gate that fails if any required job fails.
- Preserve frozen-lockfile behavior in every normal CI path.
- Use explicit job-level permissions, timeouts, concurrency and artifact retention.
- Independent jobs must not become merge bypasses; branch protection/required checks must require every relevant result.
- Add a workflow-level smoke path that reports runner assignment and step execution clearly.

### 0.3 Clean-checkout reproducibility
- Clean checkout; frozen install; workspace discovery; test catalog; TypeScript; lint; package tests; `pnpm verify`.
- Independently run PostgreSQL/Redis integration, demo E2E, WebSocket smoke and Docker build.
- Capture exact command, SHA, runner, logs and artifacts.

### 0.4 Expo SDK 58 migration
Track under issue #92 and PRs #91/#108.
- Inventory all nine workspaces: Expo, React, React Native, Metro overrides, native project status, architecture flags and native module versions.
- Resolve supported New Architecture behavior before assuming SDK 55+ compatibility.
- Verify SDK dependency alignment and lockfile from a clean install.
- Build Android for all nine apps; build iOS in macOS/EAS.
- Test buyer maps/location/voice/notifications/payment; rider background GPS/task manager/notifications/secure storage; picker camera; partner audio/push; admin/manager/support/supplier startup/auth/navigation.
- Keep migration draft until all nine current-head checks pass.

**Gate 0 exit:** reproducible frozen install, full quality gate, PostgreSQL/Redis integration, E2E, WebSocket smoke, Docker and affected native builds. CI runner diagnosis can continue independently, but merge remains blocked without required checks.

## Gate 1 — Authorization baseline and security

### 1.1 Route × role × resource × tenant matrix
Issues #25 and #32.
- Generate from mounted routes, route-specific guards and access helpers, not docs alone.
- Include buyer ownership, rider assignment, active staff mapping, partner/store boundaries, lifecycle rules, ops and finance provisioning.
- Verify no client path can grant privileged roles.
- Add deny-case tests: cross-buyer, cross-rider, cross-store, inactive/unlinked staff, wrong lifecycle role, support refund without eligible case, inventory cross-store and generic status mutation.
- Reconcile AUTHORIZATION.md, API and OpenAPI with live implementation only after tests establish behavior.

### 1.2 Existing WebSocket entitlement revocation
Issue #53 — source implementation is already present on current `master`; do not duplicate it.
- `apps/backend/ws-gateway/src/authorization.ts` rechecks the exact Redis session, revocation state, current database role/deletion state, active staff assignment and partner store ownership.
- `apps/backend/ws-gateway/src/gateway.ts` periodically reauthorizes sockets (default 3-second interval, 1.5-second authorization timeout), removes revoked sockets from fan-out before closing them, and fails closed on authorization errors.
- `apps/backend/ws-gateway/src/entitlements.integration.test.ts` uses real PostgreSQL + Redis fixtures and covers staff deactivation, assignment deletion/role/store change, partner ownership removal, database role change, account deletion, session deletion and session-family revocation, including reconnect denial.
- Remaining gate: run this suite through the integration job on current master; add/confirm measured revocation latency (target bounded by polling interval + auth timeout, nominally ≤4.5s under healthy dependencies), and verify cross-store event isolation on the current source SHA.
- Keep issue #53 open until exact-head CI provides executed integration evidence. The implementation is present; verification is not yet established.

### 1.3 Payout beneficiary binding
Issue #31.
- Persist verified/active/revoked beneficiary mappings bound to payee ID and type.
- Derive payout destination from server-side settlement and beneficiary; reject client-supplied provider fund-account ID as authoritative.
- Add account-change verification, review and audit.
- Negative tests: other payee, missing, unverified, inactive, revoked and changed destination.
- Production payouts remain disabled until Razorpay sandbox/reconciliation and independent review pass.

### 1.4 Rider eligibility and rider identity evidence
Issue #98 and current rider KYC/privacy issues; PR #78 is a lifecycle scaffold, not proof of runtime gating.
- Legal/Ops must approve minimum review policy, reviewer roles, retention, appeal/correction and audit before collecting new data.
- Keep statutory worker registration separate from Faltu review; do not collect raw Aadhaar by default.
- Do not use public catalog image upload/retrieval for KYC evidence; use private object storage, scoped ACL, retention/deletion and audit.
- Persist approved state and enforce one server policy at availability, candidate selection, offer generation, acceptance, direct assignment and alternate dispatch.
- Explicitly reconcile existing riders; never infer approval from role, seed presence or prior deliveries.
- Protect active deliveries and already-on-shift riders with staged backfill/rollback; do not blindly fail closed before migration.
- Test unreviewed/rejected/suspended/expired/approved riders and active assignments in PostgreSQL.

### 1.5 Delivery proof privacy and durability
PRs #104 and #77.
- Inspect latest branch diff and rebase before implementation.
- Persist proof-to-order/photo association durably in PostgreSQL or provide a robust order-scoped resolver; Redis-only metadata must not be required for recovery.
- Verify verified proof row, same order, buyer owner, currently assigned rider and authorized ops access.
- Public image route must deny private/legacy proof content; authenticated path must use private no-store and nosniff.
- Test Redis metadata loss, cache behavior, CDN purge/invalidation, malformed MIME/signature, cross-order and flag-off.
- Keep photo proof disabled until buyer tracking and rider capture/preview/retry/restart device tests pass.

**Gate 1 exit:** complete route matrix and deny tests, WS revocation SLA, beneficiary-bound payout, approved rider policy + safe migration, durable private evidence. Production money/PII paths remain disabled until sign-off.

## Gate 2 — Backend reliability

### 2.1 Partner webhook outbox
PR #113 and issue #121.
- Preserve at-least-once delivery semantics. Exactly-once external HTTP delivery is not guaranteed.
- Ensure a worker owns a fresh valid lease immediately before POST.
- Bound batch/concurrency so lease duration covers worst-case processing; renew per row if needed.
- Remove expired worker-lock windows or prove coordination TTL exceeds bounded execution.
- Make failure streak and success reset deterministic and atomic per webhook.
- Use real PostgreSQL multi-worker tests with sender delayed beyond old lease; verify only one active POST per delivery.
- Test concurrent failures across different rows, threshold disable, restart, crash after receiver accepts, retry and receiver dedupe on stable delivery ID.
- No production webhook enablement until integration CI passes.

### 2.2 Payments, refunds, COD, inventory and dispatch
- Verify idempotency keys, amount/currency integer-paise handling, late payment, webhook replay, captured-amount mismatch, refund lifecycle and reconciliation.
- Verify stock reservation, release, oversell prevention, substitution and quantity reconciliation.
- Verify COD collection, failed delivery, return and ledger balancing without duplicate entries.
- Verify dispatch offer expiry, CAS ownership, reassignment, offline rider recovery, stuck-order watchdog and active-assignment safety.
- PostgreSQL tests are mandatory for transaction, locking and concurrency claims; mocks are not sufficient.

### 2.3 OTP/SMS spend and abuse
Issue #97; coordinate PR #96.
- Document provider pricing, accepted-send semantics, receipts, throughput, retries, signatures and outage behavior.
- Atomic distributed caps by phone, IP, global hourly and daily/monthly volume/spend.
- Fail closed before issuing usable challenge if limiter/budget config is invalid or unavailable.
- Provider kill switch/circuit breaker, safe response codes, metrics/alerts without PII or OTP secrets.
- Test concurrent bursts, expiry boundaries, Redis outage, timeout/429/5xx, duplicate requests and legitimate bursts.
- Verify staging real-phone delivery receipts before production SMS.

**Gate 2 exit:** PostgreSQL concurrency and failure recovery tests pass for money, stock, dispatch, webhook and notifications; provider spend/abuse controls are configured and tested.

## Gate 3 — Operational workflow completeness

### 3.1 Restaurant partner (PRs #110–#112)
- Staff roster vs login/invite, role ceilings, store ownership and admin-only privileged actions.
- Menu availability, out-of-stock (86), accept/reject reason, prep delay, feedback, complaint and order history.
- Push token registration, rotation, foreground/background, force-stop, retry, network loss and logout/account switch.
- Settlement statements self-scoped to payee, amount in paisa, stale exports and legacy unknown counts.
- `PAYOUT_CREATED` is not paid; only provider-confirmed SUCCESS is paid.
- Test physical Android for relevant native behavior.

### 3.2 Grocery picker and dark store
- Store/task isolation and assignment ownership.
- Pick list, scan and typed fallback; wrong, missing, damaged, expired goods; substitutions and reason codes.
- Pack checklist, quantity reconciliation, pickup handover code expiry and one-time redemption.
- Separate on-hand, reserved and sellable stock; audit all adjustments.
- Verify role restrictions, offline/restart and weak-network states.

### 3.3 Rider operations (PRs #74, #76–#80 and issue #71)
- Food and grocery delivery E2E, offer expiry/reassignment, offline, process death, COD, failed delivery and return.
- GPS freshness, background permission loss, battery/data/memory/frame time and recovery.
- Masked contact only with provider-backed authorized relay; never expose raw buyer phone.
- Hindi error/recovery/accessibility copy. Bhojpuri/Maithili terms require native-speaker review.
- Fare/earning calculation must be an approved versioned rate card; reject placeholder accrual values.
- Shifts/attendance are distinct from online availability.
- Rider KYC and eligibility gate must satisfy Gate 1.

**Gate 3 exit:** restaurant and grocery operations complete and recover critical journeys with least-privilege and real-device evidence.

## Gate 4 — Buyer/device acceptance and project truth

- Reconcile `docs/IMPLEMENTATION_STATUS.md` to source, mounted routes, automated tests, builds and actual operational state. Label complete/partial/prototype/not built with evidence and date.
- Buyer food + grocery: quote/server amount agreement, cart replacement confirmation, stock loss/substitution, payment timeout, cancellation, tracking, support, partial refund and refund delay.
- All apps: loading, empty, error, offline, stale data, retry, denied permissions, accessibility and font scaling.
- Use low-end Android and constrained network; capture startup, frame time, memory, GPS and network measurements.
- Physical device acceptance on exact PR head SHA; emulator/screenshots do not prove provider delivery/GPS/background behavior.

**Gate 4 exit:** exact-head app builds and buyer→partner/picker→dispatch→rider→delivery/refund journeys pass on relevant devices.

## Gate 5 — Production operational readiness and Bihar pilot

Before pilot: backup/restore drill, migration/rollback rehearsal, secret rotation, least-privilege credentials, queue replay/recovery, worker restart, idempotency runbooks, monitoring/alerts, named incident owner, support coverage, escalation and emergency kill switches.

Pilot: limit geography, merchants, rider cohort and daily order volume. Measure food and grocery separately: order success, fill rate, partner acceptance/prep, rider utilization, cancellations/refunds, support contacts/order, contribution margin/order and infrastructure cost/order.

Contribution margin must include discounts, delivery incentives, payment fees, packaging, refunds, support and attributable infrastructure. Define numerical launch/rollback thresholds from measured baseline before opening the cohort; do not invent them in this plan.

## PR disposition rules

- #113 remains draft until PostgreSQL lease/failure-streak race tests pass.
- #104 remains blocked until rebase/current diff, durable proof recovery, CDN/cache policy and device test.
- #108, #105, #106, #107 remain unmerged until exact-head clean-checkout CI evidence; keep frozen lockfile.
- #110–#112 remain draft until CI and relevant Android workflows pass.
- #74/#76–#80/#78 remain draft until rider privacy, eligibility, rate-card and device criteria are met.
- #91 is not a substitute for SDK58 migration; reconcile with #92 and #108.
- #114–#119 are audit/cleanup groundwork; do not merge solely because docs are ready or branch metadata once said mergeable.
- Every PR must be compared to current master; stale/diverged branches require rebase and full re-review.

## Non-goals and architecture guardrails

- No dine-in, table booking, events, travel or unrelated verticals.
- No microservice split without measured scaling/ownership need.
- No speculative Flink/Temporal deployment.
- No best-effort Redis counters as audited billing evidence.
- No AI recommendations before reliable catalog/order data.
- No broad UI redesign before workflow correctness.
- No KYC collection without approved purpose, provider, reviewer, access controls and retention.
- No production payouts, SMS OTP or private-proof activation without release gates.

## Required evidence on every task/PR

Goal and source evidence; in/out of scope; current base and exact head SHA; changed paths; tenant/security/money impact; migration/backfill/rollback; loading/empty/error/offline/retry; exact commands and raw test result; CI run URL and job outcome; Android/iOS/device proof where applicable; feature flag default; metrics/alerts/runbook; fact/inference/unknown; residual risk.

## Immediate execution order

1. Confirm CI runner/policy diagnosis via issue #54 and decouple independent diagnostic jobs without making them merge bypasses.
2. Reconcile SDK58 migration issue #92, PR #91 and #108 with all nine actual apps; maintain frozen lockfile.
3. Complete route-role matrix and WebSocket revocation (#25/#32/#53).
4. Implement payout beneficiary binding (#31).
5. Approve rider eligibility and privacy policy before completing runtime gates (#98 and rider KYC/privacy issues).
6. Repair durable private delivery-proof recovery (#104/#77).
7. Correct webhook lease/failure concurrency (#113/#121).
8. Complete SMS provider spend controls (#97).
9. Verify partner, picker, dark-store, rider and buyer E2E paths using current PR heads.
10. Reconcile implementation status, production operations readiness and Bihar pilot economics.

**Release rule:** source diff is implementation evidence; passing CI is automated verification; real-device acceptance is separate evidence. All required evidence must refer to the exact same commit SHA. No production enablement on partial evidence.

---

## Execution update — 2026-11-04 (repository re-check)

This addendum supersedes any earlier point-in-time SHA/run references above where they differ.

### Current repository baseline
- Current default branch: `master`, SHA `562fadb374861f697f0d5318769224cd50454363` at the time of this check.
- Current PR #123 head: `6f5eb815d2b798f545569b17106252a2ffa1d12c`; one commit ahead and zero behind this master at the time of its last comparison; workflow-only change in `.github/workflows/ci.yml`.
- CI run [41786291464](https://github.com/mbaliram00-wq/faltu-project/actions/runs/41786291464) attempt 1 and attempt 2 both fail before step execution. Attempt 2 job API shows `runner_id=0`, empty runner name and `steps=[]` for gate, integration, Docker and aggregate. Job log downloads return `BlobNotFound`. This is not source test evidence.
- Repository owner must inspect Actions settings, account/organization policy, hosted-runner entitlement/availability, billing/spending cap, concurrency and UI annotations. The connector could not access Actions permissions; branch protection endpoint returned 403; rulesets endpoint reports feature unavailable on this repository plan. Do not claim required checks are enforced.

### Current PR-base hygiene
- PR #113 (webhook leasing) is **2 commits ahead / 7 behind** current master at this check, not current-base-ready. Keep draft; do not force-push/merge. Its observed 45s lease + batch size 50 + 8s sequential sends (up to 400s HTTP-only) and 15s Redis worker lock remain unsafe. Its failure counter read/absolute-write can lose increments. Unit mock does not establish PostgreSQL concurrency. Issue #121 is the acceptance owner.
- PRs #114–#119 were opened against an older master SHA `2d91edca5577db9f40a3914d9ff44b25ba86872e`; they must be rebased and re-reviewed. Metadata `mergeable=true` is not acceptance.
- PRs #104–#108, #110–#112 and rider PRs #74/#76–#80/#91 also have to be compared to the current master before review/merge; old base SHAs appear in their metadata. PR #104 remains a security gate, not an automatic merge.

### Confirmed source status
- WebSocket reauthorization is already implemented on master in the WS gateway. Keep issue #53 open until the integration suite has actually executed on an exact SHA, including revocation latency and cross-store isolation.
- Payout service rejects request-supplied Razorpay fund-account ID before creating payout/provider call. Verified beneficiary registry and lifecycle are still absent; keep #31 open and live payout disabled.
- Rider eligibility is not persisted/enforced; #98 remains a P0 policy + schema + rollout gate. Do not collect raw Aadhaar by default or infer eligibility from rider role.
- Webhook lease/failure counter correction remains a design + DB concurrency task (#121); production outbound webhook delivery stays disabled until verified.

### Immediate continuation
1. Repository owner clears Actions runner/policy issue and supplies a successful minimal workflow run. Then rerun PR #123 and all current-base PR gates.
2. Rebase current-base PRs one at a time; for each inspect entire diff, migrations, feature-flag defaults, workflow outcomes and rollback. No bulk merge.
3. Webhook redesign must renew/validate each row lease immediately before POST (or use a bounded claim design with a proven upper bound); align coordination so it cannot lapse mid-work; define serializable/atomic per-webhook failure-streak semantics; add real PostgreSQL two-worker + delayed sender + concurrent failures tests. Rebase #113 before making any edit.
4. Continue security priority: auth matrix (#25/#32), payout beneficiary (#31), rider policy/eligibility (#98), and private proof durability (#104/#77).

### Tool boundary
The GitHub connector can inspect/change GitHub metadata and files but cannot run local `pnpm`, Prisma migration validation, Docker, iOS/Android builds or physical-device tests. These remain unverified until CI or a local/device runner supplies exact-SHA evidence.


---

## Execution update — 2026-11-05 (GitHub connector re-check)

### Baseline and CI
- Default branch `master` is at `5490edae577d51c457a935b0632a4563fd7ddb2c` (2026-11-05 01:21:44Z).
- PRs #130, #133, #134 and #136 are merged; their diffs contain the dispatch order-store check, catalog report role allowlist + persisted manager assignment check, compliance global-report restriction, and cumulative/crash-safe supplier receipt flow respectively. Do not duplicate those changes.
- Latest master CI run is [41947997028](https://github.com/mbaliram00-wq/faltu-project/actions/runs/41947997028). Gate, integration, Docker and aggregate jobs conclude failure; step arrays are empty and log downloads return `BlobNotFound`. This is evidence of unavailable job execution/logs, not a source-code test failure or pass.
- Branch `master` reports `protected=false` and protection `enabled=false`; required status checks are off. This is a verified release governance gap. Enable protection and require the quality gate, integration, Docker, and relevant native matrix checks after runner provisioning is restored.
- Repository owner must inspect Actions settings, hosted runner availability/entitlement, billing/spending controls and UI annotations (issue #54).

### Webhook issue #121 — source confirmed still unsafe
On current master:
- `WEBHOOK_WORKER_BATCH=50`, `WEBHOOK_DELIVERY_LEASE_MS=45_000`, `WEBHOOK_HTTP_TIMEOUT_MS=8_000`.
- `processWebhookDeliveries` claims all due rows with a single 45s lease and sends them sequentially. Fifty timeout-only deliveries can exceed 400 seconds; each row is not renewed/rechecked immediately before POST.
- `apps/backend/monolith/src/server.ts` additionally acquires a Redis worker lock with 15s TTL, which may expire while the batch is still sending.
- Failure handling loads one webhook snapshot then writes absolute `failureCount + 1`; concurrent deliveries can lose increments. Success resets to zero separately, without a defined serialized ordering against concurrent failures.
- Existing `packages/modules/webhooks/src/webhooks.test.ts` uses in-memory maps/mocks; it does not validate PostgreSQL `FOR UPDATE SKIP LOCKED`, lease renewal or multi-worker races.
- Existing behavior documents at-least-once delivery. Preserve stable `X-Faltu-Delivery-Id`; exactly-once external POST cannot be promised.

### Isolated implementation branch
- Created `fix/webhook-outbox-lease-safety-2026-11-05` from exact master SHA `5490edae577d51c457a935b0632a4563fd7ddb2c`.
- This branch is intentionally not merged. A safe code implementation requires a proper DB-backed per-row lease renewal/fresh ownership check immediately before POST, plus serialized per-webhook success/failure state transitions. It also needs real PostgreSQL two-worker delayed-sender and concurrent-failure tests.
- The connected GitHub API cannot execute pnpm, provision PostgreSQL/Redis, run migrations or inspect actual database concurrency. No claim of verification is made. Do not replace these mandatory tests with more in-memory mocks.

### Next actions
1. Repository owner restores runner execution and configures branch protection/required checks (issue #54).
2. Continue implementation on the isolated webhook branch with transaction/lease protocol and PostgreSQL-backed integration fixture; keep #121 open.
3. Re-run CI on the exact PR head and attach real DB concurrency evidence. Keep the PR draft until all required checks pass.
4. Keep production webhook enablement blocked until this release gate passes.
