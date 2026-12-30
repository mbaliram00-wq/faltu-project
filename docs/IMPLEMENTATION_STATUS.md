## Food and Grocery checkout — 2026-12-30

**Status:** Partial — local verification on the branch based on `d25522d8603d`.

- Listed dishes have no numeric stock cap. Reorders and replacements validate the kitchen and dishes before replacing the cart. Order insertion rechecks the locked dishes.
- Grocery checkout reserves the buyer's live holds and any required shared units in one transaction. A retry of the same valid quote can recover an interrupted reservation. See [checkout scenarios](ECOSYSTEM_SERVICES.md#local-checkout-findings) and [stock response semantics](modules/cart.md#availability-at-checkout).
- Local tests use synthetic fixtures. Native-device and production dispatch acceptance remain open.

## Post-merge cleanup reconciliation — 2026-11-23

**Status:** Partial — GitHub source/metadata reviewed; release acceptance remains open.
**Inspected master:** `196661a3d361af8202dbc3f424e7d0b3ba93ff65` (GitHub branch ref, not a locally tested revision).

- **Source integration:** [PR #295](https://github.com/mbaliram00-wq/faltu-project/pull/295) merged 2026-11-22; source retains seven web apps, five Expo mobile apps and two shared app-domain libraries. Six standalone clients were removed, but independent operational role-parity, browser and physical-device acceptance remain unverified.
- **Architecture enforcement:** [PR #303](https://github.com/mbaliram00-wq/faltu-project/pull/303) merged 2026-11-22; `check:module-boundaries` is wired into workspace verification. A merged checker is not evidence that `pnpm check:workspace` or `pnpm verify` passed on the current head.
- **Supplier safety:** Current `apps/supplier-web/src/main.ts` includes reconnect and stale-response sequencing changes documented in [the portfolio cleanup audit](audit/APP_CLEANUP_REVIEW_2026-11-22.md). Receipt replay, role/store isolation and inventory reconciliation still require database/browser execution.
- **Release blockers:** GitHub Actions runner execution ([issue #54](https://github.com/mbaliram00-wq/faltu-project/issues/54)), auth/receipt integration, removed-client parity, five retained Android app builds and physical-device checks. This source-only review did not run install, test, migration, build or device commands.

Earlier dated updates below are historical snapshots, not statements about the present PR state.

---

## Current execution update — 2026-11-20

**Exact inspected master:** `176a4eb9ed4a7ae9dc2c6829425e8d4dfe89b2c7`. This is a GitHub source/metadata reconciliation, not a local build or runtime audit.

- **CI retry:** The latest retry attempts for PR #283 were accepted, but CI [#44519389320](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44519389320), Mobile CI [#44519389435](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44519389435), and Security [#44519389353](https://github.com/mbaliram00-wq/faltu-project/actions/runs/44519389353) again have empty step lists for applicable jobs. Representative log downloads return `BlobNotFound`. No install, typecheck, test, lint, build, migration, dependency audit or Android build is evidenced. These are runner/startup failures, not code-test results. Issue [#54](https://github.com/mbaliram00-wq/faltu-project/issues/54) remains open.
- **Governance:** GitHub reports `master.protected=false`. The available connection cannot change/read the required branch-protection or repository Actions settings (branch-protection API read returned 403). Owner action remains required under [#154](https://github.com/mbaliram00-wq/faltu-project/issues/154); keep master private and do not weaken CI.
- **Authentication:** PR [#276](https://github.com/mbaliram00-wq/faltu-project/pull/276) is merged at `7d963d9c251c0b4160e6e64d59fdd3cebd278464`. PR [#277](https://github.com/mbaliram00-wq/faltu-project/pull/277) remains a draft; its outlet-switch/session-scope changes and tests are not merged or runtime-verified.
- **Open feature work:** PRs #283 (buyer), #284 (inventory/order reliability), #285 (rider operational gates), #278/#281 (dark-store), #279/#280 (restaurant partner) and #282 (rider mobile) remain drafts/open. Coordinate overlapping files and do not merge without exact-head checks.
- **Source-level issue reconciliation:** Current master supplier routes include DB-backed store authorization for replenishment reads/creation and receipt processing (#124). Dispatch manual assignment/offers include target-order store entitlement checks (#129). Keep both issues open until focused route tests, integration and exact-head verification pass.
- **Release blockers:** Rider eligibility (#98), private KYC storage (#99), and verified payout beneficiaries (#31) remain open. Current source keeps unverified payout destinations rejected and PSP payout execution disabled. Do not enable rider eligibility or live money movement based on source presence alone.

**Verification boundary:** GitHub source, issue, PR and workflow metadata were inspected; no local checkout commands, PostgreSQL/Redis suite, browser automation, provider delivery test or physical-device tests were run. Authored tests and source-level fixes are not passing-test or production-readiness evidence.

---

# Implementation Status vs Architecture

## Application portfolio consolidation — 2026-11-21

The draft consolidation retains **seven web workspaces and five Android apps**. It removes six standalone clients but preserves supplier-web: this is currently the only retained client entry point inspected with replenishment creation and receipt processing. No backend modules, routes, database tables, supplier domain capability or user roles were deleted by this change.

**Retained web:** buyer, admin, dark-store, manager, restaurant-partner, supplier-receiving and support.

**Retained mobile:** buyer, delivery/rider, restaurant-partner, dark-store and picker.

**Removed client workspaces:** admin-mobile, manager-mobile, support-mobile, supplier-mobile, picker-web and rider-web. Admin, manager and support retain web consoles; picker and rider retain mobile clients. Supplier receiving retains its web client and backend APIs; replacing it is gated on role authorization, inventory receipts and reconciliation checks.

This is a Faltu scope decision informed by publicly observable Swiggy patterns, not a claim about Swiggy's internal warehouse, picker, admin or support software. The buyer app is the customer entry point for both restaurant delivery and grocery/quick commerce. The restaurant partner and rider roles retain dedicated operational clients. See [APP_PORTFOLIO.md](APP_PORTFOLIO.md).

The change does not establish release readiness. Exact-head CI, clean frozen install, native APK builds, automated tests and device acceptance remain separate gates.

---

**Last Updated:** 2026-11-15
**Status: Partial** — honest map. Code wins over this file; this file wins over ROADMAP/ARCHITECTURE.
> AI Phase A/B rows audited 2026-08-16 against code — claims now name real symbols only.

> **Rule:** ✅ = durable store (Prisma/Redis product path) + mounted route + automated test/smoke.
> 🧪 = prototype (in-memory/`mem*Kv`, heuristic “AI”, shell UI).
> ❌ = not built.
> Stage theater (STAGE6–530 checklists) removed 2026-08-08 (recoverable from git history).

## Current execution update — 2026-11-15

**Status: Partial** — see [the dated five-phase execution report](audit/EXECUTION_PHASES_2026-11-15.md). This section supersedes earlier statements below that describe the November 15 remediation PRs as drafts.

- Admin Web focus, form-draft preservation, modal keyboard handling and stale-response protections were merged through [PR #234](https://github.com/mbaliram00-wq/faltu-project/pull/234) at 2026-11-15 15:32 UTC. The merge confirms source integration only; current-head CI and browser/accessibility execution are not established by the failed zero-step Actions runs.
- The OpenCode agent-discovery fix was merged through [PR #235](https://github.com/mbaliram00-wq/faltu-project/pull/235) at 2026-11-15 15:32 UTC. The earlier owner-provided local probe exposed `.opencode/agents/README.md` being discovered as an executable README profile; the PR moved the roster out of runtime discovery and removed the checker exemption. Full current-head OpenCode runtime allow/ask/deny probes remain unverified here.
- Buyer mobile API-reachability UX and the related UI-audit reconciliation were merged through [PR #236](https://github.com/mbaliram00-wq/faltu-project/pull/236) at 2026-11-15 15:32 UTC. No emulator or physical-device acceptance is claimed.
- Architecture documentation remediation [PR #237](https://github.com/mbaliram00-wq/faltu-project/pull/237), the second architecture review [PR #239](https://github.com/mbaliram00-wq/faltu-project/pull/239), and the add-items default-off mitigation [PR #240](https://github.com/mbaliram00-wq/faltu-project/pull/240) were also merged at 15:32 UTC. The add-items code default is not proof of the effective deployed flag: PostgreSQL feature-flag rows and Redis overlays can supersede it. Verify effective `killSwitch=true` in every environment before relying on the feature being disabled.
- Current master CI [run #43730433747](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43730433747) and Mobile CI [run #43730433914](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43730433914) failed before project execution; retrieved raw job metadata reported `runner_id=0`, no runner name and zero steps. Third architecture review PR #242 run [#43731000789](https://github.com/mbaliram00-wq/faltu-project/actions/runs/43731000789) also has empty step arrays for gate, integration and Docker. No test, typecheck, build or integration command ran in these attempts. CI blocker [#54](https://github.com/mbaliram00-wq/faltu-project/issues/54) was incorrectly closed while still unresolved and was reopened on 2026-11-15 with current evidence.
- GitHub reports `master.protected=false`. Keep the repository private; until branch protection and exact-head runner-backed checks are available, use the documented manual review/merge/release gate. Do not weaken the CI workflow or interpret zero-step failures as passing checks.

Faltu remains not production-ready until the dated report's CI, security, idempotency, mobile, operational and app acceptance gates are satisfied. Source merged, tests authored, CI executed, local runtime evidence and physical-device acceptance are separate verification states.

## Repository inventory reconciliation — 2026-11-13

**Evidence scope:** GitHub source-tree and source-file inspection on the current `master` snapshot. This corrects package/workspace counts; it does not certify every capability or run local tests.

| Inventory | Current source fact | Interpretation |
|---|---|---|
| Backend workspaces | `apps/backend/monolith` and `apps/backend/ws-gateway` | Express modular monolith is the HTTP composition root; WS gateway is a separate process. |
| Module package directories | **24** under `packages/modules/*` | Includes domain packages and the frontend `web-tokens` package; this is a directory count, not a count of live services. |
| Monolith imports | **22** distinct `@faltu/modules/*` namespaces in `apps/backend/monolith/src/server.ts` | Import does not mean the package owns a route mount or that every function is operationally verified. |
| Module router mounts | 19 imported domain packages have router mounts; `eta`, `event-bus` and `risk-engine` are imported as capabilities/libraries without standalone routers. Catalog is mounted at the router root with `/stores` and `/catalog/search`; other module mounts include `/orders`, `/payments`, `/inventory`, `/notifications`, `/compliance`, `/payouts`, `/dispatch`, `/darkstore`, `/supplier`, `/ads`, `/returns`, `/support`, `/map-match`, `/images`, `/config`, `/webhooks`, `/moderation`, `/cart` and `/favorites`. | Exact method/path/auth rows remain in `API_CONTRACT_MATRIX.md` and `openapi.yml`; mount presence is not runtime acceptance. |
| Not imported by monolith | `rider-onboarding`, `web-tokens` | `rider-onboarding` is a policy-neutral state-machine scaffold, not an implemented onboarding API or dispatch/KYC eligibility gate. `web-tokens` is a frontend design-token package. |
| App workspaces | **14** direct `apps/*` package manifests: 7 web, 5 mobile, 2 TypeScript domain libraries (`buyer-app`, `delivery-app`) | Workspace presence does not establish screen completeness, production operation or device acceptance. |
| Product scope | Restaurant delivery and grocery / quick commerce | Other Swiggy verticals remain out of scope. |

The 22 monolith imports are: `ads`, `cart`, `catalog`, `compliance`, `config`, `darkstore`, `dispatch`, `eta`, `event-bus`, `images`, `inventory`, `map-match`, `moderation`, `notification`, `order`, `payment`, `payout-settlement`, `returns`, `risk-engine`, `supplier`, `support` and `webhooks`.

**CI evidence:** the current workflow defines `pnpm verify`, PostgreSQL/Redis integration, Docker builds and a required aggregate, with the Expo Android matrix conditional on SDK58 upgrade PRs. At audit time, the combined commit-status lookup for the inspected source snapshot returned no statuses; the available PR-triggered workflow lookup returned no runs for that docs snapshot. This is not evidence of a successful run. Issue [#54 — CI runner allocation](https://github.com/mbaliram00-wq/faltu-project/issues/54) remains open; its recorded runner failures terminate before steps execute. Keep CI and all affected release gates unverified until an exact-head run produces runner and step evidence.

**Verification limitation:** no local checkout, package install, test, build, staging request or physical-device run was performed for this documentation reconciliation. See [the detailed audit](audit/ECOSYSTEM_DOCUMENTATION_RECONCILIATION_2026-11-13.md).

---

---

## Targeted verification addendum — 2026-11-04

**Scope:** this is a targeted source review of selected security, money and CI paths, not a complete re-audit of every application or module below. The original 2026-10-20 inventory remains historical until each row is reconciled to current code, tests, builds and device evidence.

| Area | Current source evidence | Verification / release status |
|---|---|---|
| WebSocket entitlement revocation | `apps/backend/ws-gateway/src/authorization.ts` rechecks the opaque session, session-family revocation, database user role/deletion, active staff assignment and partner store ownership. `gateway.ts` periodically reauthorizes connections (default 3s interval, 1.5s timeout), removes revoked sockets from fan-out and closes them; authorization errors fail closed. | Integration suite `apps/backend/ws-gateway/src/entitlements.integration.test.ts` contains isolated PostgreSQL + Redis tests for deactivation, assignment deletion/role/store change, partner ownership removal, DB role change, account deletion, session deletion/family revocation and reconnect denial. Current-head Actions has not executed steps due runner allocation failure. Issue #53 remains open pending integration CI, cross-store isolation and measured latency. |
| Public image pipeline | `packages/modules/images/src/routes.ts` validates canonical JPEG/PNG/WebP uploads, derives served MIME from stored bytes, applies `nosniff` and non-cacheable error responses, and denies private plus legacy delivery-proof images. Regression coverage is in `packages/modules/images/src/routes.test.ts`. | PR #152 is merged and the current source/tests are on master; no local suite or Actions step has executed. Issue #99 remains open because a separate authenticated KYC/evidence store, retention/deletion policy and privacy approval are not implemented. |
| Payout destination safety | The payout module rejects caller-supplied `accountSnapshot.razorpayFundAccountId` with `PAYOUT_DESTINATION_UNVERIFIED`. The payout route no longer accepts a PSP dependency; the Razorpay payment provider no longer exposes a payout operation. `POST /payouts/payout` is ledger-only and leaves new payout rows `PENDING`. | PR #156 is merged and the route/provider/service hardening is on master; the focused unit tests are updated but have not executed. A verified beneficiary registry bound to `payeeId + payeeType`, account-change lifecycle/review, atomic settlement claim and sandbox/integration evidence remain absent. Live PSP payout remains disabled; issue #31 stays open. |
| Partner webhook outbox | Current master `packages/modules/webhooks/src/service.ts` claims at most five rows with PostgreSQL `FOR UPDATE SKIP LOCKED`, uses PostgreSQL-clock 45s per-delivery leases, renews before POST and every 15s during the request, bounds DNS/HTTP to 3s/8s, and finalizes the delivery plus parent failure streak in one transaction. `server.ts` uses a per-replica overlap guard; PostgreSQL claims/leases coordinate replicas. | Four real-PostgreSQL integration scenarios are present in `packages/modules/webhooks/webhooks.delivery.integration.test.ts` (longer-than-45s sender, concurrent failure threshold, success/failure ordering, superseded lease before POST). They are authored but not executed because current GitHub Actions attempts have no runner/steps. Issue #121 remains open until exact-head integration evidence passes. Contract is at-least-once; receivers deduplicate by delivery ID. |
| CI runner and diagnostic jobs | Current master `.github/workflows/ci.yml` runs `gate`, `integration` and `docker` independently; the `required` aggregate still requires all applicable results and the Expo matrix on SDK58 migration PRs. PR #123 is merged. | Latest master run [42135846167](https://github.com/mbaliram00-wq/faltu-project/actions/runs/42135846167) attempt 2 again reports `runner_id=0`, empty runner name and zero steps for gate, integration, Docker and aggregate; logs/artifacts are unavailable. No project command executed. Issue #54 remains open. Branch protection / required-check enforcement is not verified because the connected GitHub API cannot read those settings. |
| Mobile SDK 58 | Workflow defines SDK58 compatibility checks and Android jobs for nine workspaces. | Workflow definitions do not prove all app manifests/native projects build or that device workflows pass. Issue #92 and the SDK58 PR set remain subject to exact-head clean-install, native build and device verification. |

**Verification rule:** source presence, tests authored, CI execution and physical-device acceptance are separate evidence. Do not mark a row production-ready because a route/component or test file exists.

---

## Targeted verification addendum — 2026-11-06 cleanup/security merge batch

This addendum supersedes stale "PR branch" or "not yet integrated" wording in the earlier targeted table where it conflicts with the current master source. It records source presence separately from runtime verification.

| Area | Current master source evidence | Verification / release status |
|---|---|---|
| WebSocket entitlement contract | PR #153 is merged. `apps/backend/ws-gateway/src/gateway.ts` requires `authorizeConnection` in the factory contract and rejects a missing runtime dependency; periodic checks are mandatory and bounded to a maximum 3,000 ms polling interval and 1,500 ms authorization timeout. The production server wires the database/Redis entitlement resolver. | Regression tests are present, including omitted-authorizer and invalid-interval cases. PostgreSQL/Redis entitlement integration, cross-store fan-out and measured revocation latency have not executed on this head. Issue #53 remains open. |
| Public catalog image boundary | PR #152 is merged. `packages/modules/images/src/routes.ts` validates raster uploads, re-sniffs stored bytes, derives response MIME from bytes, sets `nosniff`, defaults to `no-store`, and rejects private/legacy proof images. Current master follow-up `59fee7de` preserves generated placeholder lookup when there are no stored bytes, while denying stored bytes that have no metadata record. | Route regression tests cover raster upload/read, spoofed MIME, private proof denial, unknown stored bytes without metadata, and placeholder fallback. No image package test/build or monolith build has run on this head. Issue #99 remains open for the separate private KYC/evidence store, retention/deletion, access audit and privacy approvals. |
| Push-token ownership | PR #151 is merged. Prisma enforces global token uniqueness; registration transfers ownership, authenticated delete is user-scoped, logout cleanup fences late registration and mobile clients keep bounded offline revocation queues. | PostgreSQL transfer and route/unit test source exists. It has not been executed here; physical Android checks for background/process-killed, offline logout, token rotation and shared-account switching remain mandatory. Issue #120 remains open. |
| Support refund authorization | The current master source includes the durable Support-case-linked PENDING claim, shared advisory-lock checks and J9 concurrency/recovery coverage. PR #144 itself is closed without formal merge (`merged_at = null`); do not use its PR status as evidence of a merge. | J9, migration application, payment/order/support/catalog suites and isolated Postgres verification have not executed. Keep support-initiated automatic refunds behind the existing fail-closed gate. Issue #145 remains open. |
| Dispatch target-store authorization | Current master source includes the target-order store check before manual assign and offer creation. PR #149 is closed without formal merge; its latest branch comparison against current master differs only by a test-file adjustment, and the issue reconciliation is based on current source. | Route tests and integration checks have not run on this head. Issue #129 remains open pending current-head verification. |
| GitHub Actions and branch governance | Latest master is `59fee7de883b0624474ebd1c015012299c849e01`. Push run [#1203](https://github.com/mbaliram00-wq/faltu-project/actions/runs/42173951463) records zero runner IDs and empty step arrays for gate, integration, Docker and required aggregate; Expo Android was skipped. The branch API reports `master.protected = false`. | No project command ran in the latest workflow attempt. The private-repository rulesets endpoint returned an upgrade-required 403. Keep the repo private; an eligible GitHub plan and runner recovery are required before branch protection and required checks can be configured. Track #54 and #154. |

**Verification rule:** merged source, authored tests, executed CI, isolated database verification and physical-device acceptance are separate states. A merge is not a green test result. Do not label any affected release path production-ready until the exact current master head has passing evidence for the relevant gates.

---

## Where we actually are

| Bar                                                                     | State                                                                     |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| **Stage 1 MVP** (order→pay→pick→dispatch→deliver, cart, catalog PG, WS) | ✅ Local / demo                                                           |
| **Stage 2–5 lite** (flags, fees, reorder, add-items)                    | ✅ Enough for local                                                       |
| **Non-core and experimental surfaces**                                  | Mixed: some legacy identity/DR/BNPL experiments were removed; supplier and ads routes remain live; AI surfaces are partial. See the module and HTTP inventories below. |
| **Production** (HTTPS, real PSP, push, multi-region, alerting)          | ❌                                                                        |
| **Dev login**                                                           | ✅ `POST /auth/dev-login` (non-prod)                                      |
| **Mock PSP seam**                                                       | ✅ webhook secret/HMAC + `mockPspWebhook`                                 |
| **Stock reserve race**                                                  | ✅ conditional `updateMany` + cart SOFT TTL hold (`soft_stock_hold` flag) |
| **Refund ledger (R4)**                                                   | ✅ `Refund` rows keyed by the PSP idempotency key (ADR-045) + `GET /payments/refunds` |
| **Support→refund gate (R7)**                                            | 🧪 buyer-owned exact-order case policy + durable PENDING ledger claim + PSP idempotency/webhook audit repair + PostgreSQL J9 authored; runtime verification pending runner restoration |
| **Stuck-dispatch watchdog (R6)**                                         | ✅ 30s sweep re-offers `PACKED` orders whose offer pool lapsed (5-min escalation dedupe) |
| **E2E journeys J1–J9**                                                   | 🧪 J9 covers invalid/valid cases, advisory-lock contention, durable pending-claim close denial, and webhook audit repair; suite execution pending runner restoration |
| **Case timeline + admin exceptions (W7)**                                  | ✅ `GET /support/:id/timeline` (messages + authoritative order events) + `/ops/alerts` money exceptions |
| **Consoles show the new surfaces (W8)**                                   | ✅ admin-web ops dashboard renders money exceptions; support-web case detail renders the timeline (extracted renderer + tests) |

## Delivery waves (2026-10-22)

| Wave | Scope | Result |
|---|---|---|
| W1 | Tree hygiene — Stage 0 (per-holder holds, PSP prod guard, status enums) + the research audit | 3 commits, `pnpm verify` green |
| W2 | Refund ledger (ADR-045) + `GET /payments/refunds`; support case machine + support-gated refunds; dispatch stuck-order watchdog; J1–J3 journey suites | 2357 unit tests, 5 integration files |
| W3 | Grocery seam (J2: auto-accept → picklist → pick → pack → assign → deliver) | in W2 |
| W4 | Payment integrity: late payment → auto-refund (F3), captured-amount guard, payment-before-items ordering; buyer-app session fix | 3 commits |
| W5 | Dispatch hardening: offline-rider sweep (F5) + escalation, reassignment telemetry, golden ranking baseline | 1 commit |
| W6 | Security: add-items ownership IDOR (service layer), rider-scoped dispatch queue, live access probe (6 identities) + static route sweep | 2 commits |
| W7 | Support/admin: case timeline over authoritative order events, `/ops/alerts` money exceptions, contract updated | 1 commit |
| W8 | Consoles: admin-web money exceptions, support-web case timeline (extracted renderer + tests) | 1 commit |

Evidence: `docs/research/swiggy-ecosystem/E2E_TEST_PLAN.md` (journeys, failure cases, the W6
access probe, the on-device run). The research folder itself is a Historical snapshot — the live
truth is this file.

Sign-off: [STAGE1_CHECKLIST.md](./STAGE1_CHECKLIST.md). Prototypes policy: [PROTOTYPES.md](./PROTOTYPES.md).

---

## Services / modules

### ✅ Live (spine)

| Component            | Code                                 | Store                                      | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| -------------------- | ------------------------------------ | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Monolith HTTP        | `apps/backend/monolith`              | —                                          | Express edge/composition root; mounts the live domain routes and wires library capabilities                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| WebSocket gateway    | `apps/backend/ws-gateway`            | Redis pub/sub                              | JWT `?token=` auth (own-channel subscribe only), multi-socket per user, `pnpm ws:smoke`                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Order                | `packages/modules/order`             | Prisma                                     | State machine + events; **`Order.version` CAS** on status (`updateMany` where version; 409 `STALE_ORDER_VERSION`)                                                                                                                                                                                                                                                                                                                                                                                                  |
| Payment              | `packages/modules/payment`           | Prisma                                     | Checkout/webhook idempotency — **`Idempotency-Key` header** on checkout (Redis-backed, 24h) + `createOrder` pass-through; **real Razorpay refunds (A3.5)** when `RAZORPAY_KEY_ID`/`KEY_SECRET` set (`createRefund` + webhook HMAC `x-razorpay-signature`; refund failure → 409 `REFUND_FAILED`, ledger untouched), ledger-only dev fallback + mock PSP card-fingerprint seam (`cardToken` → sha256 → `Payment.cardFingerprint`, feeds card velocity)                                                                                                                                  |
| Payout settlement    | `packages/modules/payout-settlement` | Prisma                                     | C1/C2: partner weekly settlement calculation (15% platform fee; partner leg keyed on `Store.partnerId`); rider weekly settlement fails closed with `409 RIDER_RATE_CARD_NOT_CONFIGURED` until an approved, versioned rate card with effective dates and immutable historical inputs exists. Payout ledger is not a live PSP transfer; beneficiary safety remains a separate gate.                                                                                                                                                                                                                                                                                                               |
| Inventory            | `packages/modules/inventory`         | Prisma StockSlot                           | reserve/release/consume                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Catalog              | `packages/modules/catalog`           | Prisma                                     | PG search default; Typesense optional client                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Cart                 | `packages/modules/cart`              | Redis                                      | `faltu:cart:*`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Dispatch             | `packages/modules/dispatch`          | Prisma + Redis geo                         | Manual/auto-assign + **DispatchOffer lifecycle** (offer/accept/expire); offers ranked by **weighted 7-factor RiderScore** (etaToStore/etaToBuyer/surge/rating/minsSinceAssignment/storeFamiliarity/surgeAcceptance — DELIVERY_MATCHING.md) with score+factors audit on the offer row; not H3 matching product                                                                                                                                                                                                                                                                                                                                                             |
| Notification         | `packages/modules/notification`      | Prisma + WS                                | Inbox + broadcast + **best-effort outbound providers** (`deliverChannels`: FCM push via `FCM_SERVICE_ACCOUNT`, SMS/email webhooks via `SMS_WEBHOOK_URL`/`EMAIL_WEBHOOK_URL`, console fallback; wired to order-status + substitution events) + **device-token registry** (`PUT /notifications/devices`; per-user latest wins) + **SETNX idempotent fan-out** (24h key per notification id) + **preference center** (`GET/PUT /notifications/preferences` — channel toggles + quiet hours, applied before fan-out) |
| Config / flags       | `packages/modules/config`            | Postgres `FeatureFlag` SoT + Redis overlay | Cities, flags (rollout/targeting), serviceability (**per-store coords/radius live** via `PATCH /config/stores/:storeId/geo`), promos                                                                                                                                                                                                                                                                                                                                                                             |
| Returns              | `packages/modules/returns`           | Prisma                                     | Request/verify/reject + **partial-line returns** (`orderItemIds`, line-level refund → `Payment.refundedAmountPaisa`; `UNDERWEIGHT`/`MISSING` codes live on both routes)                                                                                                                                                                                                                                                                                                                                          |
| Support              | `packages/modules/support`           | Prisma                                     | Buyer support cases (tickets) with message thread; intent from deterministic ticket classifier (injected at monolith composition root); OPEN⇄RESOLVED⇄CLOSED; buyer replies while OPEN; ops reply/status/intent |
| Compliance (welfare) | `packages/modules/compliance` | Prisma | Accrual + filings records |
| Supplier | `packages/modules/supplier` | Prisma | **ReplenishmentRequest + InboundReceipt** — replenishment requests plus receipt intake. Receiving is the only writer of retail `StockSlot` (monolith injects `restockLines`); a store with `cuisine` set is Mode F so its receipt is audit-only (no stock write). Idempotent per `receiptId`; partial receipt keeps the request OPEN |
| Ads (retail media) | `packages/modules/ads` | Prisma + Redis | **ETERNAL_SPLIT retail media (partial)** — `AdCampaign` (integer paisa bid), campaign CRUD, `POST /ads/events`, and `GET /ads/rank`. The monolith best-effort increments Redis counters and optionally emits to Redpanda. No Flink consumer, deduplication, or reconciliation job exists; counters are approximate and can be lost on Redis failure. Rank = `bid × min(click/impression, 1)`; Redis down falls back to bid ordering, never 500s |
| `@faltu/api-client`  | `packages/api-client`                | —                                          | Fetch client; surface > openapi in places                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Buyer / admin web    | `apps/buyer-web`, `admin-web`        | —                                          | Real Vite UIs. **buyer-web:** React owns routes; `main.ts` is the action layer (`enableReactShell`). Guest browse + `parseSearchIntent`. `/glass` gone.                                                                                                                                                                                                                                                                                          |
| Other role Vite UIs  | `apps/*-web`                         | —                                          | Thin but runnable; **Ops consoles live-push** — ws-gateway role-scoped `ops:orders`/`ops:fleet` channels + order broadcasts, shared `connectOpsSocket` client (`@faltu/utils`), six ops consoles replaced 30s polls. **Faltu Dark Store** (`apps/dark-store-web`, `apps/dark-store-mobile`) = dark-store ops console (orders/inventory/dispatch/supply/statements), *not* a restaurant OS; store scope from JWT only (no demo-store fallback); rider assignment lives in Dispatch, not the partner Orders tab. Spec: [dark-store/SPEC.md](dark-store/SPEC.md). **kitchen-web = prep board** (accept/prep/ready + restock); prep timer reads server `Order.prepStartedAt`. **Faltu Partner** (`apps/restaurant-mobile` Expo + `apps/restaurant-web` Vite) = restaurant partner/manager console (accept/prep/ready + intake pause; mobile also: menu edit + 86 via `Product.listed`, partner statements, order feedback, outlet switch with per-outlet open state, veg dots + copy order id, Owner's Hub report `GET /stores/:storeId/report` — trailing sales/orders/cancelled + prev-window deltas + today by hour; mobile cards also: delivery-note banner, large-order + returning-customer chips, rider-stage line; web rows expand into kitchen tickets — qty×item, veg dots, modifiers, delivery note; alerts: web repeats the arrival chime every 20s while a paid order waits + persisted mute, mobile rings a foreground expo-audio loop (tap-to-silence / mute) and registers FCM device tokens for new-order push, deduped by order id; KOT printing via the OS/browser print dialog — web ticket popup, mobile expo-print with PDF share fallback, no direct printer SDK in v1; menu availability: refuse-with-reason-codes on both surfaces (web console per-dish picker; mobile picker — IOOS 86s exactly the ticked lines server-side) + mobile Restock-all; Owner's Hub range shortcuts (Today/7/30) + per-day sparkline vs the previous window, refunded orders count as cancelled not sales; partner menu reads round-trip `Product.listed`); parked buyer cancels (`mac: PENDING`) answerable from the web board (parks/denies mirror ops sockets, so the decision appears live); board + mobile work tabs follow the shared KDS order (lane, then oldest first); kitchen role on a cuisine store (owner-only controls hidden: web intake hint, mobile Menu/Pause/owner sections; unreadable KPIs render '—', not zero; web console roles = kitchen/partner/manager/admin — other tokens get a signpost; mobile Statements partner-only, Outlets partner/admin); stock surface intentionally absent — a cuisine store has no StockSlot rows (ETERNAL_SPLIT). |
| `@faltu/modules/kitchen` | — | — | **Not on disk** — `docs/modules/kitchen.md` is stale. Kitchen order routes are the shared order module's `KITCHEN_TO` transitions; do not cite a `/kitchen` mount as live. |
| Ops dashboard        | `apps/backend/monolith/src/ops-dashboard.ts` | Prisma + dispatch surge      | `/ops/metrics` (active orders by status, velocity, fleet/surge snapshot, 5-minute error ring) + `/ops/alerts` (SLA breaches); admin-gated, unconditional mount; admin-web Ops dashboard card + live fleet map + incident titles (REALTIME_OPS_DASHBOARD.md) |
| Expo apps            | `apps/*-mobile`                      | —                                          | **buyer-mobile is a real Expo app** (guest Home/Search/Cart; Orders/Profile gated; search intent; Android 16 insets; live ETA countdown + "Running late" honesty + Zomato-style menu cards, 2026-10-15; location-bar delivery promise + home live-order countdown + quick-add on the tile image + checkout tip presets + remembered pay method, 2026-10-16). **restaurant-mobile** = Faltu Partner partner/manager console (accept/prep/ready + menu + intake). **delivery-mobile** = rider console (4 tabs + pushed delivery/inbox/support; offer countdown, COD, delivery-proof sheet; EN/HI). Other `*-mobile` remain thin shells. Rider audit: [audit/rider-mobile-audit-2026-10-24.md](audit/rider-mobile-audit-2026-10-24.md); delivery/cash integrity: [audit/delivery-integrity-2026-10-24.md](audit/delivery-integrity-2026-10-24.md).                                                                                                                                                                                                                                              |
| Buyer AI surfaces     | `apps/backend/monolith/src/ai-routes.ts` | —                                     | **Live 2026-10** — `POST /assistant/plan` (JWT; api-client `assistantPlan`, buyer-web AI-plan button), `POST /ai/suggest` (buyer `useAI`), `POST /ai/voice-intent` (buyer-mobile fire-and-forget). ai-gateway features `assistant`/`search`/`voice` when `LLM_ENABLED=1`, deterministic keyword/catalog fallback otherwise; all OpenAPI + matrix contracted |

### 🧪 Prototype (mounted or packaged; mem KV / heuristics)

| Component                                            | Code                                                      | Why not ✅                                                                                                                                                                                                                                                                        |
| ---------------------------------------------------- | --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Passkey                                              | ~~`packages/modules/passkey`~~                            | **Removed 2026-09** — zero consumers (commit 08c75df)                                                                                                                                                             |
| Session manager                                      | ~~`packages/session-manager`~~                            | **Removed 2026-09** — zero consumers (commit 08c75df)                                                                                                                                                             |
| Risk engine                                          | `packages/modules/risk-engine`                            | Rule scores; no real IP feed                                                                                                                                                                                                                                                      |
| SCIM                                                 | ~~`packages/modules/scim`~~                               | **Removed 2026-09** — zero consumers (commit 08c75df)                                                                                                                                                             |
| Policy ABAC/ReBAC                                    | `apps/backend/monolith/src/policy.ts`                     | Package `packages/modules/policy` **removed 2026-09** (08c75df), enforcer inlined into the monolith. Static matrix seam, not OpenFGA/OPA. **Live** — `policyEnforcer` wired into order access control (`enforce` on order routes) + admin-only probe `GET /policy/decide` (ROADMAP 150); matrix is static-code, no OpenFGA/OPA backend |
| BFF / DPoP utils                                     | `packages/utils`                                          | Code present; not production cookie domain story                                                                                                                                                                                                                                  |
| Supplier / kitchen / pharmacy                        | `packages/modules/supplier`; no current kitchen/pharmacy package | Supplier receiving is live (`/supplier`); kitchen and pharmacy packages/routes are not part of the current module inventory.                                                                                                                                                             |
| Subscriptions / BNPL / gourmet                      | ~~`packages/modules/{subscriptions,bnpl,gourmet}`~~        | **Removed 2026-09** — zero consumers (commit 08c75df)                                                                                                                                                             |
| Partners webhooks                                    | `packages/modules/webhooks`                               | **Mounted unconditionally** (Prisma-backed) — inbound HMAC primitives; outbound delivery live via durable `WebhookDelivery` outbox + monolith worker (2s sweep, backoff retries survive restarts, auto-disable at 5 failures, dead-letter on disabled/deleted webhook) |
| Content moderation                                   | `packages/modules/moderation`                             | **Mounted unconditionally** (Prisma-backed) — Stage 1 pre-filter + policy engine + review queue live (`/moderation` admin); ML classifier (keyword + LLM seam) + reply suggestions live; image classifiers ❌; ticket classifier live (deterministic routing intents refund/order_status/delivery/payment/account/product + LLM seam — `classifyTicket`/`llmClassifyTicket`; wired into review-queue classify: `POST /moderation/classify` returns `ticket` routing field)                                                                                                            |
| Images                                               | `packages/modules/images`                                 | **Mounted unconditionally** — `/images/:id` serves uploaded bytes via disk-backed store (`diskImageStorage`, `UPLOAD_DIR`) with deterministic SVG placeholder + ETag/304 fallback when no bytes (seed URLs resolve); Redis KV = metadata registry `faltu:img:{id}` only; no sharp/CDN pipeline live                                                                                                                                                                                                                                      |
| Pick path                                            | ~~`packages/modules/pickpath`~~                           | **Removed 2026-09** — zero consumers (commit 08c75df), incl. robotics leg (`/robotics`, AMR gRPC control plane never landed)                                                                                        |
| Shopping assistant                                   | ~~`packages/modules/shopping-assistant`~~                 | **Removed 2026-09** — zero consumers (commit 08c75df). **Re-homed 2026-10:** monolith `ai-routes.ts` `POST /assistant/plan` (api-client `assistantPlan`, buyer-web AI-plan button) — LLM plan via ai-gateway feature `assistant` with deterministic greedy fallback, `stages` + `abortedStage` |
| AI gateway                                           | `packages/ai-gateway`                                     | Interface + Mock/Ollama/OpenAI-compatible providers (`OpenAiCompatibleProvider` — any `/v1/chat/completions` endpoint; `OPENAI_API_KEY`/`OPENAI_API_BASE`/`OPENAI_MODEL`) |
| MCP gateway                                          | ~~`packages/mcp-gateway`~~                               | **Removed 2026-08** — zero consumers; stdio JSON-RPC tools only |
| Search RRF | ~~`packages/modules/catalog/src/rrf.ts`~~ fusion **removed 2026-09** (08c75df); Typesense client live (`catalog/src/typesense.ts`, `make typesense-up` + `pnpm typesense:reindex`), hybrid BM25+vector path wired behind `typesense_search`+`hybrid_search` flags | |
| Experiments “7-agent”                                | ~~`packages/modules/experiments`~~                        | **Removed 2026-09** — zero consumers (commit 08c75df)                                                                                                                                                            |
| DR controller                                        | ~~`packages/modules/dr`~~                                 | **Removed 2026-09** — zero consumers (commit 08c75df)                                                                                                                                                             |
| `buyer-app` / `delivery-app` domain shells           | `apps/{buyer-app,delivery-app}`                           | `createApiClient` wrappers; “UI not bundled”. Other 10 `*-app` shells + `ad-platform` removed 2026-08 (commit 93cb085; on-disk residue deleted). Dark store ops (`packages/modules/darkstore`; `trusted-otp` **removed 2026-09**), web-tokens (`packages/modules/web-tokens` — design-token + shared component CSS for `*-web`: `tokens.css` + `components.css`, all 9 apps migrated 2026-08) also live; RN theme tokens (`rn-tokens.ts` + `useFaltuTheme` hook, light for buyer / dark forced for ops) adopted by all 9 `*-mobile` apps 2026-08; KV/gated grades |
| Private labels                                       | ~~`packages/modules/private-labels`~~                      | **Removed 2026-09** — zero consumers (commit 08c75df)                                                                                                                                                             |
| Retail media                                         | ~~`packages/modules/retail-media`~~                       | **Removed 2026-09** — zero consumers (commit 08c75df)                                                                                                                                                             |
| BNPL / Pay Later                                     | ~~`packages/modules/bnpl`~~                               | **Removed 2026-09** — zero consumers (commit 08c75df)                                                                                                                                                             |

### ❌ Planned / deferred

| Item                                  | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AI D.1 tracker + D.3 monitor slice | ✅ order `createFraudTracker` — per-buyer fraud history on `faltu:fraud:*` keyspace feeding the return-fraud-guard blacklist input end-to-end (guard consumes tracker count; shared BLACKLIST_FRAUD_COUNT=3). D.3 ai-gateway `evaluateExperiment` — stage-7 monitoring decision: significant → winner, else extend ≤3 then control. TDD'd |
| AI Phase C V3 + D.2 + D.3 slice | ✅ C.3 V3 retail-media `parseAnalyticsQuery`/`runAnalyticsQuery` — Zepto-GPT-style NL B2B analytics (metric/dimension/timeRange parse, metric→column mapping, group+sort) — **package removed 2026-09** (08c75df). D.2/D.3 ai-gateway social monitor + experiment pipeline **removed 2026-09** (zero consumers). D.4 (Touchmark pricing) status: Watch ❌. TDD'd |
| AI Phase C (cont.) + D.1 slice | ✅ C.3 V2 retail-media `pinLevelStats`/`topPins` — PIN-code-level brand analytics (impressions/clicks/spend/revenue/CTR/ROAS per PIN, spend-desc ranking, NaN-safe zero rows) — **package removed 2026-09** (08c75df). C.4 ai-gateway MCP server + Google A2A adapter **removed 2026-09** (zero consumers). D.1 order `returnFraudGuard` — auto-approve genuine claims ≤ ₹200 (`AUTO_APPROVE_PAISA`), reject `fake_claim`, human-review otherwise; blacklist at 3+ buyer fraud events. TDD'd |
| AI Phase C — AI-Native Shopping (C.1, C.3, C.4, C.5) | C.3 retail-media `sponsoredRanking` V1 — relevance × bid-share (relevance caps bid dominance), paused/draft excluded — **package removed 2026-09** (08c75df). C.1 assistant graph, C.4 consumer agent, C.5 `scoreSite` — **removed 2026-09** (zero consumers; C.1 re-homed 2026-10 as monolith `ai-routes.ts` `/assistant/plan`). C.2 (LLM substitutions) gated on >10K acceptance rows ❌. TDD'd |
| AI Phase B / Stage 3 (B.1–B.6) | ✅ `substitutionScore` (B.1: 0.6·cosine + 0.3·price + 0.1·brand, size tokens stripped, cosine proxied by token Jaccard until Qwen2 embeddings) replaces S2.4 pack-price heuristic in buyer-app `substitution-card` (same-brand pack now wins); pickpath `sequenceByZone` (B.2) **removed 2026-09** with the pickpath package (08c75df); dispatch `suggestRepositioning` (B.3: hot-zone census via zone surge multiplier — **no order-rate forecast**, that part is aspirational); ai-gateway `support-voice` degraded entry (B.4: **no `parseSupportVoiceIntent` symbol** — degraded string only); order `cxIntent`+`cxReply` (B.5: intents order_status/eta/refund_policy/unknown → canned first reply + optional LLM refine when `LLM_ENABLED`; **no autonomous consent-gated escalation chain** — doc previously overclaimed); moderation reply-suggestions (B.6: canned escalation/reply chain behind `reply-suggestions` feature; **no `classifyTicket`/`suggestReplies` in ai-gateway**). TDD'd |
| AI Phase A / Stage 2.5 (A.1–A.4) | ✅ `packages/ai-gateway`: hard per-call timeout (default 8s, fail open → per-feature degraded deterministic output), LLM circuit breaker (CLOSED/OPEN/HALF_OPEN — 5 failures or timeout, 60s cooldown probe), per-feature+user token-bucket rate limits, `onCall` observability hook (cost/latency/cache/degraded), degraded-outputs registry (reorder/search/voice/substitution/assistant/reply/summary/moderation — **no `pickReorderOrder`/`parseVoiceIntent` symbols, degraded strings + buyer-app `search-intent` parse are the surface; server seam `POST /ai/voice-intent` live 2026-10**); `@faltu/modules/catalog` `rrf.ts` fusion (A.2: RRF k=60 + query-type detection & weights — **in catalog module, not `@faltu/utils/search`**). buyer-app `voice-commerce` (A.4 Surface 1) **removed earlier** — item-list parsing now lives in buyer-app `search-intent` (lexicon merged in from buyer-mobile 2026-10); server seam `POST /ai/voice-intent` added 2026-10. Phone-call surface (Plivo/Deepgram/ElevenLabs) ❌ external seam. TDD'd |
| UX Stage 2 (S2.1–S2.23) | 🧪 Headless UX logic per app package (TDD'd): buyer-app `contextual-chips` (S2.1), `challenge-card` (S2.2), `streak-tier` (S2.3), `substitution-card` (S2.4 — consumes `substitutionScore`), `after-checkout` (S2.5); pickpath `reroutePickPath` (S2.7) + `flagColdChain` (S2.8); delivery-app `tts-nav` (S2.10), `surge-heat` (S2.11), `break-suggest` (S2.12), `earnings-breakdown` (S2.14), `near-home` (S2.15), `fatigue` (S2.16). Web wiring: admin-web + manager-web dark-mode default (S2.23). **Removed with `*-app` shells 2026-08 (commit 93cb085):** S2.6 bento-grid, S2.9 leaderboard, S2.17 fleet-map, S2.18 kyc-steps, S2.19 schedule-shift, S2.21/2.22 ai-reply. **Now landed:** S2.13 delivery-app `crash-safety` — `isFall` accelerometer fall detection (3.5g threshold) + `crashCountdown` 15s "Are you OK?" → auto-escalation, acknowledgement cancels; S2.20 `@faltu/utils/ui` `settlementTimeline` — PENDING→PROCESSING→SUCCESS step bar (`done`/`current`), unknown status renders empty |
| UX Stage 1 (S1.1–S1.15) | 🧪 Headless UX logic per app package (TDD'd): buyer-app `eta-range` (S1.1), `reorder-card` (S1.2), `checkout-steps` (S1.3), `cart-micro` (S1.4); delivery-app `thumb-zone` (S1.6), `urgency` (S1.7), `dnd` (S1.8), `arriving` (S1.9); `@faltu/utils/ui` shared helpers: reduced-motion (S1.13), dark-mode default (S1.10). Web wiring live: buyer-web ETA-range (backend `{etaMin,etaMax}` contract-forward, `etaMinutes` fallback) + cart pulse via `cartAddFeedback`, rider-web offer urgency border + dark default + thumb-zone CSS, picker-web dark default. Palette hexes live in web-tokens (`html.dark` block); apps consume vars only. **Landed 2026-08:** `components.css` shared class layer (`.wrap/.card/.badge/.status/buttons/forms/tables`, light base + `html.dark` ops overrides) adopted by all 9 `*-web` apps; ops apps set `class="dark"` on `<html>`; per-app style.css shrunk 129→6 lines (kitchen) and 304→236 (buyer); spacing + radius token scales added to `tokens.css` **Removed with `*-app` shells 2026-08 (commit 93cb085):** S1.11 short-pick + S1.12 scan-confirm (picker-packer-app). **Landed:** S1.5 `@faltu/utils/ui` `tooltipPosition` (hover-preview placement: above/centered, flip below, viewport clamp) + S1.14 `buttonLoadingState` (loading disables touch + `aria-busy` + `is-loading` class) + S1.15 `skeletonPill` (pill shimmer class, static variant under reduced motion) — UX Stage 1 complete |
| Delivery matching (H3)                | 🧪 Weighted RiderScore live on offer path (Haversine ETA proxy; surge/rating/buyer-ETA as injected seams); **Valhalla ETA seam live** — `@faltu/modules/eta` `createEtaProvider` (road-network `sources_to_targets` when `VALHALLA_URL` set, haversine fail-open on engine error, straight-line otherwise) feeds `etaToStoreMin`/`etaToBuyerMin` factors; H3 res-9 hex index + kRing nearest-rider query live on `GET /dispatch/nearest` (k_ring ≤ 4, 422 OUT_OF_BOUNDS, 400 over-budget). Hungarian batch solver live (`solveBatchAssignment`, O(n³) Kuhn–Munkres, greedy fallback >100 riders, brute-force-verified); 500ms peak-window collector live (`collector.ts`, peak-gated, Hungarian flush, admin status/flush/peak-override routes). Valhalla dev server live (docker-compose platform profile; verified /status); **map-match daemon live** (`@faltu/modules/map-match` — `location.ping` consumer window, 4-fix per-rider `MatchWindow`, Valhalla `trace_route` snap via `VALHALLA_URL`, fail-open no-tiles, emits `location.matched` back; `GET /map-match/tracks/:riderId`, admin `GET /map-match/status`); **NO_GOOD_MATCH escalation live** (≤0.5 pool after radius expansion → `escalateToOps` + capped Ops log; `GET /dispatch/escalations` ops view, `POST /dispatch/escalations/:id/resolve` idempotent ops handling with note; `POST /dispatch/escalations/:id/reassign` force-assign to chosen rider + auto-resolve); **timeout penalty live** (expired offer → `penalizeOnTimeout` counter, docked 0.05/offer in scoring via `getPenaltyCount`, floor 0) |
| Location ingestion pipeline           | 🧪 Validated ingest: bounds/freshness + speed & teleport anomaly guards (422 `SPEED_ANOMALY`/`HEX_JUMP_ANOMALY`; stale pings rejected 400), telemetry fields (speed/heading/accuracy/battery), geohash index + H3 res-9 membership, per-rider 1 ping/5s throttle (429 RATE_LIMITED + Retry-After). **`location.ping` bus event live** (Redpanda integration — emitted after every validated fix via the injected bus sink; **fleet-ops bridge live** — ws-gateway maps `location.ping`/`location.matched` onto the `ops:fleet` fan-out (internal roles, existing ops:* policy); **map-match consumer live** — `@faltu/modules/map-match` daemon (4-fix window → Valhalla snap → `location.matched` bus event, fail-open without tiles)). Scylla still ❌                                                                                                                                                                                                                                                                                                                                                            |
| Recommendations service               | 🧪 Co-purchase + popularity on OrderItem history (`GET /stores/:storeId/recommendations`); :3020 ONNX re-ranker ❌                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Dynamic pricing                       | 🧪 Rule-based surge multiplier live (`GET /dispatch/surge`; demand/supply × peak × rain, cap 3.0) feeding Delivery Matching; **surge zone detection live** (`GET /dispatch/surge/zones` — H3 res-7 demand×supply cells, per-zone multiplier; offer path consumes the store's zone via `getZoneSurgeMultiplier`); fee itemization live at checkout (surge applied to city delivery fee, `surgeMultiplier`/`surgeFeePaisa`/charged `deliveryFeePaisa` persisted on Order). ML forecast still ❌; **weather feed live** (`weatherAt` seam — `createHttpWeatherProvider` reads Open-Meteo-compatible current rain when `WEATHER_FEED_URL` set, one anchor-city read per call applied to all zones, fail-open → dry; unset = prior dry behavior) (5-min zone precompute cache live — `precomputeZoneSurgeCache` startup + interval writer, cache-first seam read); **per-city surge peak bands live** (`peakBandsForCell` seam via zone→city mapping, city-timezone store hours in kitchen/config)                                                                                                                                                                                                                             |
| Fraud ML                              | 🧪 Tier-1 order fraud rules live (`FraudScore` audit per order): temporal-anomaly (new account + late night) + amount-spike (3σ / 7-day) + device/address velocity (Redis TTL windows: >2 accounts/address/1h, >5 accounts/device/24h; `deviceId`+`deliveryAddress` persisted on Order). Tier-2 code-able ML ensemble live (`deviceVelocityScore` × rules 0.7/0.3, per-device 24h fingerprint window `faltu:fraud:events:{deviceId}` → `tier2.velocityScore`/`tier2.score` on verdict; absent window → velocity 0, still blended). Tier-3 LLM advisory live (rules score > 0.6 → Ollama/qwen via `@faltu/ai-gateway`, logged `llmScore`/`llmReasoning`/`llmSuggestion`, decision never changed; `LLM_ENABLED=1`). **Card velocity live via mock PSP fingerprint seam** — `CheckoutBody.cardToken` → `mockCardFingerprint` (sha256 hex16, `Payment.cardFingerprint` column) → `onCardUse` window `faltu:fraud:cards:{fp}` (10-min sliding per VelocityCounter); >3 orders/10min escalates FraudScore to REVIEW + `card_velocity` rule. Real PSP swaps the `cardFingerprint` dep for its network token. Tier-2 LSTM half ❌                                                                       |
| Separate API gateway process          | Monolith is edge                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Header API versioning product         | 🧪 Live on monolith: `Accept-Version` negotiation (date format) + `Faltu-Version`/`Faltu-Latest-Version`/RFC 9745 `Deprecation`/RFC 8594 `Sunset` headers, 410 `version_sunset` + 400 `unknown_version`. Two versions served (2026-07-01 deprecated, 2026-08-01 current); per-version handler fork live on `GET /orders` (v2 `{ orders, meta }` shape) |
| Redpanda / Flink / Temporal / Scylla  | Redpanda ✅ dev (compose platform profile :19092) — `@faltu/modules/event-bus`: ws:broadcast mirror + `location.ping` / `notification.created` / `fraud.verdict` domain events (bus sink injected at monolith; Redis/Postgres stay SoT), consumers: ws-gateway fan-out + monolith bus monitor. **Outbox publisher live** — polling order_events → `order.transitions` on `faltu.events` every 5s (Redis cursor, restart-safe, duplicate-tolerant). **Analytics events leg live** — `faltu.analytics` topic + `createAnalyticsEmitter` (same no-throw contract), monolith emits `order:placed` (PENDING_PAYMENT→PAYMENT_CONFIRMED), `order:delivered`, `order:substituted`; `faltu-analytics-monitor` consumer logs them. **Client SDK + ingest live** — `@faltu/analytics` (`packages/analytics`; batch 100/30s, offline queue via injectable storage, PII scrub, flat-prop strip, snake_case validation, sampleRate) → `POST /analytics/events` (`validateEventBatch` re-scrubs, mirrors accepted onto the bus). ScyllaDB/warehouse projection still ❌. **Flink ❌ absent** — no `infra/flink/` jobs or Compose service exist; no Flink projection is deployed. Ads counters are currently incremented directly in the monolith on a best-effort basis (no dedupe/reconciliation). **Temporal ❌ (worker absent)** — `apps/backend/temporal-worker` does not exist in the working tree (status verified 2026-10-21; the earlier "builds with 3 sagas" claim was drift). The unused `temporal` / `temporal-ui` Compose services were removed in the Phase 5 cleanup; ADR-035 remains Proposed. The in-process cancel/refund path remains the only live saga-like flow.                                                                                                                                                                                                                  |
| HTTPS termination / alerting / paging | Local HTTP only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Real PSP + FCM/APNs/SMS               | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

---

## Prisma models (durable OLTP)

`Store` `Product` `User` `Order` `OrderEvent` `OrderItem` `Payment` `ProcessedWebhook` `DispatchAssignment`
`DispatchOffer` `StockSlot` `Picklist` `PicklistItem` `Notification` `DeviceToken` `NotificationPreference`
`WelfareAccrual` `WelfareFiling` `ReturnRequest` `FraudScore` `FeatureFlag` `PartnerWebhook` `ModerationResult`
`BlocklistEntry` `ModerationRule` `ModerationReview` `PayoutSettlement` `Payout` `PayoutClawback` `FinancialSettlement`
`WebhookDelivery`

Anything not backed here is KV/prototype until a migration lands.

---

## ADR honesty

| ADR                         | Claim vs reality                                  |
| --------------------------- | ------------------------------------------------- |
| 002/010 Order SM            | ✅                                                |
| 005 Paisa                   | ✅                                                |
| 011 Webhook idempotency     | ✅ (ledger)                                       |
| 013 Layering / 015 monolith | ✅ spine                                          |
| 021 AI assistant            | 🧪 graph + fallbacks                              |
| 023–028 identity stack      | 🧪 seams                                          |
| 029 Typesense               | 🧪 client; PG default                             |
| 030 Redpanda                | ✅ bus live (dev compose; mirror + domain events) |
| 031 PG OLTP                 | ✅                                                |
| 032 Expo                    | 🧪 shells                                         |
| 035 Temporal                | ❌ worker package removed 2026-10 (commit 542714e); ADR-035 documents the saga design that was never wired |
| 036 API GW process          | ❌                                                |
| 037 Redis sessions          | 🧪/partial                                        |
| 039 Geohash                 | ✅ dispatch index                                 |
| 040–041 maps/location       | ❌ / partial pings                                |

---

## HTTP surface

**Current route groups (inspect handlers and OpenAPI for exact methods):** `/health*` `/readyz` `/metrics` `/openapi.*` `/me` `/auth/*` `/ai*` `/assistant*` `/spark*` `/images*` `/orders*` `/payments*` `/inventory*` `/supplier*` `/ads*` `/notifications*` `/compliance*` `/payouts*` `/returns*` `/support*` `/dispatch*` `/map-match*` `/darkstore*` `/stores*` `/catalog/search` `/cart*` `/config*` `/webhooks*` `/moderation*` `/favorites*` `/ops*` and `/policy/decide`.

The runtime gate `ENABLE_PROTOTYPES` is not present. This list describes mounted route groups, not a guarantee that every handler is production-ready or part of the public contract. The API contract checker and [API_CONTRACT_MATRIX.md](./API_CONTRACT_MATRIX.md) define documented operations; verify the current composition root before changing a route.

---

## Infrastructure

| Component                          | Status   |
| ---------------------------------- | -------- |
| PostgreSQL + Redis (compose)       | ✅ local |
| CI typecheck/lint/test/build       | ✅       |
| Docker images monolith/ws          | ✅ CI    |
| Redpanda / Temporal / multi-region | ❌       |
| HTTPS / alerting / SLO burn        | ❌       |
| `/metrics` basic counters          | ✅ basic |

---

## Buyer-Web UX Fixes (2026-08-25)

Browser testing via CDP identified 26 UX issues. First batch fixed:

| Fix | Priority | Status |
|-----|----------|--------|
| Modal focus trap + Escape key (P0-4) | High | ✅ |
| Scroll/focus preservation on re-render (P0-1) | High | ✅ |
| Product card action buttons simplified (P0-3) | High | ✅ |
| Skip-link visible on focus (P1-5) | Medium | ✅ |
| Floating cart / bottom nav z-index fix (P2-10) | Medium | ✅ |
| Touch targets 44px minimum (P2-11) | Medium | ✅ |
| Scroll affordances for chips/stores (P2-12/13) | Medium | ✅ |
| Checkout loading overlay (P4-18) | Medium | ✅ |

**Files modified:** `apps/buyer-web/src/main.ts`, `apps/buyer-web/src/style.css`, `packages/modules/web-tokens/tokens.css`, `packages/modules/web-tokens/rn-tokens.ts`, `packages/modules/web-tokens/tokens.test.ts`

---

## Swiggy-style UX (2026-08)

| Component                           | Status | Notes                                                                 |
| ----------------------------------- | ------ | --------------------------------------------------------------------- |
| Discovery rails (trending/fast/top) | ✅     | Horizontal scroll sections per Swiggy pattern                         |
| Bottom sheet cart                   | ✅     | Slide-up panel with fee breakdown, quantity controls                  |
| Contextual empty states             | ✅     | No restaurants, no results, cart empty, orders empty, API error       |
| Bottom nav (Cart for all modes)     | ✅     | Both food & grocery show Home/Categories/Cart/Account                 |
| Scroll-aware floating cart          | ✅     | Hide on scroll down, show on scroll up                                |
| Store card images                   | ✅     | Lazy-loaded, offer badges, cuisine tags, distance, price level       |
| Search trending chips               | ✅     | Popular searches on focus                                             |
| Cart fee breakdown                  | ✅     | Item total, delivery, promo, to pay — **no client tax**; payable matches `createOrder` (subtotal+fee+tip−discount) |
| MRP strikethrough + discount %      | ✅     | Grocery product cards with savings badges                             |
| Fly-to-cart animation               | ✅     | +1 element animates to floating cart                                  |
| Typography tokens                   | ✅     | Scale (xs-3xl), weights, line-heights, letter-spacing                 |
| Shadow/elevation tokens             | ✅     | xs-2xl with light/dark variants                                       |
| Transition tokens                   | ✅     | Durations, easings, composites                                        |
| Touch target enforcement            | ✅     | 44px minimum, category chips fixed to 44px                            |
| Responsive breakpoints              | ✅     | 1024px (3-col), 1440px (4-col, 1200px max-width)                      |
| Hover/active states                 | ✅     | Product cards, badges, category cards                                 |
| Hardcoded colors → tokens           | ✅     | 20+ replacements to CSS variables, scrim token                        |
| Empty state CTA styles              | ✅     | Accent pill buttons for empty state actions                           |
| Empty state suggestion chips        | ✅     | Popular search suggestions in empty search                            |
| Cart bottom sheet styles            | ✅     | Collapsed bar + expanded panel with full breakdown                    |
| Store card enhanced styles          | ✅     | Image (120px), offer badge, content layout                            |
| Discovery rail styles               | ✅     | Horizontal scroll with snap                                           |
| Home feed API                       | ✅     | GET /feed/home with trending/top/fast/popular + personalization       |
| StoreProduct packSize field         | ✅     | Prisma + API + client + PDP/variant chips (2026-10-03 overhaul)        |
| on() function fix                   | ✅     | Accept EventListenerOrEventListenerObject for event handlers          |
| Full-screen search overlay          | ✅     | Dedicated discovery: recent, trending, categories, live results       |
| Mode-specific visual personalities  | ✅     | Food=warm orange, Grocery=cool blue via data-mode attribute           |
| Grocery pack size on cards          | ✅     | Pack size displayed on product cards                                  |
| Restaurant distance on cards        | ✅     | Distance (km) shown in store meta                                    |
| Restaurant price level on cards     | ✅     | ₹/₹₹/₹₹₹ indicator on store cards                                   |
| Solid ADD button for grocery        | ✅     | Accent-colored ADD button (not ghost)                                 |
| Recent searches persistence         | ✅     | Loaded from localStorage on boot, saved on search                     |
| Cart Escape key dismiss             | ✅     | Escape closes cart sheet                                              |
| Cart sheet keyboard accessible      | ✅     | role="button", tabindex, onkeydown on collapsed bar                   |
| window.prompt → showInlineForm      | ✅     | OTP and delivery note use inline forms                                |
| Duplicate search listener removed   | ✅     | Single input handler                                                  |
| Orders empty state                  | ✅     | "No orders yet" with CTA                                             |
| Category-filtered empty state       | ✅     | "No products in X" with clear filter CTA                              |
| API error state                     | ✅     | "Something went wrong" with retry CTA                                 |
| Location/profile Escape to close    | ✅     | Escape key closes both dropdowns                                      |
| Promo dots keyboard navigation      | ✅     | Arrow keys navigate promo pagination dots                             |
| Mode accent CSS variables           | ✅     | --mode-accent, --mode-accent-pale per mode                            |
| Service switcher mode accent        | ✅     | Pill uses --mode-accent                                               |
| Category chip active mode accent    | ✅     | Active chip uses --mode-accent                                        |
| Feed N+1 fix                        | ✅     | Batch rating fetch via Promise.all                                    |
| Feed personalization                | ✅     | Time-based (lunch/dinner/breakfast) + user history sections           |
| Feed userId from JWT                | ✅     | Route extracts userId, passes to feed builder                         |
| Store categories endpoint           | ✅     | GET /stores/:storeId/categories for tab bar                           |
| Fly-to-cart z-index tokens          | ✅     | Uses --z-toast instead of hardcoded 9999                              |
| Cart sheet transition speed         | ✅     | 200ms (was 300ms)                                                     |
| Cart bounce simplified              | ✅     | 250ms scale(1→1.05→1)                                                 |
| Order status connector animation    | ✅     | Progressive fill on done connectors                                   |
| Store card image height             | ✅     | 120px (was 100px)                                                     |
| Product thumbnail size              | ✅     | 100px (was 80px)                                                      |
| Scrim token                         | ✅     | --color-scrim in light/dark modes                                     |
| Prep active glow token              | ✅     | Uses color-mix with --color-accent                                    |
| Address management API              | ✅     | CRUD endpoints for user addresses                                     |
| Wallet balance + topup API          | ✅     | Balance, topup, transactions, deduct                                  |
| Per-item customizations in cart     | ✅     | Cart items support customization array                                |
| Promo apply at checkout             | ✅     | POST /cart/apply-promo with discount calculation                      |
| Multi-step checkout flow            | ✅     | Address → Offer → Payment → Confirm with step indicator               |
| Search typo correction              | ✅     | Fuzzy matching + common misspellings + "Did you mean?"                |
| Delivery partner card               | ✅     | Name, vehicle, call button in order tracking                          |
| Order tracking live map             | ✅     | buyer-web: OSM embed on the rider fix (`lib/maps.ts`, no SDK); buyer-mobile: `RiderMap.native.tsx` react-native-maps strip (Android needs `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` at prebuild — see `.env.example`); web build self-hides; WS `location.updated` already feeds fresh fixes |
| Food vs grocery timeline labels     | ✅     | Different step labels per mode                                        |
| Prominent ETA display               | ✅     | Large ETA with icon in order tracking                                 |
| Service worker / offline support    | ✅     | Network-first caching, offline retry queue                            |
| Two-column desktop layout           | ✅     | Fixed right cart panel ≥769px (grid approach replaced — see lessons)  |
| Order cards                         | ✅     | Card-based order list with status, items, actions                     |
| Pull-to-refresh                     | ✅     | Touch gesture on mobile with spinner animation                        |
| Home feed API (wired)               | ✅     | GET /feed/home mounted 2026-08 — was orphaned module before           |
| Discovery rails (browser-verified)  | ✅     | 6 sections render: time-based, recently ordered, trending, top rated  |
| Mode accent via html[data-mode]     | ✅     | grocery #2563eb / restaurants #ea580c — verified in browser           |
| Full-screen search overlay          | ❌     | Not built (prior claim false) — inline autocomplete + recent chips    |
| Search typo correction UI           | 🧪     | fuzzyMatch() exists; no dedicated results surface                     |
| Toast host layout fix               | ✅     | #toast-container fixed overlay — was stretching grid row 963px        |

**Browser verification (2026-08, puppeteer + system Chrome):** 19/19 ui-ux tests pass (visual, a11y, perf, console). Desktop two-column, discovery rails, mode accents, add-to-cart → floating cart, fee summary all screenshot-verified. `pnpm verify` gates green.

**Remaining (deferred):**
- Full-screen search discovery overlay (spec §6 "dedicated discovery experience")
- Mode-differentiated rail content (feed is store-based; needs per-mode sections when catalog grows)

---

## Voice search (2026-10)

| Item | Status | Notes |
|---|---|---|
| Mobile voice panel (Mode A → search) | ✅ | mic entries on **home row + search screen** → permission → listening overlay → partial/final/low-confidence/error states; commits into SearchScreen query + recents |
| Mode B partial intents | 🧪 | budget / category / inStock via `search-intent.ts`; diet/veg UNSUPPORTED (documented, not faked) |
| Reducer late-error guard | ✅ | `ERROR` ignored in idle/cancelled/low_confidence/finalizing — late native `no-speech` can't hijack a committed transcript |
| Real ASR start (Android) | ✅ | `expo-speech-recognition`; E2E-verified native handshake (green mic chip + real `no-speech` → friendly copy) |
| iOS ASR | ❌ | mic/speech usage strings present; NOT VERIFIED (no mac) |
| buyer-web Web Speech | ✅ | `en-IN`, single-session toggle-cancel, friendly `VOICE_WEB_ERRORS` copy (no raw codes) |
| Maestro voice suite | ✅ | 6 flows green — real permission + real ASR start, transcripts MOCKED via `__DEV__` seam (`.maestro/voice/`) |
| Voice analytics | ✅ | local `voice.start/final/success/error/cancel` logEvent → Sentry breadcrumb (not yet on ingest) |
| Mode C voice cart / Mode D voice checkout | ❌ | out of scope this pass |

Docs: [`apps/buyer-voice.md`](apps/buyer-voice.md). Tests: `useVoiceSession.test.ts` (15).

---

## Documentation accuracy

| Doc                  | Trust                           |
| -------------------- | ------------------------------- |
| This file + code     | High                            |
| STAGE1–5 checklists  | High (lite)                     |
| API.md / openapi     | Partial (spine)                 |
| ROADMAP.md           | **Aspirational** — not ship log |
| ARCHITECTURE.md      | Mixed target design             |
| old CHANGELOG        | Historical noise only           |
| apps/* product specs | Often aspirational              |

---

## Smoke (spine)

```bash
make setup && make dev
pnpm demo:e2e && pnpm ws:smoke
pnpm verify
```

Run the monolith with `RATE_LIMIT_MAX=100000` for `demo:e2e` — the suite makes thousands of calls and the global limiter
(default 200 req/min) 429s mid-run. `demo:e2e` verified green E2E (fresh seed → full happy/fail/cart/reorder/pins/
returns/offers path) on 2026-08-03.


---

## Targeted execution re-check — 2026-11-06 (supersedes the 2026-11-04 execution snapshot)

**Exact source baseline:** `master` at `89c768f6320de3bdc57309a4be0e325ec9d41300`. This remains a targeted source/status re-check, not a complete re-audit of every app or workflow.

- **CI:** PR #123's independent integration/Docker diagnostics and aggregate fail-closed result are merged. Latest master run [42135846167](https://github.com/mbaliram00-wq/faltu-project/actions/runs/42135846167), retry attempt 2, failed before runner allocation: gate, integration, Docker and aggregate all report `runner_id=0`, empty runner name and `steps=[]`. Failed job logs return `BlobNotFound`; no artifacts are available. No pnpm, test, migration, Docker or build command is evidenced as executed. The metadata does not establish whether the scheduler cause is billing, policy, entitlement, concurrency or GitHub runner availability. Track under issue #54; owner inspection of repository/account Actions settings and hosted-runner/billing policy is required.
- **CI governance:** the workflow aggregate exists, but branch-protection / required-check enforcement is not verified. Branch-protection and ruleset reads were denied by the available GitHub connection. Do not claim merge protection is enabled.
- **Supplier access:** PR #125 is merged. Current supplier routes require non-admin store scope and DB-backed `canManageStore` for store reads, replenishment creation and receipt execution; the monolith resolves the target receipt store before authorizing replays. Source is present; focused supplier tests have not executed. Issue #124 remains open for runtime verification.
- **Supplier receipt integrity:** PR #136 is merged. Current service reserves cumulative PENDING + COMMITTED receipt quantity under PostgreSQL request-row and receipt-ID locks, and replays inventory through the durable `StockOperation` key `supplier-receipt:<receiptId>`. The PostgreSQL integration suite is present but unexecuted. Issue #126 remains open.
- **Webhook outbox:** PR #113 and follow-up lease/finalization changes from PRs #139/#140 are merged. Current master uses bounded five-row PostgreSQL claims, DB-clock renewable per-delivery leases, pre-POST ownership renewal, heartbeat during outbound requests, 3s DNS / 8s HTTP deadlines and transactional delivery + parent failure-streak finalization. Four PostgreSQL integration scenarios are present but have not executed. Issue #121 remains open pending a successful exact-head integration run; delivery is at-least-once, not exactly-once.
- **Support refunds:** the durable Support refund/cancellation implementation and PostgreSQL-backed J9 interleaving test are present in master. Issue #145 remains open because the Postgres/Redis integration, migration and focused package suites have not executed.
- **Payout destination:** PR [#156](https://github.com/mbaliram00-wq/faltu-project/pull/156) is merged. The payout route has no PSP injection, the shared Razorpay provider exposes no payout operation, and `POST /payouts/payout` creates only an idempotent `PENDING` ledger row. Caller-supplied `razorpayFundAccountId` remains rejected with `PAYOUT_DESTINATION_UNVERIFIED`. A verified beneficiary registry, account-change lifecycle/review and atomic settlement claim are not implemented; live transfers remain disabled. Issue #31 stays open.
- **Rider eligibility:** no reviewed-rider persistence model or production dispatch gate is present. Legal/Operations policy, minimal fields, retention, reviewer authorization and existing-rider/active-assignment rollout need approval first. Do not infer approval from role or prior work; do not collect raw Aadhaar by default. Issue #98 remains open.
- **Cleanup batch:** PRs #141–#143 and #146 are merged (coverage policy, mobile dependency trim, duplicate implementation audit, and manager-mobile action safety). Tests/builds remain subject to an executable CI run.

**Verification boundary:** This GitHub-only pass inspected current source and metadata, retried the failed master jobs, and updated audit tracking. It did not run local pnpm/Vitest/Prisma/Docker commands, Android/iOS builds, or device tests. Test files and implementations are not test-pass evidence.


## Dispatch escalation scope — merged via PR #158 (2026-11-06)

PR [#158](https://github.com/mbaliram00-wq/faltu-project/pull/158) is merged and issue [#157](https://github.com/mbaliram00-wq/faltu-project/issues/157) is closed. Partner/manager reads of `GET /dispatch/escalations` are filtered by each event's target order using a batched database-backed entitlement check. Resolve and reassign now authorize the event's target order before mutation. The monolith checks persisted `Order.storeId`, partner ownership and active manager Staff assignment; admin/support retain global access. The route regression tests are authored but have not executed; issue #129 for the original direct assignment/offers surface remains open for runtime verification.


## Latest merged-state verification ledger — 2026-11-06

**Exact master head:** `b5a898132e1d1bf712ffc6de2be5156b396746a3`.

- **Cleanup documentation:** PR [#155](https://github.com/mbaliram00-wq/faltu-project/pull/155) merged. Its execution ledger is now part of master, but earlier source snapshots in this document remain historical.
- **Payout release safety:** PR [#156](https://github.com/mbaliram00-wq/faltu-project/pull/156) merged. Payout creation is ledger-only and the payment provider has no payout API. This is intentionally a safety restriction, not payout capability completion.
- **Dispatch escalation tenant scope:** PR [#158](https://github.com/mbaliram00-wq/faltu-project/pull/158) merged; issue #157 closed. Partner/manager list reads and escalation mutations use persisted target-order store authorization. Regression tests were added but not executed.
- **Direct dispatch assignment scope:** PR #149 remains closed without formal merge. Its target-order guard is present in current master from source reconciliation; issue #129 remains open until focused tests and full verification execute.
- **Support refund safety:** PR #144 remains closed without formal merge. Durable refund/cancellation source is present, but issue #145 remains open pending PostgreSQL/Redis migration and integration execution.
- **Current master CI:** push run [#1211](https://github.com/mbaliram00-wq/faltu-project/actions/runs/42186605079), head above, failed before runner allocation. Gate, integration, Docker and required aggregate each report `runner_id: 0`, empty runner name and zero steps; Expo Android was skipped. No test, typecheck, build, Docker or migration command executed.
- **Verification boundary:** GitHub source and metadata were inspected. No local checkout, package command, database migration, integration suite or physical-device test was run in this session. Merged source is not equivalent to verified runtime behavior.


## Open-issue remediation re-check — 2026-11-06 (current master)

**Exact source baseline:** `master` at `113c4cc7e90b7dba6e96075973580a024983f667`. This is a source/issue reconciliation, not a runtime verification report.

### Implemented on master; execution evidence still required

| Issue | Current source state | Remaining proof |
|---|---|---|
| [#28](https://github.com/mbaliram00-wq/faltu-project/issues/28) | Demo inventory probes use the seeded admin identity; production store authorization is unchanged. | `pnpm demo:e2e`, integration and exact-head CI. |
| [#29](https://github.com/mbaliram00-wq/faltu-project/issues/29), [#102](https://github.com/mbaliram00-wq/faltu-project/issues/102) | AST-based Vitest declaration counting and regenerated `docs/TEST_CATALOG.md` are on master. | Generator tests, deterministic regeneration and `pnpm check:docs`. |
| [#53](https://github.com/mbaliram00-wq/faltu-project/issues/53) | WS handshakes and connected sockets revalidate opaque session, revocation, account role, active staff assignment and partner ownership; checks run at a bounded 3s interval and fail closed. | Isolated Postgres/Redis integration suite, cross-store tests and measured revocation latency. |
| [#120](https://github.com/mbaliram00-wq/faltu-project/issues/120) | Device tokens have one global owner; transfer, user-scoped delete and stale-logout fencing are implemented. | PostgreSQL integration plus physical Android offline/process-killed/account-switch tests. |
| [#121](https://github.com/mbaliram00-wq/faltu-project/issues/121) | Outbox uses bounded Postgres claims, per-delivery renewable leases, heartbeat and transactional finalization; delivery is at-least-once. | Four Postgres concurrency/lease integration scenarios and exact-head CI. |
| [#122](https://github.com/mbaliram00-wq/faltu-project/issues/122) | CI runs gate, integration and Docker independently; required aggregate still fails closed on missing/failed applicable jobs. | Workflow execution on a functioning runner and aggregate failure-path verification. |
| [#124](https://github.com/mbaliram00-wq/faltu-project/issues/124), [#126](https://github.com/mbaliram00-wq/faltu-project/issues/126) | Supplier routes enforce persisted store access and product/store matching; receipt quantity is reserved cumulatively under Postgres locks and inventory retry uses a stable StockOperation key. | Supplier route suite and Postgres concurrency/recovery integration suite. |
| [#128](https://github.com/mbaliram00-wq/faltu-project/issues/128) | Global welfare reports/accruals are limited to admin/support; rider transparency is self-only. | Authorization tests and exact-head `pnpm verify`. |
| [#129](https://github.com/mbaliram00-wq/faltu-project/issues/129) | Manual dispatch assignment/offers require server-resolved target-order store entitlement for partner/manager; missing seam denies. | Route regression tests, integration and full verification. |
| [#131](https://github.com/mbaliram00-wq/faltu-project/issues/131) | Business reports allow only partner/manager/admin/support; partner ownership and active manager Staff assignment are database-derived. | Role-denial tests and exact-head `pnpm verify`. |
| [#145](https://github.com/mbaliram00-wq/faltu-project/issues/145) | Durable Support refund claim, advisory-lock serialization, idempotency and PostgreSQL J9 interleaving are present in source. | Clean-baseline migration, J9 and focused package suites against isolated Postgres/Redis. |

### Incomplete by design — requires external approval or owner action

| Issue | Why code is not being guessed |
|---|---|
| [#31](https://github.com/mbaliram00-wq/faltu-project/issues/31) | Live PSP payout remains disabled. Beneficiary identity, verification method, account-change review/revocation and Finance/Compliance approval are not supplied. PR #160 added an atomic settlement claim and ledger insert, not disbursement. |
| [#32](https://github.com/mbaliram00-wq/faltu-project/issues/32) | Trusted `ops`/`finance` provisioning authority and audit process are not defined; OTP must not become a role-grant mechanism. |
| [#54](https://github.com/mbaliram00-wq/faltu-project/issues/54) | Hosted Actions jobs are failing before runner allocation; this cannot be repaired by changing application source or weakening CI. |
| [#97](https://github.com/mbaliram00-wq/faltu-project/issues/97) | SMS provider contract, pricing, throughput, delivery receipts and approved spend ceilings are unavailable; retain conservative existing limits. |
| [#98](https://github.com/mbaliram00-wq/faltu-project/issues/98) | Rider eligibility requires reviewed Legal/Operations policy, minimal fields, reviewer authority, existing-rider backfill and active-delivery rollout. No automatic approval or blanket lockout. |
| [#99](https://github.com/mbaliram00-wq/faltu-project/issues/99) | Private KYC evidence storage needs approved data categories, retention/deletion, reviewer permissions, key management and privacy sign-off; public images remain unsuitable. |
| [#101](https://github.com/mbaliram00-wq/faltu-project/issues/101) | ₹25 is an explicitly unapproved placeholder. No amount, rate dimensions or effective date may be invented; historical settlement snapshots must remain immutable. |
| [#154](https://github.com/mbaliram00-wq/faltu-project/issues/154) | Branch protection/rulesets require repository-owner plan/settings access; do not publish the private repository or invent required-check names. |

### Product and release-readiness work still open

- [#25](https://github.com/mbaliram00-wq/faltu-project/issues/25) and [#32](https://github.com/mbaliram00-wq/faltu-project/issues/32): complete mounted route-to-role matrix and trusted provisioning evidence.
- [#26](https://github.com/mbaliram00-wq/faltu-project/issues/26), [#59](https://github.com/mbaliram00-wq/faltu-project/issues/59), [#71](https://github.com/mbaliram00-wq/faltu-project/issues/71): end-to-end app/role audit, dark-store/picker operational UX and rider eight-phase readiness; require builds and physical-device evidence.
- [#92](https://github.com/mbaliram00-wq/faltu-project/issues/92): all nine mobile manifests now declare Expo `~58.0.22`, React `19.3.0`, React Native `0.88.1` and TypeScript `~6.0.3`; compatibility checks, clean frozen install, Android builds and device journeys remain unexecuted.

### Latest CI evidence

Master workflow [run #1218](https://github.com/mbaliram00-wq/faltu-project/actions/runs/42210874931), exact SHA `113c4cc7e90b7dba6e96075973580a024983f667`, was retried once (attempt 2). Gate, integration, Docker and Required CI result again reported `runner_id: 0`, empty runner name and `steps: []`; Expo Android was skipped. No project test, build, migration or documentation command ran. This is a runner allocation failure, not a source-test result.

**Status:** source fixes are integrated across multiple tracked items, but the open issue queue is not all fixed, runtime verification is not complete, and Faltu is not production-ready. Do not close verification issues or enable money movement based on source presence alone.


## Post-merge verification update — 2026-11-06

**Exact master baseline:** `b099ba9f9619b07954f7323439939218b55e24d6`.

PRs [#161](https://github.com/mbaliram00-wq/faltu-project/pull/161), [#162](https://github.com/mbaliram00-wq/faltu-project/pull/162) and [#163](https://github.com/mbaliram00-wq/faltu-project/pull/163) are now merged. The open-PR queue is empty at this check. Their merged source is not runtime verification.

### Post-merge scope

- **#162 — WebSocket entitlement coverage:** the real Postgres/Redis integration suite now contains 11 cases. The two new cases assert store-A order events are not delivered to a store-B picker socket, and measure staff-deactivation revocation against a 5-second test ceiling using the production 3-second poll / 1.5-second authorization timeout configuration.
- **#163 — dispatch target-order authorization:** the monolith now delegates to `canManageOrderStore`, which loads the target order's persisted `storeId` and calls the existing database-backed `canManageStore`. The new isolated-Postgres integration test covers partner ownership, active manager Staff mapping, cross-store denial, stale JWT `storeId`, inactive Staff and missing orders. Existing dispatch route tests cover route-level denial, authorized paths, missing-seam fail-closed behavior and global admin/support access.
- **#161 — documentation reconciliation:** current issue/source state and outstanding execution/policy blockers are recorded. The later master commit regenerated `docs/TEST_CATALOG.md` after the #162/#163 additions.

### Current verification evidence

Master CI [run #1222](https://github.com/mbaliram00-wq/faltu-project/actions/runs/42224824839) targets the exact master SHA above and completed with failure before any runner step. The raw jobs report:

| Job | Result | Runner | Steps |
|---|---|---:|---:|
| `gate (24)` | failure | 0 | 0 |
| `integration` | failure | 0 | 0 |
| `docker` | failure | 0 | 0 |
| `Required CI result` | failure | 0 | 0 |
| `expo-sdk58-android` | skipped | — | 0 |

Each required job started and completed within roughly 1–3 seconds, with `runner_id: 0`, empty runner name and no steps. No unit test, Postgres/Redis integration test, migration, typecheck, documentation check, Docker build or Android build ran. This is not evidence that the source tests passed or failed; the runner never started them.

The CI workflow declares GitHub-hosted `ubuntu-latest` runners. The connector cannot inspect repository Actions policy, hosted-runner entitlement or account billing/spending settings. Issue [#54](https://github.com/mbaliram00-wq/faltu-project/issues/54) remains an owner-side blocker. Branch protection is also still not enabled on `master` (`protected: false)); keep issue [#154](https://github.com/mbaliram00-wq/faltu-project/issues/154) open and keep the repository private.

### Required next execution

1. Owner resolves runner allocation using repository Actions settings, account/organization policy and billing/spending controls; rerun a minimal workflow.
2. Run the exact-head gate, dispatch route tests, isolated-Postgres dispatch integration, and Postgres/Redis WebSocket suite on the current master.
3. Run `pnpm verify`, `pnpm check:docs`, Docker builds and the applicable mobile build/device matrix; record actual logs and device/build identifiers.
4. Close #53 and #129 only after their exact acceptance tests pass. Do not enable PSP transfers or infer rider/KYC/rate-card policy from these merges.

**Status:** PRs #161–#163 are merged, but the repo is still not verification-complete or production-ready. No test or build result is claimed by this update.


## Master reconciliation update — 2026-11-06 (local run)

**Exact branch head:** `a66e5293` (`chore/reconcile-master-20261107` = `b099ba9f9…` + 6 cherry-picked local fix commits, no conflicts). Pre-reconcile local master preserved at `backup/pre-reconcile-20261107` (`27769b3a`); the 6 fixes were landlocked on the diverged local master (`59fee7de` merge-base) while origin/master advanced 64 commits.

Cherry-picked fixes: `cb372449` integration test-DB drop, `9a6e8cb4` rider i18n dictionaries, `9c30da2d` menuStore validation arg, `e6547e90` COD tender method, `78ec335c` advisory-lock scalar per file, `27769b3a` supplier/webhook stale mocks.

**Evidence — all on the exact head above, run locally (Actions still down, run #1222 zero steps; these are local results, not CI):**
- `pnpm test`: 3238 passed / 1 skipped / 0 failed (290+1 files). Closes the 24 unit failures recorded in lessons-ledger 2026-11-06 as master debt (`rider-labels`, `delivery-app/i18n`, `restaurant-mobile/i18n`, `proof-privacy`, `proof-cod`, `supplier.routes`, `receipt-idempotency`).
- `pnpm typecheck` exit 0. `pnpm build` exit 0 including `pnpm --filter @faltu/restaurant-mobile build` (`tsc --noEmit` green — the ringer.ts TS2339 verify blocker from lessons 2026-11-03 no longer reproduces on this head).
- `pnpm check:monorepo` PASS=186 FAIL=0 WARN=26.
- `pnpm test:integration`: run 1 → 134/134 passed; run 2 → 1 load-order flake in `webhooks.delivery` 45s-lease scenario (75s wall), isolated rerun → 4/4, exit 0. Disposable test DB created, seeded, dropped; compose containers cleaned each run. Integration exit code is 0 when tests pass — the SIGTERM'd spawned watcher (`scripts/setup-integration.ts:358`) only prints `ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL` teardown noise.

**Status:** Partial — reconciliation verified locally; GitHub CI evidence still pending owner-side runner/billing fix (#54, #154).
