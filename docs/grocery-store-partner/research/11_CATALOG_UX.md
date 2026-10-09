# 11 — Catalog UX

**Status:** Partial

Product fields in Prisma (FACT): name, description, pricePaisa, category, imageUrl, brand, packSize, unit, mrpPaisa, images[], variantGroupId, variantLabel, veg. Money is integer paisa. No GST field found on Product in the slice read. No barcode. No expiry. No batch. No shelf.

Partner-mobile stock list uses name + inventory. Empty copy says "Check catalog on partner web". Partner-web inventory is list + restock, not a catalog editor (not fully re-read; no add-product handler found in the grep of render functions).

RECOMMENDATION: catalog edit (add, price, bulk, CSV) is out of this app until an API contract exists. Do not design a 10k-SKU editor on a full client fetch.

Bulk edit / barcode import: REJECT for this gate. No source of barcodes.
