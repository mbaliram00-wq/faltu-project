# Rider delivery app UX review and implementation — 19 November 2026

**Status:** Partial — a focused rider-mobile UX refinement is committed on a draft PR. Existing backend and operational controls were re-audited; CI and physical-device validation remain blocked. This is not release approval.

## Scope

- Mobile UI: `apps/delivery-mobile` (Expo / React Native).
- Shared presentation/domain helpers: `apps/delivery-app`.
- Product scope: restaurant food delivery and grocery / quick commerce only.
- Competitive reference: publicly observable Swiggy Delivery Partner product patterns. No private Swiggy internals, assets, code or branding are assumed or copied.

## Evidence classification

### Verified in current Faltu source
- Rider shell has Home, Offers, Earnings and Profile tabs; Active Delivery, Inbox and Support are contextual screens.
- Availability is server-confirmed and gated on usable location.
- Dispatch offers have an expiry/countdown, with server-side acceptance as the authority.
- Active delivery uses shared status/phase helpers, one primary action in the bottom footer, and an existing destination card that selects pickup vs drop-off from the current phase. The destination card displays the server ETA only when the API supplies it.
- Navigation is an external maps handoff, not native in-app turn-by-turn.
- Delivery completion uses server-verified OTP/photo evidence. PHOTO proof is controlled by a server feature flag; COD/high-value OTP remains mandatory.
- COD collection uses a required idempotency key and server-backed ledger/reconciliation.
- Customer contact relay is absent; the control remains disabled and no raw buyer phone is exposed.
- English and Hindi are supported. Bhojpuri remains disabled pending native-speaker review.
- No rider KYC/eligibility persistence, approved attendance policy or approved rider rate card is present.
- Weekly rider settlement now fails closed with `409 RIDER_RATE_CARD_NOT_CONFIGURED` when delivered rider work exists. The previous unapproved fixed ₹25 accrual is no longer the current calculation behavior (merged PR #212); the actual rate card remains unapproved.

### Public competitor patterns vs inference
- Public Swiggy rider-facing materials describe rider earnings/payout support, live-order help and emergency support. Those product claims do not reveal private dispatch, routing, pricing or backend architecture.
- Useful Faltu adaptations are clear availability, short-lived offer attention, leg-specific destination context, one primary delivery action, explicit settlement state and accessible support.
- Exact Swiggy screen layouts, ranking algorithms, maps stack, payout formula and internal states remain unknown.

## Implemented in this branch

### Home cockpit
- A single compact cockpit brings online/offline presence, socket/polling status, GPS confidence and exceptional operational state together.
- The duplicate status row beneath the cockpit was removed. Existing server-confirmed availability and location-recovery actions remain the action path.
- No new API, polling loop, permission or dependency was added.

### Offers
- ETA-to-store, ETA-to-customer and surge factors are grouped as a visual unit only when supplied by the server.
- Expiry, server-hydrated customer order value and server acceptance remain unchanged. Missing metrics do not become fabricated distance, route or rider-pay estimates.

### Active delivery
- The final UI deliberately retains one destination card rather than adding a duplicate summary card.
- The existing card already switches between store/customer from the delivery phase and shows server ETA when present; the primary action remains in the sticky footer.
- External maps, handover code, proof, COD, failure reasons and safety/support paths are preserved.

### Earnings and localization
- The earnings overview explicitly labels a settled amount as “Settled” in English and Hindi; pending/unavailable values remain distinct.
- EN/HI dictionary parity and interpolation checks remain in the shared rider-domain test suite; this branch adds an assertion for the new label.

## Remaining engineering priorities, reconciled with current master

| Priority | Current source state | Remaining work / exit evidence |
|---|---|---|
| P0 — rider eligibility and KYC | No durable application/reviewer/eligibility model or dispatch gate. Issue #98 remains open. | Legal/Operations-approved minimum data, reviewer authority, retention, existing-rider reconciliation and active-assignment rollout; then private workflow, authorization and server gate. Do not infer approval from rider role or OTP. |
| P0 — private KYC evidence | Generic public-image boundary was hardened in merged PR #152; this is not a private KYC store. Issue #99 remains open. | Approved private object storage, applicant/reviewer ACLs, encryption/key lifecycle, retention/deletion, audit and privacy/security review before collecting any identity or vehicle evidence. |
| P1 — rate card and settlement | Merged PR #212 removed the unapproved ₹25 amount and blocks a weekly batch before writes with `409 RIDER_RATE_CARD_NOT_CONFIGURED` when delivered rider assignments exist. | Finance/Operations versioned rate card, effective dates, immutable earning inputs, historical READY/PAYOUT_CREATED reconciliation and staging sign-off. Do not seed or invent an amount. |
| P1 — masked customer contact | No provider relay endpoint exists; rider action is intentionally disabled. | Provider decision/credentials, currently-assigned-rider authorization, rate limits, expiring relay session, metadata-only audit, denial/failure tests and privacy review. |
| P1 — food/grocery E2E and handover | J1/J2 and failure/return journeys J10/J11 are in the live-server integration suite; partner/store handover issuance and rider input exist. | Execute PostgreSQL/Redis integration, expiry/reassignment/COD/offline/process-death tests and food/grocery device flows. Keep `pickup_handover_verification` OFF until all surfaces and rollback procedure pass. |
| P2 — photo proof | Private order-scoped upload/read and server proof checks exist; unit tests cover image validation, wrong-order evidence and COD OTP policy. J8 covers grocery evidence/default-off OTP fallback. | Physical Android capture, permission denial/revocation, upload timeout/retry, process death, readback/authorization and order-binding tests. Keep `photo_delivery_proof` OFF until verified. |
| P2 — localization/accessibility | EN/HI dictionaries, localized rider error-copy, status labels, dictionary parity and interpolation tests exist. | Device review of TalkBack, text scaling, contrast and language announcements; Bhojpuri only after native-speaker review. |
| P2 — GPS/offline/low-end Android | Foreground/background GPS metadata, stale/future sample checks, redacted diagnostics and reconnect logic are source-backed; a field protocol is documented. | Measure accuracy, battery, memory, thermal, startup/frame time and reconnect behavior on representative low-end Android devices and Bihar mobile networks. No physical measurements are claimed. |
| P3 — shifts/attendance | `apps/delivery-app/src/shift-attendance.ts` has policy-neutral timestamp/window and single-session primitives with unit tests; no persistent roster/attendance API/UI exists. | Ops/legal policy for schedules, geo-check-in, grace/correction, privacy and dispute handling before persistence or pay integration. |
| P3 — native navigation/voice | Current navigation opens an external maps app. | Routing/provider and cost decision, offline/route failure policy, distraction/safety review and field validation. Do not add a decorative/fake route map. |

## Verification and CI evidence

- GitHub source and repository write permissions were inspected before changes.
- PR #282 contains this focused mobile/domain change plus the UX review and QA checklist. No backend/API/schema, native permission, dependency or rollout-flag change was made.
- Exact PR head checked: `350a54f0a5d00e3e0ae2031a8d33fe2436b38018`.
- CI run `44438214491`, Mobile CI `44438214566` and Security `44438214504` all concluded failure. Representative Gate, Integration, Delivery Android build, Delivery typecheck/test and production dependency audit jobs returned empty step arrays; no repository command execution is evidenced. This reproduces the runner-allocation blocker tracked in issue #54. It is neither a source-level test failure nor a pass.
- Local `pnpm`, Vitest, TypeScript, PostgreSQL/Redis, Expo, Maestro, ADB and physical-device execution were not available through this GitHub-only session.
- Do not merge or enable rollout flags until the runner/verification issue is resolved and the device/operations gates above have evidence.

## Design guardrails

- One primary action per delivery state; secondary actions must not compete with progression.
- Primary controls stay in the reachable lower area and are at least 48 dp.
- No typing or distracting interaction while moving.
- Preserve loading, empty, error, offline, permission-denied, stale-location and retry states.
- Server truth remains authoritative for presence, offers, order state, proof, COD and settlement.
- Never present stale GPS as live or customer order value as rider pay.
- Keep reduced-motion/transparency support and avoid expensive Android blur beyond chrome.
