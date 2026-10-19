# 06 — Picking UX

**Status:** Partial

Owner: `apps/picker-mobile` still has the floor app. Partner order detail also calls `transitionOrderStatus(..., 'PICKING')` after confirm. No second pick screen. No scan.

FACT (`picking.ts` header):

- Has order lines (productId, quantity, substituteOfProductId) and available stock.
- No per-line picked flag. Must not show "7 of 12 picked".
- No barcode, aisle, shelf, bin. No scan. No walk guidance.
- Pack safety is a client guard with an explicit shortfall override. Server stays authoritative.
- Forward actions: `STORE_ACCEPTED` → `PICKING` (start), `PICKING` → `PACKED` (pack).

Strings already tell the picker scan and location are unavailable. That is the correct UX. A new "scan barcode" button would be a lie.

Target "≤3 taps" for find/scan/shelf **cannot be met**. Data is missing. Exception, not a design miss.

Shipped: partner detail shows "No barcode or shelf in this catalog. Confirm each line from the list." then Start picking. A scan button is still rejected.

Optimization goals from the brief (min taps, decisions, walking, errors) apply to picker-mobile only after barcode/location exist. Until then, min walking is impossible to guide. Min errors = don't invent locations.
