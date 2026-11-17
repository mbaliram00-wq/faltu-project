# Faltu architecture review — 2026-11-16 (fourth pass)

**Reviewed ref:** `master`  
**Reviewed SHA:** `821450aee4172e3632481516a6185d3270388ef6`  
**Repository visibility:** private  
**Review type:** current GitHub source, workflow/job metadata, merged PRs, issues and selected tests  
**Execution limitation:** no local checkout, package installation, test/build, migration, staging/production request or physical-device test was run.

## Executive assessment

Keep the Express modular monolith and separate WebSocket gateway. PostgreSQL/Prisma remains the durable business store; Redis is cache/coordination; event streaming remains optional. Do not migrate to microservices or add new infrastructure as a substitute for resolving correctness and release gates.

The current master now includes several meaningful hardening changes merged on 2026-11-16:
- PR #249 corrects supplier-mobile side effects that had been placed in `useMemo`, adds effect cancellation on the authenticated store lookup and adds formatting tests.
- PR #250 moves administrator-configured moderation regex evaluation to bounded worker threads and validates patterns before persistence.
- PR #251 stores stock-effect lines in the `StockOperation` journal and extends read-only terminal-hook validation.

These are source changes, not evidence of a production-safe release. On current master SHA `821450aee4172e3632481516a6185d3270388ef6`, the latest CI run [43868986721](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43868986721) and Mobile CI run [43868986480](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43868986480) failed before any job step. Raw Jobs API metadata reports `runner_id=0`, empty runner names and zero steps for all applicable jobs. No project test, typecheck, build, integration or Android build ran. `master.protected=false`.

## 1. Current repository state

- Private repository; connected identity has admin/maintain/push permission.
- Default branch `master`, current reviewed SHA `821450aee4172e3632481516a6185d3270388ef6`.
- Recursive tree: 3,056 entries, not truncated.
- CI workflow runs `pnpm verify`, guarded PostgreSQL/Redis integration and Docker builds; Mobile CI runs mobile typecheck/tests and native Android or Expo export for applicable apps.
- Branch protection is absent on `master`. Prior ruleset endpoint returned a plan limitation; keep the repository private and do not represent the human manual gate as machine enforcement.

## 2. Material changes since the prior review

| PR | Merged change | What it establishes | What it does not establish |
|---|---|---|---|
| #249 | Supplier mobile effects moved from `useMemo` to `useEffect`; stale profile/store lookups cancel; format helpers/tests added | Correct React effect semantics in source | Supplier-mobile typecheck, test run, UX/device verification |
| #250 | Admin regexes evaluated in short-lived worker threads with 100ms execution budget, 1s startup ceiling, 256-char pattern cap, 128 patterns/pass and four concurrent workers/process | Main event loop is no longer asked to execute administrator regex patterns directly; invalid/timeout/worker-error paths fail closed | Production regex-row audit, capacity/load profile, false-positive rate and exact-head tests |
| #251 | Stock journal stores merged `response.lines`; terminal reconciliation validates store, kind, committed status, request hash and effect quantities; partial returns use persisted selected item IDs | Better evidence for selected terminal grocery stock hooks; remains read-only | Open-order reservation reconciliation, add-item/substitution journal reconciliation, physical count or automatic recovery |

## 3. Current critical risks and controls

### P0 — CI execution and branch governance

Latest current master:
- CI [43868986721](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43868986721): `gate (24)`, integration, Docker and required aggregate failed with zero steps.
- Mobile CI [43868986480](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43868986480): all 18 mobile jobs failed with zero steps.

