# Faltu architecture review — 2026-11-15 (third pass)

**Reviewed ref:** `master`  
**Reviewed SHA:** `610de030ec5953be2be98c8b2e88349c4bb0f944`  
**Repository visibility:** private  
**Review type:** GitHub source/tree, workflow/job metadata, branch metadata, merged PR state and open-issue inventory.  
**Execution limitation:** GitHub-only review. No local checkout, package installation, test/build, migration, staging/production request or device test was run.

## Executive assessment

Keep the current Express modular monolith and separate WebSocket gateway. The current topology is proportionate to the product and keeps durable order/payment/inventory state in PostgreSQL. Do not introduce microservices, additional brokers or an ML ETA system as a response to the current blockers.

The previous architecture report and add-items default-off remediation have both been merged. Important clarification: PR #239 (architecture documentation) and PR #240 (feature flag safe default) are now merged, but neither resolves the runtime and governance blockers. The default-off code change is protective, not proof that production environments are disabled. PostgreSQL FeatureFlag records and the Redis overlay can supersede code defaults.

**Release status remains blocked.** Latest master push workflows (CI run `43730433747`, Mobile CI run `43730433914`) still report failed jobs with runner allocation absent / zero steps. No project tests, typecheck, builds, integrations, Docker builds or Android builds ran in those attempts. The master branch metadata still reports `protected=false`; the ruleset endpoint returned 403 with the message that Pro or a public repository is required. Keep the repository private and use a documented manual release gate until plan/settings are changed.

## 1. Repository and source inventory

- Default branch: `master`; inspected SHA: `610de030ec5953be2be98c8b2e88349c4bb0f944`.
- Repository is private; connected identity has admin/maintain/push permissions.
- Recursive tree: 3,042 entries (not truncated).
- 24 module package directories and 24 module package manifests.
- 20 direct app manifests: 9 web, 9 mobile, 2 TypeScript domain shells.
- The `apps/` tree has 21 directories including `backend`; do not report 21 direct app packages.
- Monolith source remains 3,542 lines / 142,742 bytes.
- Schema currently has 48 Prisma models, including `OrderCreationIdempotency`, `CartIdempotency`, `StockOperation`, `FeatureFlag`, `InboundReceipt` and payment/refund/settlement entities.

README and AGENTS describe the correct product boundary: Bihar-first grocery/quick commerce and restaurant delivery only. The 10-minute objective remains a target, not a measured SLO.

## 2. Architecture and module boundaries

| Concern | Current evidence | Assessment |
|---|---|---|
| HTTP backend | Express modular monolith in `apps/backend/monolith` | Retain; keep domain ownership within packages |
| Realtime | Separate WS gateway | Retain; entitlement revocation still needs execution evidence |
| Durable data | Prisma/PostgreSQL | Correct source of truth for orders, stock, payment and finance |
| Coordination/cache | Redis | Keep ephemeral/cache semantics separate from durable state |
| Event integration | Optional Redpanda/Kafka paths | Do not make it authoritative or add distribution complexity without measured need |
| Composition root | `server.ts` ~3,542 lines; route mounts, adapters, workers and timers | High change-collision risk; extract seams incrementally after CI recovers |
| Module directories | 24 | Inventory only, not readiness |
| Monolith imports | 22 | Import is not feature proof |
| Router mounts | 19 | Mount is not role/security/runtime proof |
| App estate | 9 web + 9 mobile + 2 TypeScript shells | Count does not certify each role app or screen is complete |

There is no architecture case for a microservice migration at this stage. Prefer clearer composition functions and tests around dependency construction, worker lifecycle, shutdown and duplicate timer registration.

## 3. Critical correctness findings

### P0 — CI and branch governance

Latest master push CI run: [43730433747](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43730433747). Latest master push Mobile CI run: [43730433914](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43730433914). The recorded job metadata for these runs shows each relevant job failed; the prior retrieved run metadata explicitly showed `runner_id=0`, empty runner name and zero steps. No job execution proves source correctness or source failure.

Master remains `protected=false`. The GitHub rulesets API returned 403 with the plan limitation message. Keep the repository private; do not recommend making it public to obtain branch protection. Interim controls must be explicit: review, SHA pinning, green exact-head checks, manual owner merge and deployment approval.

Owner action: inspect GitHub Actions enablement, account/org hosted-runner access, billing/spending limits, concurrency and scheduler annotations. The connector cannot change account billing or read every Actions settings panel.

### P1 — post-checkout add-items state is still unsafe if the feature is enabled

Current `packages/modules/config/src/defaults.ts` sets `add_items_after_checkout.enabled=false` with a reason in its description. This change was merged in PR #240.

Remaining source facts:
- `POST /orders/:id/items` does not read/require a request-scoped `Idempotency-Key`.
- `addItemsToPaidOrder` still uses the fixed stock key `${orderId}:ADD_ITEMS`.
- After stock reports success/replay, the service independently increases the payment amount and appends order items.
- Therefore the original cross-domain retry/recovery defect remains if a database flag or Redis overlay enables the feature.

Do not re-enable until a durable order mutation record, request hash conflict handling, request-scoped stock effect identity, payment/order recovery and PostgreSQL concurrency/fault-injection tests exist. Confirm effective `killSwitch=true` in every deployed environment/process group and read it back; code default-off is not enough.

### P1 — inventory reconciliation is read-only but incomplete

