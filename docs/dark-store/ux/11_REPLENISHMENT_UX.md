# 11 — Replenishment UX

**Status:** Partial
**Date:** 2026-10-07

| Action | Mode |
|---|---|
| Show low / out | Manual read. Data exists |
| Suggest buy qty | Do not show a number until velocity and lead time exist |
| Purchase order | Manual, inventory surface, after PO API |
| Receive | Manual scan or typed qty, expected vs received, short is a confirm |
| Transfer | Manual, not on the floor path |
| Auto-buy | Never in this spec |

Shopify PO → transfer → receive is documented (FACT, inventory help). Adapt the sequence. Do not claim AI reorder. Unverified this session.

Replenish list sits behind an open count. Counting beats suggesting.

Lost sales: do not display an estimate without an order-fail or stockout event. A blank is honest.
