# ADR-046: Restaurant Partner Operations and Growth Parity

**Status:** Proposed
**Date:** 2026-11-03
**Last Updated:** 2026-11-03
**Owners:** Product Engineering
**Scope:** Restaurant partner web and mobile surfaces, plus supporting backend contracts
**Related:** [ADR-008](008-restaurant-partners.md), [ADR-005](005-paisa-arithmetic.md), [ADR-013](013-service-layering-pattern.md), [ADR-026](026-authorization-rbac-abac-rebac.md), [ADR-045](045-refund-ledger.md), [restaurant partner parity plan](../audit/restaurant-partner-world-class-plan.md), [restaurant E2E plan](../audit/restaurant-e2e-plan.md)

## Context

Faltu's restaurant partner product is not a greenfield surface. The current restaurant web/mobile products already provide order lanes and transitions, intake pause/resume, rush-hour mode, menu editing and item availability (86), add-ons, outlet switching, feedback/rating views, growth campaigns, notifications, and a mobile Owner's Hub. The backend already contains order, catalog, payout-settlement, support, ads, store, and notification capabilities.

The remaining gap is reliable end-to-end merchant operations: onboarding and compliance, trustworthy payout statements, rich menu authoring and bulk operations, complaint resolution, richer performance insights, staff controls, durable notifications, and failure-resilient mobile operations. Some features are UI gaps; others require new backend contracts, schema changes, provider integration, or business policy. A UI must not imply that a capability is live when its API, authorization, or operational process is absent.

Swiggy's public Partner App listing describes menu/photo/add-on management, order management, complaints, ratings, outlet-level and item-level business insights, finances, discounts, and ads. Those public descriptions are used as workflow-level benchmarks only. This ADR does not claim access to Swiggy source code, private APIs, internal algorithms, or undocumented screens.

## Decision

Build a Faltu-native restaurant operating system, using observable merchant jobs as benchmarks rather than copying proprietary implementation or branding.

### 1. Product principles

1. **Operations before growth:** order intake, preparation, handoff, menu accuracy, complaint handling, and settlement correctness take precedence over ads and AI.
2. **Truthful state:** every actionable screen is backed by a documented API, authorization check, durable data, and tests. Label estimates and unavailable data explicitly.
3. **Store-scoped access:** every partner read/write is constrained to the authenticated user's authorized outlet(s); client-supplied store IDs are never an authorization boundary.
4. **Money safety:** all money is integer paisa; statement lines must reconcile to the settlement ledger and PSP report; no client-side payout mutation.
5. **Resilient kitchen UX:** large touch targets, clear urgency, audible/visual alerts with user-controlled mute, reconnect state, safe retry, and explicit stale-data indication.
6. **Bihar-first localization:** Hindi first-class, English fallback, and Bhojpuri/Maithili planned only with reviewed translations. Never machine-translate food safety, financial, or legal copy at runtime.
7. **Lean architecture:** extend the modular monolith and current clients; do not create microservices or add third-party paid dependencies without measured need.

### 2. Capability map and priority