Current `reconcileStore`:
- aggregates AVAILABLE/SOFT/HARD/CONSUMED and flags negative balances;
- checks selected terminal grocery order hooks for cancellation, delivery and return;
- uses the latest matching OrderEvent time where available;
- does not reconcile HARD/SOFT reservations against all open-order demand;
- does not scan add-item/substitution operations or validate kind/status/request hash/expected quantities;
- does not repair stock.

Keep it read-only. Add source-linked expected effects and exact journal verification before proposing repair. Never auto-adjust physical stock from inferred order intent.

### P1 — city provisioning is not Bihar-launch ready

`DEFAULT_CITIES` still only defines Gurgaon and Bengaluru. `getCity()` rejects unknown slugs; `updateCity()` only patches an existing city in a Redis overlay. `setStoreGeo()` validates a requested citySlug by resolving that static registry. The schema has `Store.citySlug`, but no durable create/review/publish city lifecycle is established.

Do not make up Bhagalpur, Patna or any other city operating values. Product/operations must approve launch city, actual outlets/coordinates, opening hours, radius, fees/free-delivery threshold, SLA, capacity and support coverage. Keep draft/disabled/unknown cities fail-closed.

### P1 — ETA and 10-minute promise need measurement

Current order ETA uses a rider location only when status and fix freshness permit; otherwise it falls back to configured SLA. The code does not establish measured p50/p90/p95 fulfilment or calibrated ETA error. Maintain the 10-minute objective as a target. Build a PII-minimized sample from OrderEvent timestamps and explicit ETA prediction snapshots before changing buyer promises, route providers or dispatch architecture.

## 4. Security and finance posture

| Area | Source posture | Open proof/gap |
|---|---|---|
| WebSocket auth | Reauthorization and entitlement checks present in gateway code | Run PostgreSQL/Redis integration tests, revoke-connected-socket probes and cross-store isolation |
| Supplier receipt | Durable receipt/stock operation identity and lock pattern present | Exact-head concurrency/replay tests remain unexecuted |
| Partner webhooks | Leased, bounded retry/outbox implementation present | Duplicate delivery after lease expiry still tracked by #121 |
| Payouts | Caller-provided payout destination rejected; payout workflow remains ledger-oriented/PENDING | Verified beneficiary registry, account-change lifecycle and disbursement controls remain incomplete; keep live PSP payouts disabled |
| Rider KYC/evidence | Public image pipeline is hardened for public delivery/media | Separate private KYC evidence storage, authorization and retention/deletion policy remain open (#99) |
| Rider eligibility | Scaffolding and route controls exist | Reviewed eligibility before dispatch acceptance remains a P0 operational dependency (#98) |

No claim of runtime proof is made: the integration/security tests have not been executed in the current session.

## 5. Merged PRs and current work state

The following PRs were fetched as merged on 2026-11-15:
- #233 — agent ownership boundaries and missing onboarding responsibilities.
- #234 — Admin Web focus/draft preservation, modal accessibility and stale-write guards.
- #235 — OpenCode README pseudo-agent discovery fix.
- #236 — buyer-mobile API reachability and address/1.8× font audit changes.
- #237 — architecture/release documentation reconciliation.
- #239 — second architecture review report.
- #240 — add-items default-off safety change.

Merged does not mean verified: #234/#236 need exact-head tests/browser or emulator execution; #235 runtime allow/ask/deny probes remain open. The CI system does not currently execute the relevant workflow steps.

## 6. Priority plan

| Priority | Action | Exit criterion |
|---|---|---|
| P0 | Restore GitHub runner allocation and manual release governance | Exact-head CI, integration, Docker and mobile jobs allocate real runners and execute; manual release checks until branch controls exist |
| P0 | Confirm deployed add-items kill switch | `killSwitch=true` and effective flag read back per environment/process group |
| P1 | Finish request-scoped add-items mutation lifecycle | Same key replay is one effect; different payload conflicts; new key allows intentional identical add; injected crash recovery passes PostgreSQL |
| P1 | Complete inventory journal/reservation reconciliation | Open-order HARD/SOFT and terminal/add/substitution effects are reconciled; report read-only |
| P1 | Durable city provisioning | Admin-reviewed publish lifecycle, multiple outlets/city, fail-closed disabled/unknown config, approved Bihar operating inputs |
| P1 | ETA baseline | Defined Mode F/Mode Q cohorts, sample count and p50/p90/p95 plus prediction error and fallback share |
| P1 | Security operational gates | Verified rider eligibility/KYC separation, WS revocation and supplier/store ACL tests |
| P2 | Reduce composition-root coupling | Bounded adapter/worker composition, characterization tests, no change to domain ownership |

Do not prioritize aesthetic architecture refactoring over correctness, operational controls or release verification.

## 7. Evidence and limitations

- Repository tree, current source files, current PR metadata, branch metadata, workflow/job metadata and open-issue descriptions were fetched from GitHub.
- No local checkout/runtime was available in this session.
- No unit/integration/E2E test, lint, typecheck, build, Android build, migration, staging request, production request or device run was executed.
- Owner-provided screenshots/local test claims in PR descriptions are identified as owner-provided, not independently reproduced.
- CI jobs with zero steps are infrastructure failures before project commands; they must not be reported as test failures or passing tests.

**Recommendation:** retain the modular monolith. Keep current merged safeguards. Treat releases as blocked until GitHub runner allocation is repaired, effective add-items disablement is confirmed in deployed environments, and the P1 mutation/city/inventory correctness work is independently tested.
