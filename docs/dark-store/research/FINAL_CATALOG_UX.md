# Final catalog UX

**Status:** Partial
**Date:** 2026-10-07

Catalog is an inventory/manager destination. Not a home. Not a floor tab.

## Identity shown

Name, brand, pack size, unit, MRP paisa, selling price paisa, category, image, variant label, GTIN when present, store availability, location when present.

GST, batch, expiry: not on `Product` today. Do not display a blank GST as zero. Omit until the field exists. Requirement, not a fake row.

Money is integer paisa. Display only at the edge.

## Edit

Single-SKU edit: price, availability, barcode, location. Confirm on price.

Bulk price and bulk availability: required for a 10k catalog. Square documents spreadsheet import with location columns and SKU (FACT, help 5153 bulk import, fetched 2026-10-07). CSV import is the bulk path. Not a grid of 10k inputs.

Import must not set quantity to zero because a cell was blank. Square's own import can replace quantity from New Quantity. Our import rejects a quantity column unless the file is an explicit stock file, separate from identity import.

## Search

Server `q`. Show pack size on every row so 500 g is not confirmed as 1 kg.

## Not on this screen

Pick confirm. Count post. Payout.