The raw job metadata shows no runner assigned (`runner_id=0`, no runner name, empty step arrays). This is evidence of workflow jobs not executing, not evidence that application tests failed or passed. The root cause remains unproven: owner must inspect Actions enablement/policy, account billing/spending limits, hosted-runner entitlement/availability, concurrency and job annotations. Issue [#54](https://github.com/mbaliram00-wq/faltu-project/issues/54) remains open.

`master.protected=false`. Continue the documented manual review / exact-SHA verification gate. Do not merge or deploy a change without evidence from real runner-backed checks. Do not make the repository public to obtain branch protection.

### P0 — Rider dispatch eligibility is role-based, not reviewed eligibility

Current dispatch route handlers gate rider location and availability by `user.role === 'rider'`; offer acceptance also uses rider role and assignment checks. The persisted schema and current issue [#98](https://github.com/mbaliram00-wq/faltu-project/issues/98) confirm no approved rider application/review model or runtime eligibility policy is in place.

This is a worker-safety and operational-readiness gap. Do not infer approval from OTP, role, seed status or historical deliveries. Do not collect raw Aadhaar by default. Legal/Operations must approve minimal eligibility fields, reviewer authority, retention, existing-rider reconciliation and active-assignment handling before adding the persisted gate. Then enforce the same server policy across availability, candidate generation, direct assignment, offer generation and offer acceptance. Do not abruptly strand active deliveries.

Related private evidence-storage gap: [#99](https://github.com/mbaliram00-wq/faltu-project/issues/99).

### P1 — Post-checkout add-items remains unsafe when enabled

Current safeguards:
- Code default `add_items_after_checkout.enabled=false`.
- Service fails closed when its flag provider is missing.
- Runtime flag evaluation now passes both PostgreSQL and Redis dependencies (PR #247 merged previously).

Remaining correctness issue [#229](https://github.com/mbaliram00-wq/faltu-project/issues/229):
- Route `POST /orders/:id/items` still does not require a caller request-scoped idempotency key.
- Service still uses fixed stock operation identity `${orderId}:ADD_ITEMS`.
- Inventory reserve, payment total increase and order-item append remain separate writes.
- A same-request retry can replay stock success and repeat downstream payment/order effects; a distinct request under the same fixed stock key can conflict.

Keep the flag effectively disabled in every environment until a durable buyer+order+request-key mutation record, payload conflict/replay semantics, request-specific stock operation keys and cross-boundary recovery exist. Add PostgreSQL concurrency/fault-injection tests after each side-effect boundary.

### P1 — Inventory reconciliation improved, but is still partial

PR #251 improves journal evidence substantially. Current `reconcileStore` remains a read-only selected-terminal-grocery-order scan. It:
- checks negative aggregate stock buckets;
- checks selected `CANCELLED`, `DELIVERED`, `RETURNED` terminal operation identities;
- validates known terminal operation metadata and persisted effect snapshots;
- flags old journal rows without snapshots as unverifiable;
- uses OrderEvent and ReturnRequest evidence to distinguish RTO release from customer-return restock and flags eventless ambiguous legacy returns.

It still does **not** compare SOFT/HARD quantities to all open-order demand, audit add-item and per-substitution effects, establish physical stock truth, or repair/replay missing hooks. Historical rows without effect snapshots are intentionally not guessed or backfilled.

Keep reconciliation read-only. Do not adjust production stock based on inferred order intent. Issue [#172](https://github.com/mbaliram00-wq/faltu-project/issues/172) remains open.

### P1 — Moderation regex capacity can turn load into policy BLOCKs

PR #250 protects the event loop, but its bounded admission strategy has a service-availability trade-off:
- Four regex workers are allowed per process.
- A fifth concurrent evaluation returns `overloaded` immediately; there is no bounded wait queue.
- Both blocklist and policy regex prefilters convert overload to a `BLOCK` reason `MODERATION_REGEX_CAPACITY`.
- `moderateText` persists the decision and creates a review.

A load burst can therefore cause content to be blocked because of worker saturation, not a matching policy. Keep the safe behavior (no main-thread regex fallback); address the admission boundary with bounded queue/backpressure and distinguish retryable operational capacity errors from policy decisions. New follow-up [#252](https://github.com/mbaliram00-wq/faltu-project/issues/252) records the required design. Monitor worker timeouts, saturation and false-positive BLOCK rates. No deployed regex rows were inspected.

### P1 — Bihar city launch configuration is not present

Current `DEFAULT_CITIES` contains Gurgaon and Bengaluru only. The static city resolver rejects unknown slugs; overlay update applies to known cities. An explicit `Store.citySlug` association is not a durable city draft/review/publish workflow.

Do not add guessed Bihar coordinates, outlets, hours, delivery fees, radii, SLAs or rider/picker capacity. Operations/Product must approve actual first launch inputs. Build PostgreSQL-backed draft → review → publish → disable lifecycle and fail closed for unknown, draft, incomplete or disabled cities. Issue [#228](https://github.com/mbaliram00-wq/faltu-project/issues/228) remains open.

### P1 — ETA and “10 minutes” need measured evidence

Treat 10 minutes as a product target, not a customer guarantee. Derive order-stage durations from OrderEvent and delivery timestamps, segment restaurant and grocery/dark-store modes, report sample counts and p50/p90/p95, ETA error, fallback share and GPS freshness. No ML ETA or map vendor redesign before measured data justifies it. Issue [#173](https://github.com/mbaliram00-wq/faltu-project/issues/173) remains open.

### P1/P0 — Financial and integration controls

- Payouts remain ledger-only `PENDING`; the route has no PSP payout client and rejects caller-provided `razorpayFundAccountId`. Verified beneficiary registry/change review and live transfer are not implemented. Keep live transfers disabled; issue #31.
- Weekly settlement refuses to manufacture rider earnings while an approved rider rate card is absent; issue #184 remains open.
- Webhook delivery uses PostgreSQL claims, renewable lease tokens and transactional finalization, but remains **at-least-once**, not exactly-once. Receiver deduplication by stable delivery ID is required; exact-head PostgreSQL integration remains unexecuted. Issue [#121](https://github.com/mbaliram00-wq/faltu-project/issues/121) remains open.
- Supplier routes now include server-side store checks and receipt identity; source code and tests exist, but current-head execution and cumulative receipt concurrency proof remain pending. Issues #124 and #126 remain open.
- WebSocket entitlement revocation is implemented as bounded revalidation in source; exact-head cross-role/cross-store integration and revocation latency must be proven. Issue #53 remains open.

## 4. Positive architecture decisions to preserve

- Keep the modular monolith and current module ownership boundaries.
- Keep PostgreSQL as durable business truth and Redis for cache/coordination.
- Keep inventory reconciliation read-only until physical-count-backed, audited repair is designed.
- Keep payout transfers disabled until verified beneficiary lifecycle and finance/compliance approval.
- Keep add-items disabled until request-scoped cross-boundary idempotency is proven.
- Keep rider eligibility blocked pending reviewed operational policy and safe existing-rider rollout.
- Keep all Faltu product surfaces within restaurant delivery and grocery/quick commerce only.

## 5. Verification and confidence

**Source reviewed:** order routes/service, inventory service, dispatch routes, supplier routes, moderation route/service/prefilter/worker, payout settlement service, webhook worker, config defaults, Prisma schema, CI workflow, selected tests and open issues.

**Tests authored but not executed:** inventory PostgreSQL integration tests, moderation regex worker tests, supplier route tests and dispatch route authorization tests.

**Actions evidence:** current master CI/Mobile CI are zero-runner/zero-step failures. No test, build, integration, Docker or Android execution is claimed.

**No production operations:** no live flag read/write, payout transfer, inventory adjustment, city publishing, KYC access or customer/rider data access performed.

## 6. Recommended execution order

1. Restore runner allocation and inspect the owner's Actions/billing/settings panels; then run exact-head CI, Postgres/Redis integration, Docker and applicable Mobile CI.
2. Resolve rider eligibility policy and private evidence storage with Legal/Operations before any production rider gate.
3. Implement add-items request-scoped mutation identity and recovery; keep feature disabled meanwhile.
4. Extend inventory reconciliation for open-order demand and add-item/substitution effect evidence; keep it read-only.
5. Add bounded moderation admission/backpressure so capacity exhaustion is not persisted as a policy BLOCK.
6. Approve Bihar launch inputs and implement durable city provisioning; publish only after staging and operational sign-off.
7. Establish city/vertical ETA baselines before changing customer promises.
8. Only after these gates, continue incremental composition-root decomposition; no microservice migration is justified.

**Release decision: NOT READY.** Current source includes good hardening changes, but exact-head execution is absent, master is not protected, rider eligibility is not reviewed/persisted, add-items remains unsafe if enabled, inventory coverage is partial and Bihar launch data is not configured.
