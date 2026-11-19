# Rider delivery app UX review and implementation — 19 November 2026

**Status:** Partial — the delivery-mobile cockpit and active-delivery hierarchy have been refined on a dedicated branch. No local build, typecheck, test, emulator or physical-device run was available through the GitHub-only session. This is not a release approval.

## Scope

- Mobile UI: `apps/delivery-mobile` (Expo / React Native).
- Shared presentation/domain helpers: `apps/delivery-app`.
- Product scope: rider journeys for restaurant delivery and grocery / quick commerce only.
- Competitive reference: publicly observable Swiggy Delivery Partner app positioning and publicly described rider workflow patterns. No access to Swiggy private application internals was assumed; no proprietary assets, code or branding were copied.

## Evidence classification

### Verified in Faltu source / existing audit
- Rider shell has Home, Offers, Earnings and Profile tabs, with Active Delivery, Inbox and Support as contextual screens.
- Availability is server-confirmed and depends on usable location; a UI toggle alone does not make a rider online.
- Dispatch offers have an expiry time and client-side countdown; acceptance is still decided by the server.
- Active delivery uses the canonical status/presentation helpers and keeps the next action in the bottom footer.
- External maps handoff is implemented; native in-app turn-by-turn navigation is not.
- Delivery completion uses server-verified OTP/photo evidence flow. The photo proof UI is feature-gated; COD/high-value OTP requirements remain server-enforced.
- COD collection uses an idempotency key and a server-backed ledger/reconciliation path.
- Customer contact relay is not implemented; its action remains disabled. Do not reveal raw buyer phone numbers.
- English and Hindi are supported; Bhojpuri remains disabled pending native-speaker review.
- Rider KYC/eligibility, attendance and approved earning rate-card are not complete server-side operating capabilities. Do not present them as approved/live.

### Public competitor patterns vs inference
- Public Swiggy rider-facing materials describe partner earnings/payout support, live order support and emergency support. These are observable product promises, not evidence of internal dispatch architecture.
- Common rider UX patterns inferred as useful to Faltu: immediate online/offline state, short-lived offer attention, concise pickup/drop-off context, one primary action, explicit delivery status, visible earnings settlement and accessible support.
- Exact Swiggy screen layout, ranking/dispatch algorithms, internal maps stack, payout calculations and operational state machines are unknown and are not claimed here.

## Implemented in this branch

### Rider Home cockpit
- Adds one compact operational summary that shows online/offline state, transport connection state and GPS confidence together.
- Reuses existing status label and theme primitives; does not introduce new API calls, fields or dependencies.
- Keeps existing server-confirmed availability action, location recovery and truthful settled-vs-pending earnings logic.

### Offer cards
- Preserves actual server-provided offer expiry, server-hydrated order value, and optional ETA-to-store / ETA-to-buyer / surge factors.
- Does not invent estimated rider pay, distance or route data if not supplied by the API.
- Existing accept/decline expiry guard remains the only action path.

### Active delivery
- Adds a compact destination/leg summary with server ETA when available, above the existing operational controls.
- Keeps canonical order progress, handover code, external maps, OTP/photo proof, COD, failure reasons, safety and support flows intact.
- Does not fabricate an in-app route preview or present an arrival tap as a navigation engine.

### Earnings
- Makes settlement state explicit next to the net figure; keeps order customer value distinct from rider earnings and does not show pending/unavailable values as ₹0 earned.

## Remaining work, ranked

| Priority | Gap | Why it matters | Required owner / evidence |
|---|---|---|---|
| P0 | Rider approval / dispatch eligibility and private KYC boundary | Prevents unverified identity/vehicle eligibility and unsafe document handling | Product/Operations/Legal policy, backend enforcement, security review; related issues #98/#99 |
| P1 | Approved versioned rider rate card and payout reconciliation | Do not represent placeholder accrual as promised income | Finance + Payments/Operations sign-off; issue #101 |
| P1 | Masked customer contact | Rider/buyer coordination without exposing raw phone numbers | Provider-backed relay, assigned-rider authorization, rate limits, expiry, audit and failure tests |
| P1 | Pickup handover parity | Prevent wrong-order / wrong-bag pickup | Partner/store code issuance and rollout verification; keep flag OFF until end-to-end |
| P1 | Full rider E2E across food and grocery | Validates state transitions across buyer, kitchen/picker, dispatch, rider and support | Disposable integration environment + Maestro, including expiry, reassignment, offline, process death, COD, failure and returns |
| P2 | Android camera/proof and restart tests | Private evidence must be order-bound, retry-safe and recoverable | Physical Android verification + authorization tests |
| P2 | GPS, offline and low-end device measurement | Reliability, battery, data and thermal constraints affect Bihar field operations | Moto/low-end Android field protocol, real mobile networks, Battery Historian and frame-time evidence |
| P2 | TalkBack, font scaling and Hindi device review | Rider needs fast outdoor/gloved use | Physical device accessibility pass |
| P3 | In-app navigation / voice turn-by-turn | Current app opens an external maps app only | Provider decision, route/offline behavior, cost analysis and field test; do not mock a map |
| P3 | Attendance, incentive tiers, surge maps, AI/voice features | These require separate policy, data or operational contracts | Adopt only after unit economics, reliable source data and measured field benefit |

## Design guardrails

- One primary action per state; secondary actions must not visually compete with delivery progression.
- Primary controls stay in the reachable lower screen area and are at least 48 dp.
- No typing or distracting flows while the rider is moving; no new location polling or map vendor is added by this UX pass.
- Maintain loading, empty, error, offline, permission-denied, stale-location and retry surfaces. Never display stale GPS as live or claim queued GPS history when it is not persisted.
- Use server truth for online status, offers, order state, delivery proof, COD and settlement.
- Keep English/Hindi parity; Bhojpuri needs a native-speaker review.
- Respect reduced motion/transparency and low-end Android GPU/memory constraints; blur must remain limited to chrome.

## Verification status

- GitHub source and repo permissions were inspected.
- Changed file: `apps/delivery-mobile/src/screens.tsx`.
- No package/dependency changes, backend/API/schema changes or feature-flag changes were made.
- No local checkout or runtime execution is available through the connected GitHub tools. The app's package provides `pnpm --filter @faltu/delivery-mobile build` and `pnpm --filter @faltu/delivery-mobile test`; execute them on the branch, then run the existing Maestro flows and physical Android accessibility/GPS/proof scenarios.
- Do not merge or call production-ready until the tests and the open operational readiness gates above have evidence.
