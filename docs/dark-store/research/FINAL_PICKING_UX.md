# Final picking UX

**Status:** Partial
**Date:** 2026-10-07

## Target

Minimum taps, decisions, walking, errors. One locked order. Next unconfirmed line fills the screen.

Line shows: name, pack size, unit, quantity needed, on-hand if the server sent it. Shelf/bin when location exists. If location is null, say "location unknown". Do not invent an aisle.

## Actions (stable)

1. Confirm quantity. Default is the needed qty. Change only if short or over.
2. Missing. Records unavailable. Must release or flag the reservation. That effect is a backend requirement. Do not ship a button that only toasts.
3. Substitute. Opens a constrained list. Human confirms. Never auto-apply.

Search is the fallback when the barcode fails or the camera is the only scanner. Search must not confirm a different SKU in one tap. Confirm shows name + pack + price delta before commit.

## Progress

`PicklistItem.picked` exists on the Prisma model. The picker order read does not send it. `apps/picker-mobile/src/lib/picking.ts` keeps progress on the device and refuses to claim server "7 of 12".

Target: server line state is the only progress. Local progress is a lie after a crash or a second device. Until the API returns line state, the screen spec exists and the implementation stays blocked. Do not add another local counter in dark-store-mobile.

## Scan

GTIN on the sellable variant is a backend requirement. GS1 documents that UPC/EAN encode an identifier; DataBar can carry weight and dates (FACT, gs1.org/standards/barcodes, fetched 2026-10-07, raw GET was 403). That is a standard, not a UI.

Camera is a backup, same as Shopify POS stock count docs (FACT, planning-an-inventory-count). Typed quantity remains for torn barcodes. Sunlight and bad print are expected. Failure path is search + explicit confirm, not a retry loop with no exit.

## What this is not

Batch pick, zone pick, route optimization. Named in warehousing literature. Not observed in a Faltu store and not in the fetched POS docs as dark-store flows. Do not build them in v1 of this spec. Single-order pick is the provisional floor. Batch is a later requirement only after single-order lock works.

## Instacart

Shopper App is named. Pick steps UNKNOWN. Do not copy.
