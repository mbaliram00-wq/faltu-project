# Faltu Picker Mobile (Expo)

**Status: Partial** — shop-floor work tool: work queue, order picking, substitution, stock.

## Run

```bash
make dev
pnpm mint-token picker           # store-scoped picker JWT
pnpm --filter @faltu/picker-mobile start
# or: make picker-mobile
```

Physical device (the ws-gateway URL is derived from the API host on :3001):

```bash
EXPO_PUBLIC_API_URL=http://<lan-ip>:3000 pnpm --filter @faltu/picker-mobile start
```

## Role boundary

This app picks and packs the store's own orders. It does **not** assign riders,
price orders, set substitution policy, or move an order beyond `PICKING` /
`PACKED` — the server owns all of that, and the picker role matrix enforces it
(`PICKER_TO = {PICKING, PACKED}`).

## What it does

- **Queue** (home) — a work queue, not a dashboard. Blocked work leads, then the
  active lane, then what is waiting, then what is done. Four counters, no charts.
- **Order** — header, per-line status (need / on hand / issue), the blocked
  summary, the authoritative event history, and one primary action pinned in
  thumb reach.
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

## No scanner, and the app says so

There is **no barcode field anywhere in the catalogue**, so this app does not
have a scan step. Rather than a decorative scan button that can never match
anything, the order screen states once: *"Scanning not available — products
carry no barcode in this catalogue, so items are confirmed from the list."*

## Backend-blocked (not faked)

| Gap | Evidence |
|---|---|
| Barcode scanning | No barcode/SKU field in `StoreProduct` or the API |
| Aisle / shelf / bin / zone | No location field; no store-layout data |
| Picklist / pick route / batch picking | `Picklist` tables exist but **no HTTP endpoint** |
| Per-line pick progress ("7 of 12") | No `pickedQty`; only the ordered quantity exists |
| Tote / container assignment | No endpoint |
| Weighted-item actuals | No capture endpoint |
| Fresh / chilled / frozen / fragile | No such field |
| Pack verification / label QR | No endpoint |
| Handoff, rider arrival | `/dispatch/*` returns 403 for the picker role |
| Customer substitution policy | No such field on the order — so the app never claims one |

`packages/modules/darkstore` is site-recommendation AI for admin/ops, not
picking, and is unrelated to this app.

## Toolchain notes

- `metro.config.cjs`, not `.js`: the package is `"type": "module"`, so a `.js`
  Metro config is parsed as ESM and its `require` calls throw before Expo starts.
- `disableHierarchicalLookup` is deliberately **not** set — it breaks pnpm's
  isolated `node_modules`.
- `typescript` is pinned to `~5.6.3` because `@expo/cli` calls the TypeScript 5
  API (`ts.getCurrentDirectory`), which TypeScript 7 does not expose.

Web twin: `apps/picker-web`.
