# 09 — Catalog UX

**Status:** Partial
**Date:** 2026-10-07

Not a home. Inventory or manager destination.

Show fields that exist: name, brand, pack, unit, MRP paisa, price paisa, category, image, variant label.

Hide GST, batch, expiry, barcode, shelf when null. Do not show 0.

Edit one SKU: price and availability, confirm on price. Barcode and location edits wait on columns.

Bulk: CSV for identity. Square import can replace qty from a column (FACT). Our identity import rejects a quantity column. Stock file is separate.

Search row always shows pack size. 500 g must not look like 1 kg.

Sync: Product is per storeId today. A global edit that writes every store is not designed. Per-store price and availability stay per store.
