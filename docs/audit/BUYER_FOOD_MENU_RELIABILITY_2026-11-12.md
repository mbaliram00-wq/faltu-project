# Buyer Food Menu — Refresh Reliability

**Status:** Partial — implementation and source-contract tests are committed on a review branch; automated execution and device verification remain outstanding.
**Date:** 2026-11-12
**Scope:** `apps/buyer-mobile/src/screens/RestaurantDetailScreen.tsx` only. No API, schema, payment or shared-token changes.

## Why this pass exists

Faltu already has a complete restaurant-menu foundation: restaurant identity and availability, cuisine/rating/ETA/fee context, menu search, vegetarian filtering, a synchronized category rail, sectioned menu rows, dish quick-add and a sticky cart action.

The remaining issue found in the current source was not a missing decorative component. It was read ownership and stale-state behavior:

- A slower restaurant or menu response could publish after the route had moved to another outlet.
- A slower menu search could overwrite a newer search result.
- An earlier screen load could clear the loading indicator while a newer load was still pending.
- When a menu refresh failed after a successful read, the previous menu remained visible without an explicit stale warning; its ADD controls remained enabled.

These failure modes make the menu appear trustworthy when the app cannot confirm the current outlet/menu snapshot.

## Implemented in this branch

1. **Request ownership:** store, menu, screen-load and pull-to-refresh requests now have monotonic request identities. Only the latest request can publish data or clear its corresponding busy state.
2. **Outlet reset:** when the restaurant route changes, outlet-scoped store/menu/category/search state is cleared and pending reads are invalidated. The screen checks that the loaded store matches the current route before rendering its content.
3. **Truthful refresh state:** a menu read exposes an in-progress state. If refresh fails after a prior successful read, the last loaded dishes remain visible with a warning and retry action.
4. **Safe quick-add:** while the menu is refreshing or its last read failed, menu-row ADD/quantity controls are disabled. A successful refresh restores normal add behavior.
5. **Recovery path:** both the stale-menu banner and the empty/offline state retry the current menu query rather than silently clearing the buyer's search.

The implementation uses the existing Faltu theme, menu components, request API and accessibility conventions. It does not add new dependencies or imitate Swiggy branding/assets.

## Swiggy pattern translated into Faltu

Swiggy's public food-ordering journey documents restaurant discovery, restaurant/menu browsing, customization where available, cart, payment and order tracking. Faltu already implements this broad sequence. This pass targets one of its high-frequency interaction points—restaurant menu refresh and quick-add reliability—rather than copying a screenshot or introducing unsupported dish metadata.

## Tests and verification

Added `apps/buyer-mobile/src/screens/restaurant-menu-refresh.test.ts` to protect request ordering, route reset, stale-menu messaging, retry and add-disable behavior.

**Not verified in this session:**
- Vitest, TypeScript build, lint or Maestro execution.
- Current screenshots on Android, TalkBack, font scaling or slow/offline network behavior.
- The race scenarios on a physical device.

Run from the repository root:

```bash
pnpm --filter @faltu/buyer-mobile test
pnpm --filter @faltu/buyer-mobile test:tsx
pnpm --filter @faltu/buyer-mobile build
```

Manual acceptance must include: switch from restaurant A to B while A's store/menu responses are delayed; submit two menu searches with the older response arriving last; fail a menu refresh after a successful load; retry successfully; verify ADD remains disabled until success; and confirm an initially empty menu failure is shown as an offline/retry state rather than a confirmed empty menu.

## Evidence references

- `apps/buyer-mobile/src/screens/RestaurantDetailScreen.tsx`
- `docs/apps/buyer-mobile/RESTAURANT_DETAILS.md`
- `docs/audit/rea-swiggy-buyer-app-uiux-2026-10-30.md`
- `docs/standards/SWIGGY_UI_UX_PATTERNS.md`
- Swiggy's public ordering guide: https://blog.swiggy.com/food/a-beginners-guide-to-ordering-food-online/

Status stays **Partial** until the commands and physical-device acceptance scenarios have actually passed.
