**Status:** Partial

# Restaurant Partner App — World-Class Plan (Swiggy/Zomato parity)

Companion to `docs/audit/restaurant-e2e-plan.md` and `docs/audit/zomato-partner-ux-review.md`. Scope: `apps/restaurant-web` (:5182) + `apps/restaurant-mobile`, backed by `/orders`, `/payments`, `/dispatch`, `/catalog`, `/spark`, `/ads`, `/stores`, `/notifications`.

## 1. Current (shipped)

- Orders board with lane chips (New/Preparing/Ready/Out-for-delivery), counts, accept/prep/ready, refuse with reason codes, IOOS 86.
- Intake pause/resume, rush hour toggle.
- Menu: search, category chips, 86 toggle, detail editor (price/desc/image URL, nutrition, spice, meat, add-ons), restock all, category timings.
- Feedback: rating list, search/star filter, reply, dish-ratings drill.
- Outlets: list + switch with store-scoped token re-mint.
- Grow: campaigns list/create/activate/pause (paisa), buyer feed badge.
- Spark: grounded ask with role wall.
- Notifications: list + mark read.
- Owner's Hub report (Today/7/30, sales/orders/cancelled/AOV, deltas, hourly/day bars).
- Mobile: home KPIs, orders search/filter, expandable tickets, print/share, menu, more (account, feedback, statements, outlet switch, alerts, theme, sign out), foreground ringer, push registration (best-effort).
- Role-aware console: kitchen/partner/manager/admin; kitchen KPI/Spark/Feedback blind.

## 2. Missing vs Swiggy/Zomato partner (gaps)

### A. Onboarding & compliance
- Restaurant onboarding/KYC (GST, FSSAI, PAN, bank account), document upload, approval status.
- Bank account management, payout schedule, TDS, commission transparency.
- Multi-outlet onboarding and per-outlet KYC.

### B. Menu & catalog
- Image upload (not URL), bulk import/export (CSV/Excel), menu versioning/rollback.
- Variants/modifiers advanced (size, crust, toppings, mandatory/optional, min/max).
- Combos/bundles, meal periods, scheduled availability, item-level prep time.
- Taxes/GST per item, packaging charges, discount eligibility flags.
- Allergen/nutrition richer, dietary tags, spice/veg normalization.
- Menu analytics (item views, conversion, attach rate).

### C. Orders & kitchen ops
- Auto-accept rules and SLA timers, prep-time SLA alerts, late-order escalation.
- Order history/search/export, advanced filters (date, status, amount, item).
- Refunds/partial refunds, cancellation reasons, dispute handling.
- Customer communication (call masking, chat, issue resolution).
- KOT printing direct (Bluetooth/Wi-Fi, ESC/POS), reprint, paper width presets.
- Multi-station routing (prep stations), item-level status, bump bar.
- Batch cooking / clubbing, order clubbing by item.
- Delivery tracking map, rider ETA, handoff confirmation, OTP verification.
- Offline queue and conflict resolution.

### D. Analytics & finance
- Deeper dashboards: dish trends, funnel, bad orders, cancellation rate, on-time %, peak hours, daypart, comparison periods.
- Export (CSV/PDF), scheduled reports, email/WhatsApp summaries.
- Settlement statements with commission/TDS/GST breakdown, invoice download.
- Real-time revenue widgets and alerts.

### E. Marketing & growth
- Discounts/coupons (percentage/flat, min order, validity, usage limits).
- Sponsored placements beyond campaigns (rank, budget, ROI).
- Combos/offers, happy hour, BOGO, freebies.
- Campaign analytics (impressions, clicks, orders, ROAS), A/B testing.
- Loyalty/subscription integration, review solicitation.

### F. Staff, outlets & permissions
- Staff management UI (invite, roles, permissions matrix, audit logs).
- Per-outlet open/paused state aggregation board across outlets.
- Holiday hours, special timings, temporary closure, service radius.
- Outlet-level performance comparison.

