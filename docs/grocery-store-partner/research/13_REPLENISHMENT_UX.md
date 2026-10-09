# 13 — Replenishment UX

**Status:** Planned

FACT: partner can restock by increment. Supply orders list exists (`listSupplyOrders`). Mobile does not accept/reject. Web does (`transitionSupplyOrder` ACCEPTED / reject). No reorder point, safety stock, velocity, lead time, or inter-store transfer in this UI.

| Layer | Now |
|---|---|
| Manual | +10/+50 restock. Web supply accept/reject |
| Recommended | not available. Do not fake a "suggested PO" |
| Automated | no |

RECOMMENDATION: manual only. First improvement is quantity+reason, not a forecasting copilot. Supply actions should match web or be removed from mobile empty states — product decision, not approved.
