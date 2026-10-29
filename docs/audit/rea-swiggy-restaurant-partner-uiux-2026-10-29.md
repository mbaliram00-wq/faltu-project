# Faltu Restaurant Partner UI/UX — REA Findings and Implementation Plan

**Audit date:** 2026-10-29  
**Repository:** `mbaliram00-wq/faltu-project`  
**Scope:** Restaurant partner mobile and web. Restaurant food delivery only; this is not a dine-in/table-booking surface.

## Executive summary

Repository access was verified. Inspected `README.md`, `apps/restaurant-mobile/App.tsx`, `apps/restaurant-mobile/src/labels.ts`, `apps/restaurant-mobile/src/partner-ia.ts`, `apps/restaurant-web/src/main.ts`, `docs/research/swiggy-ecosystem/RESTAURANT_PARTNER_WORKFLOWS.md`, `docs/audit/restaurant-partner-world-class-plan.md`, `docs/audit/restaurant-e2e-plan.md`, and `docs/SCREEN_ARCHITECTURE.md`.

The code already describes substantial partner workflows: phone/OTP login, order queues and filters, accept/prep/ready transitions, intake pause/resume, menu availability and editing, ratings/replies, outlet switching, campaigns, reports, notification center, alerts, WebSocket refresh and polling fallback. These source-level findings do not prove current device behavior. Do not treat planned docs as shipped functionality.

## Evidence discipline

- **Observed in repository:** source comments, types and functions explicitly implement or represent a behavior.
- **Recorded observation from existing REA research:** a prior repository research document records an artifact or public-facing surface. Verify artifact provenance and age before treating it as current.
- **Inference/recommendation:** Faltu product choices based on those observations.
- **Unknown:** private Swiggy internals, private API contracts, undisclosed settlement logic, and exact dynamic authenticated production screens.

Reference research: `docs/research/swiggy-ecosystem/RESTAURANT_PARTNER_WORKFLOWS.md`. It records alert sounds, menu/catalog/pricing/variants, ratings/insight-related assets, payout/invoice-related assets, and a public partner-web entry point, while acknowledging unknown details. A separate historical auth research file records phone-first partner sign-in and OTP references. Do not copy Swiggy code, branding, exact assets or private interfaces.

## Current Faltu information architecture

Mobile `App.tsx` defines five top-level tabs: Orders, Business/Home, Menu, Ratings and More. The source comment says this is influenced by observed partner navigation; Faltu should keep its own identity and job-based hierarchy.

### Recommended priority model

1. **Urgent order action:** new paid order, server-derived deadline, concise item summary, total, notes/allergen flags where available, Accept and Reject-with-reason.
2. **In-progress order:** preparation deadline, started-at state, one primary action, delay indicator, stale-update protection.
3. **Ready for pickup:** explicit rider assignment/handover status; display a handover code only where backend policy supports it. Never imply a rider is assigned without API evidence.
4. **Business overview:** sales, order count, cancellations and average order value; show data freshness and period.
5. **Menu and availability:** search, filter, visible sold-out status, quick availability toggle, editor, explicit save/error state.
6. **Ratings:** feedback list, date/rating filters, dish-level drill-down, safe reply.
7. **More:** settlements, campaigns, outlets, support, alerts, staff and configuration; hide unavailable features rather than offering dead ends.

## REA findings: Swiggy partner UX

The existing repo's research document reports:
- Separate sound assets/strings for new orders, cancellations and prep delays.
- Menu/catalog/pricing/variants/tax tokens and ratings/insight-related assets.
- Payout/invoice-related strings and chat-related packages.
- Public app/web entry points and multi-outlet-related artifacts.
- It explicitly states that metrics layouts, exact acceptance criteria, internal settlement logic, support mechanics and some staff flows remain unknown.

Product implications for Faltu:
- Treat partner app as an operations console first; report/marketing is secondary to live order decisions.
- A missed-order state should persist until explicitly acknowledged or the server declares it no longer actionable.
- Separate alert channel permission states: in-app, sound/vibration, OS push. Do not promise background delivery if push registration/provider isn't configured.
- Show network state and data freshness persistently if sync is impaired; an ephemeral toast is insufficient.
- Never infer current production behavior from static bundle strings alone.

## P0 implementation priorities

### P0.1 — Order action correctness and trust
- Derive actions from server state; exactly one obvious primary CTA per live order.
- Disable duplicate submissions while request in flight.
- On stale version / 409, refresh the order and explain the conflict; never silently replay a destructive transition.
- Make rejection reason and affected dish/IOOS selection review explicit before final confirmation.
- Use server deadlines/timestamps. Keep late/aging states distinct; handle missing/invalid timestamps gracefully.
- Distinguish “Ready,” “Waiting for rider,” “Rider assigned,” “Picked up” only when their source states support it.
- Keep total/bill values in integer paisa and show a clear item/charges/bill breakdown.

