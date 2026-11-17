# Faltu Dark Store UI/UX refinement — 2026-11-17

**Status:** Implementation on a feature branch; build, test and device verification pending.
**Scope:** Grocery/dark-store manager and partner operations console (`dark-store-mobile`, `dark-store-web`). Picker/packer floor execution remains in `picker-mobile`. Restaurant kitchen/menu preparation is out of scope.

## Evidence boundary

- **FACT — repository implementation:** the dark-store console already has role-aware orders, store intake, inventory, catalog, dispatch, supply, statements, notifications, scanner/count flows, and light/dark themes.
- **FACT — authorization code:** `packages/modules/order/src/access.ts` allows both `partner` and `manager` store roles to transition paid grocery orders to `STORE_ACCEPTED`; picker and packer use a separate floor workflow.
- **FACT — existing research limits:** the repository's Swiggy dark-store research contains partial vendor-app observations, not a complete, directly inspected private operator UI. Internal Swiggy screens, APIs, warehouse processes and algorithms remain unknown.
- **INFERENCE — UX direction:** prioritize exception-first work, stable queue context, visible data freshness, state-correct actions, and minimal high-frequency operator decisions. This is a Faltu design, not a clone.

## Changes made

1. Centralized native order-accept capability in `canAcceptStoreOrder()` and aligned both order-card and order-detail CTAs with the backend role matrix.
2. Added native role tests for partner, manager, admin, picker, packer, rider, support and null roles.
3. Refined the web shell with a stronger identity header, store command surface, horizontally scrollable section navigation, responsive layout, focus visibility and reduced-motion handling.
4. Limited the web exception queue to five items; the Orders view remains the place for deeper queue review.
5. Aligned web order acceptance with the backend contract for partner, manager and admin roles.
6. Added a testable realtime refresh scheduler: event bursts debounce, in-flight events create one follow-up refresh, and an immediate manual refresh consumes an already scheduled timer.
7. Hid Today's KPIs and quick actions when the Today's orders read fails; dispatch queue and rider availability failures are explicitly labelled unavailable, and cached stock summaries are labelled as last-confirmed.
8. Updated the dark-store mobile README runtime version to Expo SDK 58 based on the app's package manifest and documented role boundaries.

## Tests added

- `apps/dark-store-mobile/src/role-surface.test.ts`: order acceptance role matrix.
- `apps/dark-store-web/src/refresh-scheduler.test.ts`: debounce, in-flight coalescing and manual-refresh behavior.
- `apps/dark-store-web/src/main.test.ts`: role visibility, refresh integration and unavailable-metric presentation contracts.

Tests have been authored but were **not executed** in this connector session. No build, browser rendering, Android emulator or physical-device result is claimed.

## Required verification before merge

```bash
pnpm --filter @faltu/dark-store-mobile test
pnpm --filter @faltu/dark-store-mobile build
pnpm --filter @faltu/dark-store-web test
pnpm --filter @faltu/dark-store-web build
pnpm verify
```

Manual/device checks: partner and manager accept; picker/packer role separation; camera permission denied; stale and offline reads; realtime event burst; multi-store switch; light/dark; narrow viewport; keyboard focus; large text; TalkBack; low-memory Android.

## Non-goals retained

- No invented shelf/bin coordinates or warehouse map.
- No unsupported multi-order/batch picking or offline mutation queue.
- No AI reorder/substitution recommendation without SKU-level evidence.
- No kitchen, chef, menu-prep or dine-in functionality.
- No claims of faster picking, improved conversion or shorter dispatch time until measured in a controlled pilot.

## Branch dependency

This branch is based on `fix/auth-switch-store-session-scope-2026-11-17` (the head branch of PR #277) so that the UI changes build on the current outlet-session work without overwriting its dark-store caller changes. Merge/rebase sequencing must preserve that dependency.