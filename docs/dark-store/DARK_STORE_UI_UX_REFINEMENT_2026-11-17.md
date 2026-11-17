# Faltu Dark Store UI/UX refinement — 2026-11-17

**Status:** Implemented on a feature branch; test/build and device verification pending.
**Scope:** Grocery/dark-store partner and manager console (`dark-store-mobile`, `dark-store-web`). Picker/packer floor execution remains in `picker-mobile`. Restaurant kitchen/menu preparation is out of scope.

## Evidence boundary

- **FACT — Faltu source:** the console has role-aware orders, store intake, inventory, catalog, dispatch, supply, statements, notifications, scan/count and audit views. It uses the monolith API through `@faltu/api-client`; this is not a Firestore-backed store app.
- **FACT — authorization:** `packages/modules/order/src/access.ts` permits partner and manager store roles to accept eligible paid grocery orders. Neither role owns picker/packer floor transitions. The picker who claims an order owns picklist changes; packers seal eligible picker-claimed work.
- **FACT — official public competitor material:** the public Google Play listing for IM Retails Tasks describes an Instamart dark-store operations app. Its screenshots show task-state cards (unloading, item QC, put-away), a location-coded put-away task with a 1D/2D scan prompt, a placement confirmation and a simple store-layout schematic. This is public visual evidence only; it is not access to private Swiggy code, APIs, databases, internal processes or algorithms.
- **INFERENCE — Faltu design direction:** prioritise exception-first work, queue clarity, state-correct actions, authoritative stock truth and freshness over dashboard decoration. Do not copy visual identity or infer undocumented competitor internals.
- **UNKNOWN:** Swiggy's bin schema, route optimisation, concurrency, capacity rules, offline semantics and actual receiving workflow implementation. Faltu's current API also does not establish GRN/unloading/QC/put-away task support.

## Changes implemented

### Mobile role integrity
1. Added `canAcceptStoreOrder()` as the shared UI capability for partner, manager and admin.
2. Applied it to the mobile order card, detail CTA and accept action handler. Visibility and handler now use the same guard.
3. Added role regression cases for partner/manager/admin and picker/packer/rider/support/null.
4. Corrected the dark-store mobile README to the package's Expo SDK 58 runtime and documented the manager-vs-picker/packer boundary.

### Web command centre
5. Added a clearer store identity header, store status/intake command surface and horizontally scrollable navigation.
6. Tightened responsive layout, button/input targets, focus visibility and reduced-motion handling.
7. Limited the priority/attention list to five rows; the Orders view remains the place for deeper work.
8. Aligned web acceptance CTAs with the backend matrix for partner, manager and admin.
9. Added local search over the currently loaded store orders by order ID, buyer ID, product ID, hydrated item name, catalog product name, brand, barcode, category and pack/variant metadata. It does not claim to search server-side pages that have not been loaded.

### Reliability and stock truth
10. Added a testable realtime scheduler: event bursts debounce; events during an active refresh schedule one follow-up; an immediate manual refresh consumes a pending timer.
11. Hid Today KPIs/actions when the Today-orders read fails instead of rendering stale or zero-valued metrics. The API client caps `listOrders` at 200; when exactly 200 rows are returned, the dashboard now treats the result as potentially truncated, suppresses daily totals and disables bulk quick actions rather than pretending the set is complete. A server-side aggregate is the proper long-term fix.
12. Added a stock presentation helper that distinguishes an endpoint failure from a successful response with a missing inventory row. Failed stock reads render unavailable values and disable restock/count controls; a missing level becomes zero only after the inventory endpoint succeeds.
13. Barcode scan now reads the authoritative inventory level after resolving the product. It no longer substitutes `0 available` after a failed inventory read; scan restock/count actions require the exact product's level to be confirmed. A barcode lookup outage is not mislabeled as an unknown barcode.
14. Barcode lookups capture the selected store ID and verify the request generation after both network calls; a late response from an older scan/store cannot overwrite the current product's stock level.
15. Empty product-search pages do not call the inventory endpoint without `productIds`, avoiding an accidental unbounded inventory fetch.
16. Stock mutations require a successful inventory-level read for the currently selected store. Bulk count mode and scanned count posting are blocked when levels are stale, unavailable or the store context is missing.
17. Typing a new stock search immediately invalidates old rows, pagination and count drafts; old products cannot be counted/restocked while the debounced query is pending.
18. Barcode lookup errors distinguish a product miss from network/server failures; the latter remain visible as lookup outages instead of being falsely reported as a missing GTIN.
19. Store switching invalidates in-flight stock/scan reads, clears store-specific search/count/scan state and cancels the old stock debounce timer.
20. Dispatch, rider availability, handoff, reconciliation, inventory audit, notifications, supply and statements now show unavailable/last-confirmed messaging rather than implying a healthy empty result when a read fails.
21. Added the stacked PR base branch to the full CI workflow's PR branch allow-list so the `pnpm verify` gate can run for this temporary stack. PR #278 must be retargeted to `master` after PR #277 merges.

