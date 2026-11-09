# Rider partner operational readiness — 2026-10-31

**Status:** Execution plan opened; implementation is not yet complete. This document is the phase gate for the Faltu rider app, not a claim that all eight phases have shipped.

## Execution update — 2026-11-10

- Added live-server integration journeys J10 (restaurant food) and J11 (grocery/dark store) for the rider failure path: pickup → transit → customer unavailable → re-attempt → second failed attempt → return to store.
- Both journeys assert the authoritative order status, two persisted `CUSTOMER_UNAVAILABLE` reason notes, absence of a `DELIVERED` event, and denial of a rider retry after `RETURNED`.
- These tests are authored on a follow-up branch. They have **not** executed: the repository's Actions runner allocation issue (#54) still fails before steps are assigned. No passing verification is claimed.


**Scope:** Food delivery and grocery/quick commerce only. Primary app: `apps/delivery-mobile`; shared rider domain: `apps/delivery-app`; backend modules: `packages/modules/order` and `packages/modules/dispatch`; partner handover surface: `apps/restaurant-mobile` and the dark-store/picker workflow.

## Evidence rules

- **Observed Swiggy public facts:** the Play Store listing describes one delivery-partner app for restaurant food and Instamart grocery, flexible shifts, online training, incentives, weekly payouts, in-app voice calling and emergency/live-order support. Swiggy's public rider onboarding page lists phone OTP, profile/documents, vehicle eligibility, and onboarding kit. These are public product claims, not proof of Swiggy's private implementation.
- **Faltu source facts:** existing route, model, test and mobile behavior confirmed in this repository.
- **Unknown:** provider implementation, internal dispatch algorithm, private APIs, exact Swiggy shift rules, and actual field performance. Do not infer these as facts.

## Current baseline (verified by source inspection)

| Area | Current state | Remaining proof |
|---|---|---|
| Rider login | Phone OTP, secure session storage, profile | Production SMS and account lifecycle/device verification |
| Offer lifecycle | Offer list, 30-second countdown, accept/decline, dispatch assignment | Full food + grocery live E2E under concurrency and expiry |
| Delivery lifecycle | Pickup/drop navigation, status transitions, offline non-terminal queue | End-to-end failure/recovery on real network and device |
| Pickup handover | Partner app issues code; rider submits it; server checks short-lived, single-use code | Feature-flag rollout and partner + rider device test; grocery picker/packer counterpart |
| Delivery proof | OTP and server-stored photo evidence paths exist | Photo upload and evidence association on Android; no false completion on timeout |
| COD | Idempotency-key ledger and server reconciliation | Concurrent integration test and real rider cash reconciliation |
| GPS | Foreground/background location permission, native tracking and server relay | Battery, thermal, low-end Android, stale-fix, permission-revocation and reconnect tests |
| Earnings | Rider earnings/history and settlement summary APIs/UI | Delivery-level earning formula, adjustments, COD netting and payout bank reconciliation |
| Customer contact | UI intentionally says unavailable; no authorized relay endpoint | Masked voice provider and privacy/security design |
| Localization | English/Hindi UI dictionary; error banner copy remains English; Bhojpuri selector is disabled | Complete reviewed Bhojpuri translations and localized errors/accessibility hints |
| KYC | No verified rider KYC workflow found in the inspected rider app/API paths | Requirements, secure document upload/storage, review state and audit trail |
| Shift/attendance | Availability online/offline exists; full shift/attendance workflow not found | Shift model, geo-attendance policy and attendance corrections |

## Eight implementation phases

### Phase 1 — End-to-end food + grocery rider journey
**Goal:** prove the complete order lifecycle through real role boundaries.

- Food: buyer checkout → partner accept/prepare/ready → dispatch offer → rider accept → pickup handover → navigation → delivery OTP/proof → earnings/settlement.
- Grocery: buyer checkout → picker claim/pick/substitute → packer pack → dispatch → rider pickup handover → delivery proof → earnings/settlement.
- Failure paths: offer expires/taken, rider loses network, app is killed/reopened, store is closed, customer unavailable, wrong OTP, proof upload timeout, COD partial collection, cancellation and return.
- Tests: existing journey integration suites plus rider-specific integration cases and Maestro flows. Every test asserts server truth, actor ownership and exact paisa.
- Exit: all critical journeys pass on CI; no order is marked delivered optimistically; no duplicate assignment, COD collection or payout.

### Phase 2 — Photo proof verification
**Goal:** prove evidence is captured, uploaded, bound to the correct order and required by the server policy.

- Verify camera permission denied/revoked, cancellation, retry, offline upload, upload timeout, app restart, duplicate submit, wrong-order evidence ID, unsupported MIME, size boundary and private evidence access.
- Keep OTP mandatory for COD and high-value orders. Do not let photo proof weaken this policy.
- Exit: real Android device test + server integration tests; evidence is server-stored, order-bound, access-controlled and audited.

### Phase 3 — Masked customer contact
**Goal:** allow an assigned rider to contact the customer without exposing either party's raw phone number.