### P0.2 — Login and session safety
- OTP resend countdown and length must come from server policy.
- Prevent duplicate OTP submissions; handle rate limits, wrong/expired codes, SMS provider error, offline, inactive account and session expiry separately.
- Resolve account role and authorized outlet scope on the backend. Never trust client-supplied role/store.
- Native auth tokens must be OS-secured; AsyncStorage may hold theme/language/preferences, not bearer credentials.
- Production readiness requires a real SMS provider and a secure dev-login gate.

### P0.3 — Live updates and alerts
- Show LIVE, SYNCING, OFFLINE and last successful refresh with explicit semantics.
- WebSocket reconnect with bounded backoff; retain polling fallback and avoid duplicate refresh storms.
- If socket disconnects, keep usable last-known data marked stale; offer manual retry.
- Persist mute state; show whether notification permission/push registration is granted, denied or unavailable.
- Do not assume app-background order alerts work without real-device validation for Android versions and notification settings.

### P0.4 — Menu and data integrity
- Sold-out (“86”) state must be visually strong, reversible and confirmed by server response.
- For editing, preserve local drafts through refresh, but distinguish unsaved edits from server-saved state.
- Validate price, image upload/URL, variants, add-ons and category timing with backend contracts.
- Missing menu/report permissions should show a named permission error, not empty data that looks like zero.

## P1 improvements

- Multi-outlet rollup with per-outlet status and switching confirmation when work is in progress.
- Settlement ledger: gross order value, discounts, tax/packaging treatment where applicable, commission, adjustments, net payable, settlement status, payout reference and downloadable statement.
- Order history with date/status/amount/item filters and CSV export.
- Menu image uploads, bulk import/export and rollback after backend support exists.
- Staff invitation and least-privilege role matrix with audit log.
- Reports: sales trend, AOV, cancelled orders, on-time prep, dish performance and period comparisons; every metric must be defined and server-grounded.
- Support: order-linked case, evidence upload, status timeline and safe escalation.
- Tablet/web responsive layouts; keyboard interaction on web; accessible labels, sufficient contrast, large text and Hindi first where useful.

## UI states that every screen needs

- Initial loading/skeleton.
- Empty state with a useful next action.
- Error state with retry and request-specific context.
- Offline/stale-data state.
- Permission-denied / role-not-authorized state.
- Session-expired state.
- Pending mutation state with CTA disabled.
- Success acknowledgement.
- Conflict/stale-version state.
- Long text, large font, small Android viewport, screen-reader focus and dark/light theme.

Do not convert network/API failures into empty collections or zero-valued KPIs.

## Proposed Faltu visual direction

- Preserve Faltu's own brand system; do not clone Swiggy orange, illustrations, logos or exact layouts.
- Use neutral surfaces, one consistent Faltu accent, semantic status colors and a strong typographic scale.
- Reserve high-salience color for “Needs action,” delay, error, and confirmed success.
- Prefer readable order cards with a single primary action and progressive disclosure for bill details.
- Mobile: touch targets at least 44–48 dp where practical; keep primary actions reachable and avoid dense tables.
- Web: compact multi-lane queue, keyboard focus and high-information detail pane.
- Show currency as ₹ with exact paisa-derived formatting; report period and last update beside KPIs.
- Treat animation as optional polish; preserve performance on low-end Android devices.

## Verification plan

Package scripts were inspected:
- `pnpm --filter @faltu/restaurant-mobile build`
- `pnpm --filter @faltu/restaurant-mobile test`
- `pnpm --filter @faltu/restaurant-web build`
- `pnpm --filter @faltu/restaurant-web test`
- Root `pnpm verify` / `pnpm test` according to repository guidance.
- Follow `docs/audit/restaurant-e2e-plan.md` for API, role-wall and web visual scenarios. Rebuild dependent containers if backend code changed; follow current environment instructions, not stale seeded assumptions.

Acceptance scenarios:
1. New order appears once; notification and persistent count agree.
2. Accept → Start preparing → Mark ready updates server state; a duplicate tap cannot double-submit.
3. Two devices act on one order: the stale device receives conflict, refreshes, and does not overwrite.
4. Reject/86 flow confirms selected dishes, reason, and resulting menu availability.
5. Network drops during a mutation: UI shows unknown/pending state and reconciles by refetch; it doesn't assume failure or success.
6. WebSocket drops/reconnects: stale label and last-updated time are visible; polling restores freshness.
7. Kitchen-role account cannot see owner-only metrics or mutate partner settings.
8. Outlet switch changes authorized server scope and clears old outlet data before showing the new outlet.
9. Settlement figures reconcile from server rows; no floating-point arithmetic.
10. OTP wrong, expired, resend-too-soon, provider outage, session expiry and offline scenarios are independently represented.
11. Menu changes reflect server truth after refresh and cannot silently disappear.
12. Android real-device checks: foreground/background notifications, mute persistence, keyboard overlap, safe areas, dark/light, large fonts and low-end performance.

## Current limits

This is a source/research audit and implementation plan. No local checkout, build, emulator/physical device or live runtime was executed during this audit. Existing docs contain historical verification claims that must be rerun before sign-off. Do not mark this plan as implemented until code changes and tests are verified.