| Priority | Capability | Expected partner value | Implementation boundary / acceptance |
|---|---|---|---|
| P0 | Incoming order reliability | Prevent missed/duplicate orders | Durable inbox + push/deep-link integration, reconnect, idempotent actions, age/SLA timers, alert preferences; tested on real Android device |
| P0 | Order history and operational search | Resolve disputes and repeat operational queries | Store-scoped date/status/order/item filters, pagination, export; API contract and access tests |
| P0 | Complaint and issue centre | One place to handle buyer complaints | Complaint list/detail/timeline, evidence, response/resolve/escalate policies; no fake replies or silent closure |
| P0 | Settlement transparency | Build merchant trust and reduce support load | Per-order ledger lines, commission/fee/tax/adjustment/refund detail, period totals, statement export; exact ledger reconciliation |
| P1 | Menu authoring v2 | Faster, more accurate menus | Secure image upload, bulk CSV import/export with validation preview, version history/rollback, modifier constraints, meal schedules and item prep times |
| P1 | Owner's Hub v2 | Actionable business improvement | Item-level sales/conversion where events exist, cancellation/rejection/late-prep metrics, peak-hour trends, comparison periods, export; disclose sample size and missing telemetry |
| P1 | Staff and permissions | Delegate safely | Invite/deactivate staff, least-privilege role matrix, outlet scope, step-up protection for sensitive actions, immutable audit trail |
| P1 | Outlet overview | Multi-outlet control | Aggregated open/paused/health state and drill-down; no cross-outlet data leakage |
| P2 | Promotions and campaign measurement | Efficient local customer acquisition | Discounts/coupons with budget and validity guards; impression/click/order attribution, spend caps, ROAS only where attribution is reliable |
| P2 | Kitchen hardware workflows | Reduce prep/handoff mistakes | Printer abstraction (ESC/POS only after device validation), templates/reprint, station routing where supported; graceful fallback |
| P2 | Offline-safe operation | Survive unstable connectivity | Read-only cached views; queue only explicitly safe idempotent writes; conflict resolution; never queue accept/reject/ready blindly |
| P2 | Partner assistance | Faster decisions and support | Evidence-grounded assistant answers from the partner's authorized metrics/menu/orders; show sources and refuse unsupported financial claims |
| P3 | Advanced communication | Improve service recovery | Privacy-preserving masked calls/chat only after provider, consent, retention and moderation review |
| P3 | Accessibility and device parity | Include more partner operators | Tablet layouts, scalable text, screen-reader labels, contrast and touch-target audits |

### 3. Explicitly out of scope

- Dine-in, table booking, events, travel, or unrelated marketplace services.
- Copying Swiggy's branding, source code, private API behavior, proprietary ranking, or undocumented internals.
- Fabricated competitor capabilities or metrics.
- Automatic refunds, payout edits, or settlement overrides from partner UI without a separately approved backend policy and auditable permission.
- An AI assistant that invents sales figures, forecasts, legal advice, or menu facts.
- Offline queuing of irreversible or conflict-prone order transitions.

### 4. Backend and security contracts

- Define endpoint and schema changes in the API module, OpenAPI, API matrix, and tests in the same change set.
- Enforce outlet ownership in service/repository paths, not only route middleware or UI. Add negative tests for partner A accessing partner B's outlet, order, complaint, media object, and statement.
- Use presigned, short-lived uploads with MIME/size validation, content inspection, ownership-scoped object keys, and safe image transformations. Do not store user-provided arbitrary image URLs as a substitute for uploads.
- Use cursor pagination and bounded date windows for order, complaint, and finance history.
- Use idempotency keys for uploads finalization, campaign spend mutations, staff invitations, and any financial side effect where retries are possible.
- Persist audit events for staff/role changes, menu price/availability changes, outlet state changes, campaign spend/budget changes, complaint decisions, and finance actions.
- Calculate statements from immutable settlement/ledger facts; make every line traceable to a source order/adjustment/refund. Reconciliation must fail closed on unexplained variance.
- Push notifications are hints, not the source of truth. On notification tap, fetch current authorized order state before presenting actions.
- Cache only non-sensitive, outlet-scoped data; clear it on logout, account switch, or outlet-scope change. Never persist auth tokens in AsyncStorage.

### 5. UX requirements

Every route must cover: loading, skeleton, empty, error, retry, stale/offline, permission-denied, and success states. Destructive actions require confirmation and clear consequences. Forms preserve drafts across harmless re-renders, validate before submit, and prevent duplicate submission.

Order surfaces must:
- Prioritize the oldest item requiring action and expose queue age and prep deadline.
- Display paid/COD status, item modifiers, buyer instructions, totals, and cancellation/complaint alerts without exposing unnecessary PII.
- Separate accept, start preparation, mark ready, and handoff confirmation; each transition reflects server acknowledgement.
- Prevent double action under reconnect, retry, duplicate push, or multiple staff devices.