- Design a provider-backed relay interface (voice first); no client-supplied phone number, order ownership or provider identity is trusted.
- Authorize only the currently assigned rider for an active delivery; rate-limit, expire relay sessions, log metadata only, and fail closed if provider/authorization checks fail.
- Do not ship a fake in-app call button or return raw customer phone fields.
- Exit: provider sandbox tests, cross-rider/cross-order denial tests, privacy review, call failure and fallback UX.

### Phase 4 — Hindi and Bhojpuri localization
**Goal:** make every rider action and recovery message understandable.

- Localize every error banner's title/safe/next copy, permission prompt, accessibility label/hint, support flow and delivery proof flow.
- Add Bhojpuri only with a reviewed glossary and native-speaker review; do not auto-translate legal, safety, cash or proof wording without review.
- Preserve English fallback and interpolation tokens; add dictionary completeness and locale detection tests.
- Exit: all keys complete, interpolation parity, TalkBack language checks, text expansion and device tests.

### Phase 5 — Rider KYC and onboarding
**Goal:** introduce a secure, auditable onboarding lifecycle without collecting unnecessary sensitive data.

- Define required identity/vehicle/bank fields with legal and operations review; document which documents are required for bicycle vs motor vehicle riders.
- Upload via signed, short-lived private object-storage URLs; validate MIME/size/checksum; encrypt at rest; restrict retrieval to authorized reviewers; never put document bytes or full IDs in logs.
- Model states: draft → submitted → needs-correction → approved/rejected/suspended; retain reviewer, reason code, timestamps and immutable audit events.
- Gate dispatch eligibility on server-side approval and current vehicle/document validity.
- Exit: schema migration, route/ACL tests, secure upload tests, retention/deletion policy and reviewer workflow.

### Phase 6 — Shifts and attendance
**Goal:** distinguish rider availability from a scheduled shift or attendance record.

- Keep online/offline availability independent from shift attendance.
- Add shift windows, check-in/out, geo-fence accuracy/radius, grace period, manual correction with audit reason, leave/training states and timezone-safe scheduling.
- Avoid continuous location collection when no active shift/delivery requires it; disclose permissions and purpose.
- Exit: server-authoritative shift state, boundary tests, spoof/stale GPS handling, admin audit and rider-facing empty/error/offline states.

### Phase 7 — GPS, offline and low-end Android reliability
**Goal:** preserve delivery truth while minimizing battery, data and crash risk.

- Test background permission revoked mid-delivery, GPS disabled, stale fix, urban-canyon jitter, network switch, process death, duplicate reconnect, socket fallback and queued non-terminal transitions.
- Persist only safe, replayable operations. Never queue terminal delivery/failure/return transitions as optimistic success.
- Measure battery drain, location update volume, memory, startup and frame time on a low-end Android device; tune cadence by delivery/shift state.
- Exit: documented device matrix, bounded battery/data budgets, reconnect convergence and three repeatable E2E runs.

### Phase 8 — Earnings and payout reconciliation
**Goal:** make rider earnings explainable and financially reconcilable.

- Show delivery-level gross earnings, distance/time components only when the backend formula supports them, incentive eligibility, adjustments, deductions, COD collected/outstanding and net payable.
- Keep all amounts as integer paisa; use immutable ledger entries and idempotent payout references.
- Reconcile settlement totals against delivered orders, COD ledger, payout batch and bank/provider confirmation; show pending/failed/reversed states accurately.
- Do not invent Swiggy pay rates, incentives or rider earnings guarantees.
- Exit: ledger invariants, concurrency/replay tests, settlement reconciliation report and rider-readable payout detail.

## Cross-phase release gates

1. Authorization: buyer, other rider, unrelated store staff and support/admin roles cannot cross-read or mutate rider/order/evidence/earnings resources.
2. Reliability: loading, empty, error, offline, permission denied, retry, stale data and app-restart states are covered.
3. Accessibility: TalkBack labels/hints, touch targets, text scaling, contrast and language expansion are checked.
4. Security: no raw customer phone exposure, public KYC documents, client-authoritative order status, or sensitive PII in logs.
5. CI: run focused Vitest, TypeScript builds, monorepo verification, integration suites and Maestro; record exact commit SHA and run URL.
6. Deployment: feature flags remain off until partner, rider, backend and ops paths pass; use staged rollout and rollback criteria.

## Execution constraints and next steps

- The existing REA branches inspected for reuse are stale relative to current `master` (166–249 commits behind); extending them would reintroduce obsolete history. This work therefore starts from the current `master` head on a new isolated branch, without modifying `master`.
- No provider credentials, KYC policy approval, native Android device, local checkout or command-execution environment are available through the GitHub connector. Do not claim those checks have run.
- Implement phases in dependency order. Phase 1–2 first; Phase 3 requires an approved relay provider; Phase 5 requires approved KYC policy/storage; Phase 6 requires operations policy; Phase 4 requires native-speaker review. Phase 7 and 8 are release gates, not cosmetic follow-ups.