## Regression coverage authored

- `apps/dark-store-mobile/src/role-surface.test.ts` — order acceptance role matrix.
- `apps/dark-store-web/src/refresh-scheduler.test.ts` — debounce, in-flight coalescing and manual refresh.
- `apps/dark-store-web/src/stock-presentation.test.ts` — failed inventory read vs successful missing row and stock thresholds.
- `apps/dark-store-web/src/inventory-actions.test.ts` — mutation readiness for store-wide and scanned-product counts.
- `apps/dark-store-web/src/order-search.test.ts` — order/buyer/product/barcode/brand search and empty query.
- `apps/dark-store-web/src/main.test.ts` — role, refresh, stock freshness, barcode and error-state contracts.

Tests have been authored but have **not been verified as passing**. The latest full CI run for head `d58ec25` (`44098253423`) failed after approximately four seconds: `gate`, `integration`, `docker` and `Required CI result` all failed with empty step arrays. The associated Mobile CI run (`44098253432`) was later cancelled after its matrix jobs failed immediately; the dark-store typecheck job was cancelled too. All returned job step arrays were empty. The job-log endpoint returns `BlobNotFound`. This does not establish a code test failure or a passing build; GitHub Actions has not supplied executable verification evidence. Builds, browser rendering, emulator and physical-device results are not claimed.

## Required verification before merge

```bash
pnpm --filter @faltu/dark-store-mobile test
pnpm --filter @faltu/dark-store-mobile build
pnpm --filter @faltu/dark-store-web test
pnpm --filter @faltu/dark-store-web build
pnpm verify
```

Manual/device checks: partner and manager acceptance; picker/packer isolation; store switching during stock search/scan; inventory 403/500/offline/empty responses; camera denied; stock retry; realtime burst; dark/light; narrow viewport; keyboard focus; large text; TalkBack; low-memory Android.

## Swiggy patterns: adoption decisions

| Public pattern | Faltu decision | Guardrail |
|---|---|---|
| Task cards with state | Adopt for the existing picker/packer work queue | Task state remains server-owned and the picker lock remains authoritative |
| Location-coded picking | Use current `Product.location` only | Missing location stays unknown; no invented aisle/bin/map |
| Scan prompt and completion feedback | Adopt where existing scan APIs provide a product match | Wrong/unknown SKU causes no stock write; no client-only completion |
| Unloading, item QC, put-away | Defer | No current receiving/GRN/put-away task API or stock-receipt state |
| Store-layout schematic | Defer | No authoritative store bin graph, capacity, or route model |

## Non-goals retained

- No invented shelf/bin coordinates, layout maps or route optimisation.
- No unsupported multi-order/batch picking or offline mutation queue.
- No AI reorder/substitution recommendation without SKU-level evidence.
- No kitchen, chef, menu-prep or dine-in functionality.
- No claims of faster picking, improved conversion or shorter dispatch time until measured in a controlled pilot.

## Branch dependency and CI

This branch is based on `fix/auth-switch-store-session-scope-2026-11-17` (PR #277 head) so outlet-session changes remain intact. Keep PR #278 in draft until full CI produces executable job steps/logs, all required checks pass, and app/device checks pass. Merge/rebase sequencing must preserve the dependency; merge PR #277 first, then retarget #278 to `master`.