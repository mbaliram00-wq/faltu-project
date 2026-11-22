# Faltu Picker Mobile (Expo)

**Status: Partial** — shop-floor work tool: work queue, order picking, substitution, stock.

## Run

```bash
make dev
pnpm mint-token picker           # store-scoped picker JWT
pnpm --filter @faltu/picker-mobile start
# or: make picker-mobile
```

The login screen has two tabs. **Token** takes a pasted JWT (`pnpm mint-token
picker`); **Dev** mints a seed-picker token straight from the local monolith via
`POST /auth/dev-login`, which needs `AUTH_DEV_LOGIN=1` (the docker-compose
default) and is always dead in production.

Physical device (the ws-gateway URL is derived from the API host on :3001):

```bash
EXPO_PUBLIC_API_URL=http://<lan-ip>:3000 pnpm --filter @faltu/picker-mobile start
```

## Role boundary

This app picks and packs the store's own orders. It does **not** assign riders,
price orders, set substitution policy, or move an order beyond `PICKING` /
`PACKED` — the server owns all of that, and the picker role matrix enforces it
(`PICKER_TO = {PICKING, PACKING, PACKED}`).

Only `picker` and `packer` tokens are accepted here. A valid token for another
role is refused with a plain "this app is for store staff" screen rather than
an empty queue, and a 401 clears the session instead of leaving a permanently
failing screen.

## What it does

- **Queue** (home) — a work queue, not a dashboard. Blocked work leads, then the
  active lane, then what is waiting, then what is done. Three counters, no
  charts. The blocked callout is one line pointing at the worst offender, so an
  order is never counted twice.
- **Order** — server pick progress, per-line status (need / picked / left / on
  hand), brand + pack + shelf where the catalogue has them, scan confirm, the
  blocked summary, the authoritative event history, and one primary action
  pinned in thumb reach. The line being worked sits first and is accented; the
  rest of the list stays editable so a miscount can be corrected in place.
- **Substitute** — replacement candidates with the price delta and live stock,
  applied through the server's substitution endpoint. The sheet shows the delta
  the engine reported and states that the server recalculates the total.
- **Stock** — one list with an out / low / in filter and search, plus restock.
  (Replaces the old separate Catalog and Low Stock tabs, which showed the same
  products with the same numbers.)
- **Alerts** — the operational notification feed.

## Packing is gated

`PICKING → PACKED` is refused in the UI while any line cannot be fulfilled and
has not been substituted. The picker can still override — but only through a
**red** confirmation that names the shortfall ("Pack anyway (2 units short)"),
so an order never ships short by accident. The server remains authoritative;
this is an operator guard, not an order-state decision.

## Scan confirm

`Product.barcode` (GTIN) and `Product.location` (shelf) are real fields, and
the catalogue read returns both. A line whose product carries a barcode shows a
**Scan** action that resolves the code through `GET /stores/:id/scan` and
compares it to the expected product:

- code equals the expected GTIN, or resolves to the expected product → the
  quantity is written to the server picklist
- resolves to a **different** product → "Wrong item", nothing is written
- resolves to nothing → "Barcode not found in this store", nothing is written
- the product has **no** barcode → the row has no Scan action, and the line is
  confirmed from the list. Profile reports `scannable / total` for the store.

Camera is `expo-camera`; a denied or unavailable camera falls back to a typed
GTIN, which runs the identical check. Sunlight, torn labels and bad print are
expected, so the typed path is a first-class input, not an error state.

## Pick progress is server-owned

`GET /orders/:id/picklist` is the only progress source;
`PATCH /orders/:id/picklist/item` writes an **absolute** `pickedQty` clamped to
the ordered quantity, so a retry is safe and a double tap cannot inflate the
count. Nothing is stored on the device: a crash, a second handset or a stale
list cannot disagree with the server.

Progress lines are matched to order lines **by product**, not by list position —
the picklist rows come back in a different order than `order.items`.

## Backend-blocked (not faked)

| Gap | Evidence |
|---|---|
| Aisle / route optimisation | Shelf exists per product; no store layout or route |
| Batch picking, totes / containers | No endpoint |
| Weighted-item actuals | Whole units only — no capture endpoint for kg |
| Fresh / chilled / frozen / fragile | No such field |
| Pack verification / label QR | No endpoint |
| Handoff, rider arrival | `/dispatch/*` returns 403 for the picker role |
| Customer substitution policy | No such field on the order — so the app never claims one |
| Issue reporting / photo upload | No endpoint, so no issue form |
| Weighted-goods precision | `Product.unit` exists, `pickedQty` is an integer |

`packages/modules/darkstore` is site-recommendation AI for admin/ops, not
picking, and is unrelated to this app.

## Toolchain notes

- `metro.config.cjs`, not `.js`: the package is `"type": "module"`, so a `.js`
  Metro config is parsed as ESM and its `require` calls throw before Expo starts.
- `disableHierarchicalLookup` is deliberately **not** set — it breaks pnpm's
  isolated `node_modules`.
- `typescript` is pinned to `~5.6.3` because `@expo/cli` calls the TypeScript 5
  API (`ts.getCurrentDirectory`), which TypeScript 7 does not expose.
- `expo-camera` is `~16.0.18` (the Expo SDK 52 line). `apps/dark-store-mobile` is
  on SDK 54 and uses `~17`; versions are not interchangeable across SDKs.
- Web (`expo start --web`) is the cheap way to exercise UI states against the
  real API. The **camera** path needs a native build (`expo-camera` is a native
  module) — on web the typed-GTIN fallback is what runs.
- Native Android autolinking in this pnpm workspace does not resolve
  `expo-modules-core` for this app, so `expo prebuild` + `gradlew` fails at
  `compileSdkVersion is not specified`. `apps/dark-store-mobile` (SDK 54) builds
  fine. This is an SDK-52 + pnpm autolinking gap, not a picker-app defect.

The standalone picker web client was retired in the 2026-11-21 app-portfolio consolidation. For picking and packing, use this mobile client; store-wide operations remain in `apps/dark-store-web`. See [`docs/APP_PORTFOLIO.md`](../../docs/APP_PORTFOLIO.md).
