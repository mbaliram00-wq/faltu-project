# Faltu — Refined Engineering Execution Plan

**Audit date:** 2026-11-04  
**Repository:** https://github.com/mbaliram00-wq/faltu-project  
**Baseline:** `master` at `2d91edca5577db9f40a3914d9ff44b25ba86872e`  
**Scope:** Bihar-first grocery/quick commerce and restaurant delivery only. No dine-in, table booking, events, travel or unrelated verticals.

## Executive decision

Faltu has meaningful implemented order, payment, inventory, dispatch, partner, rider, buyer, support and operational functionality. It is not release-ready based on the evidence inspected: several critical security/financial issues remain open, key PRs are not independently verified, and GitHub Actions has repeatedly failed before runner allocation.

Do not add broad new features until executable verification is restored and P0 security/financial controls are addressed. Preserve the modular monolith. PostgreSQL is the system of record for money, orders, inventory and durable evidence. Redis is a cache/coordination layer; it must not be the sole association store for critical delivery evidence or approvals.

## Verified repository snapshot

- Default branch is `master`; GitHub repository access is available.
- Current master head: `2d91edca5577db9f40a3914d9ff44b25ba86872e`.
- The inspected open-PR set includes 16 PRs (#104–#119 with gaps); counts below describe this set, not necessarily every repository PR.
- Of those 16, 14 were reported mergeable and #105 non-mergeable at inspection. Mergeability is not test success.
- Combined status queries for the inspected PR heads returned no status contexts through the connector. Do not interpret empty status data as passing checks.
- The CI workflow defines quality gate, PostgreSQL/Redis integration, Docker and conditional Expo SDK 58 Android jobs.
- Recent repository evidence reports `gate (24)` failures with `runner_id=0`, no recorded steps and downstream jobs skipped. This is runner/startup failure, not proof of application test failure or success.
- Previous implementation-roadmap and Swiggy recommendations documents are explicitly marked historical/superseded. Use code and current `docs/IMPLEMENTATION_STATUS.md` as truth; reconcile stale status documents rather than reopening historical tasks.

## P0 — Security and money release blockers

### 1. Rider eligibility — issue #98
Current issue evidence: dispatch availability and offer acceptance check the rider role but do not read a persisted reviewed eligibility/approval state. PR #78 provides a policy-neutral lifecycle scaffold, not a persisted runtime gate.

Actions:
- Obtain Legal/Operations approval for minimum rider eligibility policy and reviewer authority.
- Separate government worker registration from Faltu's own review process.
- Design durable application/approval records, audit history, reason codes, correction/appeal and retention.
- Do not collect raw Aadhaar by default.
- Reconcile existing riders explicitly; no automatic mass-approval or mass-blocking.
- Protect active assignments during gradual rollout.
- Enforce one server-side policy at availability, offer generation, acceptance, direct assignment and alternate dispatch paths.
- Test unreviewed/rejected/suspended/approved applicants, existing riders, active assignments and rollback in isolated PostgreSQL.

Release: no rider can gain new dispatch eligibility without durable authorization, but existing deliveries must not be stranded.

### 2. Payout beneficiary binding — issue #31
Issue evidence says `POST /payouts/payout` accepts caller-controlled `accountSnapshot` containing a Razorpay fund-account ID. Admin authorization and settlement/payee matching do not establish destination ownership.

Actions:
- Persist server-managed beneficiary records bound to `payeeId + payeeType`.
- Derive settlement and payout destination server-side.
- Reject caller-supplied destination overrides.
- Include verified/active/revoked states, account-change review and audit.
- Test cross-payee, unverified, inactive, changed and missing beneficiary cases.
- Keep live payouts disabled until Razorpay sandbox reconciliation and review pass.

### 3. Authorization and WebSocket entitlement revocation — issues #25, #32, #53
Actions:
- Generate mounted-route × role × resource × tenant-scope authorization matrix.
- Include buyer ownership, active staff assignment, partner/store boundaries, rider assignment and lifecycle constraints.
- Document trusted provisioning of ops/finance roles; clients cannot grant roles.
- Implement durable server-authoritative entitlement revocation for existing WebSocket connections and future handshakes.
- Revoke on staff deactivation, unlink, deletion, role change, store move, partner ownership change and logout/session-family revocation.
- A one-shot best-effort Pub/Sub message without recovery is insufficient.
- Test connected sockets after revocation, reconnect denial, cross-store access and entitlement-state outage.

### 4. Private delivery proof evidence — PR #104
PR source review identified a recovery gap: new private image metadata is Redis-only, while the missing-metadata fallback searches only legacy `/images/:id` records. Newly uploaded proof can become unreadable after Redis-key loss even though the proof row has an order-scoped URL. The PR also has a reported 48-commit divergence from master.

Actions:
- Rebase onto current master; inspect changed-file list for unrelated changes.
- Persist the proof-photo/order association durably in PostgreSQL or make the private read resolver recover from the order-scoped proof URL.
- Add Redis-metadata-loss test: owner/assigned rider/ops can read verified evidence; public image route still denies.
- Preserve strict image validation, order ownership, role checks, `private, no-store`, `nosniff` and OTP-hash omission.
- Purge cached legacy public proof objects from CDN/cache before origin-side denial rollout.
- Keep `photo_delivery_proof` OFF until Android capture, retry, restart and buyer tracking are tested.

## P1 — Reliability and CI blockers

### 5. Restore executable verification first
- Diagnose GitHub Actions runner assignment, repository Actions availability, plan/billing, permissions and service status.
- Preserve frozen lockfile behavior. Never hide dependency drift with `--no-frozen-lockfile` in normal CI.
- Reproduce restaurant-mobile Expo audio type issue in clean checkout. PR #108 removes an ambient `declare module 'expo'` shim block; it is plausible but must be verified against exact PR head and clean install.
- Reconcile PR #105 frozen-lockfile change; it is currently reported non-mergeable.
- Verify PR #107 workspace discovery includes every direct app and backend workspace.
- Verify PR #106 buyer TSX UI tests are actually discovered and run in CI.
- Require successful full gate, integration, Docker and affected Android jobs before merging.

### 6. Partner webhook outbox — PR #113 / issue #121
Inspected code and review identify two substantive concurrency defects:
- Up to 50 rows are claimed at once with a 45-second lease, but processed sequentially with up to 8 seconds per HTTP request. HTTP-only worst-case batch time is 400 seconds.
- Monolith Redis worker lock TTL is 15 seconds, shorter than the lease and batch processing window.
- Lease token fences database acknowledgement but cannot stop a stale worker from creating a duplicate external HTTP POST.
- Failure counts use read + absolute write; concurrent failing deliveries for one webhook can lose increments.
- Current unit fake uses an in-memory map, not PostgreSQL transaction semantics.

Actions:
- Make row ownership fresh immediately before external POST; choose a proven bounded concurrency/claim strategy, smaller batches or per-row lease renewal.
- Align distributed worker coordination with real maximum runtime, or rely on database claims with explicit limits.
- Define deterministic concurrent failure-streak and success-reset semantics; use atomic updates/locking as appropriate.
- Add PostgreSQL-backed multi-worker delayed-sender test that exceeds old 45s lease and proves no simultaneous send.
- Add concurrent-failure test across different deliveries for one webhook and verify five-failure disable semantics.
- Preserve at-least-once contract and receiver dedupe header `X-Faltu-Delivery-Id`.
- Validate migration on clean DB, upgrade DB and rollback/recovery.

Keep PR #113 draft; no merge or production webhook enablement until these tests pass.

### 7. OTP provider spend/abuse protection — issue #97
Issue evidence reports per-phone controls but a hard-coded global hourly demo ceiling of 200, not a provider-backed rupee budget.

Actions:
- Select SMS provider and document price, throughput, delivery receipts, retry, auth/signature and outage behavior.
- Configure atomic distributed limits per phone, IP, global/hour and daily/monthly volume/spend.
- Validate production config at startup; add kill switch/circuit breaker.
- Fail closed before issuing usable OTP when budget/limiter unavailable.
- Add provider timeout/429/5xx, Redis outage, concurrent burst and spend-cap tests.
- Perform real-phone staging delivery and verify receipts before enabling production OTP traffic.

## P2 — Workflow completeness

### 8. Restaurant partner
PR #112 source review was positive for least-privilege staff roster semantics, but integration/device tests remain missing. PR #111 finance and #110 push token lifecycle remain unverified.

Actions:
- Verify order push delivery under foreground/background/force-stop, OS token rotation and weak network.
- Verify partner and manager ownership, kitchen-only staff creation, admin-only role assignment/reactivation and roster/login distinction.
- Verify menu availability, item 86, preparation, reject reason, delay, feedback, complaint and order history.
- Verify statement subject/payee scoping, unknown legacy order counts, payout states and stale export labels.
- Never call `PAYOUT_CREATED` "Paid"; only provider-confirmed SUCCESS is paid.
- Verify on real Android; keep drafts until all gates pass.

### 9. Grocery store/picker
- Verify task ownership and store isolation.
- Picking list, barcode scan and typed fallback.
- Wrong item, shortage, damaged/expired goods, substitution and partial fulfillment reason codes.
- Packing checklist and quantity reconciliation.
- Pickup handover code expiry, one-time redemption and rider assignment.
- Inventory adjustment/reconciliation; differentiate on-hand, reserved and sellable stock.
- Use feature flags for unverified scan/attendance capabilities.

### 10. Rider and buyer E2E
- Exercise full food and grocery path from buyer → partner/picker → dispatch → rider → delivery.
- Include offer expiry, reassignment, offline, app process death, COD, failed delivery, return and refund.
- Preserve verified delivery proof as the only terminal delivery path where proof policy applies.
- No raw buyer phone exposure; masked calls need a provider-backed authorized design.
- Validate GPS freshness, permission loss, background execution, battery and data usage.
- Buyer must recover gracefully from payment timeout, stock loss, substitutions, cancellation and refund delay.

### 11. Role surfaces and UI quality — issues #26 and #59
- Mark each mobile/web app functional, partial or shell based on actual code, tests and builds.
- Replace shallow boot/tab tests with critical workflow tests.
- Audit loading, empty, error, offline, stale data, retry, permission denial, accessibility and font scaling.
- Use low-end Android and small-screen tests.
- Separate public Swiggy facts, design inferences and unknown internals. Never claim access to Swiggy private backend or copy proprietary code/branding.

## P3 — Differentiation after foundations

- Bihar-local restaurant/grocery search and vocabulary.
- Hindi and reviewed Bhojpuri/Maithili content (native-speaker-reviewed operational and safety terms).
- Voice-assisted ordering with item/cart confirmation before mutation.
- Low-network and low-end Android optimization.
- Local merchant onboarding and serviceability.
- Membership, ads, advanced recommendations and more payment rails only after repeat-order, margin and cost evidence justify them.

## PR disposition

- #113: keep draft; changes required for lease/batch concurrency and atomic failure semantics.
- #104: keep blocked; rebase, durable proof association, metadata-loss tests and CDN cache handling.
- #108: verify exact clean-checkout TypeScript result; GitHub CI currently cannot establish a pass.
- #112: source review positive; keep draft until CI and Android staff journeys pass.
- #111: verify Finance API scope, export behavior and Android.
- #110: verify FCM token lifecycle on device.
- #107: verify full workspace discovery and root gate.
- #106: verify TSX suite executes in root/CI gate.
- #105: reconcile branch divergence and frozen lockfile correctness.
- #119: infra/docs cleanup source reviewed; validate Compose, tests and deployment references.
- #114–#118 and #115–#117: useful audit/cleanup groundwork, but merge only after clean current-base review, no overlap, and required checks.

No PR should be merged solely because GitHub reports mergeable.

## Sequencing and release gates

### Gate 0 — CI and build reproducibility
Owner: engineering/DevOps.
Exit: clean frozen install; reproducible full verify; Postgres/Redis integration; demo E2E; Docker; affected Android builds.

### Gate 1 — P0 security and finance
Owner: backend/security/finance + Legal/Ops policy approval.
Exit: authorization matrix, WebSocket revocation, rider eligibility policy and safe migration, beneficiary-bound payout, durable proof evidence, negative integration tests.

### Gate 2 — P1 reliability
Owner: backend/QA.
Exit: PostgreSQL concurrency tests for webhook, reservation, payment, refund, COD, dispatch and notification recovery.

### Gate 3 — operations readiness
Owner: partner/store/rider product and QA.
Exit: restaurant and grocery end-to-end journeys, staff boundaries, settlement reconciliation, pickup handover and operational recovery.

### Gate 4 — buyer and device acceptance
Owner: mobile/UX/QA.
Exit: buyer checkout and tracking; rider GPS/proof; partner push; picker fulfillment; Android low-network/low-end/accessibility validation.

### Gate 5 — gradual Bihar pilot
Owner: product/operations.
Exit: limited geography/store cohort, measured delivery reliability, cancellation/refund rates, fill rate, partner acceptance/prep time, rider utilization, contribution margin/order, support contacts/order and infrastructure cost/order. Feature flags and rollback must be ready.

## Non-goals and architecture guardrails

- No dine-in, table booking, events, travel or unrelated verticals.
- No microservice split without measured scaling/ownership need.
- No speculative Flink/Temporal deployment.
- Do not use best-effort Redis ads counters as audited billing evidence.
- No premature AI features before reliable catalog/order data.
- No broad UI redesign before workflow correctness.
- No KYC collection absent approved purpose, provider, reviewer and retention policy.
- Do not enable production payouts, OTP SMS, photo proof or other external-money/PII paths based on UI presence alone.

## Required PR template

Every change must include: goal; source evidence; in-scope/out-of-scope paths; threat/tenant/money impact; migration and rollback; loading/empty/error/offline/retry behavior; exact tests and commands; CI run URL and exact head SHA; Android device/build evidence when applicable; rollout flag/default; logs/metrics/alerts; remaining risks. Separate verified fact, inference and unknown. No claim of tests or device verification without recorded execution.

## Next execution order

1. Restore GitHub Actions runner and clean-checkout verification.
2. Reconcile PR #108 type issue and PR #105 frozen lockfile.
3. Fix P0 #31 payout beneficiary binding and #53 WebSocket revocation alongside complete route authorization matrix.
4. Design/approve rider eligibility (issue #98), not a blind runtime gate.
5. Fix #104 durable private-proof recovery.
6. Correct #113 webhook leases/failure counter concurrency with PostgreSQL tests.
7. Complete #97 OTP provider cost/abuse controls before production SMS.
8. Verify partner PRs #110–#112 on CI and Android.
9. Complete grocery/rider/buyer full journeys and pilot metrics.
10. Only then prioritize Bihar-specific differentiators.

**Release rule:** a source diff is implementation evidence, a passing CI run is automated verification, and physical-device acceptance is separate evidence. All three are required where applicable.
