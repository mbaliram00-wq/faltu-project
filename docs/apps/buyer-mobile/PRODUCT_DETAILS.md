# Buyer Mobile — Product Details (grocery PDP)

**Status:** Implemented
**Last updated:** 2026-12-29
**Historical verification:** 2026-10-03
**Scope:** `apps/buyer-mobile` only; catalog backing via Prisma Product fields
(migration `20261003090000_product_catalog_fields`). Cart/order/inventory
payloads unchanged (`{storeId, productId, quantity}`, ADR-005 paisa).

---

## Data model

Variants are **sibling `Product` rows** sharing `variantGroupId`; each row is
its own SKU (`productId`), price, stock slot. `variantLabel` renders the chip
(`100 g`, `200 g`, …). New Product fields: `brand`, `packSize`, `unit`,
`mrpPaisa`, `images[]`, `variantGroupId`, `variantLabel` — all exposed by
`GET /stores/:id/products`, `GET /catalog/search`, and `GET /products/:productId`
(auth; 404 → PDP falls back to seed params).

## Screen anatomy (top → bottom)

`ProductDetailScreen.tsx`:

1. Header — back (`product-detail-back`), favorite (`product-favorite`).
2. Hero — `ProductGallery` only when `images.length > 1` (per-image dots
   `product-gallery-dot-<i>`); else single placeholder. Seed ships no
   `images[]`, so E2E shows the single hero.
3. Identity — `splitProductName(name, packSize)` de-dups the trailing pack
   (whitespace/case tolerant; falls back to the full name if stripping would
   empty it): title `Amul Butter` + caption `100 g`, brand `Amul`, veg mark.
4. Price truth — selling price; `MRP ₹50` + `Save ₹5 (10% off)` **only** when
   `mrpPaisa > pricePaisa` (equal ⇒ no discount, never a fake strike);
   per-unit line via `perUnitPrice` (`₹450/kg` from `unit` + `packSize`).
5. Stock — `product-detail-stock` badge from server `available`.
6. Delivery line — [ProductDetailScreen](../../../apps/buyer-mobile/src/screens/ProductDetailScreen.tsx)
   checks the product's store and selected pin. An available outlet may show
   the city estimate. Unknown delivery eligibility cannot establish an ETA.
7. Variant chips — `product-variant-<productId>`; tap →
   `navigation.setParams({productId, product})` → full refetch.
8. Description, related rail — `GET /stores/:id/recommendations?productId=`
   (self filtered out, limit 8).
9. Sticky bar — price + CTA (`product-add-to-cart`) or CartStepper
   (`product-quantity-{value,increase,decrease}`); blocked reason as a live
   caption (`product-cta-hint`).

## CTA machine

`utils/pdpState.ts` → `pdpCtaState()` (pure, 24 unit tests), priority:
boot `loading` → environment (`offline`, `unserviceable`) → product truth
(`price_unknown`, `oos`) → cart (`stepper`/`add`). Add and increment also
require a positive outlet check. While the result is unknown, the buyer can
still decrease an existing quantity. A displayed pack or a temporary hold
does not guarantee [successful checkout](../../ECOSYSTEM_SERVICES.md#local-checkout-findings).

## Revalidation (single source of truth)

`GET /products/:productId` on: mount, `AppState` foreground, variant change.
`storeId` for add = `product.storeId ?? routeStoreId` (mismatch →
`useCartConflict` dialog). Add-to-cart optimistically updates the line, then
reconciles; PDP opens log `pdp.open` once per product (deduped ref).

## Analytics

`pdp.open`, `pdp.variant_select`, `pdp.qty_change`, `pdp.add_fail` (logEvent);
`pdp.fetch_fail` (logError).

**Deliberate deviation:** planned `pdp.image_open` dropped — no lightbox
exists and `images[]` is empty in seed, so there is no honest trigger.

## Deliberate ceilings (never faked)

Nutrition, ingredients, allergens, specs, shelf-life, product-level offers,
FBT ("frequently bought together"), substitution picker, store switch,
multi-image photography, per-store ETA without a pin.

## Contract / extension notes

- HTTP surface: `GET /products/:productId` + `variantGroupId` filter —
  `docs/openapi.yml`, `docs/API.md`, `docs/API_CONTRACT_MATRIX.md`
  (`pnpm check:api-contract` green).
- `useCartConflict` gained an optional `onResult(ok)` callback (non-breaking;
  shared by Home/Search/CategoryGrid/RestaurantDetail/PDP) so PDP can react
  to real outcomes — never called on cancel.

## Quality matrix (§74)

| Requirement | Where enforced | Evidence |
|---|---|---|
| Identity (name + pack, no double pack) | `splitProductName` + brand caption | `pdpState.test.ts`; E2E `pdp-detail` (`Amul Butter` + `100 g`) |
| Price truth (paisa, honest MRP/save) | `pdpDiscount` — save only when `mrp > price` | `pdpState.test.ts`; E2E `pdp-detail` (`MRP ₹50`, `Save ₹5 (10% off)`) |
| Per-unit price | `perUnitPrice(unit, packSize)` | `perUnitPrice.test.ts`; E2E `pdp-detail` (`₹450/kg`, `₹440/kg` after switch) |
| Variants / SKU integrity | sibling rows, chip → refetch, add uses variant `productId` | E2E `pdp-detail` (chip switch → `₹88`/`200 g`, cart line `Amul Butter 200g` `₹88 × 1`); `multi-product` (two Dairy variants, distinct lines) |
| Inventory | server `available` → badge + CTA priority | E2E `stock-out` (listing `Out of stock`, detail `Unavailable`, disabled Add, cart empty), `stock-cap`, `stock-change` ×2 |
| Serviceability | `LocationContext` → CTA `unserviceable` | `pdpState.test.ts` (`offline`/`unserviceable` priority); empty-state E2E on home |
| Add-to-cart payload integrity | `{storeId, productId, quantity}` unchanged; conflict dialog on store mismatch | `useCartConflict` unit coverage; E2E `duplicate-add` (converges to one line), `persistence` |
| Loading / error / offline | skeleton, `EmptyStateView`, NetworkBanner; stale-data fallback | `pdpState.test.ts`; error-recovery suite (backend down → retry) |
| Deep link | `faltu://product/:id` → `home > productDetail` (auth-gated; guest → home fallback by design) | signed-in smoke 2026-10-03; `home-deeplink` suite |
| Analytics honesty | 4 events + 1 error; `image_open` documented as dropped | source `ProductDetailScreen.tsx` |

## Verification (evidence)

- **Unit:** `pdpState.test.ts` (24), `perUnitPrice.test.ts`, catalog service
  tests incl. new fields/`variantGroupId`/`getProductById` (30) — all green.
- **Gate:** `pnpm verify` green 2026-10-03 — typecheck, 1711 tests + coverage,
  lint, build, workspace, api-contract, docs.
- **E2E (emulator `faltu`, `emulator-5554`):** full buyer regression green
  2026-10-03 — new flow `grocery/pdp-detail.yaml` wired into
  `grocery/run-all.sh`; seeded variants forced count/order assert migrations
  across home/search/cart/grocery (Dairy 5, Beverages 3, store products 8)
  plus fold fixes in `home-deeplink`, `search/03-filters-sort`,
  `search/10-keyboard`, `grocery/stock-out`.
