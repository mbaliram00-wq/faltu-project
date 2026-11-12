# Buyer Food Menu — Refresh Reliability

**Status:** Partial — implementation and source-contract tests are committed on the food-UX review branch; automated execution and device verification remain outstanding.
**Date:** 2026-11-12
**Scope:** `apps/buyer-mobile/src/screens/RestaurantDetailScreen.tsx` only. No API, schema, payment or shared-token changes.

## Why this pass exists

Faltu already has a complete restaurant-menu foundation: restaurant identity and availability, cuisine/rating/ETA/fee context, menu search, vegetarian filtering, a synchronized category rail, sectioned menu rows, dish quick-add and a sticky cart action.

The remaining issue was read ownership and stale-state behavior:

- A slower restaurant or menu response could publish after the route had moved to another outlet.
- A slower menu search could overwrite a newer search result.
- An earlier screen load could clear the loading indicator while a newer load was still pending.
- When a menu refresh failed after a successful read, the previous menu remained visible without a stale warning and ADD controls remained enabled.

These failure modes make the menu appear trustworthy when the app cannot confirm the current outlet/menu snapshot.

## Implemented in the food-UX branch

1. **Request ownership:** store, menu, screen-load and pull-to-refresh reads use monotonic request identities. Only the latest request can publish data or clear its corresponding busy state.
2. **Outlet reset:** when the restaurant route changes, outlet-scoped store/menu/category/search state is cleared and pending reads are invalidated. The screen checks that the loaded store matches the current route before rendering its content.
3. **Truthful refresh state:** menu reads expose an in-progress state. If refresh fails after a prior successful read, the last loaded dishes remain visible with a warning and retry action.
4. **Safe quick-add:** while the menu is refreshing or its last read failed, menu-row ADD/quantity controls are disabled. A successful refresh restores normal add behavior.
5. **Recovery path:** the stale-menu banner and empty/offline state retry the current menu query instead of silently clearing the buyer's search.
6. **Availability preserved:** the patch retains the food-UX branch's store-backed open/closed/unknown state and store-and-pin keyed delivery eligibility check. Menu browsing remains possible when delivery cannot be verified; adding is blocked while delivery is checking or confirmed unavailable.

The implementation uses the existing Faltu theme, menu components, API client and accessibility conventions. It adds no dependency and does not copy Swiggy branding/assets.

## Regression coverage added

`apps/buyer-mobile/src/screens/restaurant-menu-refresh.test.ts` protects request ordering, route reset, stale-menu messaging, retry behavior and add-disable behavior. It is a source-contract test, not a substitute for a rendered interaction test.

## Verification still required

This GitHub-only session did not run local commands, Android builds, Maestro, TalkBack or a physical device. The test was authored but is **not reported as passing**.

Run from the repository root:

```bash
pnpm --filter @faltu/buyer-mobile test
pnpm --filter @faltu/buyer-mobile test:tsx
pnpm --filter @faltu/buyer-mobile build
```

Manual acceptance:

1. Open restaurant A and delay its store/menu responses; navigate to restaurant B. A's responses must never appear on B.
2. Submit two server-backed menu searches with the older response arriving last. Only the latest result may render.
3. Fail a menu refresh after a successful load. Keep the last loaded items visible, show the stale warning and disable ADD/quantity controls.
4. Retry successfully. The warning clears and ADD becomes available only when the restaurant is open and the current address is eligible.
5. Fail the initial menu load. Show a retryable offline state, not a confirmed empty-menu state.
6. Change the delivery pin while the menu is visible. The delivery check must return to checking/unknown for the new pin, and add controls must remain gated by the current result.

## Evidence boundary

Swiggy's public food-ordering flow supports the overall sequence of restaurant discovery, menu browsing, cart, payment and tracking. This pass borrows the reliability principle of making menu state and recovery visible; it does not infer private Swiggy code or internal APIs.

References:
- `apps/buyer-mobile/src/screens/RestaurantDetailScreen.tsx`
- `docs/apps/buyer-mobile/RESTAURANT_DETAILS.md`
- `docs/audit/SWIGGY_FOOD_UI_UX_IMPLEMENTATION_2026-11-12.md`
- https://blog.swiggy.com/food/a-beginners-guide-to-ordering-food-online/

Status remains **Partial** until tests, build and the physical-device acceptance scenarios have actually passed.