Menu surfaces must:
- Make veg/non-veg, allergens, availability, price and modifier choices unambiguous.
- Preview buyer-facing changes and confirm price changes.
- Support bulk import with dry-run validation and row-level errors; reject partial commit unless the user explicitly confirms the valid subset.

Finance surfaces must:
- Distinguish gross order value, eligible sales, platform fees, taxes, refunds, adjustments, TDS where applicable, and net payout.
- Show period, expected payout date only when the backend provides it, settlement status, and downloadable statement reference.
- Never represent a calculated estimate as a confirmed bank transfer.

### 6. Delivery sequence and gates

**Gate 0 — contract and baseline**
- Reconcile current restaurant web/mobile routes with API.md, OpenAPI, route tests, and actual implementation.
- Record baseline build/typecheck/test results and app coverage.
- Ensure no duplicate feature or ADR is introduced.

**Gate 1 — P0 operational trust**
- Order inbox reliability and history/search.
- Complaint centre.
- Reconciled settlement statement.
- FCM/APNs delivery, deep links, token lifecycle, notification preferences, reconnect and real-device tests.

**Gate 2 — P1 merchant control**
- Menu uploads/bulk operations/modifier validation.
- Useful Owner's Hub metrics with event-quality checks.
- Outlet-scoped staff roles and outlet overview.

**Gate 3 — P2 efficiency and growth**
- Budget-capped promotions and trustworthy attribution.
- Printer/hardware validation.
- Safe offline behavior and evidence-grounded partner assistant.

**Gate 4 — P3 polish**
- Accessibility, tablet layouts, reviewed Bhojpuri/Maithili translations, and privacy-preserving communication.

Do not begin a later gate while a P0 security, money-integrity, or order-loss issue remains open.

### 7. Verification and release criteria

- Unit + route integration tests for success, duplicate request, stale state, wrong outlet, wrong role, malformed input, and dependency failure.
- Contract checks: OpenAPI ↔ mounted routes ↔ API matrix.
- Mobile build/typecheck and automated UI tests for login, push/deep link, accept, prepare, ready, menu availability, outlet switch, complaint, finance statement, logout/account switch.
- Real Android low-end-device checks: background/foreground notification behavior, battery restrictions, audio mute, app restart, offline/online reconnect, large text, touch targets.
- Finance tests reconcile each statement's sum of line items to the authoritative settlement total, including refunds and clawbacks.
- No PR merge until CI is green, code review is complete, and any database migration has been reviewed for replay safety and rollback/forward-recovery.

## Evidence and confidence

**Publicly documented competitor facts:** Swiggy's Google Play Partner App description lists menu/photo/add-on editing, order management, centralized complaints and ratings, outlet/item business insights, finances, discounts and ads. Swiggy's official corporate page describes partner tools for fulfilment, analytics, payment processing, support, and advertising.

**Faltu repository facts:** existing functionality and backend routes are documented in code and the restaurant partner audit/E2E plans linked above. Treat current implementation status as partial until verified against code and tests.

**Inference:** prioritization and product requirements in this ADR are Faltu engineering recommendations, not claims about Swiggy's internal design.

**Unknown:** Swiggy's internal APIs, schemas, decision rules, settlement formulas, incident tooling, and undisclosed app behavior. They are not assumed or reproduced.

## References

- [Swiggy Partner App — Google Play listing](https://play.google.com/store/apps/details?id=in.swiggy.partnerapp)
- [Swiggy — Our Businesses](https://www.swiggy.com/corporate/our-business/)
- [Swiggy — Delivering for Everyone / Restaurant Partner Programme](https://www.swiggy.com/corporate/delivering-for-everyone/)
- [Faltu restaurant partner current-state plan](../audit/restaurant-partner-world-class-plan.md)
- [Faltu restaurant partner E2E plan](../audit/restaurant-e2e-plan.md)
- [Faltu API contract](../API.md) and [OpenAPI](../openapi.yml)