### G. Platform & UX
- Push notifications robust (FCM/APNs), deep links, in-app inbox.
- Multi-language/i18n, accessibility (WCAG), large text, RTL.
- Dark/light theme parity, tablet/large screen layouts.
- Skeleton loading, empty/error states, retry/offline banners.
- Telemetry/observability (crash reporting, performance, feature flags).

## 3. Phases

### Phase 1 (P0) — reliability & core parity
1. Fix first-login socket connect (connect after token persist / reload).
2. Demo/e2e Mode Q rewrite for menu store (kitchen/partner flow, no picker).
3. Real push (FCM) + deep links on mobile; in-app notification center.
4. Order history/search/export + refunds/cancellations.
5. Direct printer support (BT/Wi-Fi) + KOT templates.

### Phase 2 (P1) — menu & analytics depth
6. Image upload, bulk import/export, variants/modifiers, combos.
7. Owner's Hub v2 (dish trends, funnel, bad orders, export).
8. Settlement statements + commission/TDS breakdown.

### Phase 3 (P2) — growth & ops scale
9. Discounts/coupons, promotions scheduler, campaign analytics.
10. Staff management + permissions matrix + audit logs.
11. Multi-outlet aggregation board + outlet comparison.
12. Offline queue + conflict resolution.

### Phase 4 (P3) — world-class polish
13. Multi-language, accessibility, tablet layouts.
14. Telemetry, performance, A/B testing, feature flags.
15. Customer communication, delivery map, OTP handoff.

## 4. Exit criteria

- All Phase 1 items shipped and E2E (web + mobile) green on real device.
- `pnpm verify` green; mobile tests + Maestro flows for login, order accept/prep/ready, menu 86, outlet switch, alerts mute persistence.
- Screenshots captured for lanes+LIVE, outlets, grow, feedback drill, sponsored badge, mobile home/orders/more.
- Push + printer validated on real hardware.
## 5. ADR-046 implementation baseline (2026-11-03)

See [ADR-046 — Restaurant Partner Operations and Growth Parity](../adr/046-restaurant-partner-operations-parity.md) for the product boundary, security requirements, phased roadmap and release gates.

### Already present (do not rebuild)

- Live order lanes and accept / prepare / ready / refuse workflow; intake pause and rush-hour controls.
- Menu search/edit, item availability (86), add-ons and category timing.
- Ratings/feedback, outlet switching, campaign basics, notifications and mobile Owner's Hub.
- Existing payout/settlement calculation and payout records in the backend. The current partner statement display explicitly does not expose itemised deductions; do not treat it as a complete financial statement.

### Immediate execution order

1. **P0 order reliability:** validate notification delivery, token lifecycle, deep-link routing, reconnect and duplicate actions on a physical Android device. Notification hints must always refetch server order state.
2. **P0 history + complaints:** confirm current query contracts and outlet/role access, then add paginated partner order history and complaint timeline only where durable backend support exists.
3. **P0 settlement statement:** trace payout-settlement and fee ledger source rows; define auditable partner statement lines and tests before exposing commission, GST/TDS or net payout details.
4. **P1 menu authoring:** image upload pipeline, bulk import dry-run/row errors, modifier constraints and menu rollback; secure object ownership first.
5. **P1 insight + access:** expand Owner's Hub from existing durable events; staff invitations/role matrix and multi-outlet rollup only after service-layer scope checks and audit events exist.
6. **P2 growth:** budget-capped discounts and campaign attribution with spend/ROAS guardrails; no vanity dashboards without event-quality validation.

### Verification note

The ADR and gap-plan changes are documentation-only. They do not claim to implement the outstanding features or pass mobile/device validation. Run the full `pnpm verify` and restaurant app-specific build/tests in a checked-out workspace before merging product code. A real Android device test is mandatory for P0 push, deep-link and foreground/background order-notification behavior.
