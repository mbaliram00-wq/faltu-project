# Final implementation gate

**Status:** Partial
**Date:** 2026-10-07

UX architecture is **provisional**. Not world-class. Not approved to build.

## Checklist

| Item | State |
|---|---|
| Public competitor research exhausted for pages we could fetch | yes — Shopify inventory, roles, POS count/transfer; Square permissions, bulk import, full vs cycle count; Lightspeed counts; Instacart public index; GS1 barcodes |
| Private operator UI | UNKNOWN. Acceptable. Not a blocker by itself |
| Swiggy, Blinkit, Zepto, BigBasket, Amazon associate steps | NOT FOUND / UNKNOWN |
| Grocery workflows benchmarked against those apps | no. Retail POS workflows benchmarked. Dark-store operator steps not observed |
| Dark-store workflows validated in a store or a primary doc | no |
| Role workflows compared | yes, as jobs vs surfaces. Not observed in a competitor app |
| Inventory UX benchmarked | partial — count/transfer/permission facts only |
| Picking/packing benchmarked | no external floor. Internal picker audited |
| Catalog benchmarked | partial — Square import, Faltu Product fields |
| Replenishment benchmarked | partial — Shopify PO/receive docs. No q-commerce app |
| Navigation alternatives compared | yes. Split surfaces selected provisional |
| Home alternatives compared | yes. Queue per role. Sales/AI/catalog-first rejected |
| Offline defined | yes. No mutation queue |
| Accessibility defined | spec only. Not tested |
| AI boundaries defined | yes. No auto-apply. No recommendation until preference exists |
| Existing code audited | yes. Partner console + picker local progress + schema gaps |
| Backend requirements identified | yes. BACKEND_REQUIREMENTS.md |
| UX risks attacked | yes. Independent judge. Verdict REJECT on swapped-tab Model D. Changes adopted |
| Final judge synthesis | yes, this pack |
| Screen contracts approved | no. Written, not approved |
| Implementation | **blocked** |

## Why implementation stays blocked

Contracts are not approved. Dark-store floor was not observed. Several screens have hard dependencies (lock, line state, GTIN, count session, role grants). Building them on the current API would repeat the failure this brief names: UX squeezed to today's routes.

## What would approve a slice

A named screen id from FINAL_SCREEN_INVENTORY.md, its contract accepted, and its dependency row either already true in code or scheduled as the same slice's backend work. Not a redesign of dark-store-mobile tabs in the meantime.

## Revocation

`26_DESIGN_DECISIONS.md` D1–D3 and `29_IMPLEMENTATION_READINESS.md` "locked architecture / manager console" are superseded by this pack. Do not implement from those files.
