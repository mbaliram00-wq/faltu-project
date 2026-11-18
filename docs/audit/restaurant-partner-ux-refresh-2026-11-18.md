# Restaurant Partner UX Refresh — 2026-11-18

**Branch:** `feat/restaurant-partner-ux-refresh`  
**Scope:** `apps/restaurant-mobile` and `apps/restaurant-web`  
**Reference:** Swiggy Partner App public listing and the repository's prior REA notes.  
**Status:** Implementation committed; build and device verification pending.

## Evidence and product boundary

### Publicly documented Swiggy capabilities

The Google Play listing describes phone-based owner sign-in, menu item/photo/price/add-on management, order management, customer complaints and ratings, consolidated outlet insights, item performance, finance, discounts and ads. These are capability-level references, not proof of exact current screen layouts.

### Existing Faltu implementation verified in source

- Native app has five primary tabs: Orders, Business, Menu, Ratings and More.
- Native home already contains outlet status/intake control, alert banner, business card, feature tiles, operational KPIs, report charts and a priority-order action.
- Web console already contains a role-aware order board, intake controls, outlet scope, menu, Owner's Hub, feedback, finance, complaints, notifications and growth.
- Existing order state transitions, role checks, outlet scoping, sync recovery and server-owned values were preserved.

## Changes in this refresh

### P0 — Native home: action-first hierarchy

Moved the priority-order block and live-lane summary ahead of business shortcuts and reporting content. This makes the first actionable paid order easier to reach and reduces the risk that owners/operators must scroll past analytics to act on a new order. Business shortcuts and analytics remain available below.

No order transition, API call, role rule, or server-owned state was changed.

### P1 — Web console: responsive working space

- Expanded the desktop workspace from a narrow 58rem cap to a 94rem maximum.
- Reworked the console shell to use a desktop navigation/content grid.
- Made the navigation horizontally scrollable and sticky at tablet widths.
- Improved card spacing, section hierarchy, table density, row hover feedback and focus visibility.
- Added narrow-screen horizontal table scrolling instead of forcing dense order/action columns to collapse.
- Preserved reduced-motion behavior and existing theme tokens.

No new business capabilities, fake metrics, or Swiggy assets/branding were introduced.

## Explicitly not implemented

- No new promotions, discounts, ads, staff permissions, KOT printer SDK, chat, refund or onboarding workflows.
- No claim that background push is reliable without real-device/provider validation.
- No unsupported settlement deductions or market-benchmark metrics.
- No dine-in, table booking or unrelated services.

## Verification required

Run in a checked-out workspace:

```sh
pnpm --filter @faltu/restaurant-mobile build
pnpm --filter @faltu/restaurant-mobile test
pnpm --filter @faltu/restaurant-web build
pnpm --filter @faltu/restaurant-web test
```

Then verify:
1. Native home on a small Android viewport: priority action visible before business/report sections.
2. New order, accept, prep, ready and stale-version conflict paths remain unchanged.
3. Web desktop at 1280px+ and tablet/mobile at 768px/360px.
4. Web order table scroll, action buttons, outlet scope, keyboard focus and dark/light themes.
5. Kitchen role still cannot access owner-only metrics.
6. Offline/stale banners and retry controls remain visible and usable.

**Verification limitation:** Changes were made through the GitHub connector. A local checkout, Metro/Vite build, automated test run, screenshot comparison, emulator or physical-device run was not available in this execution. Treat build and runtime status as pending until the commands above pass.
